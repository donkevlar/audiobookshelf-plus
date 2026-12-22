'use server'

import { apiRequest } from '@/lib/api'
import type { BrandingCustomColors, HomeShelfConfig, Library, User } from '@/types/api'
import { updateTag } from 'next/cache'

export async function updateLibraryHomeShelvesAction(
  libraryId: string,
  homeShelves: HomeShelfConfig[] | null
): Promise<Library> {
  return apiRequest<Library>(`/api/libraries/${encodeURIComponent(libraryId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      settings: {
        homeShelves
      }
    })
  })
}

export async function updateUserHomeShelvesAction(
  libraryId: string,
  homeShelves: HomeShelfConfig[] | null
): Promise<{ user?: User; homeShelvesByLibrary?: Record<string, HomeShelfConfig[]> }> {
  const res = await apiRequest<{ user?: User; homeShelvesByLibrary?: Record<string, HomeShelfConfig[]> }>(
    `/api/me/libraries/${encodeURIComponent(libraryId)}/home-shelves`,
    {
      method: 'PATCH',
      body: JSON.stringify({ homeShelves })
    }
  )
  updateTag('current-user')
  return res
}

export async function updateUserBrandingAction(payload: {
  brandingColorScheme: string | null
  brandingCustomColors: BrandingCustomColors | null
}): Promise<{ user?: User }> {
  const res = await apiRequest<{ user?: User }>('/api/me/branding', {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
  updateTag('current-user')
  return res
}
