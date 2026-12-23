'use server'

import { apiRequest } from '@/lib/api'
import type { User } from '@/types/api'
import { updateTag } from 'next/cache'

export async function updateProfilePinAction(payload: {
  pin?: string | null
  currentPin?: string
  requirePinOnSwitch?: boolean
  clearPin?: boolean
}): Promise<{ user?: User; hasProfilePin?: boolean; requirePinOnSwitch?: boolean }> {
  const res = await apiRequest<{ user?: User; hasProfilePin?: boolean; requirePinOnSwitch?: boolean }>('/api/me/pin', {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
  updateTag('current-user')
  return res
}

export async function verifyProfilePinAction(pin: string): Promise<{ valid: boolean }> {
  return apiRequest<{ valid: boolean }>('/api/me/verify-pin', {
    method: 'POST',
    body: JSON.stringify({ pin })
  })
}
