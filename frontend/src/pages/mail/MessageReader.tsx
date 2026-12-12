import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDateTime, formatFileSize, initials, toMessage, useT, useTheme } from '@arorms/core'
import { Avatar, cn, ErrorState, IconButton, LoadingText, useToast } from '@arorms/ui'
import DOMPurify from 'dompurify'
import { Archive, ArchiveRestore, ArrowLeft, MailOpen, Paperclip, Trash2 } from 'lucide-react'
import { downloadAttachment, type Attachment } from '../../api/attachments'
import {
  fetchMessageDetail,
  markMessageSeen,
  messageDetailKey,
  type MessageDetail,
} from '../../api/messages'
import type { MailboxId } from '../../app/mailboxes'
import { useSystemDark } from '../../hooks/useSystemDark'
import {
  buildOverrideStylesheet,
  detectSenderColorScheme,
  resolveDarkModePolicy,
  transformDocumentForDarkMode,
} from '../../lib/email-dark-mode'

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 text-[12px]">
      <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  )
}

function addresses(value: string[] | null | undefined): string | null {
  if (!value || value.length === 0) return null
  return value.join(', ')
}

function ReaderEmpty() {
  const t = useT()
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
      <MailOpen size={32} strokeWidth={1.6} className="text-muted-foreground/40" />
      <p className="mt-3 text-[13px] font-medium text-foreground">{t('mail.selectTitle')}</p>
      <p className="mt-1 max-w-[260px] text-[12px] text-muted-foreground">
        {t('mail.selectDescription')}
      </p>
    </div>
  )
}

/*
 * Message content is rendered directly into the page inside a shadow root: no iframe, no second
 * document. The shadow tree is what keeps the sender's styles from leaking into the app (and
 * Tailwind's preflight from leaking into the mail), and it starts from document defaults — white
 * canvas, black text, UA body margins — the way a standalone HTML document would.
 *
 * Untrusted HTML is sanitized with DOMPurify before insertion. When the app theme is dark, the
 * parsed document is also passed through the Outlook-style color remap in email-dark-mode.ts,
 * unless the sender declared light-only support.
 */
const SANITIZE_OPTIONS = {
  WHOLE_DOCUMENT: true,
  FORBID_TAGS: [
    'script',
    'iframe',
    'object',
    'embed',
    'form',
    'input',
    'button',
    'textarea',
    'select',
    'meta',
    'base',
  ],
  FORBID_ATTR: ['ping', 'srcdoc', 'formaction'],
  ALLOW_DATA_ATTR: false,
  ADD_TAGS: ['style', 'link', 'font', 'center'],
  ADD_ATTR: [
    'style',
    'target',
    'bgcolor',
    'color',
    'text',
    'link',
    'vlink',
    'alink',
    'bordercolor',
    'background',
  ],
}

function hostStyle(plain: boolean, dark: boolean): string {
  return `
    :host {
      all: initial;
      display: block;
      color: ${plain || dark ? 'var(--card-foreground)' : '#000'};
      contain: content;
      overflow-x: auto;
      color-scheme: ${plain ? 'inherit' : dark ? 'dark' : 'light'};
    }
    /* The UA gives <body> an 8px margin; mail clients do not, and it would misalign the body with
       the header's padding. */
    body {
      margin: 0;
    }
    /* The message never paints a canvas of its own: the body and its direct wrapper (the full-width
       table/div most senders use) go transparent, so the mail sits on the reader background. Inner
       surfaces (cards, code boxes, banners) keep their colors — clearing those would break
       white-on-dark designs. */
    body,
    body > * {
      background-color: transparent !important;
    }
  `
}


function MessageContent({ html, text }: { html: string; text: string }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const { resolved } = useTheme()
  const systemDark = useSystemDark()

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })

    const plain = !html.trim()
    const body = document.createElement('body')
    const shell = document.createElement('style')

    if (!plain) {
      // Detect the sender's scheme on the raw document: the sanitizer removes <meta>, including
      // <meta name="color-scheme">.
      const rawDoc = new DOMParser().parseFromString(html, 'text/html')
      const senderScheme = detectSenderColorScheme(rawDoc)
      const clean = DOMPurify.sanitize(html, SANITIZE_OPTIONS)
      const doc = new DOMParser().parseFromString(clean, 'text/html')
      const policy = resolveDarkModePolicy({
        appTheme: resolved,
        systemPrefersDark: systemDark,
        senderScheme,
      })
      const darkShell = policy !== 'preserve-light'
      const generated: Node[] = []

      if (policy === 'force-dark') {
        const report = transformDocumentForDarkMode(doc)
        const override = document.createElement('style')
        override.textContent = buildOverrideStylesheet(report)
        generated.push(override)
      }

      for (const attr of Array.from(doc.body.attributes)) {
        body.setAttribute(attr.name, attr.value)
      }
      body.innerHTML = doc.body.innerHTML
      for (const link of body.querySelectorAll('a')) {
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
      }

      // Keep the <style>/<link> elements from <head>; body styles alone would lose most messages.
      const styles = Array.from(doc.head.querySelectorAll('style, link')).filter(
        (node) =>
          node.tagName === 'STYLE' ||
          (node as HTMLLinkElement).relList.contains('stylesheet'),
      )

      shell.textContent = hostStyle(false, darkShell)

      // Sender styles first, then our override sheet, then the body. Shell last so a sender's own
      // ":host" rules (which no real mail writes) cannot override the defaults.
      root.replaceChildren(
        ...styles.map((node) => document.importNode(node, true)),
        ...generated,
        body,
        shell,
      )
      return
    }

    // text/plain is the simplest possible HTML document. UA defaults give serif at 16px; pre-wrap
    // preserves the sender's line breaks.
    shell.textContent = hostStyle(true, false)
    body.style.whiteSpace = 'pre-wrap'
    body.style.overflowWrap = 'anywhere'
    body.textContent = text

    root.replaceChildren(body, shell)
  }, [html, text, resolved, systemDark])

  // Spacing and rounding live on the wrapper in MessageBody (outer margin + rounded clip), not on
  // the host: document styles outrank `:host` declarations, and padding here would inset the
  // sender's background instead of letting it fill the rounded card.
  return <div ref={hostRef} />
}

/** One attachment in the reader: the whole pill downloads the file. */
function AttachmentChip({
  attachment,
  busy,
  onDownload,
}: {
  attachment: Attachment
  busy: boolean
  onDownload: () => void
}) {
  const t = useT()
  return (
    <button
      type="button"
      aria-label={t('mail.attachmentDownload', { filename: attachment.filename })}
      disabled={busy}
      onClick={onDownload}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Paperclip size={13} className="shrink-0" />
      <span className="truncate">{attachment.filename}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground/70">
        {formatFileSize(attachment.size_bytes)}
      </span>
    </button>
  )
}

export function MessageReader({
  id,
  mailboxId,
  mailboxLabel,
  onBack,
  onSeen,
  onArchive,
  onTrash,
  onRestore,
  onDeleteForever,
}: {
  id: number | null
  mailboxId: MailboxId
  mailboxLabel: string
  onBack: () => void
  onSeen?: (id: number) => void
  /** Per-message mailbox actions; MailboxPage wires the ones that exist per folder. Each is a
   * single-row call of the same batch API the list toolbar uses. */
  onArchive?: (id: number) => void
  onTrash?: (id: number) => void
  onRestore?: (id: number) => void
  /** Permanent delete — guarded by a confirmation dialog on the MailboxPage side. */
  onDeleteForever?: (id: number) => void
}) {
  const t = useT()
  const regionRef = useRef<HTMLElement>(null)

  // On mobile the selected row is hidden with its pane; move focus into the reader.
  useEffect(() => {
    if (id !== null && window.matchMedia('(max-width: 767px)').matches) {
      regionRef.current?.focus({ preventScroll: true })
    }
  }, [id])

  return (
    <section
      ref={regionRef}
      tabIndex={-1}
      aria-label={mailboxLabel}
      className={cn(
        'min-w-0 flex-1 flex-col bg-background focus:outline-none',
        id === null ? 'hidden md:flex' : 'flex',
      )}
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 md:px-5">
        <IconButton className="md:hidden" aria-label={t('mail.backToList')} onClick={onBack}>
          <ArrowLeft size={18} />
        </IconButton>
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
          {mailboxLabel}
        </span>
        {id !== null ? (
          <div className="flex shrink-0 items-center gap-0.5">
            {onArchive ? (
              <IconButton
                aria-label={t('mail.archiveAction')}
                title={t('mail.archiveAction')}
                onClick={() => onArchive(id)}
              >
                <Archive size={16} />
              </IconButton>
            ) : null}
            {onRestore ? (
              <IconButton
                aria-label={t('mail.restore')}
                title={t('mail.restore')}
                onClick={() => onRestore(id)}
              >
                <ArchiveRestore size={16} />
              </IconButton>
            ) : null}
            {onTrash ? (
              <IconButton
                aria-label={t('mail.moveToTrash')}
                title={t('mail.moveToTrash')}
                onClick={() => onTrash(id)}
              >
                <Trash2 size={16} />
              </IconButton>
            ) : null}
            {onDeleteForever ? (
              <IconButton
                tone="danger"
                aria-label={t('mail.deleteForever')}
                title={t('mail.deleteForever')}
                onClick={() => onDeleteForever(id)}
              >
                <Trash2 size={16} />
              </IconButton>
            ) : null}
          </div>
        ) : null}
      </header>

      {id === null ? <ReaderEmpty /> : <MessageBody id={id} mailboxId={mailboxId} onSeen={onSeen} />}
    </section>
  )
}

function MessageBody({
  id,
  mailboxId,
  onSeen,
}: {
  id: number
  mailboxId: MailboxId
  onSeen?: (id: number) => void
}) {
  const t = useT()
  const { pushToast } = useToast()
  const queryClient = useQueryClient()
  const markedRef = useRef<Set<number>>(new Set())
  const [downloadingIds, setDownloadingIds] = useState<ReadonlySet<number>>(() => new Set())

  const handleDownload = async (attachment: Attachment) => {
    setDownloadingIds((ids) => new Set(ids).add(attachment.id))
    try {
      await downloadAttachment(attachment)
    } catch {
      // Error bodies arrive as blobs with responseType 'blob', so the generic message is useless.
      pushToast({ message: t('mail.downloadFailed'), tone: 'danger' })
    } finally {
      setDownloadingIds((ids) => {
        const next = new Set(ids)
        next.delete(attachment.id)
        return next
      })
    }
  }
  const query = useQuery({
    queryKey: messageDetailKey(id),
    queryFn: () => fetchMessageDetail(id),
    retry: false,
  })
  const message = query.data

  // Opening an unread received message marks it read once. Sent/drafts carry no read state.
  useEffect(() => {
    if (!message || message.seen) return
    if (mailboxId === 'sent' || mailboxId === 'drafts') return
    if (markedRef.current.has(id)) return

    markedRef.current.add(id)
    markMessageSeen(id)
      .then(() => {
        queryClient.setQueryData<MessageDetail>(messageDetailKey(id), (old) =>
          old ? { ...old, seen: true } : old,
        )
        onSeen?.(id)
      })
      .catch(() => {
        // Non-critical: keep the row unread so a later open can retry.
        markedRef.current.delete(id)
      })
  }, [id, message, mailboxId, onSeen, queryClient])

  if (query.isPending) return <LoadingText />

  // Keep rendered content if a background refetch fails.
  if (query.isError && !message) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
        <ErrorState message={toMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }

  if (!message) return null

  const hasContent = Boolean(message.html_content.trim() || message.text_content.trim())

  return (
    <article className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="w-full px-4 pb-4 pt-5 md:px-6 md:pb-5 md:pt-7">
        <h1 className="break-words text-[20px] font-semibold leading-snug text-foreground md:text-[22px]">
          {message.subject || t('mail.noSubject')}
        </h1>

        <div className="mt-4 flex items-start gap-3">
          <Avatar name={initials(message.from_name || message.from_addr)} size="md" />
          <dl className="min-w-0 flex-1 space-y-1">
            <MetaRow label={t('mail.from')}>
              {message.from_name
                ? `${message.from_name} <${message.from_addr}>`
                : message.from_addr || t('common.unknown')}
            </MetaRow>
            {addresses(message.to) ? (
              <MetaRow label={t('mail.to')}>{addresses(message.to)}</MetaRow>
            ) : null}
            {addresses(message.cc) ? (
              <MetaRow label={t('mail.cc')}>{addresses(message.cc)}</MetaRow>
            ) : null}
            {addresses(message.bcc) ? (
              <MetaRow label={t('mail.bcc')}>{addresses(message.bcc)}</MetaRow>
            ) : null}
            {message.reply_to ? (
              <MetaRow label={t('mail.replyTo')}>{message.reply_to}</MetaRow>
            ) : null}
            <MetaRow label={t('mail.date')}>{formatDateTime(message.received_at)}</MetaRow>
          </dl>
        </div>

        {message.attachments && message.attachments.length > 0 ? (
          <div
            role="group"
            aria-label={t('mail.attachments')}
            className="mt-3 flex flex-wrap gap-2"
          >
            {message.attachments.map((attachment) => (
              <AttachmentChip
                key={attachment.id}
                attachment={attachment}
                busy={downloadingIds.has(attachment.id)}
                onDownload={() => void handleDownload(attachment)}
              />
            ))}
          </div>
        ) : null}
      </div>

      {hasContent ? (
        // The body flows in the page like the header above it — same horizontal padding, no card
        // surface of our own (an HTML mail paints its own background).
        <div className="w-full border-t border-border px-4 py-4 md:px-6 md:py-5">
          <MessageContent html={message.html_content} text={message.text_content} />
        </div>
      ) : (
        <p className="px-4 pb-5 text-[13px] text-muted-foreground md:px-6">{t('mail.noContent')}</p>
      )}
    </article>
  )
}
