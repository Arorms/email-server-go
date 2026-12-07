import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatListDate, toMessage, useLanguage, usePagedQuery, useT } from '@arorms/core'
import {
  Button,
  cn,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingText,
  Pagination,
} from '@arorms/ui'
import { RefreshCw } from 'lucide-react'
import { fetchMessagePage } from '../../api/messages'
import { useCompose } from '../../app/compose'
import type { MailboxDef } from '../../app/mailboxes'
import { MessageReader } from './MessageReader'

const MESSAGE_PARAM = 'message'

function parseMessageId(raw: string | null): number | null {
  if (!raw) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/*
 * TODO(mail-api): archive/trash/delete mutations are still unimplemented server-side. The reader
 * is inline; rows only select (and mark received mail as seen).
 */
export function MailboxPage({ mailbox }: { mailbox: MailboxDef }) {
  const t = useT()
  const { locale } = useLanguage()
  const [searchParams, setSearchParams] = useSearchParams()
  const { openCompose, sentVersion } = useCompose()
  // Server truth lands in `seen`; this keeps the open row's dot from lingering until a reload.
  const [seenIds, setSeenIds] = useState<ReadonlySet<number>>(() => new Set())

  const label = t(mailbox.labelKey)
  const selectedId = parseMessageId(searchParams.get(MESSAGE_PARAM))

  // Selection lives in the query string, not the pathname: AppShell remounts content on path
  // changes, which would reset the list's page and scroll position on every row click.
  const selectMessage = useCallback(
    (id: number) => {
      if (id === selectedId) return
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.set(MESSAGE_PARAM, String(id))
        return next
      })
    },
    [selectedId, setSearchParams],
  )

  const clearSelection = useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete(MESSAGE_PARAM)
        return next
      },
      { replace: true },
    )
  }, [setSearchParams])

  const handleSeen = useCallback((id: number) => {
    setSeenIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }, [])

  const paged = usePagedQuery({
    fetchPage: ({ page, size }) => fetchMessagePage(mailbox.apiType, page, size),
    // Changing folders must reset to page 0 instead of stranding the user on a stale page.
    params: { type: mailbox.apiType },
    pageSize: 20,
  })

  // The compose window lives above the pages; refresh this list when it sends a message. The ref
  // guard keeps mount/StrictMode from triggering an extra fetch.
  const handledSent = useRef(sentVersion)
  useEffect(() => {
    if (handledSent.current === sentVersion) return
    handledSent.current = sentVersion
    paged.reload()
  }, [paged.reload, sentVersion])

  const tracksUnread =
    mailbox.id === 'inbox' || mailbox.id === 'archive' || mailbox.id === 'trash'

  return (
    <div className="flex h-[calc(100dvh_-_56px)] min-h-0 overflow-hidden">
      <section
        aria-label={label}
        className={cn(
          'flex min-h-0 w-full flex-col border-r border-border bg-card',
          // Fluid between the two panes: shrinks on narrow desktop widths, caps on wide screens.
          'md:w-[24%] md:min-w-[280px] md:max-w-[420px] md:shrink-0',
          selectedId !== null && 'hidden md:flex',
        )}
      >
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 md:px-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[14px] font-semibold leading-tight text-foreground">
              {label}
            </h1>
            <p className="truncate text-[11px] leading-tight text-muted-foreground">
              {t(`mail.descriptions.${mailbox.id}`)}
            </p>
          </div>
          {/* Only the inbox can gain mail while the user stays on this page. Sent/drafts/trash/
              archive are updated by the actions that mutate them, so a manual refresh is noise. */}
          {mailbox.id === 'inbox' ? (
            <IconButton
              aria-label={t('mail.refresh')}
              onClick={paged.reload}
              disabled={paged.loading}
            >
              <RefreshCw size={16} className={cn(paged.loading && 'animate-spin')} />
            </IconButton>
          ) : null}
          <Button
            variant="primary"
            className="shrink-0 px-3 py-1.5 text-[12px]"
            onClick={openCompose}
          >
            {t('compose.open')}
          </Button>
        </header>

        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-contain',
            paged.loading && 'opacity-70 transition-opacity',
          )}
        >
          {paged.loading && paged.items.length === 0 ? (
            <LoadingText />
          ) : paged.error ? (
            <div className="p-4">
              <ErrorState message={toMessage(paged.error)} onRetry={paged.reload} />
            </div>
          ) : paged.items.length === 0 ? (
            <EmptyState
              icon={mailbox.icon}
              title={t('mail.emptyTitle')}
              description={t('mail.emptyDescription')}
              className="m-4 border-0 bg-transparent"
            />
          ) : (
            <ul className="divide-y divide-border">
              {paged.items.map((message) => {
                const selected = selectedId === message.id
                const unread = tracksUnread && !message.seen && !seenIds.has(message.id)
                // Subject is the primary line everywhere; the secondary line is the sender for
                // received mail and the recipient for sent/drafts.
                const address =
                  mailbox.id === 'sent' || mailbox.id === 'drafts'
                    ? message.to || message.label
                    : message.from_name
                      ? `${message.from_name} <${message.from_addr}>`
                      : message.from_addr || message.label

                return (
                  <li key={message.id}>
                    <button
                      type="button"
                      onClick={() => selectMessage(message.id)}
                      aria-current={selected ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-start gap-3 border-l-2 border-transparent px-3 py-3 text-left transition-colors md:px-4',
                        'hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none',
                        selected && 'border-primary bg-primary/[0.055] hover:bg-primary/[0.07]',
                      )}
                    >
                      <span className="mt-1.5 flex w-2 shrink-0 justify-center" aria-hidden="true">
                        {unread ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span
                            className={cn(
                              'truncate text-[13px] text-foreground',
                              unread ? 'font-semibold' : 'font-medium',
                            )}
                          >
                            {message.subject || t('mail.noSubject')}
                            {unread ? <span className="sr-only"> {t('mail.unread')}</span> : null}
                          </span>
                          <time
                            dateTime={message.received_at}
                            className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                          >
                            {formatListDate(message.received_at, locale)}
                          </time>
                        </span>
                        {address ? (
                          <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                            {address}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {paged.page > 0 || !paged.isLast ? (
          <div className="shrink-0 border-t border-border px-3 py-2">
            <Pagination
              page={paged.page}
              isLast={paged.isLast}
              onPrevious={paged.previousPage}
              onNext={paged.nextPage}
              summary={t('mail.page', { page: paged.page + 1 })}
            />
          </div>
        ) : null}
      </section>

      <MessageReader
        id={selectedId}
        mailboxId={mailbox.id}
        mailboxLabel={label}
        onBack={clearSelection}
        onSeen={handleSeen}
      />
    </div>
  )
}
