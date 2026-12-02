import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  AuthProvider,
  I18nProvider,
  ThemeProvider,
  apiClient,
  configureCore,
  createQueryClient,
  unauthorizedEvent,
} from '@arorms/core'
import { ToastProvider } from '@arorms/ui'
import { App } from './App'
import { clearStoredSession, markAuthRejected } from './auth/session'
import { languages, messages } from './i18n/messages'
import { UiLabelsBridge } from './i18n/uiLabels'
import './styles/index.css'

configureCore({
  namespace: 'email',
  oidc: {
    authority: import.meta.env.VITE_OAUTH_AUTHORITY ?? 'https://auth.arorms.cn/realms/arorms',
    clientId: import.meta.env.VITE_OAUTH_CLIENT_ID ?? 'email-web',
    redirectUri: import.meta.env.VITE_OAUTH_REDIRECT_URI,
  },
  api: { baseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api' },
})

// Bound requests so a hung backend surfaces as an error instead of an endless gate spinner.
apiClient.defaults.timeout = 20_000

// Registered before AuthProvider mounts its own listener. A refreshable token that the API keeps
// rejecting must not survive into the reloaded `/login`, or the page bounces back to `/` forever.
window.addEventListener(unauthorizedEvent(), () => {
  markAuthRejected()
  clearStoredSession()
})

const queryClient = createQueryClient()
const root = document.getElementById('root')
if (!root) throw new Error('#root not found')

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider
        config={{
          messages,
          languages,
          defaultLanguage: 'ZH',
          detectBrowserLanguage: false,
        }}
      >
        <UiLabelsBridge>
          <AuthProvider>
            <ToastProvider>
              <QueryClientProvider client={queryClient}>
                <App />
              </QueryClientProvider>
            </ToastProvider>
          </AuthProvider>
        </UiLabelsBridge>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
)
