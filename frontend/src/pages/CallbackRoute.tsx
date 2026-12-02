import { useEffect } from 'react'
import { useT } from '@arorms/core'
import { CallbackPage } from '@arorms/ui'
import { clearAuthRejected } from '../auth/session'

/**
 * Exchanges the authorization code once and reloads `/`, which lets `AuthProvider` restore the
 * session and the `['me']` query start from a clean cache.
 */
export function CallbackRoute() {
  const t = useT()
  useEffect(() => {
    clearAuthRejected()
  }, [])

  return <CallbackPage redirectTo="/" failedLabel={t('login.failed')} />
}
