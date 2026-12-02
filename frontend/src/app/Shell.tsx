import { useAuth, userName, useT } from '@arorms/core'
import { AppShell, SidebarUser, type NavGroup } from '@arorms/ui'
import { useMe } from '../hooks/useMe'
import { MAILBOXES } from './mailboxes'

function buildNav(t: (key: string) => string): NavGroup[] {
  return [
    {
      title: t('mail.group'),
      items: MAILBOXES.map((mailbox) => ({
        to: mailbox.path,
        label: t(mailbox.labelKey),
        icon: mailbox.icon,
      })),
    },
  ]
}

/** Authenticated mail frame. Business content is delegated to the routed pages. */
export function Shell() {
  const t = useT()
  const { user, logout } = useAuth()
  const { data: me } = useMe()

  const displayName =
    me?.name || me?.username || (user ? userName(user) : null) || t('common.unknown')

  return (
    <AppShell
      nav={buildNav(t)}
      brand={{ title: t('app.title'), subtitle: t('app.subtitle') }}
      userSlot={<SidebarUser name={displayName} detail={me?.email} />}
      onLogout={() => void logout()}
      showSettings
      // The mail workspace is full-bleed: side panes own their scrolling, not the page.
      contentClassName="max-w-none p-0 lg:p-0"
    />
  )
}
