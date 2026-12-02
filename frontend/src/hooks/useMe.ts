import axios from 'axios'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@arorms/core'
import { getMe, meQueryKey, type Me } from '../api/user'

/**
 * Current principal and registration state. Shared by every gate and by the shell's user card, so
 * React Query dedupes it to one request per cache window.
 */
export function useMe() {
  const { user, ready } = useAuth()
  return useQuery({
    queryKey: meQueryKey,
    queryFn: getMe,
    enabled: ready && user !== null,
    // 401 handling belongs to apiClient/AuthProvider; retrying here would duplicate that cycle.
    retry: false,
  })
}

export function isUnauthorized(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 401
}

export type MeGate =
  | { status: 'loading' }
  | { status: 'error'; error: unknown; retry: () => void }
  | { status: 'ready'; me: Me }

/**
 * Route-gate view of `useMe`.
 *
 * A 401 is reported as loading only while the user is already gone, because `AuthProvider` is then
 * redirecting to the login page. If the user is still present, the token refresh was unavailable
 * (network/Keycloak outage) and no redirect will happen, so the gate must offer an error and retry
 * instead of spinning forever.
 */
export function useMeGate(): MeGate {
  const { user } = useAuth()
  const query = useMe()
  const retry = () => {
    void query.refetch()
  }

  if (query.isPending) {
    return { status: 'loading' }
  }
  if (query.isError) {
    if (isUnauthorized(query.error) && user === null) {
      return { status: 'loading' }
    }
    return { status: 'error', error: query.error, retry }
  }
  if (!query.data) {
    return { status: 'loading' }
  }
  return { status: 'ready', me: query.data }
}
