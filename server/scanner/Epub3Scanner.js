const Path = require('path')
const uuidv4 = require('uuid').v4
const packageJson = require('../../package.json')
const Logger = require('../Logger')
const Database = require('../Database')
const SocketAuthority = require('../SocketAuthority')
const CoverManager = require('../managers/CoverManager')
const CacheManager = require('../managers/CacheManager')
const RssFeedManager = require('../managers/RssFeedManager')
const fs = require('../libs/fsExtra')
const fileUtils = require('../utils/fileUtils')
const scanUtils = require('../utils/scandir')
const { getTitleIgnorePrefix } = require('../utils/index')
const { LogLevel, ScanResult } = require('../utils/constants')
const LibraryFile = require('../objects/files/LibraryFile')
const parseEpub3MediaOverlays = require('../utils/parsers/parseEpub3MediaOverlays')
const { autoEnableReadAlongShelf } = require('../utils/homeShelves')

const READALONG_SUBDIR_REGEX = /^(?:read[-_ ]?al(?:ong|oud)|epub3)$/i
const EDITION_SUFFIX_REGEX = /\s*[\(\[]\s*(?:unabridged|abridged|read[- ]?aloud|read[- ]?along|audio\s*edition|booktrack\s*edition|dramatized\s*adaptation|full\s*cast|graphic\s*audio)\s*[\)\]]/gi

/**
 * Check whether a directory name represents a co-located read-along EPUB3 subfolder
 * inside an audiobook directory (e.g. "readalong", "Readalong", "read-along", "readaloud", "epub3").
 *
 * @param {string|null|undefined} dirName
 * @returns {boolean}
 */
function isReadAlongSubdirName(dirName) {
  return typeof dirName === 'string' && READALONG_SUBDIR_REGEX.test(dirName.trim())
}

/**
 * Strip common audiobook/ebook edition tags like "(Unabridged)", "(Abridged)", "(readaloud)".
 *
 * @param {string|null|undefined} str
 * @returns {string}
 */
function stripEditionSuffixes(str) {
  if (!str || typeof str !== 'string') return ''
  return str.replace(EDITION_SUFFIX_REGEX, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Normalize a string for fuzzy title/author matching (case-insensitive, diacritics & punctuation stripped).
 *
 * @param {string|null|undefined} str
 * @returns {string}
 */
function normalizeMatchString(str) {
  if (!str || typeof str !== 'string') return ''
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Check whether a normalized space-delimited string contains another as whole words.
 * Prevents partial numeric/word collisions such as "monsters 1" matching "monsters 10".
 *
 * @param {string} haystack
 * @param {string} needle
 * @returns {boolean}
 */
function containsWholePhrase(haystack, needle) {
  if (!haystack || !needle) return false
  return ` ${haystack} `.includes(` ${needle} `)
}

/**
 * Extract normalized title variants for matching:
 * - full: edition tags removed (e.g. "(Unabridged)")
 * - cores: base title variants stripped of trailing parenthetical series/edition tags,
 *          colon subtitles, and "Series # - Title" / "Title - Subtitle" segments
 *
 * @param {string|null|undefined} rawTitle
 * @returns {{ full: string, cores: string[] }}
 */
function extractTitleVariants(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') {
    return { full: '', cores: [] }
  }

  const withoutEdition = stripEditionSuffixes(rawTitle)
  const full = normalizeMatchString(withoutEdition)

  let noTrailingParens = withoutEdition
  while (true) {
    const stripped = noTrailingParens.replace(/\s*[\(\[][^\)\]]+[\)\]]\s*$/, '').trim()
    if (!stripped || stripped === noTrailingParens) break
    noTrailingParens = stripped
  }

  const coresSet = new Set()
  const addCore = (val) => {
    const norm = normalizeMatchString(val)
    if (norm && norm.length >= 4) coresSet.add(norm)
  }

  addCore(noTrailingParens)

  const colonIdx = noTrailingParens.indexOf(':')
  if (colonIdx >= 2) {
    addCore(noTrailingParens.slice(0, colonIdx))
  }

  if (noTrailingParens.includes(' - ')) {
    const dashParts = noTrailingParens.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean)
    if (dashParts.length >= 2) {
      addCore(dashParts[0])
      addCore(dashParts[dashParts.length - 1])
    }
  }

  return { full, cores: Array.from(coresSet) }
}

/**
 * Expand an author name into normalized comparison forms (handling "Last, First" -> "First Last").
 *
 * @param {string|null|undefined} authorStr
 * @returns {string[]}
 */
function expandAuthorForms(authorStr) {
  if (!authorStr || typeof authorStr !== 'string') return []
  const forms = new Set()
  const norm = normalizeMatchString(authorStr)
  if (norm) forms.add(norm)
  if (authorStr.includes(',')) {
    const parts = authorStr.split(',').map((p) => p.trim()).filter(Boolean)
    if (parts.length === 2) {
      const flipped = normalizeMatchString(`${parts[1]} ${parts[0]}`)
      if (flipped) forms.add(flipped)
    }
  }
  return Array.from(forms)
}

/**
 * Check whether two author lists overlap (supports "Last, First" and combined author strings).
 *
 * @param {string[]} epubAuthorForms
 * @param {string[]} bookAuthorForms
 * @returns {boolean}
 */
function hasAuthorOverlap(epubAuthorForms, bookAuthorForms) {
  if (!epubAuthorForms.length || !bookAuthorForms.length) return false
  return epubAuthorForms.some((ea) =>
    bookAuthorForms.some((ba) => ba === ea || containsWholePhrase(ba, ea) || containsWholePhrase(ea, ba))
  )
}

/**
 * Normalize ISBN / ASIN identifier (strip hyphens, spaces, uppercase).
 *
 * @param {string|null|undefined} id
 * @returns {string}
 */
function normalizeIdentifier(id) {
  if (!id || typeof id !== 'string') return ''
  return id.replace(/[^a-z0-9]/gi, '').toUpperCase()
}

/**
 * Resolve a path through symlinks safely (returns POSIX path or null on error).
 *
 * @param {string} targetPath
 * @returns {Promise<string|null>}
 */
async function safeRealpathPOSIX(targetPath) {
  try {
    const rp = await fs.realpath(targetPath)
    return fileUtils.filePathToPOSIX(rp)
  } catch {
    return null
  }
}

/**
 * Validate that parsed EPUB overlay metadata represents a real EPUB3 file
 * with SMIL 3.0 media overlays and embedded audio tracks present inside the archive.
 *
 * @param {Object|null|undefined} overlayData
 * @returns {{ valid: boolean, reason: string|null }}
 */
function validateEpub3OverlayData(overlayData) {
  if (!overlayData) {
    return { valid: false, reason: 'Selected file is not a valid EPUB archive' }
  }
  if (!overlayData.isEpub3) {
    const ver = overlayData.epubVersion ? `EPUB ${overlayData.epubVersion}` : 'unknown EPUB version'
    return { valid: false, reason: `Not an EPUB3 file (${ver})` }
  }
  if (!overlayData.hasMediaOverlays) {
    return { valid: false, reason: 'Missing SMIL 3.0 media overlays (no synchronized read-along cues)' }
  }
  if (!overlayData.hasEmbeddedAudio) {
    return { valid: false, reason: 'Missing embedded audio tracks inside the EPUB3 archive' }
  }
  return { valid: true, reason: null }
}

/**
 * Build an EBookFile-compatible linked EPUB3 descriptor stored in LibraryItem.extraData.epub3File.
 *
 * @param {Object} discoveredFile
 * @param {Object} [options]
 * @returns {Object}
 */
function buildEpub3FileObject(discoveredFile, options = {}) {
  const now = Date.now()
  return {
    ino: discoveredFile.ino,
    epub3FolderId: discoveredFile.epub3FolderId || null,
    metadata: discoveredFile.metadata,
    ebookFormat: 'epub',
    epubVersion: discoveredFile.epubVersion || null,
    isEpub3: !!discoveredFile.isEpub3,
    hasMediaOverlays: !!discoveredFile.hasMediaOverlays,
    hasEmbeddedAudio: !!discoveredFile.hasEmbeddedAudio,
    duration: discoveredFile.duration || 0,
    cueCount: discoveredFile.cueCount || 0,
    syncMode: options.syncMode || 'auto', // 'auto' | 'embedded' | 'audiobook'
    audioOffset: Number.isFinite(Number(options.audioOffset)) ? Number(options.audioOffset) : 0,
    chapterMap: Array.isArray(options.chapterMap) ? options.chapterMap : [],
    autoMatched: !!options.autoMatched,
    isColocated: !!options.isColocated,
    linkedAt: options.linkedAt || now,
    updatedAt: now
  }
}

/**
 * Build a LibraryFile JSON object for a standalone EPUB3 item.
 *
 * @param {Object} file
 * @returns {Object}
 */
function buildStandaloneLibraryFileJson(file) {
  const now = Date.now()
  const libraryFile = new LibraryFile({
    ino: file.ino,
    metadata: {
      filename: file.metadata.filename,
      ext: '.epub',
      path: file.metadata.path,
      relPath: file.metadata.relPath,
      size: file.metadata.size,
      mtimeMs: file.metadata.mtimeMs,
      ctimeMs: file.metadata.ctimeMs,
      birthtimeMs: file.metadata.birthtimeMs
    },
    isSupplementary: false,
    addedAt: now,
    updatedAt: now
  })
  return libraryFile.toJSON()
}

class Epub3Scanner {
  constructor() {
    /** @type {Set<string>} Per-library scan lock to prevent concurrent duplicate standalone imports */
    this.scanningLibraryIds = new Set()
  }

  /**
   * Discover .epub files across a library's configured epub3Folders and validate that each
   * is a true EPUB3 archive with SMIL 3.0 media overlays and embedded audio.
   * Skips symlinks escaping the configured folder and, by default, skips invalid files.
   *
   * @param {{ id: string, fullPath: string }[]} epub3Folders
   * @param {{ includeInvalid?: boolean }} [options]
   * @returns {Promise<Array>}
   */
  async discoverEpub3Files(epub3Folders, options = {}) {
    if (!Array.isArray(epub3Folders) || !epub3Folders.length) return []
    const includeInvalid = !!options.includeInvalid

    const discovered = []
    for (const folder of epub3Folders) {
      const folderPath = fileUtils.filePathToPOSIX(folder.fullPath || folder.path || '')
      if (!folderPath) continue

      const exists = await fs.pathExists(folderPath)
      if (!exists) {
        Logger.warn(`[Epub3Scanner] EPUB3 folder path does not exist: "${folderPath}"`)
        continue
      }

      const realFolderPath = await safeRealpathPOSIX(folderPath)
      if (!realFolderPath) continue

      const fileItems = await fileUtils.recurseFiles(folderPath)
      const epubItems = fileItems.filter((item) => item.extension?.toLowerCase() === '.epub')

      for (const fileItem of epubItems) {
        const fullPath = fileUtils.filePathToPOSIX(fileItem.fullpath)
        const realFilePath = await safeRealpathPOSIX(fullPath)
        if (!realFilePath || !fileUtils.isSameOrSubPath(realFolderPath, realFilePath)) {
          Logger.warn(`[Epub3Scanner] Skipping EPUB3 symlink escaping configured folder: "${fullPath}"`)
          continue
        }

        const relPath = fileUtils.filePathToPOSIX(fileItem.path)
        const stats = await fileUtils.getFileTimestampsWithIno(fullPath)
        if (!stats || !stats.ino) continue

        const overlayData = await parseEpub3MediaOverlays.parse(fullPath)
        const validation = validateEpub3OverlayData(overlayData)
        if (!validation.valid) {
          Logger.warn(`[Epub3Scanner] Skipping invalid EPUB3 "${fullPath}": ${validation.reason}`)
          if (!includeInvalid) continue
        }

        const folderMeta = fileItem.reldirpath
          ? scanUtils.getDataFromMediaDir('book', folderPath, fileItem.reldirpath)?.mediaMetadata
          : null
        const filenameTitle = Path.basename(fullPath, Path.extname(fullPath))

        const opfMeta = overlayData?.metadata || {}
        const title = opfMeta.title || folderMeta?.title || filenameTitle
        const authors = opfMeta.authors?.length ? opfMeta.authors : folderMeta?.authors || []

        const opfIsbns = Array.isArray(opfMeta.isbns) ? opfMeta.isbns : []
        const isbns = [...new Set([...opfIsbns, opfMeta.isbn].filter(Boolean))]
        const opfAsins = Array.isArray(opfMeta.asins) ? opfMeta.asins : []
        const asins = [...new Set([...opfAsins, opfMeta.asin, folderMeta?.asin].filter(Boolean))]

        discovered.push({
          ino: stats.ino,
          epub3FolderId: folder.id || null,
          epub3FolderPath: folderPath,
          metadata: {
            filename: Path.basename(fullPath),
            ext: '.epub',
            path: fullPath,
            relPath,
            size: stats.size || 0,
            mtimeMs: stats.mtimeMs || 0,
            ctimeMs: stats.ctimeMs || 0,
            birthtimeMs: stats.birthtimeMs || 0
          },
          title,
          subtitle: opfMeta.subtitle || folderMeta?.subtitle || null,
          authors,
          narrators: opfMeta.narrators || folderMeta?.narrators || [],
          series: opfMeta.series || [],
          isbn: isbns[0] || null,
          isbns,
          asin: asins[0] || null,
          asins,
          description: opfMeta.description || null,
          publisher: opfMeta.publisher || null,
          publishedYear: opfMeta.publishedYear || folderMeta?.publishedYear || null,
          language: opfMeta.language || null,
          genres: opfMeta.genres || [],
          tags: opfMeta.tags || [],
          ebookCoverPath: overlayData?.ebookCoverPath || null,
          epubVersion: overlayData?.epubVersion || null,
          isEpub3: !!overlayData?.isEpub3,
          hasMediaOverlays: !!overlayData?.hasMediaOverlays,
          hasEmbeddedAudio: !!overlayData?.hasEmbeddedAudio,
          isValidEpub3: validation.valid,
          validationError: validation.reason,
          duration: overlayData?.totalDuration || 0,
          cueCount: overlayData?.cues?.length || 0
        })
      }
    }

    return discovered
  }

  /**
   * Score candidate audiobook LibraryItems against a discovered EPUB3 file.
   *
   * @param {Object} epub3Info
   * @param {import('../models/LibraryItem')[]} candidateItems
   * @returns {{ bestMatch: { item: Object, score: number, reason: string } | null, suggestions: Array<{ libraryItemId: string, title: string, authorName: string, score: number, reason: string }> }}
   */
  scoreMatchingLibraryItems(epub3Info, candidateItems) {
    const epubIsbnSet = new Set(
      [...(Array.isArray(epub3Info.isbns) ? epub3Info.isbns : []), epub3Info.isbn]
        .map(normalizeIdentifier)
        .filter(Boolean)
    )
    const epubAsinSet = new Set(
      [...(Array.isArray(epub3Info.asins) ? epub3Info.asins : []), epub3Info.asin]
        .map(normalizeIdentifier)
        .filter(Boolean)
    )
    const epubTitleVariants = extractTitleVariants(epub3Info.title)
    const epubTitle = epubTitleVariants.full
    const epubCoreSet = new Set(epubTitleVariants.cores)
    const epubAuthorForms = (epub3Info.authors || []).flatMap(expandAuthorForms)

    const scored = []

    for (const item of candidateItems) {
      if (!item?.media || item.extraData?.isEpub3Standalone) continue

      const book = item.media
      const bookIsbn = normalizeIdentifier(book.isbn)
      const bookAsin = normalizeIdentifier(book.asin)
      const bookTitleVariants = extractTitleVariants(book.title)
      const bookTitle = bookTitleVariants.full
      const bookAuthorForms = (book.authors || []).flatMap((a) => expandAuthorForms(a.name))
      const authorOverlap = hasAuthorOverlap(epubAuthorForms, bookAuthorForms)

      let score = 0
      let reason = ''

      if (bookIsbn && epubIsbnSet.has(bookIsbn)) {
        score = 100
        reason = 'isbn'
      } else if (bookAsin && epubAsinSet.has(bookAsin)) {
        score = 100
        reason = 'asin'
      } else if (epubTitle && bookTitle && epubTitle === bookTitle) {
        if (authorOverlap) {
          score = 90
          reason = 'title_and_author'
        } else {
          score = 70
          reason = 'title'
        }
      } else if (bookTitleVariants.cores.some((bc) => epubCoreSet.has(bc))) {
        if (authorOverlap) {
          score = 85
          reason = 'core_title_and_author'
        } else {
          score = 65
          reason = 'core_title'
        }
      } else if (
        epubTitle &&
        bookTitle &&
        epubTitle.length >= 4 &&
        bookTitle.length >= 4 &&
        (containsWholePhrase(bookTitle, epubTitle) || containsWholePhrase(epubTitle, bookTitle))
      ) {
        if (authorOverlap) {
          score = 60
          reason = 'partial_title_and_author'
        }
      }

      if (score > 0) {
        scored.push({
          item,
          score,
          reason
        })
      }
    }

    scored.sort((a, b) => b.score - a.score)

    // Auto-match only when confident:
    // - Score >= 90 (ISBN, ASIN, or exact Title + Author after stripping edition tags), OR
    // - Score === 85 (exact core Title + Author after stripping series/subtitle) AND unambiguous, OR
    // - Score === 70 (exact Title) AND unambiguous (no second item tied at 70)
    let bestMatch = null
    if (scored.length > 0) {
      const top = scored[0]
      if (top.score >= 90) {
        bestMatch = top
      } else if (top.score === 85) {
        const tied = scored.filter((s) => s.score === 85)
        if (tied.length === 1) {
          bestMatch = top
        }
      } else if (top.score === 70) {
        const tied = scored.filter((s) => s.score === 70)
        if (tied.length === 1) {
          bestMatch = top
        }
      }
    }

    const suggestions = scored.slice(0, 5).map((s) => ({
      libraryItemId: s.item.id,
      title: s.item.media.title,
      authorName: (s.item.media.authors || []).map((a) => a.name).join(', '),
      hasAudioTracks: !!s.item.media.hasAudioTracks,
      duration: s.item.media.duration || 0,
      score: s.score,
      reason: s.reason
    }))

    return { bestMatch, suggestions }
  }

  /**
   * Discover a valid EPUB3 Read-Along file inside a dedicated read-along subfolder
   * of an audiobook's directory (e.g. `<bookDir>/readalong/*.epub`, `Readalong/`, `read-along/`, `readaloud/`, `epub3/`).
   * Enforces canonical realpath containment to block escaping symlinks and validates EPUB3 + SMIL + embedded audio.
   *
   * @param {string} libraryItemPath
   * @returns {Promise<Object|null>}
   */
  async findColocatedReadAlongEpub3(libraryItemPath) {
    const itemPath = fileUtils.filePathToPOSIX(libraryItemPath || '')
    if (!itemPath) return null

    let dirEntries
    try {
      dirEntries = await fs.readdir(itemPath, { withFileTypes: true })
    } catch {
      return null
    }

    const readAlongDirs = dirEntries
      .filter((entry) => entry.isDirectory() && isReadAlongSubdirName(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b))

    if (!readAlongDirs.length) return null

    const realItemPath = await safeRealpathPOSIX(itemPath)
    if (!realItemPath) return null

    for (const subDirName of readAlongDirs) {
      const subDirPath = Path.posix.join(itemPath, subDirName)
      const realSubDirPath = await safeRealpathPOSIX(subDirPath)
      if (!realSubDirPath || !fileUtils.isSameOrSubPath(realItemPath, realSubDirPath)) {
        Logger.warn(`[Epub3Scanner] Skipping co-located read-along symlink escaping book folder: "${subDirPath}"`)
        continue
      }

      const fileItems = await fileUtils.recurseFiles(subDirPath)
      const epubItems = fileItems
        .filter((fi) => fi.extension?.toLowerCase() === '.epub')
        .sort((a, b) => (a.path || '').localeCompare(b.path || ''))

      for (const fileItem of epubItems) {
        const fullPath = fileUtils.filePathToPOSIX(fileItem.fullpath)
        const realFilePath = await safeRealpathPOSIX(fullPath)
        if (!realFilePath || !fileUtils.isSameOrSubPath(realItemPath, realFilePath)) {
          Logger.warn(`[Epub3Scanner] Skipping co-located EPUB3 symlink escaping book folder: "${fullPath}"`)
          continue
        }

        const stats = await fileUtils.getFileTimestampsWithIno(fullPath)
        if (!stats || !stats.ino) continue

        const overlayData = await parseEpub3MediaOverlays.parse(fullPath)
        const validation = validateEpub3OverlayData(overlayData)
        if (!validation.valid) {
          Logger.warn(`[Epub3Scanner] Skipping invalid co-located EPUB3 "${fullPath}": ${validation.reason}`)
          continue
        }

        const relPath = Path.relative(itemPath, fullPath).replace(/\\/g, '/')
        return {
          ino: stats.ino,
          epub3FolderId: null,
          metadata: {
            filename: Path.basename(fullPath),
            ext: '.epub',
            path: fullPath,
            relPath,
            size: stats.size || 0,
            mtimeMs: stats.mtimeMs || 0,
            ctimeMs: stats.ctimeMs || 0,
            birthtimeMs: stats.birthtimeMs || 0
          },
          epubVersion: overlayData.epubVersion || null,
          isEpub3: !!overlayData.isEpub3,
          hasMediaOverlays: !!overlayData.hasMediaOverlays,
          hasEmbeddedAudio: !!overlayData.hasEmbeddedAudio,
          duration: overlayData.totalDuration || 0,
          cueCount: overlayData.cues?.length || 0
        }
      }
    }

    return null
  }

  /**
   * Synchronize a book item's co-located `readalong/` EPUB3 file (attaching, refreshing, or unlinking if removed).
   * Works even when `library.settings.audiobooksOnly` is true without touching `media.ebookFile`.
   * Respects explicit links from separate `epub3Folders` (never overwrites non-colocated links).
   *
   * @param {import('../models/LibraryItem')} libraryItem
   * @param {{ library?: import('../models/Library'), emitUpdate?: boolean, skipSave?: boolean }} [options]
   * @returns {Promise<{ updated: boolean, attached: boolean, removed: boolean }>}
   */
  async syncColocatedReadAlongForItem(libraryItem, options = {}) {
    if (!libraryItem || !libraryItem.isBook || libraryItem.isFile || libraryItem.extraData?.isEpub3Standalone) {
      return { updated: false, attached: false, removed: false }
    }

    const existingEpub3 = libraryItem.extraData?.epub3File
    // Do not overwrite an explicit link from separate epub3Folders
    if (existingEpub3 && !existingEpub3.isColocated) {
      return { updated: false, attached: false, removed: false }
    }

    const colocated = await this.findColocatedReadAlongEpub3(libraryItem.path)

    if (!colocated) {
      if (existingEpub3?.isColocated) {
        const nextExtra = { ...(libraryItem.extraData || {}) }
        delete nextExtra.epub3File
        libraryItem.extraData = nextExtra
        libraryItem.changed('extraData', true)
        if (!options.skipSave) {
          await libraryItem.save()
          if (options.emitUpdate) {
            const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
            if (expanded) SocketAuthority.libraryItemEmitter('item_updated', expanded)
          }
        }
        return { updated: true, attached: false, removed: true }
      }
      return { updated: false, attached: false, removed: false }
    }

    const fileChanged =
      !existingEpub3 ||
      !existingEpub3.isColocated ||
      existingEpub3.metadata?.path !== colocated.metadata.path ||
      existingEpub3.metadata?.mtimeMs !== colocated.metadata.mtimeMs ||
      existingEpub3.metadata?.size !== colocated.metadata.size ||
      existingEpub3.hasMediaOverlays !== colocated.hasMediaOverlays ||
      existingEpub3.hasEmbeddedAudio !== colocated.hasEmbeddedAudio

    if (!fileChanged) {
      return { updated: false, attached: false, removed: false }
    }

    const wasAlreadyLinked = !!existingEpub3
    const epub3Obj = buildEpub3FileObject(colocated, {
      syncMode: existingEpub3?.syncMode || 'auto',
      audioOffset: existingEpub3?.audioOffset || 0,
      chapterMap: existingEpub3?.chapterMap || [],
      autoMatched: true,
      isColocated: true,
      linkedAt: existingEpub3?.linkedAt
    })

    libraryItem.extraData = {
      ...(libraryItem.extraData || {}),
      epub3File: epub3Obj
    }
    libraryItem.changed('extraData', true)

    if (!options.skipSave) {
      await libraryItem.save()
      if (options.emitUpdate) {
        const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
        if (expanded) SocketAuthority.libraryItemEmitter('item_updated', expanded)
      }
      if (!wasAlreadyLinked && libraryItem.libraryId) {
        const lib = options.library || (await Database.libraryModel.findByPk(libraryItem.libraryId))
        if (lib && (await autoEnableReadAlongShelf(lib))) {
          SocketAuthority.emitter('library_updated', lib.toOldJSON())
        }
      }
    }

    return { updated: true, attached: !wasAlreadyLinked, removed: false }
  }

  /**
   * Scan all configured epub3Folders (and co-located book `readalong/` subfolders)
   * for a book library with a per-library concurrency lock.
   *
   * @param {import('../models/Library')} library
   * @param {import('./LibraryScan')|null} [libraryScan]
   * @returns {Promise<{ discovered: number, linked: number, updated: number, standaloneAdded: number, unlinked: number }>}
   */
  async scanEpub3Folders(library, libraryScan = null) {
    const stats = {
      discovered: 0,
      invalidSkipped: 0,
      linked: 0,
      updated: 0,
      standaloneAdded: 0,
      standaloneRemoved: 0,
      skippedStandalone: 0,
      unlinked: 0
    }

    if (!library || !library.isBook) return stats
    const epub3Folders = library.settings?.epub3Folders || []

    if (this.scanningLibraryIds.has(library.id)) {
      Logger.warn(`[Epub3Scanner] EPUB3 scan already in progress for library "${library.name}" (${library.id})`)
      return stats
    }

    this.scanningLibraryIds.add(library.id)
    try {
      return await this._executeScanEpub3Folders(library, epub3Folders, stats, libraryScan)
    } finally {
      this.scanningLibraryIds.delete(library.id)
    }
  }

  async _executeScanEpub3Folders(library, epub3Folders, stats, libraryScan) {
    const autoMatch = library.settings?.epub3AutoMatchExistingBooks !== false
    const audiobooksOnly = !!library.settings?.audiobooksOnly
    const log = (level, msg) => {
      if (libraryScan?.addLog) libraryScan.addLog(level, `[Epub3Scanner] ${msg}`)
      else Logger.info(`[Epub3Scanner] ${msg}`)
    }

    const allFiles = epub3Folders.length ? await this.discoverEpub3Files(epub3Folders, { includeInvalid: true }) : []
    const discoveredFiles = []
    const invalidByPath = new Map()
    for (const file of allFiles) {
      if (file.isValidEpub3) {
        discoveredFiles.push(file)
      } else {
        invalidByPath.set(file.metadata.path, file)
      }
    }
    stats.discovered = discoveredFiles.length
    stats.invalidSkipped = invalidByPath.size
    if (epub3Folders.length) {
      log(
        LogLevel.INFO,
        `Discovered ${discoveredFiles.length} valid EPUB3 file(s) across ${epub3Folders.length} EPUB3 folder(s)${invalidByPath.size ? ` (${invalidByPath.size} invalid skipped)` : ''}`
      )
    }

    const existingItems = await Database.libraryItemModel.findAllExpandedWhere({
      libraryId: library.id
    })

    const discoveredByPath = new Map()
    const discoveredByIno = new Map()
    for (const file of discoveredFiles) {
      discoveredByPath.set(file.metadata.path, file)
      if (file.ino && file.ino !== '0' && !discoveredByIno.has(file.ino)) {
        discoveredByIno.set(file.ino, file)
      }
    }

    const claimedFilePaths = new Set()
    /** @type {Map<string, import('../models/LibraryItem')>} */
    const updatedItemsById = new Map()
    const addedItems = []
    /** @type {Map<string, Object>} Preserve previous sync config if an item's EPUB3 was moved/replaced */
    const preservedSyncConfigs = new Map()

    // Pass 0: Reconcile co-located readalong/ EPUB3 subfolders inside existing audiobook directories
    // (works even when audiobooksOnly is true and even when no separate epub3Folders are configured)
    for (const item of existingItems) {
      if (item.isFile || item.extraData?.isEpub3Standalone) continue
      const existingEpub3 = item.extraData?.epub3File
      if (existingEpub3 && !existingEpub3.isColocated) continue

      const colocatedRes = await this.syncColocatedReadAlongForItem(item, { library, emitUpdate: false })
      if (colocatedRes.updated) {
        updatedItemsById.set(item.id, item)
        if (colocatedRes.attached) {
          stats.linked++
          if (libraryScan) libraryScan.resultsUpdated++
          log(LogLevel.INFO, `Attached co-located read-along EPUB3 "${item.extraData?.epub3File?.metadata?.relPath}" to audiobook "${item.media?.title}"`)
        } else if (colocatedRes.removed) {
          stats.unlinked++
          if (libraryScan) libraryScan.resultsUpdated++
          log(LogLevel.INFO, `Unlinked removed co-located read-along EPUB3 from audiobook "${item.media?.title}"`)
        } else {
          stats.updated++
          if (libraryScan) libraryScan.resultsUpdated++
        }
      }
    }

    // Pass 1: Reconcile existing items that already have a linked epub3File (from separate epub3Folders) or are standalone EPUB3 items
    for (const item of existingItems) {
      const existingEpub3 = item.extraData?.epub3File
      const isStandalone = !!item.extraData?.isEpub3Standalone

      if (!existingEpub3 && !isStandalone) continue
      if (existingEpub3?.isColocated && !isStandalone) continue

      // In Audiobooks Only libraries, standalone EPUB3 books must not exist as separate items.
      // Remove the DB item (never touching the file on disk) and leave the file unclaimed so Pass 2 can still auto-match it to an audiobook.
      if (isStandalone && audiobooksOnly) {
        await this.removeReplacedStandaloneItem(item, null)
        stats.standaloneRemoved++
        if (libraryScan) libraryScan.resultsRemoved++
        log(LogLevel.INFO, `Removed standalone EPUB3 item "${item.media?.title}" because library is set to Audiobooks Only`)
        continue
      }

      const existingPath = existingEpub3?.metadata?.path || item.path
      const existingIno = existingEpub3?.ino || item.ino

      let matchedFile = discoveredByPath.get(existingPath) || null
      if (!matchedFile && existingIno && existingIno !== '0') {
        const inoCandidate = discoveredByIno.get(existingIno)
        if (inoCandidate && !claimedFilePaths.has(inoCandidate.metadata.path)) {
          matchedFile = inoCandidate
        }
      }
      if (matchedFile && claimedFilePaths.has(matchedFile.metadata.path)) {
        matchedFile = null
      }

      if (!matchedFile) {
        const invalidFile = invalidByPath.get(existingPath) || null
        if (isStandalone) {
          if (invalidFile) {
            // Previously imported standalone item failed EPUB3+audio validation: remove DB item (never touching disk file)
            await this.removeReplacedStandaloneItem(item, null)
            stats.standaloneRemoved++
            if (libraryScan) libraryScan.resultsRemoved++
            log(LogLevel.WARN, `Removed invalid standalone EPUB3 item "${item.media?.title}" (${invalidFile.validationError})`)
          } else if (!item.isMissing) {
            item.isMissing = true
            await item.save()
            updatedItemsById.set(item.id, item)
            if (libraryScan) libraryScan.resultsMissing++
            log(LogLevel.WARN, `Standalone EPUB3 item "${item.media?.title}" is missing at "${existingPath}"`)
          }
        } else {
          // Preserve sync config in case Pass 2 re-links a renamed/replaced file to this same audiobook
          preservedSyncConfigs.set(item.id, {
            syncMode: existingEpub3.syncMode,
            audioOffset: existingEpub3.audioOffset,
            chapterMap: existingEpub3.chapterMap
          })
          const newExtraData = { ...(item.extraData || {}) }
          delete newExtraData.epub3File
          item.extraData = newExtraData
          item.changed('extraData', true)
          await item.save()
          updatedItemsById.set(item.id, item)
          stats.unlinked++
          if (invalidFile) {
            log(LogLevel.WARN, `Unlinked invalid EPUB3 file "${existingPath}" from audiobook "${item.media?.title}": ${invalidFile.validationError}`)
          } else {
            log(LogLevel.INFO, `Unlinked removed EPUB3 file "${existingPath}" from audiobook "${item.media?.title}"`)
          }
        }
        continue
      }

      claimedFilePaths.add(matchedFile.metadata.path)

      const fileChanged =
        !existingEpub3 ||
        existingEpub3.metadata?.path !== matchedFile.metadata.path ||
        existingEpub3.metadata?.mtimeMs !== matchedFile.metadata.mtimeMs ||
        existingEpub3.metadata?.size !== matchedFile.metadata.size ||
        existingEpub3.hasMediaOverlays !== matchedFile.hasMediaOverlays ||
        existingEpub3.hasEmbeddedAudio !== matchedFile.hasEmbeddedAudio ||
        item.isMissing

      if (fileChanged) {
        const refreshedEpub3 = buildEpub3FileObject(matchedFile, {
          syncMode: existingEpub3?.syncMode || 'auto',
          audioOffset: existingEpub3?.audioOffset || 0,
          chapterMap: existingEpub3?.chapterMap || [],
          autoMatched: existingEpub3?.autoMatched,
          linkedAt: existingEpub3?.linkedAt
        })
        item.extraData = {
          ...(item.extraData || {}),
          epub3File: refreshedEpub3
        }
        item.changed('extraData', true)

        if (isStandalone) {
          item.path = matchedFile.metadata.path
          item.relPath = matchedFile.metadata.relPath
          item.ino = matchedFile.ino
          item.size = matchedFile.metadata.size
          item.mtime = matchedFile.metadata.mtimeMs
          item.ctime = matchedFile.metadata.ctimeMs
          item.birthtime = matchedFile.metadata.birthtimeMs
          item.lastScan = Date.now()
          item.lastScanVersion = packageJson.version
          item.isMissing = false
          item.libraryFiles = [buildStandaloneLibraryFileJson(matchedFile)]
          item.changed('libraryFiles', true)
          if (item.media) {
            item.media.ebookFile = {
              ino: matchedFile.ino,
              metadata: matchedFile.metadata,
              ebookFormat: 'epub',
              isEpub3: matchedFile.isEpub3,
              hasMediaOverlays: matchedFile.hasMediaOverlays,
              hasEmbeddedAudio: matchedFile.hasEmbeddedAudio,
              epub3Duration: matchedFile.duration,
              addedAt: item.media.ebookFile?.addedAt || Date.now(),
              updatedAt: Date.now()
            }
            item.media.changed('ebookFile', true)
            await item.media.save()
          }
        }

        await item.save()
        updatedItemsById.set(item.id, item)
        stats.updated++
        if (libraryScan) libraryScan.resultsUpdated++
      }
    }

    // Build pool of existing audiobook items without an epub3File for auto-matching
    const unlinkedAudiobooks = existingItems.filter((item) => !item.extraData?.isEpub3Standalone && !item.extraData?.epub3File)

    // Pass 2: Handle unclaimed discovered EPUB3 files
    for (const file of discoveredFiles) {
      if (claimedFilePaths.has(file.metadata.path)) continue

      let matchedAudiobook = null
      if (autoMatch && unlinkedAudiobooks.length) {
        const { bestMatch } = this.scoreMatchingLibraryItems(file, unlinkedAudiobooks)
        if (bestMatch) {
          matchedAudiobook = bestMatch.item
          log(LogLevel.INFO, `Auto-matched EPUB3 "${file.metadata.filename}" to audiobook "${matchedAudiobook.media.title}" (reason: ${bestMatch.reason}, score: ${bestMatch.score})`)
        }
      }

      if (matchedAudiobook) {
        const preserved = preservedSyncConfigs.get(matchedAudiobook.id)
        const epub3Obj = buildEpub3FileObject(file, {
          syncMode: preserved?.syncMode || (file.hasEmbeddedAudio ? 'auto' : 'audiobook'),
          audioOffset: preserved?.audioOffset || 0,
          chapterMap: preserved?.chapterMap || [],
          autoMatched: true
        })
        matchedAudiobook.extraData = {
          ...(matchedAudiobook.extraData || {}),
          epub3File: epub3Obj
        }
        matchedAudiobook.changed('extraData', true)
        await matchedAudiobook.save()

        const idx = unlinkedAudiobooks.indexOf(matchedAudiobook)
        if (idx >= 0) unlinkedAudiobooks.splice(idx, 1)

        updatedItemsById.set(matchedAudiobook.id, matchedAudiobook)
        stats.linked++
        if (libraryScan) libraryScan.resultsUpdated++
      } else if (!audiobooksOnly) {
        const standaloneItem = await this.createStandaloneEpub3LibraryItem(library, file, libraryScan)
        if (standaloneItem) {
          addedItems.push(standaloneItem)
          stats.standaloneAdded++
          if (libraryScan) libraryScan.resultsAdded++
        }
      } else {
        stats.skippedStandalone++
        log(LogLevel.DEBUG, `Skipping standalone EPUB3 import for "${file.metadata.filename}" because library is set to Audiobooks Only`)
      }
    }

    const updatedItems = Array.from(updatedItemsById.values())
    if (updatedItems.length) {
      SocketAuthority.libraryItemsEmitter('items_updated', updatedItems)
    }
    if (addedItems.length) {
      SocketAuthority.libraryItemsEmitter('items_added', addedItems)
    }
    if (stats.linked > 0 || stats.standaloneAdded > 0) {
      const shelfEnabled = await autoEnableReadAlongShelf(library)
      if (shelfEnabled) {
        SocketAuthority.emitter('library_updated', library.toOldJSON())
        log(LogLevel.INFO, `Auto-enabled "Read-along Books" home shelf for library "${library.name}"`)
      }
    }

    return stats
  }

  /**
   * Re-scan a single standalone EPUB3 item or refresh a linked EPUB3 file on an audiobook item.
   *
   * @param {import('../models/LibraryItem')} libraryItem
   * @returns {Promise<number>} ScanResult
   */
  async rescanLibraryItemEpub3(libraryItem) {
    if (!libraryItem || !libraryItem.isBook) return ScanResult.NOTHING

    const isStandalone = !!libraryItem.extraData?.isEpub3Standalone
    const epub3File = libraryItem.extraData?.epub3File
    const targetPath = epub3File?.metadata?.path || (isStandalone ? libraryItem.path : null)
    if (!targetPath) return ScanResult.UPTODATE

    const exists = await fileUtils.checkPathIsFile(targetPath)
    if (!exists) {
      if (isStandalone) {
        if (!libraryItem.isMissing) {
          libraryItem.isMissing = true
          await libraryItem.save()
          const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
          if (expanded) SocketAuthority.libraryItemEmitter('item_updated', expanded)
          return ScanResult.UPDATED
        }
        return ScanResult.UPTODATE
      }
      const nextExtra = { ...(libraryItem.extraData || {}) }
      delete nextExtra.epub3File
      libraryItem.extraData = nextExtra
      libraryItem.changed('extraData', true)
      await libraryItem.save()
      const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
      if (expanded) SocketAuthority.libraryItemEmitter('item_updated', expanded)
      return ScanResult.UPDATED
    }

    const stats = await fileUtils.getFileTimestampsWithIno(targetPath)
    const overlayData = await parseEpub3MediaOverlays.parse(targetPath, { bypassCache: true })
    if (!stats) return ScanResult.NOTHING

    const validation = validateEpub3OverlayData(overlayData)
    if (!validation.valid) {
      Logger.warn(`[Epub3Scanner] Rescan found invalid EPUB3 at "${targetPath}": ${validation.reason}`)
      if (!isStandalone) {
        const nextExtra = { ...(libraryItem.extraData || {}) }
        delete nextExtra.epub3File
        libraryItem.extraData = nextExtra
        libraryItem.changed('extraData', true)
        await libraryItem.save()
        const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
        if (expanded) SocketAuthority.libraryItemEmitter('item_updated', expanded)
        return ScanResult.UPDATED
      }
      return ScanResult.NOTHING
    }

    const updatedMeta = {
      ...(epub3File?.metadata || {}),
      filename: Path.basename(targetPath),
      ext: '.epub',
      path: fileUtils.filePathToPOSIX(targetPath),
      relPath: epub3File?.metadata?.relPath || libraryItem.relPath || Path.basename(targetPath),
      size: stats.size || 0,
      mtimeMs: stats.mtimeMs || 0,
      ctimeMs: stats.ctimeMs || 0,
      birthtimeMs: stats.birthtimeMs || 0
    }

    const refreshed = buildEpub3FileObject(
      {
        ino: stats.ino,
        epub3FolderId: epub3File?.epub3FolderId || libraryItem.extraData?.epub3FolderId || null,
        metadata: updatedMeta,
        epubVersion: overlayData.epubVersion,
        isEpub3: overlayData.isEpub3,
        hasMediaOverlays: overlayData.hasMediaOverlays,
        hasEmbeddedAudio: overlayData.hasEmbeddedAudio,
        duration: overlayData.totalDuration || 0,
        cueCount: overlayData.cues?.length || 0
      },
      {
        syncMode: epub3File?.syncMode || 'auto',
        audioOffset: epub3File?.audioOffset || 0,
        chapterMap: epub3File?.chapterMap || [],
        autoMatched: epub3File?.autoMatched,
        isColocated: epub3File?.isColocated,
        linkedAt: epub3File?.linkedAt
      }
    )

    libraryItem.extraData = {
      ...(libraryItem.extraData || {}),
      epub3File: refreshed
    }
    libraryItem.changed('extraData', true)

    if (isStandalone) {
      libraryItem.ino = stats.ino
      libraryItem.size = stats.size || 0
      libraryItem.mtime = stats.mtimeMs || 0
      libraryItem.ctime = stats.ctimeMs || 0
      libraryItem.birthtime = stats.birthtimeMs || 0
      libraryItem.lastScan = Date.now()
      libraryItem.lastScanVersion = packageJson.version
      libraryItem.isMissing = false
      libraryItem.libraryFiles = [buildStandaloneLibraryFileJson({ ino: stats.ino, metadata: updatedMeta })]
      libraryItem.changed('libraryFiles', true)

      const media = libraryItem.media || (await libraryItem.getMedia())
      if (media) {
        media.ebookFile = {
          ino: stats.ino,
          metadata: updatedMeta,
          ebookFormat: 'epub',
          isEpub3: !!overlayData.isEpub3,
          hasMediaOverlays: !!overlayData.hasMediaOverlays,
          hasEmbeddedAudio: !!overlayData.hasEmbeddedAudio,
          epub3Duration: overlayData.totalDuration || 0,
          addedAt: media.ebookFile?.addedAt || Date.now(),
          updatedAt: Date.now()
        }
        media.changed('ebookFile', true)
        await media.save()
      }
    }

    await libraryItem.save()
    const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
    if (expanded) SocketAuthority.libraryItemEmitter('item_updated', expanded)
    return ScanResult.UPDATED
  }

  /**
   * Create a standalone Book LibraryItem backed by an EPUB3 file in an epub3Folder.
   * Note: Keeps book.duration = 0 (since audioFiles is empty) so external mobile apps
   * do not misclassify the item as playable via POST /api/items/:id/play; EPUB3 duration
   * is stored on extraData.epub3File.duration and ebookFile.epub3Duration.
   *
   * @param {import('../models/Library')} library
   * @param {Object} file Discovered EPUB3 file info
   * @param {import('./LibraryScan')|null} [libraryScan]
   * @returns {Promise<import('../models/LibraryItem')|null>}
   */
  async createStandaloneEpub3LibraryItem(library, file, libraryScan = null) {
    const itemId = uuidv4()
    const epub3Obj = buildEpub3FileObject(file, {
      syncMode: file.hasEmbeddedAudio ? 'embedded' : 'auto',
      autoMatched: false
    })

    let coverPath = null
    if (file.ebookCoverPath) {
      coverPath = await CoverManager.saveEbookCoverArt(
        {
          path: file.metadata.path,
          ebookFormat: 'epub',
          ebookCoverPath: file.ebookCoverPath
        },
        itemId,
        null
      )
    }

    const bookAuthors = []
    const newAuthorNames = new Set()
    const createdAtTs = Date.now()
    for (const authorName of file.authors || []) {
      if (!authorName) continue
      const existingAuthorId = await Database.getAuthorIdByName(library.id, authorName)
      if (existingAuthorId) {
        bookAuthors.push({ authorId: existingAuthorId })
        if (libraryScan?.authorsNumBooksChangedIds) {
          libraryScan.authorsNumBooksChangedIds.add(existingAuthorId)
        }
      } else {
        bookAuthors.push({
          createdAt: createdAtTs + bookAuthors.length,
          author: {
            libraryId: library.id,
            name: authorName,
            lastFirst: Database.authorModel.getLastFirst(authorName)
          }
        })
        newAuthorNames.add(authorName)
      }
    }

    const bookSeries = []
    const linkedSeriesIds = new Set()
    for (const seriesObj of file.series || []) {
      if (!seriesObj?.name) continue
      let seriesId = await Database.getSeriesIdByName(library.id, seriesObj.name)
      if (!seriesId) {
        let series
        let seriesCreated = false
        try {
          series = await Database.seriesModel.create({
            name: seriesObj.name,
            nameIgnorePrefix: getTitleIgnorePrefix(seriesObj.name),
            libraryId: library.id
          })
          seriesCreated = true
        } catch (error) {
          if (error.name !== 'SequelizeUniqueConstraintError') throw error
          series = await Database.seriesModel.findOne({
            where: { name: seriesObj.name, libraryId: library.id }
          })
        }
        if (!series) continue
        seriesId = series.id
        if (seriesCreated) {
          Database.addSeriesToFilterData(library.id, series.name, series.id)
        }
      }
      if (linkedSeriesIds.has(seriesId)) continue
      linkedSeriesIds.add(seriesId)
      bookSeries.push({
        seriesId,
        sequence: seriesObj.sequence || null
      })
    }

    const bookObject = {
      title: file.title,
      titleIgnorePrefix: getTitleIgnorePrefix(file.title),
      subtitle: file.subtitle,
      publishedYear: file.publishedYear,
      publisher: file.publisher,
      description: file.description,
      isbn: file.isbn,
      asin: file.asin,
      language: file.language,
      explicit: false,
      abridged: false,
      coverPath,
      duration: 0,
      narrators: file.narrators || [],
      genres: file.genres || [],
      tags: file.tags || [],
      audioFiles: [],
      chapters: [],
      ebookFile: {
        ino: file.ino,
        metadata: file.metadata,
        ebookFormat: 'epub',
        isEpub3: file.isEpub3,
        hasMediaOverlays: file.hasMediaOverlays,
        hasEmbeddedAudio: file.hasEmbeddedAudio,
        epub3Duration: file.duration || 0,
        addedAt: Date.now(),
        updatedAt: Date.now()
      },
      bookAuthors,
      bookSeries
    }

    const libraryItemObj = {
      id: itemId,
      ino: file.ino,
      path: file.metadata.path,
      relPath: file.metadata.relPath,
      mediaType: 'book',
      isFile: true,
      isMissing: false,
      isInvalid: false,
      mtime: file.metadata.mtimeMs,
      ctime: file.metadata.ctimeMs,
      birthtime: file.metadata.birthtimeMs,
      size: file.metadata.size,
      lastScan: Date.now(),
      lastScanVersion: packageJson.version,
      libraryFiles: [buildStandaloneLibraryFileJson(file)],
      extraData: {
        isEpub3Standalone: true,
        epub3FolderId: file.epub3FolderId || null,
        epub3File: epub3Obj
      },
      libraryId: library.id,
      libraryFolderId: null,
      title: file.title,
      titleIgnorePrefix: getTitleIgnorePrefix(file.title),
      authorNamesFirstLast: (file.authors || []).join(', '),
      authorNamesLastFirst: (file.authors || []).map((a) => Database.authorModel.getLastFirst(a)).join(', '),
      book: bookObject
    }

    const createdItem = await Database.libraryItemModel.create(libraryItemObj, {
      include: {
        model: Database.bookModel,
        include: [
          {
            model: Database.bookSeriesModel,
            include: { model: Database.seriesModel }
          },
          {
            model: Database.bookAuthorModel,
            include: { model: Database.authorModel }
          }
        ]
      }
    })

    if (createdItem.book?.bookAuthors?.length) {
      for (const ba of createdItem.book.bookAuthors) {
        if (ba.author) {
          Database.addAuthorToFilterData(library.id, ba.author.name, ba.author.id)
          if (newAuthorNames.has(ba.author.name)) {
            SocketAuthority.emitter('author_added', ba.author.toOldJSON())
          }
        }
      }
    }

    return Database.libraryItemModel.getExpandedById(createdItem.id)
  }

  /**
   * Cleanly remove a replaced standalone EPUB3 item after linking its file to an existing audiobook:
   * - Migrates MediaProgress rows for users who don't already have progress on targetLibraryItem
   * - Removes remaining MediaProgress, playlist entries, RSS feeds, cover cache, metadata dir
   * - Removes orphaned authors & series
   *
   * @param {import('../models/LibraryItem')} standaloneItem
   * @param {import('../models/LibraryItem')} targetLibraryItem
   */
  async removeReplacedStandaloneItem(standaloneItem, targetLibraryItem = null) {
    const expandedStandalone = await Database.libraryItemModel.getExpandedById(standaloneItem.id)
    const oldMediaId = standaloneItem.mediaId
    const newMediaId = targetLibraryItem?.mediaId || null

    // Migrate MediaProgress for users who do not yet have progress on the target audiobook,
    // or clean up orphaned progress rows if the standalone item is simply being removed.
    const standaloneProgressRows = await Database.mediaProgressModel.findAll({
      where: { mediaItemId: oldMediaId }
    })
    for (const progressRow of standaloneProgressRows) {
      if (newMediaId && targetLibraryItem) {
        const existingTargetProgress = await Database.mediaProgressModel.findOne({
          where: { userId: progressRow.userId, mediaItemId: newMediaId }
        })
        if (!existingTargetProgress) {
          progressRow.mediaItemId = newMediaId
          progressRow.extraData = {
            ...(progressRow.extraData || {}),
            libraryItemId: targetLibraryItem.id
          }
          progressRow.changed('extraData', true)
          await progressRow.save()
          continue
        }
      }
      await progressRow.destroy()
    }

    await Database.playlistModel.removeMediaItemsFromPlaylists([oldMediaId]).catch((err) => {
      Logger.warn(`[Epub3Scanner] Failed to clean playlists for replaced standalone item "${standaloneItem.id}"`, err)
    })
    await RssFeedManager.closeFeedForEntityId(standaloneItem.id).catch(() => {})
    await CacheManager.purgeCoverCache(standaloneItem.id).catch(() => {})

    if (global.MetadataPath) {
      const itemMetadataDir = Path.join(global.MetadataPath, 'items', standaloneItem.id)
      await fs.remove(itemMetadataDir).catch(() => {})
    }

    const authorIds = expandedStandalone?.media?.authors?.map((a) => a.id) || []
    const seriesIds = expandedStandalone?.media?.series?.map((s) => s.id) || []

    await Database.libraryItemModel.removeById(standaloneItem.id)
    SocketAuthority.emitter('item_removed', { id: standaloneItem.id, libraryId: standaloneItem.libraryId })

    // Clean up empty authors & series left behind by the removed standalone item
    for (const authorId of authorIds) {
      const bookCount = await Database.bookAuthorModel.count({ where: { authorId } })
      if (bookCount === 0) {
        await Database.authorModel.destroy({ where: { id: authorId } })
        Database.removeAuthorFromFilterData(standaloneItem.libraryId, authorId)
        SocketAuthority.emitter('author_removed', { id: authorId, libraryId: standaloneItem.libraryId })
      }
    }
    for (const seriesId of seriesIds) {
      const bookCount = await Database.bookSeriesModel.count({ where: { seriesId } })
      if (bookCount === 0) {
        await Database.seriesModel.destroy({ where: { id: seriesId } })
        Database.removeSeriesFromFilterData(standaloneItem.libraryId, seriesId)
      }
    }
  }

  /**
   * Manually link an EPUB3 file from one of the library's configured epub3Folders to an existing Book LibraryItem.
   * Enforces canonical realpath containment (blocking symlink escapes) and requires a valid EPUB archive.
   *
   * @param {import('../models/Library')} library
   * @param {import('../models/LibraryItem')} libraryItem
   * @param {string} epub3FilePath
   * @param {{ syncMode?: string, audioOffset?: number, chapterMap?: Array, removeStandaloneItem?: boolean }} [options]
   * @returns {Promise<{ libraryItem: import('../models/LibraryItem'), epub3File: Object }>}
   */
  async linkEpub3ToLibraryItem(library, libraryItem, epub3FilePath, options = {}) {
    if (!library || !library.isBook) {
      throw new Error('EPUB3 linking is only supported for book libraries')
    }
    if (!libraryItem || !libraryItem.isBook) {
      throw new Error('Target library item must be a book')
    }
    if (libraryItem.extraData?.isEpub3Standalone) {
      throw new Error('Cannot link an EPUB3 file onto a standalone EPUB3 item; link onto an existing audiobook instead')
    }

    const epub3Folders = library.settings?.epub3Folders || []
    const resolvedPath = fileUtils.filePathToPOSIX(Path.resolve(epub3FilePath))

    if (Path.extname(resolvedPath).toLowerCase() !== '.epub') {
      throw new Error('Selected file must have a .epub extension')
    }

    const exists = await fileUtils.checkPathIsFile(resolvedPath)
    if (!exists) {
      throw new Error('EPUB3 file does not exist on disk')
    }

    // Canonicalize both file and configured EPUB3 folders to prevent symlink escapes
    const realFilePath = await safeRealpathPOSIX(resolvedPath)
    if (!realFilePath) {
      throw new Error('Unable to resolve EPUB3 file path')
    }

    let containingFolder = null
    let containingRealFolderPath = null
    for (const folder of epub3Folders) {
      const folderPath = fileUtils.filePathToPOSIX(folder.fullPath || folder.path || '')
      if (!folderPath) continue
      const realFolderPath = await safeRealpathPOSIX(folderPath)
      if (realFolderPath && fileUtils.isSameOrSubPath(folderPath, resolvedPath) && fileUtils.isSameOrSubPath(realFolderPath, realFilePath)) {
        containingFolder = folder
        containingRealFolderPath = realFolderPath
        break
      }
    }
    if (!containingFolder || !containingRealFolderPath) {
      throw new Error('EPUB3 file path must be inside one of the library configured EPUB3 folders')
    }

    const stats = await fileUtils.getFileTimestampsWithIno(realFilePath)
    if (!stats || !stats.ino) {
      throw new Error('Unable to read EPUB3 file stats')
    }

    const overlayData = await parseEpub3MediaOverlays.parse(realFilePath, { bypassCache: true })
    const validation = validateEpub3OverlayData(overlayData)
    if (!validation.valid) {
      throw new Error(`Cannot link EPUB3: ${validation.reason}`)
    }

    const folderPath = fileUtils.filePathToPOSIX(containingFolder.fullPath || containingFolder.path)
    const relPath = Path.posix.relative(folderPath, resolvedPath)

    const discovered = {
      ino: stats.ino,
      epub3FolderId: containingFolder.id || null,
      metadata: {
        filename: Path.basename(resolvedPath),
        ext: '.epub',
        path: resolvedPath,
        relPath,
        size: stats.size || 0,
        mtimeMs: stats.mtimeMs || 0,
        ctimeMs: stats.ctimeMs || 0,
        birthtimeMs: stats.birthtimeMs || 0
      },
      epubVersion: overlayData.epubVersion || null,
      isEpub3: !!overlayData.isEpub3,
      hasMediaOverlays: !!overlayData.hasMediaOverlays,
      hasEmbeddedAudio: !!overlayData.hasEmbeddedAudio,
      duration: overlayData.totalDuration || 0,
      cueCount: overlayData.cues?.length || 0
    }

    const validSyncModes = ['auto', 'embedded', 'audiobook']
    const syncMode = validSyncModes.includes(options.syncMode) ? options.syncMode : 'auto'

    const epub3Obj = buildEpub3FileObject(discovered, {
      syncMode,
      audioOffset: options.audioOffset || 0,
      chapterMap: options.chapterMap || [],
      autoMatched: false
    })

    // If this EPUB3 file was previously linked to another item or imported as a standalone item, clean up the old reference
    const allLibraryItems = await Database.libraryItemModel.findAll({
      where: { libraryId: library.id }
    })
    for (const otherItem of allLibraryItems) {
      if (otherItem.id === libraryItem.id) continue
      const otherPath = otherItem.extraData?.epub3File?.metadata?.path
      if (otherPath === resolvedPath) {
        if (otherItem.extraData?.isEpub3Standalone && options.removeStandaloneItem !== false) {
          Logger.info(`[Epub3Scanner] Removing duplicate standalone EPUB3 item "${otherItem.id}" after linking to "${libraryItem.id}"`)
          await this.removeReplacedStandaloneItem(otherItem, libraryItem)
        } else {
          const updatedExtra = { ...(otherItem.extraData || {}) }
          delete updatedExtra.epub3File
          otherItem.extraData = updatedExtra
          otherItem.changed('extraData', true)
          await otherItem.save()
          const expandedOther = await Database.libraryItemModel.getExpandedById(otherItem.id)
          if (expandedOther) SocketAuthority.libraryItemEmitter('item_updated', expandedOther)
        }
      }
    }

    libraryItem.extraData = {
      ...(libraryItem.extraData || {}),
      epub3File: epub3Obj
    }
    libraryItem.changed('extraData', true)
    await libraryItem.save()

    const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
    SocketAuthority.libraryItemEmitter('item_updated', expanded)

    const shelfEnabled = await autoEnableReadAlongShelf(library)
    if (shelfEnabled) {
      SocketAuthority.emitter('library_updated', library.toOldJSON())
    }

    return { libraryItem: expanded, epub3File: epub3Obj }
  }

  /**
   * Unlink an EPUB3 file from a Book LibraryItem.
   *
   * @param {import('../models/LibraryItem')} libraryItem
   * @returns {Promise<import('../models/LibraryItem')>}
   */
  async unlinkEpub3FromLibraryItem(libraryItem) {
    if (!libraryItem?.extraData?.epub3File) {
      return libraryItem
    }
    if (libraryItem.extraData?.isEpub3Standalone) {
      throw new Error('Cannot unlink EPUB3 from a standalone EPUB3 library item; delete the item instead')
    }

    const updatedExtra = { ...(libraryItem.extraData || {}) }
    delete updatedExtra.epub3File
    libraryItem.extraData = updatedExtra
    libraryItem.changed('extraData', true)
    await libraryItem.save()

    const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
    SocketAuthority.libraryItemEmitter('item_updated', expanded)
    return expanded
  }

  /**
   * Update sync configuration (syncMode, audioOffset, chapterMap) for a LibraryItem's EPUB3.
   * Works for both linked EPUB3 files (extraData.epub3File) and co-located EPUB3 files (extraData.epub3SyncConfig).
   *
   * @param {import('../models/LibraryItem')} libraryItem
   * @param {{ syncMode?: string, audioOffset?: number, chapterMap?: Array }} payload
   * @returns {Promise<import('../models/LibraryItem')>}
   */
  async updateEpub3SyncConfig(libraryItem, payload = {}) {
    const validSyncModes = ['auto', 'embedded', 'audiobook']
    const nextExtraData = { ...(libraryItem.extraData || {}) }
    const target = nextExtraData.epub3File
      ? { ...nextExtraData.epub3File }
      : { ...(nextExtraData.epub3SyncConfig || { syncMode: 'auto', audioOffset: 0, chapterMap: [] }) }

    if (payload.syncMode !== undefined) {
      if (!validSyncModes.includes(payload.syncMode)) {
        throw new Error(`Invalid syncMode "${payload.syncMode}". Must be one of: ${validSyncModes.join(', ')}`)
      }
      target.syncMode = payload.syncMode
    }
    if (payload.audioOffset !== undefined) {
      const offset = Number(payload.audioOffset)
      if (!Number.isFinite(offset) || offset < -86400 || offset > 86400) {
        throw new Error('audioOffset must be a finite number between -86400 and 86400 seconds')
      }
      target.audioOffset = Number(offset.toFixed(3))
    }
    if (payload.chapterMap !== undefined) {
      if (!Array.isArray(payload.chapterMap)) {
        throw new Error('chapterMap must be an array')
      }
      target.chapterMap = payload.chapterMap
        .filter((entry) => entry && Number.isInteger(entry.smilSpineIndex) && Number.isFinite(Number(entry.offset)))
        .map((entry) => ({
          smilSpineIndex: entry.smilSpineIndex,
          audiobookChapterId: entry.audiobookChapterId ?? null,
          offset: Number(Number(entry.offset).toFixed(3))
        }))
    }
    target.updatedAt = Date.now()

    if (nextExtraData.epub3File) {
      nextExtraData.epub3File = target
    } else {
      nextExtraData.epub3SyncConfig = target
    }

    libraryItem.extraData = nextExtraData
    libraryItem.changed('extraData', true)
    await libraryItem.save()

    const expanded = await Database.libraryItemModel.getExpandedById(libraryItem.id)
    SocketAuthority.libraryItemEmitter('item_updated', expanded)
    return expanded
  }

  /**
   * List all discovered EPUB3 files across a library's configured epub3Folders,
   * annotated with their link status and suggested audiobook matches.
   *
   * @param {import('../models/Library')} library
   * @returns {Promise<{ epub3Folders: Array, files: Array }>}
   */
  async getLibraryEpub3Status(library) {
    const epub3Folders = library.settings?.epub3Folders || []
    const discoveredFiles = await this.discoverEpub3Files(epub3Folders, { includeInvalid: true })
    const existingItems = await Database.libraryItemModel.findAllExpandedWhere({
      libraryId: library.id
    })

    const linkedByPath = new Map()
    for (const item of existingItems) {
      const epub3Path = item.extraData?.epub3File?.metadata?.path
      if (epub3Path) {
        linkedByPath.set(epub3Path, item)
      }
    }

    const audiobookCandidates = existingItems.filter((item) => !item.extraData?.isEpub3Standalone)

    const files = discoveredFiles.map((file) => {
      const linkedItem = linkedByPath.get(file.metadata.path) || null
      const { suggestions } = file.isValidEpub3 ? this.scoreMatchingLibraryItems(file, audiobookCandidates) : { suggestions: [] }

      return {
        ino: file.ino,
        epub3FolderId: file.epub3FolderId,
        filename: file.metadata.filename,
        path: file.metadata.path,
        relPath: file.metadata.relPath,
        size: file.metadata.size,
        title: file.title,
        authors: file.authors,
        isbn: file.isbn,
        asin: file.asin,
        epubVersion: file.epubVersion,
        isEpub3: file.isEpub3,
        hasMediaOverlays: file.hasMediaOverlays,
        hasEmbeddedAudio: file.hasEmbeddedAudio,
        isValidEpub3: !!file.isValidEpub3,
        validationError: file.validationError || null,
        duration: file.duration,
        cueCount: file.cueCount,
        linkedLibraryItemId: linkedItem?.id || null,
        linkedLibraryItemTitle: linkedItem?.media?.title || null,
        linkedHasAudioTracks: !!linkedItem?.media?.hasAudioTracks,
        isStandalone: !!linkedItem?.extraData?.isEpub3Standalone,
        syncMode: linkedItem?.extraData?.epub3File?.syncMode || null,
        audioOffset: linkedItem?.extraData?.epub3File?.audioOffset || 0,
        suggestedMatches: suggestions
      }
    })

    return {
      epub3Folders,
      files
    }
  }
}

module.exports = new Epub3Scanner()
module.exports.normalizeMatchString = normalizeMatchString
module.exports.stripEditionSuffixes = stripEditionSuffixes
module.exports.extractTitleVariants = extractTitleVariants
module.exports.isReadAlongSubdirName = isReadAlongSubdirName
module.exports.normalizeIdentifier = normalizeIdentifier
module.exports.buildEpub3FileObject = buildEpub3FileObject
module.exports.validateEpub3OverlayData = validateEpub3OverlayData
