import { apiClient } from '@arorms/core'

/** Response of `GET /api/auth/me`. */
export interface Me {
  subject: string
  username: string
  name: string
  email: string
  is_registered: boolean
}

export const meQueryKey = ['me'] as const

export async function getMe(): Promise<Me> {
  const { data } = await apiClient.get<Me>('/auth/me')
  return data
}

/**
 * `POST /api/auth/register` has no body and currently returns 200 even when the insert fails, so
 * callers must confirm the result by refetching `/auth/me`.
 */
export async function register(): Promise<void> {
  await apiClient.post('/auth/register')
}
