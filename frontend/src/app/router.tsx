import { createBrowserRouter, Navigate } from 'react-router-dom'
import { ProtectedRoute } from '@arorms/ui'
import { Shell } from './Shell'
import { MAILBOXES } from './mailboxes'
import { RequireRegistered } from './guards/RequireRegistered'
import { LoginRoute } from '../pages/LoginRoute'
import { CallbackRoute } from '../pages/CallbackRoute'
import { ActivateRoute } from '../pages/ActivatePage'
import { MailboxPage } from '../pages/mail/MailboxPage'

export const router = createBrowserRouter([
  // `/callback` must stay outside ProtectedRoute: it runs before a session exists on first login.
  { path: '/login', element: <LoginRoute /> },
  { path: '/callback', element: <CallbackRoute /> },
  {
    path: '/activate',
    element: (
      <ProtectedRoute>
        <ActivateRoute />
      </ProtectedRoute>
    ),
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <RequireRegistered>
          <Shell />
        </RequireRegistered>
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <Navigate to="/inbox" replace /> },
      ...MAILBOXES.map((mailbox) => ({
        path: mailbox.path.slice(1),
        element: <MailboxPage mailbox={mailbox} />,
      })),
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
