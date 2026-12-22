'use client'

import { getAudibleReviewsAction, type AudibleReview } from '@/app/actions/audibleActions'
import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { AudibleRating } from '@/types/api'
import { useEffect, useState } from 'react'

interface AudibleReviewsModalProps {
  isOpen: boolean
  libraryItemId: string
  title: string
  audibleRating?: AudibleRating | null
  onClose: () => void
}

export default function AudibleReviewsModal({ isOpen, libraryItemId, title, audibleRating, onClose }: AudibleReviewsModalProps) {
  const t = useTypeSafeTranslations()
  const [reviews, setReviews] = useState<AudibleReview[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setLoading(true)
    void getAudibleReviewsAction(libraryItemId)
      .then((res) => {
        if (!cancelled) setReviews(res?.reviews ?? [])
      })
      .catch(() => {
        if (!cancelled) setReviews([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isOpen, libraryItemId])

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="flex max-h-[80vh] flex-col p-5">
        <div className="mb-4">
          <h2 className="text-foreground text-lg font-semibold">{t('HeaderAudibleReviews')}</h2>
          <p className="text-foreground-muted text-xs">{title}</p>
          {audibleRating && (
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-amber-300">
              <span>
                {t('LabelAudibleOverall')}: {audibleRating.averageRating.toFixed(1)} ({audibleRating.numRatings})
              </span>
              {audibleRating.performanceRating ? (
                <span>
                  {t('LabelAudiblePerformance')}: {audibleRating.performanceRating.toFixed(1)}
                </span>
              ) : null}
              {audibleRating.storyRating ? (
                <span>
                  {t('LabelAudibleStory')}: {audibleRating.storyRating.toFixed(1)}
                </span>
              ) : null}
            </div>
          )}
        </div>

        <div className="border-border flex-1 space-y-3 overflow-y-auto rounded-lg border p-3">
          {loading ? (
            <p className="text-foreground-muted py-6 text-center text-sm">{t('MessageLoading')}</p>
          ) : reviews.length === 0 ? (
            <p className="text-foreground-muted py-6 text-center text-sm">{t('MessageNoAudibleReviews')}</p>
          ) : (
            reviews.map((rev, idx) => (
              <div key={idx} className="border-border bg-primary/25 rounded-lg border p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-foreground text-sm font-semibold">{rev.title || rev.authorName || t('LabelAnonymous')}</span>
                  {rev.rating || rev.scores?.overall ? (
                    <span className="text-xs font-semibold text-amber-400">★ {(rev.rating ?? rev.scores?.overall ?? 0).toFixed(1)}</span>
                  ) : null}
                </div>
                {rev.authorName && <p className="text-foreground-muted mb-1 text-xs">{rev.authorName}</p>}
                {rev.body && <p className="text-foreground-muted text-xs whitespace-pre-line">{rev.body}</p>}
              </div>
            ))
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <Btn size="small" onClick={onClose}>
            {t('ButtonClose')}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
