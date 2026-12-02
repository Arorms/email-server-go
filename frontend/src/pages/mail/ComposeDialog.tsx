import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toMessage, useT } from '@arorms/core'
import { Button, Field, Input, Modal, Textarea, useToast } from '@arorms/ui'
import { sendMessage } from '../../api/messages'

function parseAddresses(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

/** Compose window. Drafts are not persisted yet; a successful send closes the dialog. */
export function ComposeDialog({
  onClose,
  onSent,
}: {
  onClose: () => void
  onSent: () => void
}) {
  const t = useT()
  const { pushToast } = useToast()
  const [to, setTo] = useState('')
  const [cc, setCc] = useState('')
  const [bcc, setBcc] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [toError, setToError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: sendMessage,
    onSuccess: () => {
      pushToast({ message: t('compose.success'), tone: 'success' })
      onSent()
    },
    onError: (error) => {
      pushToast({ message: toMessage(error), tone: 'danger' })
    },
  })

  const submit = () => {
    const toList = parseAddresses(to)
    const ccList = parseAddresses(cc)
    const bccList = parseAddresses(bcc)

    if (toList.length === 0) {
      setToError(t('compose.toRequired'))
      return
    }
    const invalid = [...toList, ...ccList, ...bccList].find((address) => !address.includes('@'))
    if (invalid) {
      setToError(t('compose.invalidAddress', { address: invalid }))
      return
    }

    setToError(null)
    mutation.mutate({
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: subject.trim(),
      text: body,
    })
  }

  return (
    <Modal
      title={t('compose.title')}
      size="lg"
      asForm
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      footer={
        <>
          <Button className="flex-1" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            className="flex-1"
            loading={mutation.isPending}
            loadingText={t('compose.sending')}
          >
            {t('compose.send')}
          </Button>
        </>
      }
    >
      <Field label={t('compose.to')} required error={toError}>
        {(id) => (
          <Input
            id={id}
            value={to}
            autoFocus
            placeholder={t('compose.addressesPlaceholder')}
            onChange={(event) => {
              setTo(event.target.value)
              if (toError) setToError(null)
            }}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('compose.cc')}>
          {(id) => (
            <Input
              id={id}
              value={cc}
              placeholder={t('compose.addressesPlaceholder')}
              onChange={(event) => {
                setCc(event.target.value)
                if (toError) setToError(null)
              }}
            />
          )}
        </Field>
        <Field label={t('compose.bcc')}>
          {(id) => (
            <Input
              id={id}
              value={bcc}
              placeholder={t('compose.addressesPlaceholder')}
              onChange={(event) => {
                setBcc(event.target.value)
                if (toError) setToError(null)
              }}
            />
          )}
        </Field>
      </div>

      <Field label={t('compose.subject')}>
        {(id) => (
          <Input
            id={id}
            value={subject}
            placeholder={t('compose.subjectPlaceholder')}
            onChange={(event) => setSubject(event.target.value)}
          />
        )}
      </Field>

      <Field label={t('compose.body')}>
        {(id) => (
          <Textarea
            id={id}
            value={body}
            className="min-h-[220px]"
            placeholder={t('compose.bodyPlaceholder')}
            onChange={(event) => setBody(event.target.value)}
          />
        )}
      </Field>
    </Modal>
  )
}
