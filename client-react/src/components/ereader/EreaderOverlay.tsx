'use client'

import { syncLocalPlaybackSessionAction, updateItemEpub3SyncAction } from '@/app/actions/epub3Actions'
import EreaderSettingsModal from '@/components/ereader/EreaderSettingsModal'
import EreaderTocDrawer from '@/components/ereader/EreaderTocDrawer'
import type { FoliateSearchSection } from '@/components/ereader/foliate'
import FoliateView, { type FoliateViewHandle } from '@/components/ereader/FoliateView'
import LoadingIndicator from '@/components/ui/LoadingIndicator'
import { useMediaContext } from '@/contexts/MediaContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useEreaderSettings } from '@/hooks/useEreaderSettings'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { withBasePath } from '@/lib/basePath'
import type { ComicPageInfo } from '@/lib/ereader/ereaderComicDownload'
import { isComicFormat, usesPageBasedProgress } from '@/lib/ereader/ereaderEbook'
import { FIXED_LAYOUT_ZOOM_MAX } from '@/lib/ereader/ereaderFixedLayoutZoom'
import { EREADER_THEME_SHELL_CLASS, supportsReflowableSettings } from '@/lib/ereader/ereaderSettings'
import type { EreaderTocItem } from '@/lib/ereader/ereaderToc'
import Epub3OverlaySync, { type Epub3Cue, type Epub3EnrichedChapter, type Epub3Manifest } from '@/lib/ereader/Epub3OverlaySync'
import { mergeClasses } from '@/lib/merge-classes'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const READ_ALONG_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]

function formatDurationClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

interface EreaderOverlayProps {
  isOpen: boolean
  libraryItemId: string
  libraryId?: string
  title: string
  ebookFormat: string
  epubsAllowScriptedContent: boolean
  fileId?: string
  keepProgress?: boolean
  readAlong?: boolean
  savedEbookLocation?: string | number
  savedEbookProgress?: number
  savedCurrentTime?: number
  onClose: () => void
}

export default function EreaderOverlay({
  isOpen,
  libraryItemId,
  libraryId,
  title,
  ebookFormat,
  epubsAllowScriptedContent,
  fileId,
  keepProgress = true,
  readAlong = false,
  savedEbookLocation,
  savedEbookProgress,
  savedCurrentTime,
  onClose
}: EreaderOverlayProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { isPlayerFullscreen } = useMediaContext()
  const { settings, updateSettings } = useEreaderSettings()
  const [showSettings, setShowSettings] = useState(false)
  const [showToc, setShowToc] = useState(false)
  const [toc, setToc] = useState<EreaderTocItem[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<FoliateSearchSection[]>([])
  const [isSearchMode, setIsSearchMode] = useState(false)
  const [isSearchPending, setIsSearchPending] = useState(false)
  const [searchProgress, setSearchProgress] = useState<number | null>(null)
  const [zoomScale, setZoomScale] = useState<number | null>(null)
  const [comicPageInfo, setComicPageInfo] = useState<ComicPageInfo | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null)
  const [overlaySync, setOverlaySync] = useState<Epub3OverlaySync | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [globalTime, setGlobalTime] = useState(savedCurrentTime ?? 0)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [audioOffsetMs, setAudioOffsetMs] = useState(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const activeTrackIndexRef = useRef<number | null>(null)
  const activeCueIdRef = useRef<number | null>(null)
  const listenedSecondsRef = useRef(0)
  const sessionStartRef = useRef<number>(Date.now())
  const showSettingsRef = useRef(showSettings)
  const showTocRef = useRef(showToc)
  const foliateRef = useRef<FoliateViewHandle>(null)
  const searchRequestIdRef = useRef(0)

  // Fetch EPUB3 SMIL manifest when in Read-Along mode
  useEffect(() => {
    if (!isOpen || !readAlong) {
      setOverlaySync(null)
      setIsPlaying(false)
      return
    }

    let cancelled = false
    sessionStartRef.current = Date.now()
    listenedSecondsRef.current = 0

    const loadManifest = async () => {
      try {
        const res = await fetch(withBasePath(`/internal-api/items/${libraryItemId}/epub3/manifest`), {
          credentials: 'include'
        })
        if (!res.ok) return
        const manifest = (await res.json()) as Epub3Manifest
        if (cancelled) return
        const sync = new Epub3OverlaySync(manifest)
        setOverlaySync(sync)
        setAudioOffsetMs(Math.round((sync.audioOffset || 0) * 1000))
      } catch (err) {
        console.error('[EreaderOverlay] Failed to load EPUB3 manifest:', err)
      }
    }

    void loadManifest()
    return () => {
      cancelled = true
    }
  }, [isOpen, libraryItemId, readAlong])

  const readAlongChapters = useMemo<Epub3EnrichedChapter[]>(() => {
    if (!overlaySync) return []
    return overlaySync.getChaptersWithTitles(toc)
  }, [overlaySync, toc])

  const currentChapterInfo = useMemo(() => {
    if (!overlaySync || !readAlongChapters.length) return null
    return overlaySync.findChapterAtTime(globalTime, readAlongChapters, true)
  }, [globalTime, overlaySync, readAlongChapters])

  const syncHighlightForTime = useCallback(
    (timeSeconds: number) => {
      if (!overlaySync) return
      const cue: Epub3Cue | null = overlaySync.findCueAtTime(timeSeconds, true)
      if (!cue || cue.id === activeCueIdRef.current) return
      activeCueIdRef.current = cue.id
      foliateRef.current?.highlightReadAlongFragment(cue.textHref, cue.fragmentId, overlaySync.activeClass)
    },
    [overlaySync]
  )

  const reportReadAlongSession = useCallback(
    async (currentPos: number) => {
      if (!readAlong || !overlaySync || listenedSecondsRef.current < 2) return
      const duration = overlaySync.totalDuration || 0
      const timeListening = Math.round(listenedSecondsRef.current)
      listenedSecondsRef.current = 0
      try {
        await syncLocalPlaybackSessionAction({
          id: `readalong-${libraryItemId}-${sessionStartRef.current}`,
          libraryId: libraryId || '',
          libraryItemId,
          mediaType: 'book',
          displayTitle: title,
          duration,
          playMethod: 3,
          mediaPlayer: 'epub3-readalong',
          timeListening,
          startTime: savedCurrentTime ?? 0,
          currentTime: currentPos,
          startedAt: sessionStartRef.current,
          updatedAt: Date.now()
        })
      } catch {
        // Non-fatal
      }
    },
    [libraryId, libraryItemId, overlaySync, readAlong, savedCurrentTime, title]
  )

  const seekToGlobalTime = useCallback(
    (targetTime: number, autoPlay?: boolean) => {
      if (!overlaySync || !audioRef.current) return
      const clamped = Math.max(0, Math.min(overlaySync.totalDuration || Infinity, targetTime))
      const trackInfo = overlaySync.findTrackAtTime(clamped)
      if (!trackInfo) return

      const audio = audioRef.current
      const trackUrl = withBasePath(`/internal-api/items/${libraryItemId}/epub3/audio/${trackInfo.track.index}`)

      if (activeTrackIndexRef.current !== trackInfo.track.index) {
        activeTrackIndexRef.current = trackInfo.track.index
        audio.src = trackUrl
        audio.playbackRate = playbackRate
        const onLoaded = () => {
          audio.currentTime = trackInfo.localTime
          if (autoPlay ?? isPlaying) {
            void audio.play().catch(() => {})
          }
        }
        audio.addEventListener('loadedmetadata', onLoaded, { once: true })
        audio.load()
      } else {
        audio.currentTime = trackInfo.localTime
        if (autoPlay) {
          void audio.play().catch(() => {})
        }
      }

      setGlobalTime(clamped)
      syncHighlightForTime(clamped)
    },
    [isPlaying, libraryItemId, overlaySync, playbackRate, syncHighlightForTime]
  )

  const togglePlayPause = useCallback(() => {
    if (!overlaySync || !audioRef.current) return
    const audio = audioRef.current
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
      void reportReadAlongSession(globalTime)
      return
    }

    if (activeTrackIndexRef.current === null) {
      seekToGlobalTime(globalTime, true)
      setIsPlaying(true)
    } else {
      audio.playbackRate = playbackRate
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {})
    }
  }, [globalTime, isPlaying, overlaySync, playbackRate, reportReadAlongSession, seekToGlobalTime])

  const handleFragmentClick = useCallback(
    (sectionHref: string, fragmentId: string) => {
      if (!overlaySync) return
      const cue = overlaySync.findCueByFragment(sectionHref, fragmentId)
      if (!cue) return
      const targetTime = overlaySync.getAudioTimeForCue(cue, true)
      seekToGlobalTime(targetTime, true)
      setIsPlaying(true)
    },
    [overlaySync, seekToGlobalTime]
  )

  const handleCycleSpeed = useCallback(() => {
    const idx = READ_ALONG_SPEEDS.indexOf(playbackRate)
    const next = READ_ALONG_SPEEDS[(idx + 1) % READ_ALONG_SPEEDS.length]
    setPlaybackRate(next)
    if (audioRef.current) {
      audioRef.current.playbackRate = next
    }
  }, [playbackRate])

  const handleAdjustOffset = useCallback(
    async (deltaMs: number) => {
      if (!overlaySync) return
      const nextMs = audioOffsetMs + deltaMs
      const nextSeconds = Number((nextMs / 1000).toFixed(3))
      setAudioOffsetMs(nextMs)
      overlaySync.setAudioOffset(nextSeconds)
      try {
        await updateItemEpub3SyncAction(libraryItemId, { audioOffset: nextSeconds })
      } catch {
        // Non-fatal
      }
    },
    [audioOffsetMs, libraryItemId, overlaySync]
  )

  // Wire audio timeupdate & ended events
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !overlaySync) return

    let lastTick = Date.now()
    const onTimeUpdate = () => {
      const track = overlaySync.audioTracks.find((t) => t.index === activeTrackIndexRef.current)
      if (!track) return
      const now = Date.now()
      if (!audio.paused) {
        listenedSecondsRef.current += Math.min(2, (now - lastTick) / 1000)
      }
      lastTick = now
      const currentGlobal = track.startOffset + audio.currentTime
      setGlobalTime(currentGlobal)
      syncHighlightForTime(currentGlobal)
    }

    const onEnded = () => {
      const currentIdx = overlaySync.audioTracks.findIndex((t) => t.index === activeTrackIndexRef.current)
      const nextTrack = currentIdx >= 0 ? overlaySync.audioTracks[currentIdx + 1] : null
      if (nextTrack && nextTrack.existsInArchive !== false) {
        seekToGlobalTime(nextTrack.startOffset + 0.01, true)
      } else {
        setIsPlaying(false)
        void reportReadAlongSession(overlaySync.totalDuration)
      }
    }

    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('ended', onEnded)
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('ended', onEnded)
    }
  }, [overlaySync, reportReadAlongSession, seekToGlobalTime, syncHighlightForTime])

  showSettingsRef.current = showSettings
  showTocRef.current = showToc

  const handleError = useCallback(() => {
    showToast(t('ToastFailedToLoadData'), { type: 'error' })
    onClose()
  }, [onClose, showToast, t])

  const goLeft = useCallback(() => {
    if (isLoading) return
    foliateRef.current?.goLeft()
  }, [isLoading])

  const goRight = useCallback(() => {
    if (isLoading) return
    foliateRef.current?.goRight()
  }, [isLoading])

  const resetSearch = useCallback(() => {
    searchRequestIdRef.current += 1
    foliateRef.current?.clearSearch()
    setSearchQuery('')
    setSearchResults([])
    setIsSearchMode(false)
    setIsSearchPending(false)
    setSearchProgress(null)
  }, [])

  const handleCloseToc = useCallback(() => {
    setShowToc(false)
  }, [])

  const handleSearch = useCallback(
    async (query: string) => {
      setSearchQuery(query)

      if (query.length <= 1) {
        resetSearch()
        return
      }

      const requestId = searchRequestIdRef.current + 1
      searchRequestIdRef.current = requestId
      setIsSearchMode(true)
      setIsSearchPending(true)
      setSearchResults([])
      setSearchProgress(0)

      try {
        const results = await foliateRef.current?.searchBook(query, (progress) => {
          if (searchRequestIdRef.current === requestId) setSearchProgress(progress)
        })

        if (searchRequestIdRef.current !== requestId) return

        setSearchResults(results ?? [])
      } catch (error) {
        console.error('E-reader search failed', error)
        if (searchRequestIdRef.current === requestId) setSearchResults([])
      } finally {
        if (searchRequestIdRef.current === requestId) {
          setIsSearchPending(false)
          setSearchProgress(null)
        }
      }
    },
    [resetSearch]
  )

  const handleGoToChapter = useCallback((href: string) => {
    foliateRef.current?.goTo(href)
  }, [])

  const handleGoToSearchResult = useCallback((cfi: string) => {
    foliateRef.current?.goToSearchResult(cfi)
    setShowToc(false)
  }, [])

  useEffect(() => {
    if (!isOpen) {
      resetSearch()
      setZoomScale(null)
      setComicPageInfo(null)
      setIsLoading(false)
    }
  }, [isOpen, resetSearch])

  const handleCloseRequest = useCallback(() => {
    if (showSettingsRef.current) {
      setShowSettings(false)
      return
    }
    if (showTocRef.current) {
      handleCloseToc()
      return
    }
    if (readAlong) {
      audioRef.current?.pause()
      void reportReadAlongSession(globalTime)
    }
    onClose()
  }, [globalTime, handleCloseToc, onClose, readAlong, reportReadAlongSession])

  if (!isOpen || typeof document === 'undefined') return null

  const shellClass = EREADER_THEME_SHELL_CLASS[settings.theme]
  const supportsSearch = supportsReflowableSettings(ebookFormat)
  const supportsFixedLayoutZoom = usesPageBasedProgress(ebookFormat)
  const isComic = isComicFormat(ebookFormat)
  const canZoomOut = zoomScale !== null
  const canZoomIn = zoomScale === null || zoomScale < FIXED_LAYOUT_ZOOM_MAX

  return createPortal(
    <div inert={isPlayerFullscreen} className={mergeClasses('safe-px fixed inset-x-0 top-0 bottom-(--media-player-height) z-80 flex flex-col', shellClass)}>
      <header className="flex h-12 shrink-0 items-center gap-3 px-3">
        <button
          type="button"
          className="material-symbols text-2xl opacity-80 hover:opacity-100"
          onClick={() => setShowToc((open) => !open)}
          aria-label={t('ButtonMenu')}
        >
          menu
        </button>
        <button
          type="button"
          className="material-symbols text-2xl opacity-80 hover:opacity-100"
          onClick={() => setShowSettings(true)}
          aria-label={t('HeaderEreaderSettings')}
        >
          settings
        </button>
        {isComic && (
          <button
            type="button"
            className="material-symbols text-2xl opacity-80 hover:opacity-100 disabled:opacity-30"
            disabled={!comicPageInfo?.filename}
            onClick={() => foliateRef.current?.downloadCurrentComicPage()}
            aria-label={t('LabelDownload')}
          >
            download
          </button>
        )}
        <h1 className="hidden min-w-0 flex-1 truncate text-sm font-semibold sm:block">{title}</h1>
        {isComic && comicPageInfo && (
          <span className="shrink-0 text-sm font-medium tabular-nums opacity-80">
            {t('LabelPaginationPageXOfY', { 0: comicPageInfo.pageIndex + 1, 1: comicPageInfo.totalPages })}
          </span>
        )}
        <div className="grow" />
        {supportsFixedLayoutZoom && (
          <>
            <button
              type="button"
              className="material-symbols text-2xl opacity-80 hover:opacity-100 disabled:opacity-30"
              disabled={!canZoomOut}
              onClick={() => foliateRef.current?.zoomOut()}
            >
              zoom_out
            </button>
            <button
              type="button"
              className="material-symbols text-2xl opacity-80 hover:opacity-100 disabled:opacity-30"
              disabled={!canZoomIn}
              onClick={() => foliateRef.current?.zoomIn()}
            >
              zoom_in
            </button>
          </>
        )}
        <button type="button" className="material-symbols text-2xl opacity-80 hover:opacity-100" onClick={handleCloseRequest} aria-label={t('ButtonClose')}>
          close
        </button>
      </header>
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <button
          type="button"
          className="hidden w-16 shrink-0 items-center justify-center opacity-50 transition-opacity hover:opacity-100 disabled:pointer-events-none disabled:opacity-20 sm:flex"
          onMouseDown={(event) => event.preventDefault()}
          onClick={goLeft}
          disabled={isLoading}
          aria-label={t('ButtonPrevious')}
        >
          <span className="material-symbols text-5xl opacity-80">chevron_left</span>
        </button>
        <div className="relative min-h-0 min-w-0 flex-1">
          <FoliateView
            key={`${libraryItemId}-${fileId ?? 'primary'}-${keepProgress}-${readAlong ? 'ra' : 'std'}`}
            ref={foliateRef}
            libraryItemId={libraryItemId}
            ebookFormat={ebookFormat}
            epubsAllowScriptedContent={epubsAllowScriptedContent}
            fileId={fileId}
            keepProgress={keepProgress}
            readAlong={readAlong}
            title={title}
            savedEbookLocation={savedEbookLocation}
            savedEbookProgress={savedEbookProgress}
            settings={settings}
            onZoomChange={setZoomScale}
            onComicPageChange={setComicPageInfo}
            onTocReady={setToc}
            onClose={handleCloseRequest}
            onError={handleError}
            onLoading={setIsLoading}
            onDownloadProgress={setDownloadProgress}
            onFragmentClick={readAlong ? handleFragmentClick : undefined}
          />
          {isLoading && (
            <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-2">
              <LoadingIndicator
                label={downloadProgress !== null ? t('MessageDownloadingPercent', { 0: String(downloadProgress) }) : t('MessagePleaseWait')}
                variant="inline"
              />
            </div>
          )}
          {!isLoading && (
            <button
              type="button"
              className="absolute inset-y-0 left-0 z-10 w-1/3 sm:hidden"
              onMouseDown={(event) => event.preventDefault()}
              onClick={goLeft}
              aria-label={t('ButtonPrevious')}
            />
          )}
          {!isLoading && <button type="button" className="absolute inset-y-0 right-0 z-10 w-1/3 sm:hidden" onClick={goRight} aria-label={t('ButtonNext')} />}
        </div>
        <button
          type="button"
          className="hidden w-16 shrink-0 items-center justify-center opacity-50 transition-opacity hover:opacity-100 disabled:pointer-events-none disabled:opacity-20 sm:flex"
          onMouseDown={(event) => event.preventDefault()}
          onClick={goRight}
          disabled={isLoading}
          aria-label={t('ButtonNext')}
        >
          <span className="material-symbols text-5xl opacity-80">chevron_right</span>
        </button>

        <EreaderTocDrawer
          isOpen={showToc}
          shellClass={shellClass}
          items={toc}
          supportsSearch={supportsSearch}
          searchQuery={searchQuery}
          searchResults={searchResults}
          isSearchMode={isSearchMode}
          isSearchPending={isSearchPending}
          searchProgress={searchProgress}
          onSearch={handleSearch}
          onClose={handleCloseToc}
          onGoTo={handleGoToChapter}
          onGoToSearchResult={handleGoToSearchResult}
          theme={settings.theme}
        />
      </main>

      {readAlong && (
        <footer className="border-border bg-primary/95 flex shrink-0 flex-col gap-1.5 border-t px-3 py-2 text-white">
          <audio ref={audioRef} className="hidden" preload="metadata" />
          <div className="flex items-center gap-2">
            <span className="w-12 text-end font-mono text-xs tabular-nums opacity-80">{formatDurationClock(globalTime)}</span>
            <input
              type="range"
              min={0}
              max={overlaySync?.totalDuration || 1}
              step={0.5}
              value={Math.min(globalTime, overlaySync?.totalDuration || 1)}
              onChange={(e) => seekToGlobalTime(Number(e.target.value))}
              aria-label={t('LabelReadAlongScrubber')}
              className="accent-accent h-1.5 flex-1 cursor-pointer"
            />
            <span className="w-12 font-mono text-xs tabular-nums opacity-80">{formatDurationClock(overlaySync?.totalDuration || 0)}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="material-symbols rounded p-1 text-xl hover:bg-white/10 disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => {
                  const prev = overlaySync?.getPrevChapter(globalTime, readAlongChapters, true)
                  if (prev) seekToGlobalTime(prev.start)
                }}
                aria-label={t('ButtonPreviousChapter')}
              >
                skip_previous
              </button>
              <button
                type="button"
                className="material-symbols rounded p-1 text-xl hover:bg-white/10 disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => seekToGlobalTime(globalTime - 15)}
                aria-label={t('ButtonJumpBackward')}
              >
                replay_10
              </button>
              <button
                type="button"
                className="bg-accent text-primary flex h-9 w-9 items-center justify-center rounded-full shadow hover:opacity-90 disabled:opacity-40"
                disabled={!overlaySync?.hasEmbeddedAudio}
                onClick={togglePlayPause}
                aria-label={isPlaying ? t('ButtonPause') : t('ButtonPlay')}
              >
                <span className="material-symbols fill text-2xl">{isPlaying ? 'pause' : 'play_arrow'}</span>
              </button>
              <button
                type="button"
                className="material-symbols rounded p-1 text-xl hover:bg-white/10 disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => seekToGlobalTime(globalTime + 15)}
                aria-label={t('ButtonJumpForward')}
              >
                forward_10
              </button>
              <button
                type="button"
                className="material-symbols rounded p-1 text-xl hover:bg-white/10 disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => {
                  const next = overlaySync?.getNextChapter(globalTime, readAlongChapters, true)
                  if (next) seekToGlobalTime(next.start)
                }}
                aria-label={t('ButtonNextChapter')}
              >
                skip_next
              </button>
            </div>

            {readAlongChapters.length > 0 && (
              <select
                value={currentChapterInfo?.index ?? 0}
                onChange={(e) => {
                  const ch = readAlongChapters[Number(e.target.value)]
                  if (ch) seekToGlobalTime(ch.start)
                }}
                aria-label={t('HeaderChapters')}
                className="border-border bg-bg max-w-56 truncate rounded border px-2 py-1 text-xs text-white"
              >
                {readAlongChapters.map((ch) => (
                  <option key={ch.index} value={ch.index}>
                    {ch.title}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleCycleSpeed}
                className="border-border rounded border px-2 py-1 font-mono hover:bg-white/10"
                aria-label={t('LabelPlaybackSpeed')}
              >
                {playbackRate}x
              </button>
              <div className="hidden items-center gap-1 sm:flex">
                <button
                  type="button"
                  onClick={() => void handleAdjustOffset(-250)}
                  className="border-border rounded border px-1.5 py-0.5 hover:bg-white/10"
                  aria-label={t('ButtonSyncOffsetDecrease')}
                >
                  -
                </button>
                <span className="font-mono text-xs opacity-80">{audioOffsetMs}ms</span>
                <button
                  type="button"
                  onClick={() => void handleAdjustOffset(250)}
                  className="border-border rounded border px-1.5 py-0.5 hover:bg-white/10"
                  aria-label={t('ButtonSyncOffsetIncrease')}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </footer>
      )}

      <EreaderSettingsModal
        isOpen={showSettings}
        ebookFormat={ebookFormat}
        settings={settings}
        onChange={updateSettings}
        onClose={() => setShowSettings(false)}
      />
    </div>,
    document.body
  )
}
