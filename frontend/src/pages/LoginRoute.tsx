import { Navigate } from 'react-router-dom'
import { useAuth, useT } from '@arorms/core'
import { FullPageSpinner, LoginPage } from '@arorms/ui'

export function LoginRoute() {
  const t = useT()
  const { user, ready } = useAuth()

  if (!ready) return <FullPageSpinner />
  if (user) return <Navigate to="/" replace />

  return (
    <LoginPage
      title={t('app.title')}
      description={t('login.description')}
      signInLabel={t('login.signIn')}
      footer={t('login.hint')}
    />
  )
}
