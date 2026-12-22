'use server'

import { apiRequest } from '@/lib/api'
import type { Collection, SmartCollectionConfig } from '@/types/api'

export interface SmartCollectionPreviewMatch {
  libraryItemId: string
  bookId?: string
  title: string
  authorName?: string
  seriesName?: string
  publishedYear?: string
  reasons?: string[]
}

export interface PreviewSmartCollectionResponse {
  smartConfig: SmartCollectionConfig
  matches: SmartCollectionPreviewMatch[]
  totalEvaluated?: number
  externalLookupsUsed?: number
}

export async function previewSmartCollectionAction(
  libraryId: string,
  smartConfig: SmartCollectionConfig
): Promise<PreviewSmartCollectionResponse> {
  return apiRequest<PreviewSmartCollectionResponse>(`/api/libraries/${encodeURIComponent(libraryId)}/smart-collections/preview`, {
    method: 'POST',
    body: JSON.stringify({ smartConfig })
  })
}

export async function saveSmartCollectionAction(
  libraryId: string,
  payload: { collectionId?: string; name: string; description?: string; smartConfig: SmartCollectionConfig }
): Promise<{ collection?: Collection }> {
  return apiRequest<{ collection?: Collection }>(`/api/libraries/${encodeURIComponent(libraryId)}/smart-collections`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function syncSmartCollectionAction(collectionId: string): Promise<{ collection?: Collection }> {
  return apiRequest<{ collection?: Collection }>(`/api/collections/${encodeURIComponent(collectionId)}/smart-sync`, {
    method: 'POST'
  })
}

export async function removeSmartCollectionConfigAction(collectionId: string): Promise<{ collection?: Collection }> {
  return apiRequest<{ collection?: Collection }>(`/api/collections/${encodeURIComponent(collectionId)}/smart-config`, {
    method: 'DELETE'
  })
}
