export interface Epub3Cue {
  id: number
  spineIndex: number
  textHref: string
  fragmentId?: string | null
  globalStart: number
  globalEnd: number
  audioTrackIndex?: number
  clipBegin?: number
  clipEnd?: number
}

export interface Epub3AudioTrack {
  index: number
  href?: string
  mimeType?: string
  startOffset: number
  duration: number
  existsInArchive?: boolean
}

export interface Epub3Chapter {
  spineIndex: number
  textHref: string
  title?: string
  start: number
  end: number
  cueCount?: number
}

export interface Epub3ChapterMapEntry {
  smilSpineIndex: number
  offset: number
}

export interface Epub3Manifest {
  hasMediaOverlays?: boolean
  hasEmbeddedAudio?: boolean
  hasAudiobookAudio?: boolean
  audiobookDuration?: number
  audiobookChapters?: Array<{ id?: number; title?: string; start: number; end: number }>
  syncMode?: 'auto' | 'embedded' | 'audiobook'
  cues?: Epub3Cue[]
  audioTracks?: Epub3AudioTrack[]
  chapters?: Epub3Chapter[]
  totalDuration?: number
  activeClass?: string | null
  audioOffset?: number
  chapterMap?: Epub3ChapterMapEntry[]
  source?: string
}

export interface Epub3EnrichedChapter {
  index: number
  spineIndex: number
  textHref: string
  title: string
  start: number
  end: number
  cueCount?: number
}

export interface TocLikeItem {
  href?: string
  label?: string
  title?: string
  subitems?: TocLikeItem[]
}

/**
 * Normalize an EPUB internal href for consistent comparison between
 * SMIL text targets and foliate-js spine section hrefs.
 */
export function normalizeHref(href?: string | null): string {
  if (!href || typeof href !== 'string') return ''
  let clean = href.split('#')[0].split('?')[0].replace(/\\/g, '/').trim()
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // Keep original if malformed percent encoding
  }
  const parts: string[] = []
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.length) parts.pop()
    } else {
      parts.push(part)
    }
  }
  return parts.join('/').toLowerCase()
}

function hrefBasename(normalizedHref: string): string {
  if (!normalizedHref) return ''
  const idx = normalizedHref.lastIndexOf('/')
  return idx >= 0 ? normalizedHref.slice(idx + 1) : normalizedHref
}

/**
 * Sanitize a CSS class name from OPF metadata so classList.add/remove never throws DOMException.
 */
export function sanitizeCssClass(rawClass?: string | null): string {
  if (!rawClass || typeof rawClass !== 'string') return 'abs-epub3-active'
  const firstToken = rawClass.trim().split(/\s+/)[0]
  return /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(firstToken) ? firstToken : 'abs-epub3-active'
}

/**
 * Pure synchronization helper for EPUB3 Media Overlays (SMIL cues).
 * Handles O(log N) time->cue lookup, O(1) fragment->cue lookup,
 * audio sync offset & per-chapter offsets, and embedded track mapping.
 */
export default class Epub3OverlaySync {
  manifest: Epub3Manifest
  cues: Epub3Cue[]
  audioTracks: Epub3AudioTrack[]
  chapters: Epub3Chapter[]
  totalDuration: number
  activeClass: string
  audioOffset: number
  chapterMap: Epub3ChapterMapEntry[]

  private chapterOffsetBySpine = new Map<number, number>()
  private cueByExactKey = new Map<string, Epub3Cue>()
  private cueByBasenameKey = new Map<string, Epub3Cue>()
  private cuesByHref = new Map<string, Epub3Cue[]>()

  constructor(manifest: Epub3Manifest = {}) {
    this.manifest = manifest || {}
    this.cues = Array.isArray(manifest?.cues) ? manifest.cues : []
    this.audioTracks = Array.isArray(manifest?.audioTracks) ? manifest.audioTracks : []
    this.chapters = Array.isArray(manifest?.chapters) ? manifest.chapters : []
    this.totalDuration = Number(manifest?.totalDuration) || 0
    this.activeClass = sanitizeCssClass(manifest?.activeClass)
    this.audioOffset = Number(manifest?.audioOffset) || 0
    this.chapterMap = Array.isArray(manifest?.chapterMap) ? manifest.chapterMap : []

    for (const entry of this.chapterMap) {
      if (entry && Number.isInteger(entry.smilSpineIndex) && Number.isFinite(Number(entry.offset))) {
        this.chapterOffsetBySpine.set(entry.smilSpineIndex, Number(entry.offset))
      }
    }

    for (const cue of this.cues) {
      const normHref = normalizeHref(cue.textHref)
      const base = hrefBasename(normHref)
      const existing = this.cuesByHref.get(normHref)
      if (existing) {
        existing.push(cue)
      } else {
        this.cuesByHref.set(normHref, [cue])
      }

      if (cue.fragmentId) {
        const exactKey = `${normHref}#${cue.fragmentId}`
        if (!this.cueByExactKey.has(exactKey)) {
          this.cueByExactKey.set(exactKey, cue)
        }
        const baseKey = `${base}#${cue.fragmentId}`
        if (!this.cueByBasenameKey.has(baseKey)) {
          this.cueByBasenameKey.set(baseKey, cue)
        }
      }
    }
  }

  get hasCues(): boolean {
    return this.cues.length > 0
  }

  get hasEmbeddedAudio(): boolean {
    return this.audioTracks.length > 0 && this.audioTracks.every((t) => t.existsInArchive !== false)
  }

  setAudioOffset(offsetSeconds: number) {
    const num = Number(offsetSeconds)
    if (Number.isFinite(num)) {
      this.audioOffset = Number(num.toFixed(3))
    }
  }

  getOffsetForSpine(spineIndex: number | null = null): number {
    if (spineIndex !== null && this.chapterOffsetBySpine.has(spineIndex)) {
      return this.audioOffset + (this.chapterOffsetBySpine.get(spineIndex) ?? 0)
    }
    return this.audioOffset
  }

  toSmilTime(audioTime: number, applyOffset = true): number {
    const t = Number(audioTime)
    if (!Number.isFinite(t)) return 0
    return Math.max(0, applyOffset ? t + this.audioOffset : t)
  }

  getAudioTimeForCue(cue: Epub3Cue | null, applyOffset = true): number {
    if (!cue) return 0
    const offset = applyOffset ? this.getOffsetForSpine(cue.spineIndex) : 0
    return Math.max(0, Number((cue.globalStart - offset).toFixed(3)))
  }

  findCueAtTime(audioTime: number, applyOffset = true): Epub3Cue | null {
    if (!this.cues.length) return null
    const rawTime = Math.max(0, Number(audioTime) || 0)

    if (applyOffset && this.chapterOffsetBySpine.size > 0) {
      let matched = this.cues[0]
      for (let i = 0; i < this.cues.length; i++) {
        const cue = this.cues[i]
        const offset = this.getOffsetForSpine(cue.spineIndex)
        const cueAudioStart = Math.max(0, cue.globalStart - offset)
        const cueAudioEnd = Math.max(cueAudioStart, cue.globalEnd - offset)
        if (rawTime >= cueAudioStart && rawTime < cueAudioEnd) {
          return cue
        }
        if (rawTime >= cueAudioStart) {
          matched = cue
        }
      }
      return matched
    }

    const smilTime = this.toSmilTime(rawTime, applyOffset)

    let low = 0
    let high = this.cues.length - 1
    let candidate = -1

    while (low <= high) {
      const mid = (low + high) >> 1
      const cue = this.cues[mid]
      if (smilTime < cue.globalStart) {
        high = mid - 1
      } else if (cue.globalEnd > cue.globalStart && smilTime >= cue.globalEnd) {
        candidate = mid
        low = mid + 1
      } else if (cue.globalEnd <= cue.globalStart && smilTime > cue.globalStart) {
        candidate = mid
        low = mid + 1
      } else {
        return cue
      }
    }

    if (candidate >= 0) {
      const prevCue = this.cues[candidate]
      const nextCue = this.cues[candidate + 1]
      if (!nextCue || smilTime < nextCue.globalStart) {
        return prevCue
      }
      return nextCue
    }

    return smilTime <= this.cues[0].globalStart ? this.cues[0] : this.cues[this.cues.length - 1]
  }

  findCueByFragment(sectionHref: string, fragmentId: string): Epub3Cue | null {
    if (!fragmentId) return null
    const normHref = normalizeHref(sectionHref)
    const exact = this.cueByExactKey.get(`${normHref}#${fragmentId}`)
    if (exact) return exact

    const base = hrefBasename(normHref)
    return this.cueByBasenameKey.get(`${base}#${fragmentId}`) || null
  }

  findFirstCueForSection(sectionHref: string): Epub3Cue | null {
    const normHref = normalizeHref(sectionHref)
    const list = this.cuesByHref.get(normHref)
    if (list && list.length) return list[0]
    const base = hrefBasename(normHref)
    for (const [key, cues] of this.cuesByHref.entries()) {
      if (hrefBasename(key) === base && cues.length) {
        return cues[0]
      }
    }
    return null
  }

  findTrackAtTime(globalTime: number): { track: Epub3AudioTrack; localTime: number } | null {
    const playableTracks = this.audioTracks.filter((t) => t.existsInArchive !== false)
    if (!playableTracks.length) return null
    const t = Math.max(0, Number(globalTime) || 0)

    for (let i = 0; i < playableTracks.length; i++) {
      const track = playableTracks[i]
      const trackEnd = track.startOffset + track.duration
      if (t < trackEnd || i === playableTracks.length - 1) {
        const localTime = Math.max(0, Math.min(track.duration || Infinity, t - track.startOffset))
        return { track, localTime }
      }
    }
    return null
  }

  getNextCue(currentCue: Epub3Cue | null): Epub3Cue | null {
    if (!this.cues.length) return null
    if (!currentCue) return this.cues[0]
    const nextIdx = currentCue.id + 1
    return nextIdx < this.cues.length ? this.cues[nextIdx] : null
  }

  getPrevCue(currentCue: Epub3Cue | null): Epub3Cue | null {
    if (!this.cues.length) return null
    if (!currentCue) return this.cues[0]
    const prevIdx = Math.max(0, currentCue.id - 1)
    return this.cues[prevIdx]
  }

  getChaptersWithTitles(tocChapters: TocLikeItem[] = []): Epub3EnrichedChapter[] {
    const titleByHref = new Map<string, string>()
    const titleByBase = new Map<string, string>()

    const walkToc = (items?: TocLikeItem[]) => {
      if (!Array.isArray(items)) return
      for (const item of items) {
        const title = item?.title || item?.label
        if (item?.href && title) {
          const norm = normalizeHref(item.href)
          const base = hrefBasename(norm)
          if (norm && !titleByHref.has(norm)) titleByHref.set(norm, title)
          if (base && !titleByBase.has(base)) titleByBase.set(base, title)
        }
        if (Array.isArray(item?.subitems) && item.subitems.length) {
          walkToc(item.subitems)
        }
      }
    }
    walkToc(tocChapters)

    return this.chapters.map((ch, idx) => {
      const norm = normalizeHref(ch.textHref)
      const base = hrefBasename(norm)
      const matchedTitle = titleByHref.get(norm) || titleByBase.get(base) || ch.title || `Chapter ${idx + 1}`
      return {
        index: idx,
        spineIndex: ch.spineIndex,
        textHref: ch.textHref,
        title: matchedTitle,
        start: ch.start,
        end: ch.end,
        cueCount: ch.cueCount
      }
    })
  }

  findChapterAtTime<T extends { start: number; end: number }>(
    audioTime: number,
    chaptersList?: T[] | null,
    applyOffset = false
  ): { chapter: T; index: number } | null {
    const list = (Array.isArray(chaptersList) && chaptersList.length ? chaptersList : this.chapters) as T[]
    if (!list.length) return null
    const t = this.toSmilTime(audioTime, applyOffset)

    for (let i = 0; i < list.length; i++) {
      const ch = list[i]
      const next = list[i + 1]
      if (t >= ch.start && (t < ch.end || (next && t < next.start))) {
        return { chapter: ch, index: i }
      }
    }
    if (t < list[0].start) return { chapter: list[0], index: 0 }
    return { chapter: list[list.length - 1], index: list.length - 1 }
  }

  getNextChapter<T extends { start: number; end: number }>(audioTime: number, chaptersList?: T[] | null, applyOffset = false): T | null {
    const list = (Array.isArray(chaptersList) && chaptersList.length ? chaptersList : this.chapters) as T[]
    if (!list.length) return null
    const current = this.findChapterAtTime(audioTime, list, applyOffset)
    if (!current) return list[0]
    return current.index + 1 < list.length ? list[current.index + 1] : null
  }

  getPrevChapter<T extends { start: number; end: number }>(
    audioTime: number,
    chaptersList?: T[] | null,
    applyOffset = false,
    restartThresholdSeconds = 3
  ): T | null {
    const list = (Array.isArray(chaptersList) && chaptersList.length ? chaptersList : this.chapters) as T[]
    if (!list.length) return null
    const t = this.toSmilTime(audioTime, applyOffset)
    const current = this.findChapterAtTime(audioTime, list, applyOffset)
    if (!current) return list[0]
    if (t - current.chapter.start > restartThresholdSeconds) {
      return current.chapter
    }
    return current.index > 0 ? list[current.index - 1] : list[0]
  }

  getProgressForTime(globalTime: number): number {
    if (!this.totalDuration || this.totalDuration <= 0) return 0
    return Math.max(0, Math.min(1, (Number(globalTime) || 0) / this.totalDuration))
  }
}
