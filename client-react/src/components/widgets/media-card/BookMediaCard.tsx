'use client'

import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { userCanAccessEpub3ReadAlong } from '@/lib/userPermissions'
import { type BookMedia, isPersonalizedSeriesRef } from '@/types/api'
import { useMemo } from 'react'
import MediaCard, { type MediaCardProps } from './MediaCard'

export type BookMediaCardProps = MediaCardProps

/**
 * Book-specific media card with book-specific badges and overlays.
 */
export default function BookMediaCard(props: BookMediaCardProps) {
  const { libraryItem } = props
  const t = useTypeSafeTranslations()
  const { serverSettings, user } = useUser()
  const media = libraryItem.media as BookMedia

  // Sequence badge only when the server injects a shelf `PersonalizedSeriesRef`
  // (continue-series, series-filtered rows). Minified home shelves use `seriesName` only;
  // expanded `Series[]` from socket updates must not drive this badge.
  const seriesSequence = useMemo(() => {
    const { series } = media.metadata
    if (!series || !isPersonalizedSeriesRef(series)) return null
    return series.sequence ?? null
  }, [media.metadata])

  const ebookFormat = useMemo(() => media.ebookFormat, [media])
  const hasEpub3 = !!libraryItem.hasEpub3 && (!user || userCanAccessEpub3ReadAlong(user))
  const showAudibleRatings = serverSettings?.showAudibleRatings !== false
  const audibleScore = showAudibleRatings && libraryItem.audibleRating?.averageRating ? libraryItem.audibleRating.averageRating : null
  const personalScore = typeof user?.bookRatings?.[libraryItem.id] === 'number' ? user.bookRatings[libraryItem.id] : null

  const renderBadges = useMemo(() => {
    const BookBadges = ({ isHovering, isSelectionMode, processing }: { isHovering: boolean; isSelectionMode: boolean; processing: boolean }) => {
      if (isHovering || isSelectionMode || processing) return null

      return (
        <>
          {hasEpub3 && (
            <div
              cy-id="readAlongBadge"
              className="shadow-modal-content absolute inset-s-[0.375em] top-[0.375em] z-10 flex items-center gap-0.5 rounded bg-black/85 text-amber-300"
              style={{ padding: '0.1em 0.35em' }}
            >
              <span className="material-symbols" style={{ fontSize: '0.85em' }}>
                auto_stories
              </span>
              <span className="font-semibold tracking-tight" style={{ fontSize: '0.68em' }}>
                {t('LabelReadAlong')}
              </span>
            </div>
          )}

          {seriesSequence && (
            <div
              cy-id="seriesSequence"
              className="shadow-modal-content absolute inset-e-[0.375em] top-[0.375em] z-10 rounded-lg bg-black/90 text-white"
              style={{ padding: '0.1em 0.25em' }}
            >
              <p style={{ fontSize: '0.8em' }}>#{seriesSequence}</p>
            </div>
          )}

          {(audibleScore !== null || personalScore !== null) && (
            <div className="pointer-events-none absolute inset-e-[0.375em] bottom-[0.65em] z-10 flex items-center gap-1">
              {personalScore !== null && (
                <span
                  className="shadow-modal-content flex items-center gap-0.5 rounded bg-black/85 font-semibold text-emerald-400"
                  style={{ padding: '0.08em 0.3em', fontSize: '0.7em' }}
                >
                  <span className="material-symbols fill" style={{ fontSize: '1em' }}>
                    star
                  </span>
                  {personalScore}
                </span>
              )}
              {audibleScore !== null && (
                <span
                  className="shadow-modal-content flex items-center gap-0.5 rounded bg-black/85 font-semibold text-amber-400"
                  style={{ padding: '0.08em 0.3em', fontSize: '0.7em' }}
                >
                  <span className="material-symbols fill" style={{ fontSize: '1em' }}>
                    star
                  </span>
                  {audibleScore.toFixed(1)}
                </span>
              )}
            </div>
          )}
        </>
      )
    }
    BookBadges.displayName = 'BookBadges'
    return BookBadges
  }, [audibleScore, hasEpub3, personalScore, seriesSequence, t])

  const renderOverlayBadges = useMemo(() => {
    const BookOverlayBadges = () => {
      // Ebook format badge at bottom-left of overlay
      if (ebookFormat) {
        return (
          <div cy-id="ebookFormat" className="absolute inset-s-[0.375em] bottom-[0.375em]">
            <span className="text-white/80" style={{ fontSize: '0.8em' }}>
              {ebookFormat}
            </span>
          </div>
        )
      }
      return null
    }
    BookOverlayBadges.displayName = 'BookOverlayBadges'
    return BookOverlayBadges
  }, [ebookFormat])

  return <MediaCard {...props} renderBadges={renderBadges} renderOverlayBadges={renderOverlayBadges} />
}
