'use client'

import { getItemAudibleRatingAction, rateItemAction } from '@/app/actions/audibleActions'
import AudibleReviewsModal from '@/components/modals/AudibleReviewsModal'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { BookLibraryItem } from '@/types/api'
import { useCallback, useEffect, useState } from 'react'

interface ItemRatingsBarProps {
  libraryItem: BookLibraryItem
}

export default function ItemRatingsBar({ libraryItem }: ItemRatingsBarProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { user, serverSettings, mergeUser } = useUser()
  const [reviewsOpen, setReviewsOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [hoverStar, setHoverStar] = useState<number | null>(null)
  const [serverRating, setServerRating] = useState(libraryItem.serverRating ?? null)
  const [audibleRating, setAudibleRating] = useState(libraryItem.audibleRating ?? null)

  const showAudibleRatings = serverSettings?.showAudibleRatings !== false
  const personalRating = typeof user.bookRatings?.[libraryItem.id] === 'number' ? user.bookRatings[libraryItem.id] : 0
  const asin = libraryItem.media?.metadata?.asin || null

  useEffect(() => {
    setServerRating(libraryItem.serverRating ?? null)
  }, [libraryItem.id, libraryItem.serverRating])

  useEffect(() => {
    setAudibleRating(libraryItem.audibleRating ?? null)
  }, [libraryItem.id, libraryItem.audibleRating])

  useEffect(() => {
    if (!showAudibleRatings || audibleRating || !asin) return
    let cancelled = false
    void getItemAudibleRatingAction(libraryItem.id)
      .then((res) => {
        if (!cancelled && res?.audibleRating) {
          setAudibleRating(res.audibleRating)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [asin, audibleRating, libraryItem.id, showAudibleRatings])

  const handleRate = useCallback(
    async (star: number) => {
      if (saving) return
      const nextRating = personalRating === star ? null : star
      setSaving(true)
      try {
        const res = await rateItemAction(libraryItem.id, nextRating)
        const nextRatings: Record<string, number> = { ...(user.bookRatings || {}) }
        if (nextRating === null) {
          delete nextRatings[libraryItem.id]
        } else {
          nextRatings[libraryItem.id] = nextRating
        }
        mergeUser({ bookRatings: nextRatings })
        if (res?.serverRating !== undefined) {
          setServerRating(res.serverRating)
        }
      } catch (err) {
        console.error('[ItemRatingsBar] Rating failed:', err)
        showToast(t('ToastFailedToUpdate'), { type: 'error' })
      } finally {
        setSaving(false)
      }
    },
    [libraryItem.id, mergeUser, personalRating, saving, showToast, t, user.bookRatings]
  )

  const displayStars = hoverStar ?? personalRating

  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
      {/* Personal 5-star rating */}
      <div className="flex items-center gap-1" onMouseLeave={() => setHoverStar(null)}>
        <span className="text-foreground-muted me-1 text-xs">{t('LabelYourRating')}</span>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            disabled={saving}
            onMouseEnter={() => setHoverStar(star)}
            onClick={() => void handleRate(star)}
            aria-label={t('AriaLabelRateStars', { 0: String(star) })}
            className="material-symbols cursor-pointer text-lg transition-transform hover:scale-110"
          >
            <span className={star <= displayStars ? 'fill text-emerald-400' : 'text-foreground-muted/50'}>star</span>
          </button>
        ))}
      </div>

      {/* Server community rating */}
      {serverRating && serverRating.numRatings > 0 && (
        <div className="border-border bg-primary/40 flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs">
          <span className="material-symbols fill text-sm text-sky-400">star</span>
          <span className="text-foreground font-semibold">{serverRating.averageRating.toFixed(1)}</span>
          <span className="text-foreground-muted">({serverRating.numRatings})</span>
        </div>
      )}

      {/* Audible rating pill */}
      {showAudibleRatings && audibleRating && audibleRating.averageRating > 0 && (
        <button
          type="button"
          onClick={() => setReviewsOpen(true)}
          className="border-border bg-primary/40 hover:bg-primary/70 flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition-colors"
        >
          <span className="material-symbols fill text-sm text-amber-400">star</span>
          <span className="font-semibold text-amber-300">{audibleRating.averageRating.toFixed(1)}</span>
          <span className="text-foreground-muted">({audibleRating.numRatings})</span>
        </button>
      )}

      <AudibleReviewsModal
        isOpen={reviewsOpen}
        libraryItemId={libraryItem.id}
        title={libraryItem.media.metadata.title ?? ''}
        audibleRating={audibleRating}
        onClose={() => setReviewsOpen(false)}
      />
    </div>
  )
}
