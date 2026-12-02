import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { toMessage, useT } from '@arorms/core'
import { FullPageSpinner } from '@arorms/ui'
import { useMeGate } from '../../hooks/useMe'
import { FullPageError } from '../../components/FullPageError'

/**
 * Gate for the mail shell: signed-in users without a mailbox row are sent to the activation page.
 * Reads the same `['me']` cache entry as `ActivateRoute`, and the two conditions are complements, so
 * they cannot bounce the user between `/activate` and `/inbox`.
 */
export function RequireRegistered({ children }: { children: ReactNode }) {
  const t = useT()
  const gate = useMeGate()

  if (gate.status === 'loading') return <FullPageSpinner />
  if (gate.status === 'error') {
    return (
      <FullPageError
        title={t('app.errorTitle')}
        message={toMessage(gate.error)}
        onRetry={gate.retry}
      />
    )
  }
  if (!gate.me.is_registered) return <Navigate to="/activate" replace />
  return <>{children}</>
}
