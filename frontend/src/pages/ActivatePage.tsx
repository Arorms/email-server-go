import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from 'react-router-dom'
import { toMessage, useAuth, useT } from '@arorms/core'
import { Button, Card, FullPageSpinner, useToast } from '@arorms/ui'
import { meQueryKey, register, type Me } from '../api/user'
import { useMeGate } from '../hooks/useMe'
import { FullPageError } from '../components/FullPageError'

/** Route wrapper: a registered user has no business on the activation page. */
export function ActivateRoute() {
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
  if (gate.me.is_registered) return <Navigate to="/inbox" replace />
  return <ActivatePage me={gate.me} />
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <dt className="shrink-0 text-[12px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all text-right text-[12px] font-medium text-foreground">
        {value || '—'}
      </dd>
    </div>
  )
}

/**
 * First-login screen for SSO users without a mailbox row. Activation creates the local user; the
 * POST response is not trustworthy (the backend currently swallows errors), so success is decided by
 * refetching `/me` and reading `is_registered`.
 */
function ActivatePage({ me }: { me: Me }) {
  const t = useT()
  const { logout } = useAuth()
  const { pushToast } = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: register,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey })
      const updated = queryClient.getQueryData<Me>(meQueryKey)
      if (updated?.is_registered) {
        pushToast({ message: t('activate.success'), tone: 'success' })
        navigate('/inbox', { replace: true })
        return
      }
      pushToast({ message: t('activate.failed'), tone: 'danger' })
    },
    onError: (error) => {
      pushToast({ message: toMessage(error), tone: 'danger' })
    },
  })

  const mailboxAddress = `${me.username}@arorms.cn`

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md p-8">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {t('app.title')}
        </p>
        <h1 className="mt-2 text-[22px] font-semibold leading-tight text-foreground">
          {t('activate.title')}
        </h1>
        <p className="mt-1 text-[13px] text-muted-foreground">{t('activate.description')}</p>

        <section className="mt-6">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {t('activate.details')}
          </h2>
          <dl className="mt-2 divide-y divide-border rounded-xl border border-border bg-muted/40 px-4">
            <DetailRow label={t('activate.name')} value={me.name} />
            <DetailRow label={t('activate.username')} value={me.username} />
            <DetailRow label={t('activate.email')} value={me.email} />
            <DetailRow label={t('activate.subject')} value={me.subject} />
          </dl>
        </section>

        <p className="mt-5 rounded-xl border border-border bg-muted px-4 py-3 text-[12px] text-muted-foreground">
          {t('activate.addressNote', { address: mailboxAddress })}
        </p>

        <Button
          variant="primary"
          className="mt-6 w-full"
          loading={mutation.isPending}
          loadingText={t('activate.submitting')}
          onClick={() => mutation.mutate()}
        >
          {t('activate.submit')}
        </Button>
        <button
          type="button"
          className="mt-3 w-full text-center text-[12px] text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => void logout()}
        >
          {t('activate.switchAccount')}
        </button>
      </Card>
    </div>
  )
}
