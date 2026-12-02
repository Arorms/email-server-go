import { Archive, Inbox, PencilLine, Send, Trash2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type MailboxId = 'inbox' | 'sent' | 'drafts' | 'archive' | 'trash'

export interface MailboxDef {
  id: MailboxId
  path: string
  labelKey: string
  icon: LucideIcon
}

/**
 * Single source for mailbox paths, labels and icons. The router and the sidebar both read this, so
 * a folder cannot exist in the navigation without a route (or drift between the two).
 */
export const MAILBOXES: readonly MailboxDef[] = [
  { id: 'inbox', path: '/inbox', labelKey: 'mail.inbox', icon: Inbox },
  { id: 'sent', path: '/sent', labelKey: 'mail.sent', icon: Send },
  { id: 'drafts', path: '/drafts', labelKey: 'mail.drafts', icon: PencilLine },
  { id: 'archive', path: '/archive', labelKey: 'mail.archive', icon: Archive },
  { id: 'trash', path: '/trash', labelKey: 'mail.trash', icon: Trash2 },
]
