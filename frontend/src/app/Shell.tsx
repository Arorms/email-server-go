import { lazy, Suspense, useEffect } from 'react'
import { useAuth, userName, useT } from '@arorms/core'
import { AppShell, SidebarUser, type NavGroup } from '@arorms/ui'
import { useMe } from '../hooks/useMe'
import { ComposeProvider, useCompose } from './compose'
import { MAILBOXES } from './mailboxes'

// The Markdown pipeline is sizeable; keep it out of the initial shell chunk, then prefetch it so
// the first "写邮件" click does not wait for a network round-trip.
const loadComposeWindow = () => import('../pages/mail/ComposeWindow')
const ComposeWindow = lazy(() =>
  loadComposeWindow().then((module) => ({ default: module.ComposeWindow })),
)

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

/**
 * Module scope on purpose: an inline component type would remount the compose window (and lose
 * the draft) whenever Shell re-renders, e.g. when `useMe` resolves.
 */
function ComposeHost() {
  const { open, windowState, setWindowState, closeCompose, notifySent } = useCompose()

  useEffect(() => {
    void loadComposeWindow()
  }, [])

  if (!open) return null
  return (
    <Suspense fallback={null}>
      <ComposeWindow
        windowState={windowState}
        onWindowStateChange={setWindowState}
        onClose={closeCompose}
        onSent={notifySent}
      />
    </Suspense>
  )
}

/** Authenticated mail frame. Business content is delegated to the routed pages. */
export function Shell() {
  const t = useT()
  const { user, logout } = useAuth()
  const { data: me } = useMe()

  const displayName =
    me?.name || me?.username || (user ? userName(user) : null) || t('common.unknown')

  return (
    <ComposeProvider>
      <AppShell
        nav={buildNav(t)}
        brand={{ title: t('app.title'), subtitle: t('app.subtitle') }}
        userSlot={<SidebarUser name={displayName} detail={me?.email} />}
        onLogout={() => void logout()}
        showSettings
        // The mail workspace is full-bleed: side panes own their scrolling, not the page.
        contentClassName="max-w-none p-0 lg:p-0"
      />
      <ComposeHost />
    </ComposeProvider>
  )
}
