import { apiClient } from '@arorms/core'

/** Row returned by `POST /api/attachments` and by message detail's `attachments` array. */
export interface Attachment {
  id: number
  user_uuid: string
  message_id: number
  resend_email_id: string
  resend_attachment_id: string
  filename: string
  content_type: string
  size_bytes: number
  checksum_sha256: string
  storage_key: string
  content_id: string
  created_at: string
}

export async function uploadAttachment(file: File): Promise<Attachment> {
  const form = new FormData()
  form.append('file', file)
  const { data } = await apiClient.post<Attachment>('/attachments', form)
  return data
}

export async function deleteAttachment(id: number): Promise<void> {
  await apiClient.delete(`/attachments/${id}`)
}

/**
 * `GET /api/attachments/download/{id}` requires the bearer header, so the file is fetched as a
 * blob and handed to the browser via a throwaway object URL.
 */
export async function downloadAttachment(attachment: Attachment): Promise<void> {
  const { data } = await apiClient.get<Blob>(`/attachments/download/${attachment.id}`, {
    responseType: 'blob',
  })
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = attachment.filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // WebKit resolves blob URLs lazily when the download starts; revoking in the same tick can
  // abort it. FileSaver.js uses the same deferred revoke.
  setTimeout(() => URL.revokeObjectURL(url), 40_000)
}
