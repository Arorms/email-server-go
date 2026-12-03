import { apiClient, type PageResponse } from '@arorms/core'

/** Mailbox segment used by `GET /api/messages/{type}` (note: singular `draft`). */
export type MailboxApiType = 'inbox' | 'draft' | 'sent' | 'trash' | 'archive'

/** Projection returned by the list endpoint. */
export interface MessageSummary {
  id: number
  received_at: string
  seen: boolean
  label: string
  from: string
  /** Not exposed by the list endpoint yet; reserved for Sent/Drafts display. */
  to?: string | null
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
  from: string
  to: string[] | null
  subject: string
  bcc: string[] | null
  cc: string[] | null
  reply_to: string[] | null
  html_content: string
  text_content: string
}

export interface SendMessageInput {
  to: string[]
  cc: string[]
  bcc: string[]
  subject: string
  text: string
  html?: string
}

/**
 * One page of a mailbox. `page` is 0-based for `usePagedQuery`; the backend is 1-based.
 *
 * The backend currently counts `total` before applying the user/mailbox filter, so its `total`,
 * `totalPages` and `hasNext` are unreliable. Derive the end of the list from the page size until
 * that is fixed.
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
    last: content.length < size,
    size: data.size ?? size,
  }
}

export async function fetchMessageDetail(id: number): Promise<MessageDetail> {
  const { data } = await apiClient.get<MessageDetail>(`/messages/detail/${id}`)
  return data
}

export const messageDetailKey = (id: number) => ['message', id] as const

export async function sendMessage(input: SendMessageInput): Promise<void> {
  await apiClient.post('/messages', input)
}

/** Marks one message as read. The backend scopes this to the signed-in user and returns 204. */
export async function markMessageSeen(id: number): Promise<void> {
  await apiClient.patch(`/messages/mark-seen/${id}`)
}
