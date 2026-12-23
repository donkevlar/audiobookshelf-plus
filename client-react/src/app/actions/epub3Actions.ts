'use server'

import { apiRequest } from '@/lib/api'
import type { Epub3SyncConfig, LibraryItem } from '@/types/api'

export interface Epub3SuggestedMatch {
  libraryItemId: string
  title: string
  authorName?: string
  score?: number
}

export interface Epub3LibraryFileEntry {
  path: string
  relPath: string
  filename: string
  epub3FolderId?: string
  size?: number
  hasMediaOverlays?: boolean
  duration?: number
  cueCount?: number
  title?: string
  authors?: string[]
  isValidEpub3?: boolean
  validationError?: string | null
  isStandalone?: boolean
  linkedLibraryItemId?: string | null
  linkedLibraryItemTitle?: string | null
  suggestedMatches?: Epub3SuggestedMatch[]
}

export interface GetLibraryEpub3FilesResponse {
  files: Epub3LibraryFileEntry[]
}

export interface ScanLibraryEpub3Response {
  scanned?: number
  matched?: number
  standalone?: number
  unlinked?: number
}

export async function getLibraryEpub3FilesAction(libraryId: string): Promise<GetLibraryEpub3FilesResponse> {
  return apiRequest<GetLibraryEpub3FilesResponse>(`/api/libraries/${encodeURIComponent(libraryId)}/epub3/files`, {
    method: 'GET'
  })
}

export async function scanLibraryEpub3Action(libraryId: string): Promise<ScanLibraryEpub3Response> {
  return apiRequest<ScanLibraryEpub3Response>(`/api/libraries/${encodeURIComponent(libraryId)}/epub3/scan`, {
    method: 'POST'
  })
}

export async function linkItemEpub3Action(
  itemId: string,
  payload: { filePath: string }
): Promise<{ libraryItem?: LibraryItem }> {
  return apiRequest<{ libraryItem?: LibraryItem }>(`/api/items/${encodeURIComponent(itemId)}/epub3/link`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function unlinkItemEpub3Action(itemId: string): Promise<{ libraryItem?: LibraryItem }> {
  return apiRequest<{ libraryItem?: LibraryItem }>(`/api/items/${encodeURIComponent(itemId)}/epub3/link`, {
    method: 'DELETE'
  })
}

export async function updateItemEpub3SyncAction(
  itemId: string,
  payload: Partial<Epub3SyncConfig>
): Promise<{ epub3SyncConfig?: Epub3SyncConfig }> {
  return apiRequest<{ epub3SyncConfig?: Epub3SyncConfig }>(`/api/items/${encodeURIComponent(itemId)}/epub3/sync`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function syncLocalPlaybackSessionAction(sessionPayload: Record<string, unknown>): Promise<unknown> {
  return apiRequest<unknown>('/api/session/local', {
    method: 'POST',
    body: JSON.stringify(sessionPayload)
  })
}

export async function updateReadAlongProgressAction(
  libraryItemId: string,
  payload: {
    duration?: number
    currentTime?: number
    progress?: number
    isFinished?: boolean
  }
): Promise<unknown> {
  return apiRequest<unknown>(`/api/me/progress/${encodeURIComponent(libraryItemId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}
