'use client'

import { updateEbookProgressAction } from '@/app/actions/ebookActions'
import type { FoliateRelocateDetail, FoliateRendererElement, FoliateSearchSection, FoliateViewElement } from '@/components/ereader/foliate'
import {
  downloadComicPageImage,
  getComicPageFilename,
  getComicPageImageUrl,
  getComicPageImageUrlFromDoc,
  getComicPageIndex,
  getComicPageInfo,
  type ComicPageInfo
} from '@/lib/ereader/ereaderComicDownload'
import {
  blobToEbookFile,
  isComicFormat,
  parseResumeCfi,
  parseResumePage,
  progressFromRelocate,
  resumeEpubLocation,
  usesPageBasedProgress,
  type EbookProgressUpdate
} from '@/lib/ereader/ereaderEbook'
import { withBasePath } from '@/lib/basePath'
import { FixedLayoutZoomController, getFixedLayoutPageSize } from '@/lib/ereader/ereaderFixedLayoutZoom'
import { attachEpubSecurity } from '@/lib/ereader/ereaderSecurity'
import { applyEreaderSettingsToView, buildReadAlongHighlightCss, type EreaderSettings } from '@/lib/ereader/ereaderSettings'
import { normalizeEreaderToc, type EreaderTocItem } from '@/lib/ereader/ereaderToc'
import { normalizeHref } from '@/lib/ereader/Epub3OverlaySync'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'

interface PendingCueHighlight {
  textHref: string
  fragmentId: string
  activeClass: string
  highlightEnabled: boolean
  autoFollow: boolean
}

function resolveSpineHref(view: FoliateViewElement | null, textHref: string): string {
  const sections = view?.book?.sections
  if (!sections?.length || !textHref) return textHref
  const normTarget = normalizeHref(textHref)
  const targetBase = normTarget.slice(normTarget.lastIndexOf('/') + 1)

  for (const sec of sections) {
    if (!sec?.id) continue
    if (normalizeHref(sec.id) === normTarget) return sec.id
  }
  for (const sec of sections) {
    if (!sec?.id) continue
    const normSec = normalizeHref(sec.id)
    if (normSec.slice(normSec.lastIndexOf('/') + 1) === targetBase) return sec.id
  }
  return textHref
}

/**
 * Determine whether `targetEl` inside a foliate chapter iframe is currently
 * visible on the active page/viewport.
 *
 * Foliate's `<foliate-paginator>` renders an entire chapter into a single
 * multi-column iframe whose `window.innerWidth` spans ALL pages in the chapter,
 * so checking `rect.left < win.innerWidth` always returns true. Instead, check
 * against `renderer`'s exact visible scroll window (`start - size .. end - size`
 * in paginated mode, `start .. end` in scrolled mode), with a screen-space
 * `frameElement` fallback for non-paginator renderers.
 */
function isElementVisibleInRenderer(
  targetEl: Element,
  renderer: FoliateRendererElement | null | undefined,
  containerEl: HTMLElement | null
): boolean {
  const clientRects = Array.from(targetEl.getClientRects()).filter((r) => r.width > 0 && r.height > 0)
  const rect = clientRects[0] || targetEl.getBoundingClientRect()
  if (rect.width <= 0 && rect.height <= 0) return false

  const start = renderer?.start
  const end = renderer?.end
  const size = renderer?.size
  if (typeof start === 'number' && typeof end === 'number' && typeof size === 'number' && size > 0) {
    if (renderer?.scrolled) {
      return rect.bottom > start + 8 && rect.top < end - 8
    }
    const visibleStart = start - size
    const visibleEnd = end - size
    if (renderer?.bookDir === 'rtl' && typeof renderer?.pages === 'number' && renderer.pages > 0) {
      const pxSize = renderer.pages * size
      const mappedLeft = pxSize - rect.right
      const mappedRight = pxSize - rect.left
      return mappedRight > visibleStart + 2 && mappedLeft < visibleEnd - 2
    }
    return rect.right > visibleStart + 2 && rect.left < visibleEnd - 2
  }

  const win = targetEl.ownerDocument?.defaultView
  const frame = win?.frameElement as HTMLElement | null
  if (frame && containerEl) {
    const frameRect = frame.getBoundingClientRect()
    const containerRect = containerEl.getBoundingClientRect()
    const screenLeft = frameRect.left + rect.left
    const screenRight = frameRect.left + rect.right
    const screenTop = frameRect.top + rect.top
    const screenBottom = frameRect.top + rect.bottom
    return (
      screenRight > containerRect.left + 2 &&
      screenLeft < containerRect.right - 2 &&
      screenBottom > containerRect.top + 2 &&
      screenTop < containerRect.bottom - 2
    )
  }

  const vw = win?.innerWidth || 0
  const vh = win?.innerHeight || 0
  return rect.right > 0 && rect.left < vw && rect.bottom > 0 && rect.top < vh
}

const PROGRESS_DEBOUNCE_MS = 2000
const LOADING_INDICATOR_DELAY_MS = 150
const FOLIATE_SEARCH_PREFIX = 'foliate-search:'

async function loadFoliateViewModule() {
  await import('foliate-js/view.js')
}

export interface FoliateViewHandle {
  goLeft: () => void
  goRight: () => void
  goTo: (href: string) => void
  goToSearchResult: (cfi: string) => void
  getToc: () => EreaderTocItem[]
  searchBook: (query: string, onProgress?: (progress: number) => void) => Promise<FoliateSearchSection[]>
  clearSearch: () => void
  zoomIn: () => void
  zoomOut: () => void
  downloadCurrentComicPage: () => void
  highlightReadAlongFragment: (
    textHref: string,
    fragmentId: string | null | undefined,
    activeClass: string,
    options?: { highlightEnabled?: boolean; autoFollow?: boolean }
  ) => void
  clearReadAlongHighlight: () => void
}

interface FoliateViewProps {
  libraryItemId: string
  ebookFormat: string
  epubsAllowScriptedContent: boolean
  fileId?: string
  keepProgress?: boolean
  readAlong?: boolean
  title: string
  savedEbookLocation?: string | number
  savedEbookProgress?: number
  settings: EreaderSettings
  onZoomChange?: (scale: number | null) => void
  onComicPageChange?: (page: ComicPageInfo | null) => void
  onTocReady?: (toc: EreaderTocItem[]) => void
  onClose?: () => void
  onError?: () => void
  onLoading?: (loading: boolean) => void
  onDownloadProgress?: (percent: number | null) => void
  onFragmentClick?: (sectionHref: string, fragmentId: string) => void
  onTogglePlayPause?: () => void
  onDismissPopovers?: () => void
}

const FoliateView = forwardRef<FoliateViewHandle, FoliateViewProps>(function FoliateView(
  {
    libraryItemId,
    ebookFormat,
    epubsAllowScriptedContent,
    fileId,
    keepProgress = true,
    readAlong = false,
    title,
    savedEbookLocation,
    savedEbookProgress,
    settings,
    onZoomChange,
    onComicPageChange,
    onTocReady,
    onClose,
    onError,
    onLoading,
    onDownloadProgress,
    onFragmentClick,
    onTogglePlayPause,
    onDismissPopovers
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<FoliateViewElement | null>(null)
  const contentDocsRef = useRef<Map<Document, string>>(new Map())
  const lastHighlightedElRef = useRef<Element | null>(null)
  const lastHighlightedClassRef = useRef<string>('abs-epub3-active')
  const pendingHighlightRef = useRef<PendingCueHighlight | null>(null)
  const isNavigatingRef = useRef(false)
  const onDownloadProgressRef = useRef(onDownloadProgress)
  const onFragmentClickRef = useRef(onFragmentClick)
  const onTogglePlayPauseRef = useRef(onTogglePlayPause)
  const onDismissPopoversRef = useRef(onDismissPopovers)
  onDownloadProgressRef.current = onDownloadProgress
  onFragmentClickRef.current = onFragmentClick
  onTogglePlayPauseRef.current = onTogglePlayPause
  onDismissPopoversRef.current = onDismissPopovers
  const tocRef = useRef<EreaderTocItem[]>([])
  const onTocReadyRef = useRef(onTocReady)

  onTocReadyRef.current = onTocReady
  const lastSavedLocationRef = useRef<string | number | null>(null)
  const pendingProgressRef = useRef<EbookProgressUpdate | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onCloseRef = useRef(onClose)
  const onErrorRef = useRef(onError)
  const onLoadingRef = useRef(onLoading)
  const zoomCtrlRef = useRef(new FixedLayoutZoomController())
  const onZoomChangeRef = useRef(onZoomChange)
  const onComicPageChangeRef = useRef(onComicPageChange)
  const keepProgressRef = useRef(keepProgress)
  const currentComicPageIndexRef = useRef(-1)

  keepProgressRef.current = keepProgress
  const currentComicImageUrlRef = useRef<string | null>(null)
  const isReadyRef = useRef(false)
  const pageBased = usesPageBasedProgress(ebookFormat)
  const isComic = isComicFormat(ebookFormat)
  const isCbr = ebookFormat.toLowerCase() === 'cbr'

  onCloseRef.current = onClose
  onErrorRef.current = onError
  onLoadingRef.current = onLoading
  onZoomChangeRef.current = onZoomChange
  onComicPageChangeRef.current = onComicPageChange

  const notifyComicPage = useCallback(
    (pageIndex: number) => {
      if (!isComic || pageIndex < 0) return

      currentComicPageIndexRef.current = pageIndex
      onComicPageChangeRef.current?.(getComicPageInfo(tocRef.current, pageIndex))
    },
    [isComic]
  )

  const notifyComicPageFromRelocate = useCallback(
    (detail: FoliateRelocateDetail) => {
      const index = getComicPageIndex(detail)
      if (index === null) return
      notifyComicPage(index)
    },
    [notifyComicPage]
  )

  const runZoom = useCallback(
    (direction: 'in' | 'out') => {
      const renderer = viewRef.current?.renderer
      if (!renderer || !pageBased) return
      const scale = direction === 'in' ? zoomCtrlRef.current.zoomIn(renderer) : zoomCtrlRef.current.zoomOut(renderer)
      onZoomChangeRef.current?.(scale)
    },
    [pageBased]
  )

  const applyHighlightToLiveDocs = useCallback((pending: PendingCueHighlight, allowNavigate: boolean) => {
    // Prune detached iframe docs first so stale chapter DOMs never shadow the active chapter
    const liveEntries: Array<[Document, string]> = []
    for (const [doc, href] of contentDocsRef.current.entries()) {
      try {
        if (doc.defaultView && doc.isConnected) {
          liveEntries.push([doc, href])
        } else {
          contentDocsRef.current.delete(doc)
        }
      } catch {
        contentDocsRef.current.delete(doc)
      }
    }

    if (lastHighlightedElRef.current) {
      try {
        lastHighlightedElRef.current.classList.remove(lastHighlightedClassRef.current)
        lastHighlightedElRef.current.removeAttribute('data-abs-epub3-active')
      } catch {
        // Element may be from an unloaded iframe
      }
      lastHighlightedElRef.current = null
    }

    const normTarget = normalizeHref(pending.textHref)
    const targetBase = normTarget.slice(normTarget.lastIndexOf('/') + 1)

    // Pass 1: exact or basename section href match in live docs
    let targetEl: Element | null = null
    for (const [doc, docHref] of liveEntries) {
      const normDoc = normalizeHref(docHref)
      const docBase = normDoc.slice(normDoc.lastIndexOf('/') + 1)
      if (normTarget && (normDoc === normTarget || (targetBase && docBase === targetBase))) {
        try {
          const found = doc.getElementById(pending.fragmentId)
          if (found) {
            targetEl = found
            break
          }
        } catch {
          // ignore
        }
      }
    }

    // Pass 2: fallback scan across remaining live connected docs
    if (!targetEl) {
      for (const [doc] of liveEntries) {
        try {
          const found = doc.getElementById(pending.fragmentId)
          if (found) {
            targetEl = found
            break
          }
        } catch {
          // ignore
        }
      }
    }

    if (targetEl) {
      if (pending.highlightEnabled) {
        targetEl.classList.add(pending.activeClass)
        targetEl.setAttribute('data-abs-epub3-active', 'true')
        lastHighlightedElRef.current = targetEl
        lastHighlightedClassRef.current = pending.activeClass
      }

      if (pending.autoFollow && allowNavigate && isReadyRef.current) {
        try {
          const renderer = viewRef.current?.renderer
          const isVisible = isElementVisibleInRenderer(targetEl, renderer, containerRef.current)
          if (!isVisible && !isNavigatingRef.current) {
            isNavigatingRef.current = true
            const navPromise =
              typeof renderer?.scrollToAnchor === 'function'
                ? renderer.scrollToAnchor(targetEl)
                : viewRef.current?.goTo(`${resolveSpineHref(viewRef.current, pending.textHref)}#${pending.fragmentId}`)
            void Promise.resolve(navPromise).finally(() => {
              isNavigatingRef.current = false
              const latest = pendingHighlightRef.current
              if (latest) {
                requestAnimationFrame(() => applyHighlightToLiveDocs(latest, false))
              }
            })
          }
        } catch {
          // ignore viewport check errors
        }
      }
      return true
    }

    // Element not in any currently loaded chapter iframe — navigate if autoFollow is on
    if (pending.autoFollow && allowNavigate && isReadyRef.current && !isNavigatingRef.current) {
      const resolvedHref = resolveSpineHref(viewRef.current, pending.textHref)
      isNavigatingRef.current = true
      void Promise.resolve(viewRef.current?.goTo(`${resolvedHref}#${pending.fragmentId}`)).finally(() => {
        isNavigatingRef.current = false
        const latest = pendingHighlightRef.current
        if (latest) {
          requestAnimationFrame(() => applyHighlightToLiveDocs(latest, false))
        }
      })
    }
    return false
  }, [])

  useImperativeHandle(ref, () => ({
    goLeft: () => {
      if (!isReadyRef.current) return
      void viewRef.current?.goLeft()
    },
    goRight: () => {
      if (!isReadyRef.current) return
      void viewRef.current?.goRight()
    },
    goTo: (href: string) => {
      if (!isReadyRef.current) return
      void viewRef.current?.goTo(href)
    },
    goToSearchResult: (cfi: string) => {
      const view = viewRef.current
      if (!view) return

      void (async () => {
        try {
          if (view.select) await view.select(cfi)
          else await view.goTo(cfi)
          await view.addAnnotation({ value: `${FOLIATE_SEARCH_PREFIX}${cfi}` })
        } catch (error) {
          console.error('Failed to navigate to search result', error)
        }
      })()
    },
    getToc: () => tocRef.current,
    searchBook: async (query, onProgress) => {
      const view = viewRef.current
      if (!view?.search) return []

      const sections: FoliateSearchSection[] = []

      for await (const result of view.search({ query })) {
        if (result === 'done') break

        if ('progress' in result) {
          onProgress?.(result.progress)
          continue
        }

        if ('subitems' in result && result.subitems.length > 0) {
          const sectionId = `section-${sections.length}`
          sections.push({
            id: sectionId,
            label: result.label.trim(),
            hits: result.subitems.map((item, index) => ({
              id: `${sectionId}-${index}`,
              cfi: item.cfi,
              excerpt: item.excerpt
            }))
          })
        }
      }

      return sections
    },
    clearSearch: () => {
      viewRef.current?.clearSearch()
    },
    zoomIn: () => runZoom('in'),
    zoomOut: () => runZoom('out'),
    downloadCurrentComicPage: () => {
      if (!isComic) return
      const view = viewRef.current
      if (!view?.renderer) return

      const filename = getComicPageFilename(tocRef.current, currentComicPageIndexRef.current)
      const imageUrl = currentComicImageUrlRef.current ?? getComicPageImageUrl(view.renderer)
      if (!filename || !imageUrl) return

      void downloadComicPageImage(imageUrl, filename).catch((error) => {
        console.error('Failed to download comic page', error)
      })
    },
    clearReadAlongHighlight: () => {
      pendingHighlightRef.current = null
      if (lastHighlightedElRef.current) {
        try {
          lastHighlightedElRef.current.classList.remove(lastHighlightedClassRef.current)
          lastHighlightedElRef.current.removeAttribute('data-abs-epub3-active')
        } catch {
          // Element may be from an unloaded iframe
        }
        lastHighlightedElRef.current = null
      }
    },
    highlightReadAlongFragment: (
      textHref: string,
      fragmentId: string | null | undefined,
      activeClass: string,
      options?: { highlightEnabled?: boolean; autoFollow?: boolean }
    ) => {
      if (!fragmentId) {
        pendingHighlightRef.current = null
        return
      }
      const nextPending: PendingCueHighlight = {
        textHref,
        fragmentId,
        activeClass,
        highlightEnabled: options?.highlightEnabled !== false,
        autoFollow: options?.autoFollow !== false
      }
      pendingHighlightRef.current = nextPending
      applyHighlightToLiveDocs(nextPending, true)
    }
  }))

  const flushProgress = useCallback(async () => {
    if (!keepProgressRef.current) {
      pendingProgressRef.current = null
      return
    }
    const pending = pendingProgressRef.current
    if (!pending) return
    pendingProgressRef.current = null

    try {
      await updateEbookProgressAction(libraryItemId, pending)
      lastSavedLocationRef.current = pending.ebookLocation
    } catch (error) {
      console.error('Failed to save ebook progress', error)
    }
  }, [libraryItemId])

  const scheduleProgressSave = useCallback(
    (detail: FoliateRelocateDetail) => {
      notifyComicPageFromRelocate(detail)
      if (!keepProgressRef.current) return

      const progress = progressFromRelocate(detail, ebookFormat)
      if (!progress) return
      if (progress.ebookLocation === lastSavedLocationRef.current) return

      pendingProgressRef.current = progress

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null
        void flushProgress()
      }, PROGRESS_DEBOUNCE_MS)
    },
    [ebookFormat, flushProgress, notifyComicPageFromRelocate]
  )

  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    applyEreaderSettingsToView(view, settings, ebookFormat)
    if (readAlong) {
      const css = buildReadAlongHighlightCss(settings)
      for (const doc of contentDocsRef.current.keys()) {
        try {
          if (!doc.defaultView || !doc.isConnected) {
            contentDocsRef.current.delete(doc)
            continue
          }
          let style = doc.getElementById('abs-epub3-highlight-style')
          if (!style) {
            style = doc.createElement('style')
            style.id = 'abs-epub3-highlight-style'
            doc.head?.appendChild(style)
          }
          style.textContent = css
        } catch {
          // ignore detached doc
        }
      }
    }
  }, [ebookFormat, readAlong, settings])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const resumePage = parseResumePage(savedEbookLocation, ebookFormat)
    const resumeCfi = parseResumeCfi(savedEbookLocation, ebookFormat)
    let cancelled = false
    let removeRelocateListener: (() => void) | undefined
    let removeLoadListener: (() => void) | undefined
    let removeDocumentKeydownListener: (() => void) | undefined
    let removeEpubSecurity: (() => void) | undefined
    let removeWheelListeners: (() => void) | undefined
    let handleKeydown: ((event: KeyboardEvent) => void) | undefined
    let handleWheelZoom: ((event: WheelEvent) => void) | undefined
    const contentDocs = new Set<Document>()
    const clickHandlers = new Map<Document, (ev: MouseEvent) => void>()
    const currentContentDocs = contentDocsRef.current
    const zoomCtrl = zoomCtrlRef.current
    let loadingDelayTimer: ReturnType<typeof setTimeout> | undefined

    const setLoading = (loading: boolean) => {
      onLoadingRef.current?.(loading)
    }

    const showLoadingSoon = () => {
      loadingDelayTimer = setTimeout(() => setLoading(true), LOADING_INDICATOR_DELAY_MS)
    }

    const clearLoading = () => {
      if (loadingDelayTimer !== undefined) {
        clearTimeout(loadingDelayTimer)
        loadingDelayTimer = undefined
      }
      setLoading(false)
    }

    const onRelocate = (event: Event) => {
      scheduleProgressSave((event as CustomEvent<FoliateRelocateDetail>).detail)
    }

    const init = async () => {
      isReadyRef.current = false
      showLoadingSoon()
      try {
        await loadFoliateViewModule()
        if (cancelled) return

        const view = document.createElement('foliate-view') as FoliateViewElement
        view.style.display = 'block'
        view.style.width = '100%'
        view.style.height = '100%'
        container.appendChild(view)
        viewRef.current = view

        // Foliate renders sections in iframes so listener needs to be added to each
        handleKeydown = (event: KeyboardEvent) => {
          const target = event.target as HTMLElement | null
          const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
          if (event.key === 'Escape') {
            event.preventDefault()
            onCloseRef.current?.()
          } else if (!isReadyRef.current || isInput) {
            return
          } else if (readAlong && event.code === 'Space') {
            event.preventDefault()
            onTogglePlayPauseRef.current?.()
          } else if (event.key === 'ArrowLeft') {
            event.preventDefault()
            void view.goLeft()
          } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            void view.goRight()
          }
        }

        handleWheelZoom = (event: WheelEvent) => {
          if (!pageBased || !event.ctrlKey) return
          event.preventDefault()
          event.stopPropagation()
          const renderer = view.renderer
          if (!renderer) return
          const scale = event.deltaY < 0 ? zoomCtrlRef.current.zoomIn(renderer) : zoomCtrlRef.current.zoomOut(renderer)
          onZoomChangeRef.current?.(scale)
        }

        const onLoad = (event: Event) => {
          const { doc, index } = (event as CustomEvent<{ doc: Document; index?: number }>).detail
          if (isComic) {
            currentComicImageUrlRef.current = getComicPageImageUrlFromDoc(doc)
            if (typeof index === 'number') notifyComicPage(index)
          }
          const syncPageSize = () => {
            const pageSize = getFixedLayoutPageSize(doc)
            if (pageSize) zoomCtrlRef.current.setPageSize(pageSize, view.renderer)
          }
          syncPageSize()
          const img = doc.querySelector('img')
          if (img && !img.naturalWidth) img.addEventListener('load', syncPageSize, { once: true })
          if (handleKeydown) doc.addEventListener('keydown', handleKeydown)
          if (handleWheelZoom) doc.addEventListener('wheel', handleWheelZoom, { passive: false, capture: true })
          const sectionHref = typeof index === 'number' ? (view.book?.sections?.[index]?.id ?? '') : ''
          if (readAlong) {
            // Inject spoken-text highlight style into each loaded iframe document
            let style = doc.getElementById('abs-epub3-highlight-style')
            if (!style) {
              style = doc.createElement('style')
              style.id = 'abs-epub3-highlight-style'
              doc.head?.appendChild(style)
            }
            style.textContent = buildReadAlongHighlightCss(settingsRef.current)

            const onDocClick = (ev: MouseEvent) => {
              onDismissPopoversRef.current?.()
              if (ev.detail >= 2) return
              const selection = doc.getSelection?.()
              if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) return
              let node = ev.target as Element | null
              if (node?.closest?.('a[href]')) return
              while (node && node !== doc.body) {
                if (node.id) {
                  onFragmentClickRef.current?.(sectionHref, node.id)
                  return
                }
                node = node.parentElement
              }
            }
            doc.addEventListener('click', onDocClick)
            clickHandlers.set(doc, onDocClick)
          }
          contentDocs.add(doc)
          currentContentDocs.set(doc, sectionHref)

          // Re-apply any pending cue highlight as soon as the new chapter iframe finishes loading!
          if (readAlong && pendingHighlightRef.current) {
            const pending = pendingHighlightRef.current
            requestAnimationFrame(() => applyHighlightToLiveDocs(pending, false))
          }
        }

        view.addEventListener('load', onLoad)
        document.addEventListener('keydown', handleKeydown)
        removeLoadListener = () => view.removeEventListener('load', onLoad)

        if (pageBased && handleWheelZoom) {
          const wheelOptions: AddEventListenerOptions = { passive: false, capture: true }
          container.addEventListener('wheel', handleWheelZoom, wheelOptions)
          document.addEventListener('wheel', handleWheelZoom, wheelOptions)
          removeWheelListeners = () => {
            container.removeEventListener('wheel', handleWheelZoom!, wheelOptions)
            document.removeEventListener('wheel', handleWheelZoom!, wheelOptions)
          }
        }
        removeDocumentKeydownListener = () => {
          if (handleKeydown) document.removeEventListener('keydown', handleKeydown)
        }

        const ebookUrl = withBasePath(
          readAlong
            ? `/internal-api/items/${libraryItemId}/epub3?lite=1`
            : fileId
              ? `/internal-api/items/${libraryItemId}/ebook/${fileId}`
              : `/internal-api/items/${libraryItemId}/ebook`
        )
        const response = await fetch(ebookUrl, {
          credentials: 'include',
          headers: { Accept: 'application/json' }
        })
        if (!response.ok) {
          throw new Error(`Failed to load ebook (${response.status})`)
        }

        let blob: Blob
        if (readAlong && response.body) {
          const contentLength = Number(response.headers.get('content-length') || 0)
          const reader = response.body.getReader()
          const chunks: Uint8Array[] = []
          let received = 0
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (value) {
              chunks.push(value)
              received += value.length
              if (contentLength > 0) {
                onDownloadProgressRef.current?.(Math.min(100, Math.round((received / contentLength) * 100)))
              }
            }
          }
          onDownloadProgressRef.current?.(null)
          blob = new Blob(chunks as BlobPart[], { type: 'application/epub+zip' })
        } else {
          blob = await response.blob()
        }
        if (cancelled) return

        const allowScriptedContent = ebookFormat.toLowerCase() === 'epub' && epubsAllowScriptedContent

        if (isCbr) {
          const { createCbrComicBook } = await import('@/lib/ereader/ereaderCbrBook')
          const book = await createCbrComicBook(blob, title)
          if (cancelled) return
          await view.open(book)
        } else {
          const file = blobToEbookFile(blob, ebookFormat, title)
          await view.open(file)
        }

        view.addEventListener('relocate', onRelocate)
        removeRelocateListener = () => view.removeEventListener('relocate', onRelocate)

        // Attach after open() (transformTarget exists) and before init()/goTo() so the first chapter hits the data hook
        if (!allowScriptedContent) {
          removeEpubSecurity = attachEpubSecurity(view)
        }

        const toc = normalizeEreaderToc(view.book?.toc)
        tocRef.current = toc
        onTocReadyRef.current?.(toc)

        if (keepProgress && pageBased && resumePage) {
          await view.init({ showTextStart: true })
          const resolved = await view.goTo(resumePage - 1)
          if (resolved) {
            lastSavedLocationRef.current = resumePage
          } else {
            console.warn('Failed to resume at saved page, using start of book', resumePage)
          }
        } else if (keepProgress && resumeCfi) {
          const resumed = await resumeEpubLocation(view, resumeCfi, savedEbookProgress)
          if (resumed) lastSavedLocationRef.current = resumeCfi
        } else {
          await view.init({ showTextStart: true })
        }

        applyEreaderSettingsToView(view, settings, ebookFormat)
        isReadyRef.current = true
        if (readAlong && pendingHighlightRef.current) {
          const pending = pendingHighlightRef.current
          requestAnimationFrame(() => applyHighlightToLiveDocs(pending, true))
        }
      } catch (error) {
        console.error('Failed to initialize foliate reader', error)
        onErrorRef.current?.()
      } finally {
        clearLoading()
      }
    }

    void init()

    return () => {
      cancelled = true
      isReadyRef.current = false
      clearLoading()
      removeRelocateListener?.()
      removeLoadListener?.()
      removeDocumentKeydownListener?.()
      removeEpubSecurity?.()
      removeWheelListeners?.()
      if (handleKeydown || handleWheelZoom || clickHandlers.size > 0) {
        for (const doc of contentDocs) {
          if (handleKeydown) doc.removeEventListener('keydown', handleKeydown)
          if (handleWheelZoom) doc.removeEventListener('wheel', handleWheelZoom, { capture: true })
          const onDocClick = clickHandlers.get(doc)
          if (onDocClick) doc.removeEventListener('click', onDocClick)
        }
      }
      clickHandlers.clear()
      contentDocs.clear()
      currentContentDocs.clear()
      lastHighlightedElRef.current = null
      pendingHighlightRef.current = null
      isNavigatingRef.current = false
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      void flushProgress()
      viewRef.current?.clearSearch()
      viewRef.current?.close()
      viewRef.current = null
      zoomCtrl.reset()
      currentComicPageIndexRef.current = -1
      currentComicImageUrlRef.current = null
      container.innerHTML = ''
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ebookFormat,
    epubsAllowScriptedContent,
    fileId,
    flushProgress,
    keepProgress,
    libraryItemId,
    readAlong,
    savedEbookLocation,
    savedEbookProgress,
    scheduleProgressSave,
    title
  ])

  return <div ref={containerRef} className="h-full w-full" />
})

export default FoliateView
