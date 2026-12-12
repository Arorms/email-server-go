import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { formatListDate, toMessage, useLanguage, usePagedQuery, useT } from '@arorms/core'
import {
  Button,
  cn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingText,
  Pagination,
  useToast,
} from '@arorms/ui'
import {
  Archive,
  ArchiveRestore,
  ListChecks,
  RefreshCw,
  Square,
  SquareCheckBig,
  Trash2,
  X,
} from 'lucide-react'
import {
  collectMessageIds,
  deleteMessages,
  fetchMessagePage,
  messageDetailKey,
  moveMessages,
  type MailboxApiType,
  type MessageDetail,
  type MessageSummary,
} from '../../api/messages'
import { useCompose } from '../../app/compose'
import type { MailboxDef } from '../../app/mailboxes'
import { MessageReader } from './MessageReader'

const MESSAGE_PARAM = 'message'

// The backend's maxIDBatchSize: one delete request carries at most this many ids.
const DELETE_BATCH = 1000
// Cap for the client-side "collect every trash id" walk; one pass is enough for real mailboxes.
const COLLECT_CAP = 10_000

function parseMessageId(raw: string | null): number | null {
  if (!raw) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** The SENT row returned by send, flattened into the list projection so it can be appended. */
function toSummary(detail: MessageDetail): MessageSummary {
  return {
    id: detail.id,
    received_at: detail.received_at,
    seen: true,
    label: detail.label,
    from_name: detail.from_name,
    from_addr: detail.from_addr,
    to: (detail.to ?? []).join(', '),
    subject: detail.subject,
  }
}

export function MailboxPage({ mailbox }: { mailbox: MailboxDef }) {
  const t = useT()
  const { locale } = useLanguage()
  const { pushToast } = useToast()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const { openCompose, sentVersion, lastSent } = useCompose()
  // Server truth lands in `seen`; this keeps the open row's dot from lingering until a reload.
  const [seenIds, setSeenIds] = useState<ReadonlySet<number>>(() => new Set())
  // Checkboxes appear only after the user opts into selection mode; checked ids are current-page
  // rows and are cleared whenever the page changes.
  const [selectMode, setSelectMode] = useState(false)
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<number>>(() => new Set())
  // SENT rows appended client-side after a send, shown above the fetched page until the next
  // refetch (usePagedQuery has no insertion API, and its snapshot state is internal).
  const [appended, setAppended] = useState<MessageSummary[]>([])
  // Ids awaiting the "delete permanently" confirmation (single row or batch).
  const [pendingDeleteIds, setPendingDeleteIds] = useState<number[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [emptyConfirmOpen, setEmptyConfirmOpen] = useState(false)
  const [emptying, setEmptying] = useState(false)

  const label = t(mailbox.labelKey)
  const selectedId = parseMessageId(searchParams.get(MESSAGE_PARAM))

  // Which mailbox actions exist here. The reader gets the matching single-row handlers.
  const canArchive = mailbox.id === 'inbox' || mailbox.id === 'drafts' || mailbox.id === 'sent'
  const canTrash = mailbox.id !== 'trash'
  const canRestore = mailbox.id === 'archive' || mailbox.id === 'trash'
  const canDeleteForever = mailbox.id === 'trash'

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
  const { reload: reloadPage } = paged

  // Refetching brings back server truth, which by then includes any client-appended rows, so
  // every manual reload drops the overlay instead of duplicating it.
  const reload = useCallback(() => {
    setAppended([])
    reloadPage()
  }, [reloadPage])

  // The compose window lives above the pages. A send either appends the returned row — when
  // the user is already looking at "sent" — or falls back to refetching the current folder.
  // The ref guard keeps mount/StrictMode from triggering an extra fetch.
  const handledSent = useRef(sentVersion)
  useEffect(() => {
    if (handledSent.current === sentVersion) return
    handledSent.current = sentVersion

    if (mailbox.id === 'sent' && lastSent && paged.page === 0) {
      const summary = toSummary(lastSent)
      setAppended((rows) =>
        rows.some((row) => row.id === summary.id) ? rows : [summary, ...rows],
      )
      // Seed the detail cache so clicking the appended row renders instantly.
      queryClient.setQueryData(messageDetailKey(lastSent.id), lastSent)
      return
    }
    reload()
  }, [lastSent, mailbox.id, paged.page, queryClient, reload, sentVersion])

  // Appended rows belong to the top of page 0; leaving that page drops them, since the fetch
  // returns whatever the server holds by then. Checked ids are current-page only, so they go too.
  useEffect(() => {
    setAppended([])
    setCheckedIds(new Set())
  }, [paged.page])

  const messages = useMemo(() => {
    if (appended.length === 0) return paged.items
    const appendedIds = new Set(appended.map((row) => row.id))
    return [...appended, ...paged.items.filter((row) => !appendedIds.has(row.id))]
  }, [appended, paged.items])

  const toggleChecked = useCallback((id: number) => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (prev.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Shared tail of every remove-style action (move or permanent delete): drop the rows from
  // local state and refetch. The reader closes only when the open message itself went away.
  const afterRemoved = useCallback(
    (ids: number[]) => {
      const idSet = new Set(ids)
      // The selection belonged to one batch action; the action is over, so leave selection mode.
      setCheckedIds(new Set())
      setSelectMode(false)
      setAppended((prev) =>
        prev.some((row) => idSet.has(row.id)) ? prev.filter((row) => !idSet.has(row.id)) : prev,
      )
      if (selectedId !== null && idSet.has(selectedId)) clearSelection()
      reload()
    },
    [clearSelection, reload, selectedId],
  )

  const handleMove = useCallback(
    async (ids: number[], target: MailboxApiType) => {
      try {
        await moveMessages(ids, target)
      } catch {
        pushToast({ message: t('mail.moveFailed'), tone: 'danger' })
        return
      }
      afterRemoved(ids)
    },
    [afterRemoved, pushToast, t],
  )

  const handleDeleteForever = useCallback(async () => {
    if (!pendingDeleteIds) return
    setDeleting(true)
    try {
      await deleteMessages(pendingDeleteIds)
      setPendingDeleteIds(null)
      afterRemoved(pendingDeleteIds)
    } catch {
      pushToast({ message: t('mail.deleteFailed'), tone: 'danger' })
    } finally {
      setDeleting(false)
    }
  }, [afterRemoved, pendingDeleteIds, pushToast, t])

  // "Empty trash" has no dedicated endpoint: collect every trash id, then delete it in batches
  // of the backend's maxIDBatchSize. Only rows actually in trash match, so partial batches are
  // harmless and the total in the toast is what really went away.
  const handleEmptyTrash = useCallback(async () => {
    setEmptying(true)
    try {
      const ids = await collectMessageIds('trash', COLLECT_CAP)
      if (ids.length === 0) {
        setEmptyConfirmOpen(false)
        reload()
        return
      }
      const truncated = ids.length >= COLLECT_CAP
      let deleted = 0
      for (let i = 0; i < ids.length; i += DELETE_BATCH) {
        deleted += await deleteMessages(ids.slice(i, i + DELETE_BATCH))
      }
      setEmptyConfirmOpen(false)
      pushToast({
        message: truncated
          ? t('mail.emptyTrashTruncated', { count: deleted })
          : t('mail.deletedCount', { count: deleted }),
        tone: 'success',
      })
      afterRemoved(ids)
    } catch {
      pushToast({ message: t('mail.deleteFailed'), tone: 'danger' })
    } finally {
      setEmptying(false)
    }
  }, [afterRemoved, pushToast, reload, t])

  const tracksUnread =
    mailbox.id === 'inbox' || mailbox.id === 'archive' || mailbox.id === 'trash'
  const selecting = selectMode
  const exitSelect = () => {
    setCheckedIds(new Set())
    setSelectMode(false)
  }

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
              {selecting
                ? checkedIds.size > 0
                  ? t('mail.selectedCount', { count: checkedIds.size })
                  : t('mail.selectModeHint')
                : t(`mail.descriptions.${mailbox.id}`)}
            </p>
          </div>

          {selecting ? (
            <div className="flex shrink-0 items-center gap-0.5">
              {canArchive ? (
                <IconButton
                  aria-label={t('mail.archiveAction')}
                  title={t('mail.archiveAction')}
                  disabled={checkedIds.size === 0}
                  className="disabled:opacity-40"
                  onClick={() => void handleMove([...checkedIds], 'archive')}
                >
                  <Archive size={16} />
                </IconButton>
              ) : null}
              {canRestore ? (
                <IconButton
                  aria-label={t('mail.restore')}
                  title={t('mail.restore')}
                  disabled={checkedIds.size === 0}
                  className="disabled:opacity-40"
                  onClick={() => void handleMove([...checkedIds], 'inbox')}
                >
                  <ArchiveRestore size={16} />
                </IconButton>
              ) : null}
              {canTrash ? (
                <IconButton
                  aria-label={t('mail.moveToTrash')}
                  title={t('mail.moveToTrash')}
                  disabled={checkedIds.size === 0}
                  className="disabled:opacity-40"
                  onClick={() => void handleMove([...checkedIds], 'trash')}
                >
                  <Trash2 size={16} />
                </IconButton>
              ) : null}
              {canDeleteForever ? (
                <IconButton
                  tone="danger"
                  aria-label={t('mail.deleteForever')}
                  title={t('mail.deleteForever')}
                  disabled={checkedIds.size === 0}
                  className="disabled:opacity-40"
                  onClick={() => setPendingDeleteIds([...checkedIds])}
                >
                  <Trash2 size={16} />
                </IconButton>
              ) : null}
              <IconButton
                aria-label={t('mail.clearSelection')}
                title={t('mail.clearSelection')}
                onClick={exitSelect}
              >
                <X size={16} />
              </IconButton>
            </div>
          ) : (
            <>
              {/* Only the inbox can gain mail while the user stays on this page. Sent/drafts/trash/
                  archive are updated by the actions that mutate them, so a manual refresh is noise. */}
              {mailbox.id === 'inbox' ? (
                <IconButton
                  aria-label={t('mail.refresh')}
                  onClick={reload}
                  disabled={paged.loading}
                >
                  <RefreshCw size={16} className={cn(paged.loading && 'animate-spin')} />
                </IconButton>
              ) : null}
              {mailbox.id === 'trash' && messages.length > 0 ? (
                <Button
                  variant="secondary"
                  className="shrink-0 px-2.5 py-1.5 text-[12px]"
                  disabled={emptying}
                  onClick={() => setEmptyConfirmOpen(true)}
                >
                  {t('mail.emptyTrash')}
                </Button>
              ) : null}
              <IconButton
                aria-label={t('mail.select')}
                title={t('mail.select')}
                disabled={messages.length === 0}
                className="disabled:opacity-40"
                onClick={() => setSelectMode(true)}
              >
                <ListChecks size={16} />
              </IconButton>
              <Button
                variant="primary"
                className="shrink-0 px-3 py-1.5 text-[12px]"
                onClick={openCompose}
              >
                {t('compose.open')}
              </Button>
            </>
          )}
        </header>

        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-contain',
            paged.loading && 'opacity-70 transition-opacity',
          )}
        >
          {paged.loading && messages.length === 0 ? (
            <LoadingText />
          ) : paged.error ? (
            <div className="p-4">
              <ErrorState message={toMessage(paged.error)} onRetry={reload} />
            </div>
          ) : messages.length === 0 ? (
            <EmptyState
              icon={mailbox.icon}
              title={t('mail.emptyTitle')}
              description={t('mail.emptyDescription')}
              className="m-4 border-0 bg-transparent"
            />
          ) : (
            <ul className="divide-y divide-border">
              {messages.map((message) => {
                const selected = selectedId === message.id
                const unread = tracksUnread && !message.seen && !seenIds.has(message.id)
                const checked = checkedIds.has(message.id)
                // Subject is the primary line everywhere; the secondary line is the sender for
                // received mail and the recipient for sent/drafts.
                const address =
                  mailbox.id === 'sent' || mailbox.id === 'drafts'
                    ? message.to || message.label
                    : message.from_name
                      ? `${message.from_name} <${message.from_addr}>`
                      : message.from_addr || message.label

                return (
                  <li
                    key={message.id}
                    className={cn(
                      'flex items-start border-l-2 border-transparent transition-colors',
                      'hover:bg-muted/60',
                      selected && 'border-primary bg-primary/[0.055] hover:bg-primary/[0.07]',
                    )}
                  >
                    {selecting ? (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={t('mail.selectRow')}
                        onClick={(event) => {
                          event.stopPropagation()
                          toggleChecked(message.id)
                        }}
                        className="mt-3.5 ml-2 shrink-0 text-muted-foreground/50 transition-colors hover:text-foreground md:ml-3"
                      >
                        {checked ? (
                          <SquareCheckBig size={15} className="text-primary" />
                        ) : (
                          <Square size={15} />
                        )}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        selecting ? toggleChecked(message.id) : selectMessage(message.id)
                      }
                      aria-current={!selecting && selected ? 'true' : undefined}
                      className="flex min-w-0 flex-1 items-start gap-3 px-2.5 py-3 text-left focus-visible:bg-muted focus-visible:outline-none md:px-3.5"
                    >
                      {/* The unread dot is appended, not a reserved column: read rows start at the
                          row padding, only unread ones make room for the dot. */}
                      {unread ? (
                        <span
                          className="mt-1.5 flex w-2 shrink-0 justify-center"
                          aria-hidden="true"
                        >
                          <span className="h-2 w-2 rounded-full bg-primary" />
                        </span>
                      ) : null}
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
        onArchive={canArchive ? (id) => void handleMove([id], 'archive') : undefined}
        onTrash={canTrash ? (id) => void handleMove([id], 'trash') : undefined}
        onRestore={canRestore ? (id) => void handleMove([id], 'inbox') : undefined}
        onDeleteForever={
          canDeleteForever ? (id) => setPendingDeleteIds([id]) : undefined
        }
      />

      {pendingDeleteIds ? (
        <ConfirmDialog
          title={t('mail.deleteForever')}
          description={t('mail.deleteForeverDescription')}
          confirmLabel={t('mail.deleteForever')}
          tone="danger"
          isPending={deleting}
          onConfirm={() => void handleDeleteForever()}
          onClose={() => setPendingDeleteIds(null)}
        />
      ) : null}

      {emptyConfirmOpen ? (
        <ConfirmDialog
          title={t('mail.emptyTrash')}
          description={t('mail.emptyTrashDescription', { count: paged.total })}
          confirmLabel={t('mail.emptyTrash')}
          tone="danger"
          isPending={emptying}
          onConfirm={() => void handleEmptyTrash()}
          onClose={() => setEmptyConfirmOpen(false)}
        />
      ) : null}
    </div>
  )
}
