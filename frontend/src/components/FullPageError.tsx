import type { ReactNode } from 'react'
import { ErrorState } from '@arorms/ui'

/** Centered error panel for states that replace the whole page (account lookup failures). */
export function FullPageError({
  title,
  message,
  onRetry,
}: {
  title: ReactNode
  message: ReactNode
  onRetry?: () => void
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-3">
        <h1 className="text-center text-[15px] font-semibold text-foreground">{title}</h1>
        <ErrorState message={message} onRetry={onRetry} />
      </div>
    </div>
  )
}
