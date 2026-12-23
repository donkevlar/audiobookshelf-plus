'use client'

import { syncLocalPlaybackSessionAction, updateItemEpub3SyncAction, updateReadAlongProgressAction } from '@/app/actions/epub3Actions'
import EreaderSettingsModal from '@/components/ereader/EreaderSettingsModal'
import EreaderTocDrawer from '@/components/ereader/EreaderTocDrawer'
import type { FoliateSearchSection } from '@/components/ereader/foliate'
import FoliateView, { type FoliateViewHandle } from '@/components/ereader/FoliateView'
import LoadingIndicator from '@/components/ui/LoadingIndicator'
import { useMediaContext } from '@/contexts/MediaContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useEreaderSettings } from '@/hooks/useEreaderSettings'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { withBasePath } from '@/lib/basePath'
import type { ComicPageInfo } from '@/lib/ereader/ereaderComicDownload'
import { isComicFormat, usesPageBasedProgress } from '@/lib/ereader/ereaderEbook'
import { FIXED_LAYOUT_ZOOM_MAX } from '@/lib/ereader/ereaderFixedLayoutZoom'
import { EREADER_THEME_SHELL_CLASS, parseReadAlongSpeedPresets, supportsReflowableSettings } from '@/lib/ereader/ereaderSettings'
import type { EreaderTocItem } from '@/lib/ereader/ereaderToc'
import Epub3OverlaySync, { type Epub3Cue, type Epub3EnrichedChapter, type Epub3Manifest } from '@/lib/ereader/Epub3OverlaySync'
import { mergeClasses } from '@/lib/merge-classes'
import { getPlayerProgress, subscribePlayerProgress } from '@/lib/player/playerProgressStore'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

function formatLocalYyyyMmDd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function generateSessionUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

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
  const { userCanUpdate } = useUser()
  const { isPlayerFullscreen, isStreaming, isPlaying: isMediaPlaying, playerControls } = useMediaContext()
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
  const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null)
  const [playbackRate, setPlaybackRate] = useState(() => {
    if (typeof window === 'undefined') return 1
    try {
      const saved = Number(localStorage.getItem('epub3PlaybackRate'))
      return Number.isFinite(saved) && saved >= 0.5 && saved <= 3 ? Number(saved.toFixed(2)) : 1
    } catch {
      return 1
    }
  })
  const [audioOffsetMs, setAudioOffsetMs] = useState(0)
  const [autoFollowEnabled, setAutoFollowEnabled] = useState(true)
  const [audioSource, setAudioSource] = useState<'embedded' | 'audiobook'>('embedded')
  const [showSpeedMenu, setShowSpeedMenu] = useState(false)
  const [showChapterMenu, setShowChapterMenu] = useState(false)
  const highlightSpokenEnabled = settings.readAlongHighlight !== false
  const useChapterTrack = settings.readAlongChapterTrack !== false
  const speedPresets = useMemo(() => parseReadAlongSpeedPresets(settings.readAlongSpeedPresets), [settings.readAlongSpeedPresets])
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const activeTrackIndexRef = useRef<number | null>(null)
  const activeCueRef = useRef<Epub3Cue | null>(null)
  const totalListenedRef = useRef(0)
  const lastReportedListenedRef = useRef(0)
  const sessionStartRef = useRef<number>(Date.now())
  const sessionIdRef = useRef<string>(generateSessionUuid())
  const sessionDateRef = useRef<string>(formatLocalYyyyMmDd(new Date()))
  const seekSeqRef = useRef(0)
  const showSettingsRef = useRef(showSettings)
  const showTocRef = useRef(showToc)
  const showSpeedMenuRef = useRef(showSpeedMenu)
  const showChapterMenuRef = useRef(showChapterMenu)
  const foliateRef = useRef<FoliateViewHandle>(null)
  const searchRequestIdRef = useRef(0)

  showSpeedMenuRef.current = showSpeedMenu
  showChapterMenuRef.current = showChapterMenu

  const isAudiobookStreaming = isStreaming(libraryItemId)
  const isAudiobookActive = audioSource === 'audiobook'
  const effectiveIsPlaying = isAudiobookActive ? isMediaPlaying(libraryItemId) : isPlaying
  const applyOffset = isAudiobookActive
  const canSwitchAudioSource = Boolean(overlaySync?.hasEmbeddedAudio && overlaySync?.manifest?.hasAudiobookAudio)
  const effectiveTotalDuration = isAudiobookActive
    ? overlaySync?.manifest?.audiobookDuration || overlaySync?.totalDuration || 0
    : overlaySync?.totalDuration || 0

  // Fetch EPUB3 SMIL manifest when in Read-Along mode
  useEffect(() => {
    if (!isOpen || !readAlong) {
      setOverlaySync(null)
      setIsPlaying(false)
      activeTrackIndexRef.current = null
      activeCueRef.current = null
      return
    }

    let cancelled = false
    sessionStartRef.current = Date.now()
    sessionIdRef.current = generateSessionUuid()
    sessionDateRef.current = formatLocalYyyyMmDd(new Date())
    totalListenedRef.current = 0
    lastReportedListenedRef.current = 0

    const loadManifest = async () => {
      try {
        const res = await fetch(withBasePath(`/internal-api/items/${libraryItemId}/epub3/manifest`), {
          credentials: 'include'
        })
        if (!res.ok) return
        const manifest = (await res.json()) as Epub3Manifest
        if (cancelled) return
        const sync = new Epub3OverlaySync(manifest)
        // Check localStorage offset fallback for non-admin users
        try {
          const localOffset = Number(localStorage.getItem(`epub3Offset-${libraryItemId}`))
          if (!sync.audioOffset && Number.isFinite(localOffset) && localOffset !== 0) {
            sync.setAudioOffset(localOffset)
          }
        } catch {
          // ignore
        }
        setOverlaySync(sync)
        setAudioOffsetMs(Math.round((sync.audioOffset || 0) * 1000))

        // Determine initial audio source from manifest & current playback state
        const preferAudiobook =
          (isStreaming(libraryItemId) && manifest.hasAudiobookAudio) ||
          (!sync.hasEmbeddedAudio && manifest.hasAudiobookAudio) ||
          (manifest.syncMode === 'audiobook' && manifest.hasAudiobookAudio)
        setAudioSource(preferAudiobook ? 'audiobook' : 'embedded')

        // Highlight resumed cue immediately on open
        const resumePos = preferAudiobook && isStreaming(libraryItemId) ? getPlayerProgress().currentTime : (savedCurrentTime ?? 0)
        if (resumePos > 0 && sync.hasCues) {
          setGlobalTime(resumePos)
          const cue = sync.findCueAtTime(resumePos, !!preferAudiobook)
          if (cue) {
            activeCueRef.current = cue
            foliateRef.current?.highlightReadAlongFragment(cue.textHref, cue.fragmentId, sync.activeClass, {
              highlightEnabled: settings.readAlongHighlight !== false,
              autoFollow: true
            })
          }
        }
      } catch (err) {
        console.error('[EreaderOverlay] Failed to load EPUB3 manifest:', err)
      }
    }

    void loadManifest()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, libraryItemId, readAlong])

  const readAlongChapters = useMemo<Epub3EnrichedChapter[]>(() => {
    if (!overlaySync) return []
    if (isAudiobookActive && overlaySync.manifest?.audiobookChapters?.length) {
      return overlaySync.manifest.audiobookChapters.map((ch, idx) => ({
        index: idx,
        spineIndex: idx,
        textHref: '',
        title: ch.title || `Chapter ${idx + 1}`,
        start: ch.start,
        end: ch.end
      }))
    }
    return overlaySync.getChaptersWithTitles(toc)
  }, [isAudiobookActive, overlaySync, toc])

  const displayedTime = scrubPreviewTime ?? globalTime

  const currentChapterInfo = useMemo(() => {
    if (!overlaySync || !readAlongChapters.length) return null
    return overlaySync.findChapterAtTime(displayedTime, readAlongChapters, applyOffset)
  }, [applyOffset, displayedTime, overlaySync, readAlongChapters])

  const syncHighlightForTime = useCallback(
    (timeSeconds: number, force = false) => {
      if (!overlaySync) return
      const cue: Epub3Cue | null = overlaySync.findCueAtTime(timeSeconds, applyOffset)
      if (!cue || (!force && cue.id === activeCueRef.current?.id)) return
      activeCueRef.current = cue
      foliateRef.current?.highlightReadAlongFragment(cue.textHref, cue.fragmentId, overlaySync.activeClass, {
        highlightEnabled: highlightSpokenEnabled,
        autoFollow: autoFollowEnabled
      })
    },
    [applyOffset, autoFollowEnabled, highlightSpokenEnabled, overlaySync]
  )

  // Sync spoken highlight whenever persisted readAlongHighlight setting toggles
  useEffect(() => {
    if (!readAlong || !overlaySync) return
    if (!highlightSpokenEnabled) {
      foliateRef.current?.clearReadAlongHighlight()
    } else if (activeCueRef.current) {
      foliateRef.current?.highlightReadAlongFragment(activeCueRef.current.textHref, activeCueRef.current.fragmentId, overlaySync.activeClass, {
        highlightEnabled: true,
        autoFollow: false
      })
    }
  }, [highlightSpokenEnabled, overlaySync, readAlong])

  const handleToggleHighlight = useCallback(() => {
    updateSettings({ readAlongHighlight: !highlightSpokenEnabled })
  }, [highlightSpokenEnabled, updateSettings])

  const handleSetPlaybackRate = useCallback((rate: number) => {
    const clamped = Number(Math.max(0.5, Math.min(3, rate)).toFixed(2))
    setPlaybackRate(clamped)
    if (audioRef.current) {
      audioRef.current.playbackRate = clamped
    }
    try {
      localStorage.setItem('epub3PlaybackRate', String(clamped))
    } catch {
      // ignore storage errors
    }
  }, [])

  const reportReadAlongSession = useCallback(
    async (currentPos: number, forceProgress = false) => {
      if (!readAlong || !keepProgress || !overlaySync || isAudiobookActive) return
      const delta = totalListenedRef.current - lastReportedListenedRef.current
      if (!forceProgress && delta < 2) return
      const duration = overlaySync.totalDuration || 0
      const now = new Date()
      const todayStr = formatLocalYyyyMmDd(now)
      if (todayStr !== sessionDateRef.current) {
        sessionDateRef.current = todayStr
        sessionIdRef.current = generateSessionUuid()
        sessionStartRef.current = Date.now()
        totalListenedRef.current = 0
        lastReportedListenedRef.current = 0
      }
      const timeListening = Math.round(totalListenedRef.current)
      lastReportedListenedRef.current = totalListenedRef.current
      const progress = duration > 0 ? Math.max(0, Math.min(1, currentPos / duration)) : 0
      const isFinished = duration > 0 && currentPos >= duration - 2

      try {
        if (timeListening >= 2) {
          await syncLocalPlaybackSessionAction({
            id: sessionIdRef.current,
            libraryId: libraryId || '',
            libraryItemId,
            mediaType: 'book',
            displayTitle: title,
            duration,
            playMethod: 0,
            mediaPlayer: 'epub3-read-along',
            date: todayStr,
            dayOfWeek: now.toLocaleDateString('en-US', { weekday: 'long' }),
            timeListening,
            startTime: savedCurrentTime ?? 0,
            currentTime: currentPos,
            startedAt: sessionStartRef.current,
            updatedAt: Date.now()
          })
        } else if (duration > 0 && forceProgress) {
          await updateReadAlongProgressAction(libraryItemId, {
            duration,
            currentTime: currentPos,
            progress,
            isFinished
          })
        }
      } catch {
        // Non-fatal
      }
    },
    [isAudiobookActive, keepProgress, libraryId, libraryItemId, overlaySync, readAlong, savedCurrentTime, title]
  )

  const seekToGlobalTime = useCallback(
    (targetTime: number, autoPlay?: boolean) => {
      if (!overlaySync) return
      const clamped = Math.max(0, Math.min(effectiveTotalDuration || Infinity, targetTime))

      if (isAudiobookActive) {
        if (isAudiobookStreaming) {
          playerControls.seek(clamped)
          if (autoPlay && !isMediaPlaying(libraryItemId)) {
            playerControls.playPause()
          }
        }
        setGlobalTime(clamped)
        syncHighlightForTime(clamped, true)
        return
      }

      if (!audioRef.current) return
      const trackInfo = overlaySync.findTrackAtTime(clamped)
      if (!trackInfo) return

      const audio = audioRef.current
      const trackUrl = withBasePath(`/internal-api/items/${libraryItemId}/epub3/audio/${trackInfo.track.index}`)
      const mySeq = ++seekSeqRef.current

      if (activeTrackIndexRef.current !== trackInfo.track.index) {
        activeTrackIndexRef.current = trackInfo.track.index
        audio.src = trackUrl
        audio.playbackRate = playbackRate
        const onLoaded = () => {
          if (seekSeqRef.current !== mySeq) return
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
      syncHighlightForTime(clamped, true)
    },
    [effectiveTotalDuration, isAudiobookActive, isAudiobookStreaming, isMediaPlaying, isPlaying, libraryItemId, overlaySync, playbackRate, playerControls, syncHighlightForTime]
  )

  const togglePlayPause = useCallback(() => {
    if (!overlaySync) return
    if (isAudiobookActive) {
      if (isAudiobookStreaming) {
        playerControls.playPause()
      }
      return
    }
    if (!audioRef.current) return
    const audio = audioRef.current
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
      void reportReadAlongSession(globalTime, true)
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
  }, [globalTime, isAudiobookActive, isAudiobookStreaming, isPlaying, overlaySync, playbackRate, playerControls, reportReadAlongSession, seekToGlobalTime])

  const handleSwitchAudioSource = useCallback(() => {
    if (!canSwitchAudioSource || !overlaySync) return
    if (audioSource === 'embedded') {
      audioRef.current?.pause()
      setIsPlaying(false)
      void reportReadAlongSession(globalTime, true)
      setAudioSource('audiobook')
      if (isAudiobookStreaming) {
        const currentAudioTime = getPlayerProgress().currentTime
        setGlobalTime(currentAudioTime)
        syncHighlightForTime(currentAudioTime, true)
      }
    } else {
      if (isAudiobookStreaming && isMediaPlaying(libraryItemId)) {
        playerControls.playPause()
      }
      setAudioSource('embedded')
      const targetPos = overlaySync.toSmilTime(globalTime, true)
      seekToGlobalTime(targetPos, false)
    }
  }, [audioSource, canSwitchAudioSource, globalTime, isAudiobookStreaming, isMediaPlaying, libraryItemId, overlaySync, playerControls, reportReadAlongSession, seekToGlobalTime, syncHighlightForTime])

  const handleFragmentClick = useCallback(
    (sectionHref: string, fragmentId: string) => {
      if (!overlaySync) return
      const cue = overlaySync.findCueByFragment(sectionHref, fragmentId)
      if (!cue) return
      const targetTime = overlaySync.getAudioTimeForCue(cue, applyOffset)
      seekToGlobalTime(targetTime, true)
      if (!isAudiobookActive) setIsPlaying(true)
    },
    [applyOffset, isAudiobookActive, overlaySync, seekToGlobalTime]
  )

  const handleJumpPrevCue = useCallback(() => {
    if (!overlaySync) return
    const prev = overlaySync.getPrevCue(activeCueRef.current)
    if (prev) seekToGlobalTime(overlaySync.getAudioTimeForCue(prev, applyOffset))
  }, [applyOffset, overlaySync, seekToGlobalTime])

  const handleJumpNextCue = useCallback(() => {
    if (!overlaySync) return
    const next = overlaySync.getNextCue(activeCueRef.current)
    if (next) seekToGlobalTime(overlaySync.getAudioTimeForCue(next, applyOffset))
  }, [applyOffset, overlaySync, seekToGlobalTime])

  const handleAdjustOffset = useCallback(
    async (deltaMs: number) => {
      if (!overlaySync) return
      const nextMs = audioOffsetMs + deltaMs
      const nextSeconds = Number((nextMs / 1000).toFixed(3))
      setAudioOffsetMs(nextMs)
      overlaySync.setAudioOffset(nextSeconds)
      try {
        localStorage.setItem(`epub3Offset-${libraryItemId}`, String(nextSeconds))
      } catch {
        // ignore
      }
      if (userCanUpdate) {
        try {
          await updateItemEpub3SyncAction(libraryItemId, { audioOffset: nextSeconds })
        } catch {
          // Non-fatal
        }
      }
    },
    [audioOffsetMs, libraryItemId, overlaySync, userCanUpdate]
  )

  // Subscribe to global MediaContext audiobook progress when in Audiobook Audio mode
  useEffect(() => {
    if (!isOpen || !readAlong || !isAudiobookActive || !isAudiobookStreaming || !overlaySync) return
    const syncFromPlayer = () => {
      const pos = getPlayerProgress().currentTime
      setGlobalTime(pos)
      syncHighlightForTime(pos)
    }
    syncFromPlayer()
    return subscribePlayerProgress(syncFromPlayer)
  }, [isAudiobookActive, isAudiobookStreaming, isOpen, overlaySync, readAlong, syncHighlightForTime])

  // Periodic 10s progress & session sync while embedded audio is playing
  const globalTimeRef = useRef(globalTime)
  globalTimeRef.current = globalTime
  const reportSessionRef = useRef(reportReadAlongSession)
  reportSessionRef.current = reportReadAlongSession
  useEffect(() => {
    if (!isOpen || !readAlong || !isPlaying || isAudiobookActive) return
    const timer = setInterval(() => {
      void reportSessionRef.current(globalTimeRef.current)
    }, 10000)
    return () => clearInterval(timer)
  }, [isAudiobookActive, isOpen, isPlaying, readAlong])

  // Ref-backed embedded <audio> listeners to avoid listener churn on state changes
  const syncHighlightRef = useRef(syncHighlightForTime)
  syncHighlightRef.current = syncHighlightForTime
  const seekToGlobalTimeRef = useRef(seekToGlobalTime)
  seekToGlobalTimeRef.current = seekToGlobalTime

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !overlaySync) return

    let lastTick = Date.now()
    const onTimeUpdate = () => {
      const track = overlaySync.audioTracks.find((t) => t.index === activeTrackIndexRef.current)
      if (!track) return
      const now = Date.now()
      if (!audio.paused) {
        totalListenedRef.current += Math.min(2, (now - lastTick) / 1000)
      }
      lastTick = now
      const currentGlobal = track.startOffset + audio.currentTime
      setGlobalTime(currentGlobal)
      syncHighlightRef.current(currentGlobal)
    }

    const onPlay = () => {
      lastTick = Date.now()
      setIsPlaying(true)
    }
    const onPause = () => setIsPlaying(false)
    const onError = () => setIsPlaying(false)

    const onEnded = () => {
      const currentIdx = overlaySync.audioTracks.findIndex((t) => t.index === activeTrackIndexRef.current)
      const nextTrack = currentIdx >= 0 ? overlaySync.audioTracks[currentIdx + 1] : null
      if (nextTrack && nextTrack.existsInArchive !== false) {
        seekToGlobalTimeRef.current(nextTrack.startOffset + 0.01, true)
      } else {
        setIsPlaying(false)
        void reportSessionRef.current(overlaySync.totalDuration, true)
      }
    }

    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('play', onPlay)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('error', onError)
    audio.addEventListener('ended', onEnded)
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('play', onPlay)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('error', onError)
      audio.removeEventListener('ended', onEnded)
    }
  }, [overlaySync])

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

  const handleGoToChapter = useCallback(
    (href: string) => {
      foliateRef.current?.goTo(href)
      if (readAlong && overlaySync) {
        const cue = overlaySync.findFirstCueForSection(href)
        if (cue) {
          seekToGlobalTime(overlaySync.getAudioTimeForCue(cue, applyOffset), false)
        }
      }
    },
    [applyOffset, overlaySync, readAlong, seekToGlobalTime]
  )

  const handleDismissPopovers = useCallback(() => {
    setShowSpeedMenu(false)
    setShowChapterMenu(false)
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
    if (showSpeedMenuRef.current || showChapterMenuRef.current) {
      setShowSpeedMenu(false)
      setShowChapterMenu(false)
      return
    }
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
      void reportReadAlongSession(globalTime, true)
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
            onTogglePlayPause={readAlong ? togglePlayPause : undefined}
            onDismissPopovers={handleDismissPopovers}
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

      {readAlong && overlaySync?.hasCues && (
        <footer className="border-border bg-primary/95 relative flex shrink-0 flex-col gap-1 border-t px-3 py-2 text-white">
          <audio ref={audioRef} className="hidden" preload="metadata" />

          {/* Chapter Picker Popover */}
          {showChapterMenu && readAlongChapters.length > 0 && (
            <div className="border-border bg-primary absolute bottom-full left-1/2 z-50 mb-2 max-h-72 w-80 -translate-x-1/2 overflow-y-auto rounded-lg border p-2 shadow-xl">
              {readAlongChapters.map((ch) => {
                const active = currentChapterInfo?.index === ch.index
                return (
                  <button
                    key={ch.index}
                    type="button"
                    onClick={() => {
                      seekToGlobalTime(ch.start)
                      setShowChapterMenu(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-start text-xs ${
                      active ? 'bg-accent/20 text-accent font-semibold' : 'text-gray-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="truncate">{ch.title}</span>
                    <span className="shrink-0 font-mono opacity-75">{formatDurationClock(ch.start)}</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Speed Popover */}
          {showSpeedMenu && (
            <div className="border-border bg-primary absolute end-3 bottom-full z-50 mb-2 w-60 rounded-lg border p-3 shadow-xl">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {speedPresets.map((speed) => (
                  <button
                    key={speed}
                    type="button"
                    onClick={() => handleSetPlaybackRate(speed)}
                    className={`rounded border px-2 py-1 font-mono text-xs ${
                      Math.abs(playbackRate - speed) < 0.001
                        ? 'bg-info border-info font-semibold text-white'
                        : 'border-white/15 bg-white/5 text-gray-200 hover:bg-white/15'
                    }`}
                  >
                    {speed}x
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                <button
                  type="button"
                  onClick={() => handleSetPlaybackRate(playbackRate - 0.05)}
                  className="rounded bg-white/10 px-2 py-1 font-mono text-xs hover:bg-white/20"
                  aria-label={t('ButtonDecreaseSpeed')}
                >
                  -0.05
                </button>
                <span className="font-mono text-sm font-semibold">{playbackRate}x</span>
                <button
                  type="button"
                  onClick={() => handleSetPlaybackRate(playbackRate + 0.05)}
                  className="rounded bg-white/10 px-2 py-1 font-mono text-xs hover:bg-white/20"
                  aria-label={t('ButtonIncreaseSpeed')}
                >
                  +0.05
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Left: Full 7-button transport controls */}
            <div className="flex items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                className="material-symbols rounded-full p-1 text-xl text-gray-200 hover:bg-white/10 hover:text-white disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => {
                  const prev = overlaySync?.getPrevChapter(globalTime, readAlongChapters, applyOffset)
                  if (prev) seekToGlobalTime(prev.start)
                }}
                aria-label={t('ButtonPreviousChapter')}
                title={t('ButtonPreviousChapter')}
              >
                first_page
              </button>
              <button
                type="button"
                className="material-symbols hidden rounded-full p-1 text-xl text-gray-200 hover:bg-white/10 hover:text-white disabled:opacity-40 sm:inline-flex"
                disabled={!overlaySync}
                onClick={handleJumpPrevCue}
                aria-label={t('ButtonPreviousSentence')}
                title={t('ButtonPreviousSentence')}
              >
                skip_previous
              </button>
              <button
                type="button"
                className="material-symbols rounded-full p-1 text-xl text-gray-200 hover:bg-white/10 hover:text-white disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => seekToGlobalTime(globalTime - 10)}
                aria-label={t('ButtonJumpBackward')}
                title={t('ButtonJumpBackward')}
              >
                replay_10
              </button>
              <button
                type="button"
                className="bg-accent text-primary mx-1 flex h-9 w-9 items-center justify-center rounded-full shadow hover:opacity-90 disabled:opacity-40"
                disabled={isAudiobookActive ? !isAudiobookStreaming : !overlaySync?.hasEmbeddedAudio}
                onClick={togglePlayPause}
                aria-label={effectiveIsPlaying ? t('ButtonPause') : t('ButtonPlay')}
              >
                <span className="material-symbols fill text-2xl">{effectiveIsPlaying ? 'pause' : 'play_arrow'}</span>
              </button>
              <button
                type="button"
                className="material-symbols rounded-full p-1 text-xl text-gray-200 hover:bg-white/10 hover:text-white disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => seekToGlobalTime(globalTime + 10)}
                aria-label={t('ButtonJumpForward')}
                title={t('ButtonJumpForward')}
              >
                forward_10
              </button>
              <button
                type="button"
                className="material-symbols hidden rounded-full p-1 text-xl text-gray-200 hover:bg-white/10 hover:text-white disabled:opacity-40 sm:inline-flex"
                disabled={!overlaySync}
                onClick={handleJumpNextCue}
                aria-label={t('ButtonNextSentence')}
                title={t('ButtonNextSentence')}
              >
                skip_next
              </button>
              <button
                type="button"
                className="material-symbols rounded-full p-1 text-xl text-gray-200 hover:bg-white/10 hover:text-white disabled:opacity-40"
                disabled={!overlaySync}
                onClick={() => {
                  const next = overlaySync?.getNextChapter(globalTime, readAlongChapters, applyOffset)
                  if (next) seekToGlobalTime(next.start)
                }}
                aria-label={t('ButtonNextChapter')}
                title={t('ButtonNextChapter')}
              >
                last_page
              </button>
            </div>

            {/* Center: Chapter/Book timeline scrubber + Chapter picker trigger */}
            <div className="flex min-w-44 flex-1 flex-col items-center">
              {(() => {
                const activeCh = useChapterTrack ? currentChapterInfo?.chapter : null
                const minVal = activeCh ? activeCh.start : 0
                const maxVal = activeCh ? Math.max(activeCh.start + 1, activeCh.end) : effectiveTotalDuration || 1
                const elapsed = Math.max(0, displayedTime - minVal)
                const span = Math.max(1, maxVal - minVal)
                const commitScrub = () => {
                  if (scrubPreviewTime !== null) {
                    const target = scrubPreviewTime
                    setScrubPreviewTime(null)
                    seekToGlobalTime(target)
                  }
                }
                return (
                  <div className="flex w-full max-w-lg items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateSettings({ readAlongChapterTrack: !useChapterTrack })}
                      title={t('LabelToggleChapterTrack')}
                      className="w-12 text-end font-mono text-xs tabular-nums opacity-80 hover:opacity-100"
                    >
                      {formatDurationClock(elapsed)}
                    </button>
                    <div className="relative flex flex-1 items-center">
                      <input
                        type="range"
                        min={minVal}
                        max={maxVal}
                        step={0.5}
                        value={Math.min(maxVal, Math.max(minVal, displayedTime))}
                        onChange={(e) => setScrubPreviewTime(Number(e.target.value))}
                        onPointerUp={commitScrub}
                        onMouseUp={commitScrub}
                        onTouchEnd={commitScrub}
                        onKeyUp={commitScrub}
                        aria-label={t('LabelReadAlongScrubber')}
                        className="relative z-10 h-1.5 w-full cursor-pointer accent-yellow-400"
                      />
                      {!useChapterTrack && readAlongChapters.length > 1 && effectiveTotalDuration > 0 && (
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-0 h-2 -translate-y-1/2">
                          {readAlongChapters.map((ch) => (
                            <span
                              key={ch.index}
                              className="absolute top-0 h-2 w-0.5 bg-white/40"
                              style={{ left: `${Math.min(100, Math.max(0, (ch.start / effectiveTotalDuration) * 100))}%` }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="w-12 font-mono text-xs tabular-nums opacity-80">{formatDurationClock(span)}</span>
                  </div>
                )
              })()}

              {readAlongChapters.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowChapterMenu((v) => !v)
                    setShowSpeedMenu(false)
                  }}
                  className="mt-0.5 flex max-w-xs items-center gap-1 truncate text-xs text-gray-300 hover:text-white"
                >
                  <span className="material-symbols text-sm">format_list_bulleted</span>
                  <span className="truncate">{currentChapterInfo?.chapter.title || t('HeaderChapters')}</span>
                  <span className="material-symbols text-sm">{showChapterMenu ? 'expand_more' : 'expand_less'}</span>
                </button>
              )}
            </div>

            {/* Right: Speed, Highlight, Auto-Follow Text, Audio Source & Offset */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowSpeedMenu((v) => !v)
                  setShowChapterMenu(false)
                }}
                className="rounded border border-white/20 bg-white/5 px-2 py-1 font-mono hover:bg-white/15"
                aria-label={t('LabelPlaybackSpeed')}
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={handleToggleHighlight}
                className={`flex items-center gap-1 rounded border px-2 py-1 transition-colors ${
                  highlightSpokenEnabled
                    ? 'border-yellow-400/70 bg-yellow-500/25 font-medium text-yellow-200'
                    : 'border-white/15 bg-white/5 text-gray-300 hover:bg-white/15'
                }`}
              >
                <span className="material-symbols text-sm">ink_highlighter</span>
                <span className="hidden md:inline">{t('ButtonReadAlongHighlight')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAutoFollowEnabled((prev) => {
                    const next = !prev
                    if (next && overlaySync && activeCueRef.current) {
                      foliateRef.current?.highlightReadAlongFragment(
                        activeCueRef.current.textHref,
                        activeCueRef.current.fragmentId,
                        overlaySync.activeClass,
                        { highlightEnabled: highlightSpokenEnabled, autoFollow: true }
                      )
                    }
                    return next
                  })
                }}
                className={`flex items-center gap-1 rounded border px-2 py-1 transition-colors ${
                  autoFollowEnabled
                    ? 'border-sky-400/70 bg-sky-500/25 font-medium text-sky-200'
                    : 'border-white/15 bg-white/5 text-gray-300 hover:bg-white/15'
                }`}
              >
                <span className="material-symbols text-sm">sync</span>
                <span className="hidden md:inline">{t('ButtonReadAlongAutoFollow')}</span>
              </button>

              {canSwitchAudioSource && (
                <button
                  type="button"
                  onClick={handleSwitchAudioSource}
                  className="flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-gray-200 hover:bg-white/15"
                >
                  <span className="material-symbols text-sm">swap_horiz</span>
                  <span className="hidden lg:inline">
                    {audioSource === 'embedded' ? t('LabelEpub3AudioSource') : t('LabelAudiobookAudioSource')}
                  </span>
                </button>
              )}

              {audioSource === 'audiobook' && (
                <div className="flex items-center gap-1 rounded border border-white/15 bg-white/5 px-1.5 py-0.5">
                  <button
                    type="button"
                    onClick={() => void handleAdjustOffset(-500)}
                    className="px-1 font-mono hover:text-yellow-300"
                    aria-label={t('ButtonSyncOffsetDecrease')}
                  >
                    {'-0.5s'}
                  </button>
                  <span className="font-mono opacity-80">{(audioOffsetMs / 1000).toFixed(1)}s</span>
                  <button
                    type="button"
                    onClick={() => void handleAdjustOffset(500)}
                    className="px-1 font-mono hover:text-yellow-300"
                    aria-label={t('ButtonSyncOffsetIncrease')}
                  >
                    {'+0.5s'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </footer>
      )}

      <EreaderSettingsModal
        isOpen={showSettings}
        ebookFormat={ebookFormat}
        readAlong={readAlong}
        settings={settings}
        onChange={updateSettings}
        onClose={() => setShowSettings(false)}
      />
    </div>,
    document.body
  )
}
