import { getUserManager, storageKey } from '@arorms/core'

/** Session-scoped marker: the API rejected a token that Keycloak still considered refreshable. */
const AUTH_REJECTED_KEY = 'email:auth-rejected'

export function markAuthRejected(): void {
  try {
    sessionStorage.setItem(AUTH_REJECTED_KEY, '1')
  } catch {
    /* storage unavailable */
  }
}

export function authWasRejected(): boolean {
  try {
    return sessionStorage.getItem(AUTH_REJECTED_KEY) === '1'
  } catch {
    return false
  }
}

export function clearAuthRejected(): void {
  try {
    sessionStorage.removeItem(AUTH_REJECTED_KEY)
  } catch {
    /* storage unavailable */
  }
}

/**
 * Remove the persisted OIDC user synchronously before core redirects to `/login`.
 *
 * `UserManager.removeUser()` awaits a storage read before deleting, so when it is fired from the
 * `unauthorized` event its removal can race the full-page redirect. Deleting the keys here makes the
 * reloaded `/login` see a signed-out state even if that promise has not finished. The library call
 * still runs afterwards to clean up any remaining state (DPoP, silent-renew bookkeeping).
 */
export function clearStoredSession(): void {
  try {
    const prefix = storageKey('oidc.user:')
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    keys.forEach((key) => localStorage.removeItem(key))
  } catch {
    /* storage unavailable */
  }
  void getUserManager().removeUser()
}
