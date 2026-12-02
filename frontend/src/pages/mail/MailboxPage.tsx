import { useT } from '@arorms/core'
import { EmptyState, PageHeader } from '@arorms/ui'
import type { MailboxDef } from '../../app/mailboxes'

/*
 * TODO(mail-api): replace this placeholder with real data hooks once the backend exposes read
 * endpoints. Planned contract (do not call until implemented):
 *   GET    /api/mail?mailbox=inbox|sent|drafts|archive|trash&page=1&size=20
 *   GET    /api/mail/{id}
 *   PATCH  /api/mail/{id}/read      { seen }
 *   PATCH  /api/mail/{id}/delete    { isDeleted }
 *   PATCH  /api/mail/{id}/archive   { archived }
 *   DELETE /api/mail/{id}/permanent
 *   POST   /api/message             (send; already implemented)
 * The Go backend has no mail read endpoints yet (only auth, POST /api/message and the Resend
 * webhook), so this page must not issue network requests.
 */
export function MailboxPage({ mailbox }: { mailbox: MailboxDef }) {
  const t = useT()
  const label = t(mailbox.labelKey)

  return (
    <div className="space-y-5">
      <PageHeader title={label} description={t('mail.placeholderDescription')} />
      <EmptyState
        icon={mailbox.icon}
        title={t('mail.placeholderTitle', { mailbox: label })}
        description={t('mail.placeholderHint')}
      />
    </div>
  )
}
