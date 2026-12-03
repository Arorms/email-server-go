import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDateTime, initials, toMessage, useT } from '@arorms/core'
import { Avatar, cn, ErrorState, IconButton, LoadingText } from '@arorms/ui'
import { ArrowLeft, MailOpen } from 'lucide-react'
import {
  fetchMessageDetail,
  markMessageSeen,
  messageDetailKey,
  type MessageDetail,
} from '../../api/messages'
import type { MailboxId } from '../../app/mailboxes'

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
 * TEMP: untrusted HTML is rendered without sanitization. Scripts inserted through innerHTML stay
 * inert, but inline event handlers (e.g. <img onerror>) and nested iframes still run. Add
 * DOMPurify before this serves real inboxes.
 */
function MessageContent({ html, text }: { html: string; text: string }) {
  const hostRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })

    // Plain text carries no sender styles at all, so the client owns its canvas: follow the app
    // theme. HTML keeps the document default (white canvas, black text) so light-designed mail
    // stays readable in dark mode.
    const plain = !html.trim()

    const shell = document.createElement('style')
    shell.textContent = `
      :host {
        all: initial;
        display: block;
        background: ${plain ? 'var(--card)' : '#fff'};
        color: ${plain ? 'var(--card-foreground)' : '#000'};
        contain: content;
        overflow-x: auto;
        color-scheme: ${plain ? 'inherit' : 'light'};
      }
    `

    const body = document.createElement('body')

    if (!plain) {
      const doc = new DOMParser().parseFromString(html, 'text/html')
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

      // Shell last so a sender's own ":host" rules (which no real mail writes) cannot override
      // the containment/background defaults at equal specificity.
      root.replaceChildren(...styles.map((node) => document.importNode(node, true)), body, shell)
      return
    }

    // text/plain is the simplest possible HTML document. UA defaults give serif at 16px with
    // body margins; pre-wrap preserves the sender's line breaks.
    body.style.whiteSpace = 'pre-wrap'
    body.style.overflowWrap = 'anywhere'
    body.textContent = text

    root.replaceChildren(body, shell)
  }, [html, text])

  return <div ref={hostRef} />
}

export function MessageReader({
  id,
  mailboxId,
  mailboxLabel,
  onBack,
  onSeen,
}: {
  id: number | null
  mailboxId: MailboxId
  mailboxLabel: string
  onBack: () => void
  onSeen?: (id: number) => void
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
  const queryClient = useQueryClient()
  const markedRef = useRef<Set<number>>(new Set())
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
          <Avatar name={initials(message.from)} size="md" />
          <dl className="min-w-0 flex-1 space-y-1">
            <MetaRow label={t('mail.from')}>{message.from || t('common.unknown')}</MetaRow>
            {addresses(message.to) ? (
              <MetaRow label={t('mail.to')}>{addresses(message.to)}</MetaRow>
            ) : null}
            {addresses(message.cc) ? (
              <MetaRow label={t('mail.cc')}>{addresses(message.cc)}</MetaRow>
            ) : null}
            {addresses(message.bcc) ? (
              <MetaRow label={t('mail.bcc')}>{addresses(message.bcc)}</MetaRow>
            ) : null}
            {addresses(message.reply_to) ? (
              <MetaRow label={t('mail.replyTo')}>{addresses(message.reply_to)}</MetaRow>
            ) : null}
            <MetaRow label={t('mail.date')}>{formatDateTime(message.received_at)}</MetaRow>
          </dl>
        </div>
      </div>

      {hasContent ? (
        <div className="w-full border-t border-border">
          <MessageContent html={message.html_content} text={message.text_content} />
        </div>
      ) : (
        <p className="px-4 pb-5 text-[13px] text-muted-foreground md:px-6">{t('mail.noContent')}</p>
      )}
    </article>
  )
}
