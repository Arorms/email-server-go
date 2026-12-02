import { Archive, Inbox, PencilLine, Send, Trash2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { MailboxApiType } from '../api/messages'

export type MailboxId = 'inbox' | 'sent' | 'drafts' | 'archive' | 'trash'

export interface MailboxDef {
  id: MailboxId
  /** Frontend route/path segment. */
  path: string
  /** Backend segment for `GET /api/messages/{type}`. */
  apiType: MailboxApiType
  labelKey: string
  icon: LucideIcon
}

/**
 * Single source for mailbox paths, labels, backend types and icons. The router, sidebar and list
 * page all read this, so a folder cannot exist in the navigation without a route (or drift).
 */
export const MAILBOXES: readonly MailboxDef[] = [
  { id: 'inbox', path: '/inbox', apiType: 'inbox', labelKey: 'mail.inbox', icon: Inbox },
  { id: 'sent', path: '/sent', apiType: 'sent', labelKey: 'mail.sent', icon: Send },
  { id: 'drafts', path: '/drafts', apiType: 'draft', labelKey: 'mail.drafts', icon: PencilLine },
  { id: 'archive', path: '/archive', apiType: 'archive', labelKey: 'mail.archive', icon: Archive },
  { id: 'trash', path: '/trash', apiType: 'trash', labelKey: 'mail.trash', icon: Trash2 },
]
