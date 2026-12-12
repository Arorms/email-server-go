import {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useMutation } from '@tanstack/react-query'
import { formatDateTime, formatFileSize, toMessage, usePagedQuery, useT } from '@arorms/core'
import {
  Button,
  cn,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingText,
  Modal,
  Pagination,
  Segmented,
  useToast,
} from '@arorms/ui'
import { History, Mail, Maximize2, Minimize2, Minus, Paperclip, X } from 'lucide-react'
import type { ComposeWindowState } from '../../app/compose'
import {
  deleteAttachment,
  fetchAttachmentPage,
  uploadAttachment,
  type Attachment,
} from '../../api/attachments'
import { sendMessage, type MessageDetail } from '../../api/messages'
import { markdownToEmail, markdownToHtml } from '../../lib/markdown'

function parseAddresses(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

// Mirror of the backend's `email.max_file_count` / `email.max_file_size` (config.yml), checked at
// pick time so nothing is uploaded that send would refuse.
const MAX_ATTACHMENT_COUNT = 10
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024

/**
 * A chip in this draft. `fromLibrary` attachments already exist server-side, so closing or
 * removing them must only detach them locally; deleting them would remove the user's history.
 */
interface DraftAttachment {
  attachment: Attachment
  fromLibrary: boolean
}

function ComposeField({
  label,
  htmlFor,
  trailing,
  error,
  errorId,
  children,
}: {
  label: string
  htmlFor: string
  trailing?: ReactNode
  error?: string | null
  errorId?: string
  children: ReactNode
}) {
  return (
    <div className="border-b border-border">
      <div className="flex items-center gap-3 px-4 transition-colors focus-within:bg-muted/40">
        <label htmlFor={htmlFor} className="w-12 shrink-0 text-[11px] text-muted-foreground">
          {label}
        </label>
        <div className="min-w-0 flex-1">{children}</div>
        {trailing}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="px-4 pb-2 text-[11px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function ComposeWindow({
  windowState,
  onWindowStateChange,
  onClose,
  onSent,
}: {
  windowState: ComposeWindowState
  onWindowStateChange: (state: ComposeWindowState) => void
  onClose: () => void
  /** Receives the persisted SENT row, or null when the email went out but no row exists. */
  onSent: (sent: MessageDetail | null) => void
}) {
  const t = useT()
  const { pushToast } = useToast()
  const [to, setTo] = useState('')
  const [cc, setCc] = useState('')
  const [bcc, setBcc] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [attachments, setAttachments] = useState<DraftAttachment[]>([])
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [uploadingCount, setUploadingCount] = useState(0)
  const [toError, setToError] = useState<string | null>(null)
  const [ccBccOpen, setCcBccOpen] = useState(false)
  const [previewMode, setPreviewMode] = useState<'edit' | 'preview'>('edit')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLButtonElement>(null)
  const previousWindowState = useRef(windowState)
  const previousPreviewMode = useRef(previewMode)
  const toErrorId = useId()

  // Only fetch the user's uploaded files while the picker is open.
  const library = usePagedQuery({
    fetchPage: ({ page, size }) => fetchAttachmentPage(page, size),
    enabled: libraryOpen,
    pageSize: 10,
  })

  const maximized = windowState === 'maximized'
  const minimized = windowState === 'minimized'
  const showCcBcc = maximized || ccBccOpen || cc.trim() !== '' || bcc.trim() !== ''
  const minimizedLabel = subject.trim() || parseAddresses(to)[0] || t('compose.title')

  const deferredBody = useDeferredValue(body)
  // The preview and the sent payload share this exact HTML; raw HTML is dropped and URLs are
  // allowlisted in the pipeline, so injecting it here is safe.
  const previewHtml = useMemo(
    () => (maximized ? markdownToHtml(deferredBody) : ''),
    [maximized, deferredBody],
  )

  const mutation = useMutation({
    mutationFn: sendMessage,
    onSuccess: (sent) => {
      pushToast({ message: t('compose.success'), tone: 'success' })
      onSent(sent)
    },
    onError: (error) => {
      pushToast({ message: toMessage(error), tone: 'danger' })
    },
  })
  const sending = mutation.isPending

  // Files upload to MinIO the moment they are picked; the send request only carries their ids.
  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return
      const picked = Array.from(files)
      const room = Math.max(MAX_ATTACHMENT_COUNT - attachments.length - uploadingCount, 0)

      const uploadable: File[] = []
      let overflow = false
      for (const file of picked) {
        if (file.size > MAX_ATTACHMENT_SIZE) {
          pushToast({
            message: t('compose.attachmentTooLarge', { filename: file.name }),
            tone: 'danger',
          })
          continue
        }
        if (uploadable.length >= room) {
          overflow = true
          continue
        }
        uploadable.push(file)
      }
      if (overflow) {
        pushToast({ message: t('compose.tooManyAttachments'), tone: 'danger' })
      }
      if (uploadable.length === 0) return

      setUploadingCount((count) => count + uploadable.length)
      try {
        const results = await Promise.allSettled(uploadable.map(uploadAttachment))
        for (const result of results) {
          if (result.status === 'fulfilled') {
            setAttachments((list) => [...list, { attachment: result.value, fromLibrary: false }])
          } else {
            pushToast({ message: toMessage(result.reason), tone: 'danger' })
          }
        }
      } finally {
        setUploadingCount((count) => count - uploadable.length)
      }
    },
    [attachments.length, pushToast, t, uploadingCount],
  )

  // Attach a file the user uploaded in an earlier draft. The server keeps it until it is
  // explicitly deleted, so the same id can be sent in any number of messages.
  const addLibraryAttachment = useCallback(
    (attachment: Attachment) => {
      if (attachments.some((item) => item.attachment.id === attachment.id)) return
      if (attachments.length >= MAX_ATTACHMENT_COUNT) {
        pushToast({ message: t('compose.tooManyAttachments'), tone: 'danger' })
        return
      }
      setAttachments((list) => [...list, { attachment, fromLibrary: true }])
    },
    [attachments, pushToast, t],
  )

  const removeAttachment = useCallback(
    async (id: number) => {
      const item = attachments.find((entry) => entry.attachment.id === id)
      if (!item) return

      // Library files are shared history: removing the chip must not delete the file.
      if (!item.fromLibrary) {
        try {
          await deleteAttachment(id)
        } catch (error) {
          // Keep the chip so the failure is visible and the remove can be retried.
          pushToast({ message: toMessage(error), tone: 'danger' })
          return
        }
      }
      setAttachments((list) => list.filter((entry) => entry.attachment.id !== id))
    },
    [attachments, pushToast],
  )

  // Files uploaded for this draft are discarded on close. Files picked from the library are
  // shared history, so closing only detaches them. The total-size cap stays on the backend,
  // which answers with a clear 400 at send time.
  const close = useCallback(() => {
    for (const item of attachments) {
      if (!item.fromLibrary) void deleteAttachment(item.attachment.id)
    }
    onClose()
  }, [attachments, onClose])

  const submit = useCallback(() => {
    if (sending) return

    if (uploadingCount > 0) {
      pushToast({ message: t('compose.attachmentUploading'), tone: 'danger' })
      return
    }

    const toList = parseAddresses(to)
    const ccList = parseAddresses(cc)
    const bccList = parseAddresses(bcc)

    if (toList.length === 0) {
      setToError(t('compose.toRequired'))
      return
    }
    const invalid = [...toList, ...ccList, ...bccList].find((address) => !address.includes('@'))
    if (invalid) {
      setToError(t('compose.invalidAddress', { address: invalid }))
      return
    }

    setToError(null)
    const { html, text } = markdownToEmail(body)
    const payload = {
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: subject.trim(),
      text,
      ...(html ? { html } : {}),
      ...(attachments.length > 0
        ? { attachment_ids: attachments.map((item) => item.attachment.id) }
        : {}),
    }

    // The backend rejects request bodies over 5 MiB. Catch it here so the draft is not lost.
    if (new Blob([JSON.stringify(payload)]).size > 5_000_000) {
      pushToast({ message: t('compose.tooLarge'), tone: 'danger' })
      return
    }

    mutation.mutate(payload)
  }, [attachments, bcc, body, cc, mutation, pushToast, sending, subject, t, to, uploadingCount])

  // Escape backs out one level without discarding; close is the only destructive action.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      // The library modal owns Escape while it is open.
      if (event.key !== 'Escape' || sending || libraryOpen) return
      if (maximized) {
        onWindowStateChange('docked')
        return
      }
      if (!minimized) onWindowStateChange('minimized')
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [libraryOpen, maximized, minimized, onWindowStateChange, sending])

  // Lock the page only while the compose is modal-like.
  useEffect(() => {
    if (!maximized) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [maximized])

  useEffect(() => {
    if (minimized) barRef.current?.focus()
  }, [minimized])

  useEffect(() => {
    const previous = previousWindowState.current
    previousWindowState.current = windowState
    if (previous === 'minimized' && windowState !== 'minimized') {
      panelRef.current?.focus()
    }
  }, [windowState])

  useEffect(() => {
    if (previousPreviewMode.current === 'preview' && previewMode === 'edit') {
      textareaRef.current?.focus()
    }
    previousPreviewMode.current = previewMode
  }, [previewMode])

  // Simple focus loop while maximized; the docked window leaves the page interactive.
  useEffect(() => {
    // While the library modal is open, Tab belongs to the modal.
    if (!maximized || libraryOpen) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute('disabled') && element.offsetParent !== null)
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [libraryOpen, maximized])

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
  }

  const panel = (
    <>
      <div
        aria-hidden="true"
        className={cn(
          'fixed inset-0 z-40 bg-black/30 backdrop-blur-sm',
          maximized ? 'block' : 'hidden',
        )}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onWindowStateChange('docked')
        }}
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal={maximized || undefined}
        aria-hidden={minimized || undefined}
        aria-label={t('compose.title')}
        tabIndex={-1}
        className={cn(
          'fixed z-50 flex flex-col overflow-hidden border-border bg-card text-foreground shadow-xl dark:shadow-none',
          'animate-[fadeIn_120ms_ease-out] motion-reduce:animate-none',
          maximized
            ? 'inset-0 h-[100dvh] w-full rounded-none border-0 md:inset-auto md:left-1/2 md:top-1/2 md:h-[min(860px,calc(100dvh-4rem))] md:w-[min(1120px,calc(100vw-4rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border'
            : 'bottom-0 left-0 right-0 h-[85dvh] w-full rounded-t-2xl border-t md:left-auto md:right-6 md:h-[min(620px,calc(100dvh-88px))] md:w-[560px] md:rounded-t-2xl md:border md:border-b-0',
          minimized && 'invisible pointer-events-none',
        )}
        onKeyDown={handlePanelKeyDown}
      >
        <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border pl-4 pr-2">
          <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">
            {t('compose.title')}
          </h2>
          <IconButton
            aria-label={t('compose.minimize')}
            title={t('compose.minimize')}
            disabled={sending}
            onClick={() => onWindowStateChange('minimized')}
          >
            <Minus size={16} />
          </IconButton>
          <IconButton
            aria-label={maximized ? t('compose.restore') : t('compose.maximize')}
            title={maximized ? t('compose.restore') : t('compose.maximize')}
            disabled={sending}
            onClick={() => onWindowStateChange(maximized ? 'docked' : 'maximized')}
          >
            {maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </IconButton>
          <IconButton
            aria-label={t('common.close')}
            title={t('common.close')}
            disabled={sending}
            onClick={close}
          >
            <X size={16} />
          </IconButton>
        </header>

        <div className="shrink-0">
          <ComposeField
            label={t('compose.to')}
            htmlFor="compose-to"
            error={toError}
            errorId={toErrorId}
            trailing={
              maximized ? null : (
                <button
                  type="button"
                  className="shrink-0 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() => setCcBccOpen(true)}
                >
                  {t('compose.showCcBcc')}
                </button>
              )
            }
          >
            <input
              id="compose-to"
              value={to}
              autoFocus
              placeholder={t('compose.addressesPlaceholder')}
              aria-invalid={Boolean(toError)}
              aria-describedby={toError ? toErrorId : undefined}
              className="w-full bg-transparent py-2.5 text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
              onChange={(event) => {
                setTo(event.target.value)
                if (toError) setToError(null)
              }}
            />
          </ComposeField>

          {showCcBcc ? (
            <ComposeField label={t('compose.cc')} htmlFor="compose-cc">
              <input
                id="compose-cc"
                value={cc}
                placeholder={t('compose.addressesPlaceholder')}
                className="w-full bg-transparent py-2.5 text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
                onChange={(event) => {
                  setCc(event.target.value)
                  if (toError) setToError(null)
                }}
              />
            </ComposeField>
          ) : null}

          {showCcBcc ? (
            <ComposeField label={t('compose.bcc')} htmlFor="compose-bcc">
              <input
                id="compose-bcc"
                value={bcc}
                placeholder={t('compose.addressesPlaceholder')}
                className="w-full bg-transparent py-2.5 text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
                onChange={(event) => {
                  setBcc(event.target.value)
                  if (toError) setToError(null)
                }}
              />
            </ComposeField>
          ) : null}

          <ComposeField label={t('compose.subject')} htmlFor="compose-subject">
            <input
              id="compose-subject"
              value={subject}
              placeholder={t('compose.subjectPlaceholder')}
              className="w-full bg-transparent py-2.5 text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
              onChange={(event) => setSubject(event.target.value)}
            />
          </ComposeField>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          {maximized ? (
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 lg:hidden">
              <Segmented
                size="sm"
                ariaLabel={t('compose.body')}
                value={previewMode}
                onChange={setPreviewMode}
                options={[
                  { value: 'edit', label: t('compose.edit') },
                  { value: 'preview', label: t('compose.preview') },
                ]}
              />
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1">
            <div
              className={cn(
                'flex min-h-0 min-w-0 flex-1 flex-col',
                maximized && previewMode === 'preview' && 'hidden lg:flex',
              )}
            >
              <textarea
                ref={textareaRef}
                value={body}
                aria-label={t('compose.body')}
                placeholder={t('compose.bodyPlaceholder')}
                className="min-h-0 w-full flex-1 resize-none overflow-y-auto overscroll-contain bg-card px-4 py-3 font-mono text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
                onChange={(event) => setBody(event.target.value)}
              />
            </div>

            {maximized ? (
              <div
                className={cn(
                  'min-h-0 min-w-0 flex-1 flex-col border-border bg-white lg:border-l',
                  previewMode === 'preview' ? 'flex' : 'hidden lg:flex',
                )}
              >
                <div className="hidden h-9 shrink-0 items-center border-b border-border px-4 text-[11px] font-medium text-[#6e6e73] lg:flex">
                  {t('compose.preview')}
                </div>
                <div
                  role="region"
                  aria-label={t('compose.previewRegion')}
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 [color-scheme:light]"
                >
                  {previewHtml ? (
                    <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
                  ) : (
                    <p className="text-[13px] text-[#86868b]">{t('compose.previewEmpty')}</p>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {attachments.length > 0 || uploadingCount > 0 ? (
          <div className="flex shrink-0 flex-wrap gap-2 border-t border-border px-3 py-2">
            {attachments.map(({ attachment }) => (
              <span
                key={attachment.id}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card py-1 pl-2.5 pr-1 text-[12px] text-muted-foreground"
              >
                <span className="truncate">{attachment.filename}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground/70">
                  {formatFileSize(attachment.size_bytes)}
                </span>
                <button
                  type="button"
                  aria-label={t('compose.removeAttachment', { filename: attachment.filename })}
                  className="shrink-0 rounded-full p-0.5 text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
                  onClick={() => void removeAttachment(attachment.id)}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
            {uploadingCount > 0 ? (
              <span className="inline-flex items-center rounded-full border border-dashed border-border px-2.5 py-1 text-[12px] text-muted-foreground/70">
                {t('compose.uploading')}
              </span>
            ) : null}
          </div>
        ) : null}

        <footer className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              void handleFiles(event.target.files)
              // Reset so picking the same file again fires onChange.
              event.target.value = ''
            }}
          />
          <Button
            variant="primary"
            className="shrink-0 px-5"
            loading={sending}
            loadingText={t('compose.sending')}
            onClick={submit}
          >
            {t('compose.send')}
          </Button>
          <IconButton
            aria-label={t('compose.attach')}
            title={t('compose.attach')}
            disabled={sending}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={16} />
          </IconButton>
          <IconButton
            aria-label={t('compose.chooseFromLibrary')}
            title={t('compose.chooseFromLibrary')}
            disabled={sending}
            onClick={() => setLibraryOpen(true)}
          >
            <History size={16} />
          </IconButton>
          <div className="min-w-0 flex-1" />
          <span className="hidden shrink-0 text-[10px] text-muted-foreground sm:inline">
            {uploadingCount > 0 ? t('compose.uploading') : t('compose.markdownHint')}
          </span>
        </footer>
      </div>

      {minimized ? (
        <div className="fixed bottom-0 left-0 right-0 z-50 flex h-12 items-center border-t border-border bg-card pr-1 shadow-xl dark:shadow-none md:left-auto md:right-6 md:w-[320px] md:rounded-t-xl md:border md:border-b-0">
          <button
            ref={barRef}
            type="button"
            onClick={() => onWindowStateChange('docked')}
            aria-label={t('compose.restore')}
            className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
          >
            <Mail size={15} className="shrink-0 text-muted-foreground" />
            <span className="truncate text-[12px] font-medium text-foreground">
              {minimizedLabel}
            </span>
          </button>
          <IconButton
            aria-label={t('common.close')}
            title={t('common.close')}
            disabled={sending}
            onClick={close}
          >
            <X size={15} />
          </IconButton>
        </div>
      ) : null}

      {libraryOpen ? (
        <Modal
          title={t('compose.libraryTitle')}
          onClose={() => setLibraryOpen(false)}
          size="lg"
        >
          {library.loading && library.items.length === 0 ? (
            <LoadingText />
          ) : library.error ? (
            <ErrorState message={toMessage(library.error)} onRetry={library.reload} />
          ) : library.items.length === 0 ? (
            <EmptyState icon={History} title={t('compose.libraryEmpty')} />
          ) : (
            <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
              {library.items.map((item) => {
                const added = attachments.some((entry) => entry.attachment.id === item.id)
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => addLibraryAttachment(item)}
                      className="flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2 text-left transition-colors hover:bg-muted disabled:cursor-default disabled:opacity-60"
                    >
                      <Paperclip size={15} className="shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] text-foreground">
                          {item.filename || t('common.unknown')}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {formatFileSize(item.size_bytes)} · {formatDateTime(item.created_at)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {added ? t('compose.libraryAdded') : t('compose.libraryAdd')}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {!library.error && library.items.length > 0 ? (
            <Pagination
              page={library.page}
              isLast={library.isLast}
              onPrevious={library.previousPage}
              onNext={library.nextPage}
              summary={t('compose.libraryPage', { page: library.page + 1 })}
            />
          ) : null}
        </Modal>
      ) : null}
    </>
  )

  return createPortal(panel, document.body)
}
