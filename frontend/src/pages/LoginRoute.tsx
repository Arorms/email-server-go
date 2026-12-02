import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth, useT } from '@arorms/core'
import { FullPageSpinner, LoginPage } from '@arorms/ui'
import { authWasRejected } from '../auth/session'

export function LoginRoute() {
  const t = useT()
  const { user, ready } = useAuth()
  // Read once per mount: the marker is set by the unauthorized handler before core redirects here.
  const [rejected] = useState(authWasRejected)

  if (!ready) return <FullPageSpinner />
  // A rejected session must not bounce back to `/`: the stored user can still be refreshable, which
  // would make `/` fetch `/me`, 401, and reload `/login` indefinitely.
  if (user && !rejected) return <Navigate to="/" replace />

  return (
    <LoginPage
      title={t('app.title')}
      description={t('login.description')}
      signInLabel={t('login.signIn')}
      footer={rejected ? t('login.sessionRejected') : t('login.hint')}
    />
  )
}
