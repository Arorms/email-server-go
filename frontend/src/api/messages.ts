import { apiClient, type PageResponse } from '@arorms/core'
import type { Attachment } from './attachments'

/** Mailbox segment used by `GET /api/messages/{type}` (note: singular `draft`). */
export type MailboxApiType = 'inbox' | 'draft' | 'sent' | 'trash' | 'archive'

/** Projection returned by the list endpoint. */
export interface MessageSummary {
  id: number
  received_at: string
  seen: boolean
  label: string
  from_name: string
  from_addr: string
  to: string
  subject: string
}

interface MessagePage {
  content: MessageSummary[] | null
  total: number
  size: number
  page: number
  totalPages: number
  hasNext: boolean
}

/** Full row returned by `GET /api/messages/detail/{id}`. */
export interface MessageDetail {
  id: number
  user_uuid: string
  received_at: string
  seen: boolean
  mailbox_type: string
  label: string
  resend_id: string
  from_name: string
  from_addr: string
  to: string[] | null
  subject: string
  bcc: string[] | null
  cc: string[] | null
  /** Plain string since the backend migration; receiving joins resend's []string into it. */
  reply_to: string
  html_content: string
  text_content: string
  attachments: Attachment[] | null
}

export interface SendMessageInput {
  to: string[]
  cc: string[]
  bcc: string[]
  subject: string
  text: string
  html?: string
  /** Uploaded via POST /api/attachments first; the backend caps count and total size. */
  attachment_ids?: number[]
}

/**
 * One page of a mailbox. `page` is 0-based for `usePagedQuery`; the backend is 1-based.
 */
export async function fetchMessagePage(
  type: MailboxApiType,
  page: number,
  size: number,
): Promise<PageResponse<MessageSummary>> {
  const { data } = await apiClient.get<MessagePage>(`/messages/${type}`, {
    params: { page: page + 1, size },
  })
  const content = data.content ?? []
  return {
    content,
    last: !data.hasNext,
    size: data.size ?? size,
  }
}

export async function fetchMessageDetail(id: number): Promise<MessageDetail> {
  const { data } = await apiClient.get<MessageDetail>(`/messages/detail/${id}`)
  return data
}

export const messageDetailKey = (id: number) => ['message', id] as const

/**
 * Sends the message. 201 carries the persisted SENT row (ready to be appended to the sent
 * list); 200 `{}` means delivered but the row failed to persist, so there is nothing to show.
 */
export async function sendMessage(input: SendMessageInput): Promise<MessageDetail | null> {
  const { data, status } = await apiClient.post('/messages', input)
  return status === 201 ? (data as MessageDetail) : null
}

/**
 * Moves a batch of messages to another mailbox (single = one-element ids). The intent mapping —
 * delete → trash, archive, restore → inbox — happens here in the caller. Returns how many rows
 * actually moved; ids owned by someone else or already gone simply do not match.
 */
export async function moveMessages(
  ids: number[],
  mailboxType: MailboxApiType,
): Promise<number> {
  const { data } = await apiClient.patch<{ moved: number }>('/messages/mailbox', {
    ids,
    mailbox_type: mailboxType,
  })
  return data.moved
}

/**
 * Permanently deletes messages, but only rows sitting in TRASH match. Returns how many rows
 * actually went away, so the caller can reconcile its selection.
 */
export async function deleteMessages(ids: number[]): Promise<number> {
  const { data } = await apiClient.post<{ deleted: number }>('/messages/delete', { ids })
  return data.deleted
}

/**
 * Collects every message id in a mailbox by paging through the list. Used by "empty trash",
 * which is expressed client-side because the delete endpoint is id-based. `max` caps the walk;
 * the backend caps one delete batch at 1000, so the caller chunks the result.
 */
export async function collectMessageIds(
  type: MailboxApiType,
  max = 10_000,
): Promise<number[]> {
  const ids: number[] = []
  const size = 100 // the backend clamps page size to 100 anyway
  for (let page = 0; ids.length < max; page++) {
    const result = await fetchMessagePage(type, page, size)
    ids.push(...(result.content ?? []).map((message) => message.id))
    if (result.last) break
  }
  return ids.slice(0, max)
}

/** Marks one message as read. The backend scopes this to the signed-in user and returns 204. */
export async function markMessageSeen(id: number): Promise<void> {
  await apiClient.patch(`/messages/mark-seen/${id}`)
}
