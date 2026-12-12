import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { MessageDetail } from '../api/messages'

export type ComposeWindowState = 'docked' | 'minimized' | 'maximized'

interface ComposeContextValue {
  open: boolean
  windowState: ComposeWindowState
  /** Bumped on every successful send; `lastSent` carries that send's persisted row, if any. */
  sentVersion: number
  lastSent: MessageDetail | null
  openCompose: () => void
  setWindowState: (state: ComposeWindowState) => void
  closeCompose: () => void
  notifySent: (message: MessageDetail | null) => void
}

const ComposeContext = createContext<ComposeContextValue | null>(null)

/**
 * Owns the compose window's lifetime above the mailbox pages, so switching folders does not
 * discard an in-progress message. Draft fields deliberately live inside `ComposeWindow`; this
 * provider only changes on open/close/minimize/send.
 */
export function ComposeProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [windowState, setWindowState] = useState<ComposeWindowState>('docked')
  const [sentVersion, setSentVersion] = useState(0)
  const [lastSent, setLastSent] = useState<MessageDetail | null>(null)
  const triggerRef = useRef<HTMLElement | null>(null)

  const restoreFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const trigger = triggerRef.current
      if (trigger?.isConnected) trigger.focus()
      triggerRef.current = null
    })
  }, [])

  const openCompose = useCallback(() => {
    if (!open) {
      triggerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      setWindowState('docked')
      setOpen(true)
      return
    }
    // Clicking "写邮件" again should bring a minimized draft back, not start over.
    setWindowState((current) => (current === 'minimized' ? 'docked' : current))
  }, [open])

  const closeCompose = useCallback(() => {
    setOpen(false)
    setWindowState('docked')
    restoreFocus()
  }, [restoreFocus])

  const notifySent = useCallback(
    (message: MessageDetail | null) => {
      setSentVersion((version) => version + 1)
      setLastSent(message)
      setOpen(false)
      setWindowState('docked')
      restoreFocus()
    },
    [restoreFocus],
  )

  const value = useMemo<ComposeContextValue>(
    () => ({
      open,
      windowState,
      sentVersion,
      lastSent,
      openCompose,
      setWindowState,
      closeCompose,
      notifySent,
    }),
    [open, windowState, sentVersion, lastSent, openCompose, closeCompose, notifySent],
  )

  return <ComposeContext.Provider value={value}>{children}</ComposeContext.Provider>
}

export function useCompose(): ComposeContextValue {
  const context = useContext(ComposeContext)
  if (!context) throw new Error('useCompose must be used within ComposeProvider')
  return context
}
