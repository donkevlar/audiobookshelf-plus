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
            reviews.map((rev, idx) => {
              const authorLabel = rev.author || rev.authorName || ''
              const overall = rev.overallRating ?? rev.rating ?? rev.scores?.overall ?? null
              const perf = rev.performanceRating ?? rev.scores?.performance ?? null
              const story = rev.storyRating ?? rev.scores?.story ?? null
              const dateStr = rev.submissionDate || rev.date || ''
              return (
                <div key={idx} className="border-border bg-primary/25 rounded-lg border p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-foreground text-sm font-semibold">{rev.title || authorLabel || t('LabelAnonymous')}</span>
                    {overall ? <span className="text-xs font-semibold text-amber-400">★ {Number(overall).toFixed(1)}</span> : null}
                  </div>
                  <div className="text-foreground-muted mb-1 flex flex-wrap items-center gap-2 text-xs">
                    {authorLabel && <span>{authorLabel}</span>}
                    {dateStr && <span>· {dateStr}</span>}
                    {perf ? (
                      <span>
                        · {t('LabelAudiblePerformance')}: {Number(perf).toFixed(1)}
                      </span>
                    ) : null}
                    {story ? (
                      <span>
                        · {t('LabelAudibleStory')}: {Number(story).toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                  {rev.body && <p className="text-foreground-muted text-xs whitespace-pre-line">{rev.body}</p>}
                </div>
              )
            })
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
