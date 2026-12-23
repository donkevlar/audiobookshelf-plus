'use server'

import { apiRequest } from '@/lib/api'
import type { AudibleRating, ServerRating } from '@/types/api'

export interface AudibleReview {
  title?: string
  body?: string
  author?: string
  authorName?: string
  overallRating?: number | null
  performanceRating?: number | null
  storyRating?: number | null
  rating?: number
  submissionDate?: string | null
  date?: string
  helpfulCount?: number
  scores?: {
    overall?: number
    performance?: number
    story?: number
  }
}

export interface GetAudibleReviewsResponse {
  reviews: AudibleReview[]
  rating?: AudibleRating | null
}

export async function getItemAudibleRatingAction(itemId: string): Promise<{ audibleRating?: AudibleRating | null }> {
  return apiRequest<{ audibleRating?: AudibleRating | null }>(`/api/items/${encodeURIComponent(itemId)}/audible-rating`, {
    method: 'GET'
  })
}

export async function rateItemAction(
  itemId: string,
  rating: number | null
): Promise<{ rating?: number | null; serverRating?: ServerRating | null }> {
  return apiRequest<{ rating?: number | null; serverRating?: ServerRating | null }>(
    `/api/me/item/${encodeURIComponent(itemId)}/rating`,
    {
      method: 'PATCH',
      body: JSON.stringify({ rating })
    }
  )
}

export async function getAudibleReviewsAction(itemId: string): Promise<GetAudibleReviewsResponse> {
  return apiRequest<GetAudibleReviewsResponse>(`/api/items/${encodeURIComponent(itemId)}/audible-reviews`, {
    method: 'GET'
  })
}

export async function syncLibraryAudibleRatingsAction(libraryId: string): Promise<{ updated?: number; total?: number }> {
  return apiRequest<{ updated?: number; total?: number }>(`/api/libraries/${encodeURIComponent(libraryId)}/audible-ratings/sync`, {
    method: 'POST'
  })
}
