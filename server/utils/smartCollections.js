const axios = require('axios')
const { LRUCache } = require('lru-cache')
const Logger = require('../Logger')
const { refreshCollectionBookCache } = require('./parentalControls')

const KID_POSITIVE_PATTERNS = [
  "children's",
  'children',
  'juvenile',
  'middle grade',
  'picture book',
  'bedtime',
  'kids',
  'early reader',
  'chapter book',
  'ages 0',
  'ages 2',
  'ages 3',
  'ages 4',
  'ages 5',
  'ages 6',
  'ages 7',
  'ages 8',
  'ages 9',
  'ages 10',
  'ages 11',
  'ages 12'
]

const KID_YA_PATTERNS = ['young adult', 'teen & young adult', 'teen fiction', 'ya fiction']

const KID_BLOCKED_PATTERNS = ['erotica', 'horror', 'true crime', 'slasher', 'dark romance', 'dark fantasy', 'grimdark', 'murder', 'crime', 'thriller', 'nsfw', '18+', 'adult fiction', 'adult only', 'mature', 'explicit']

const SMART_COLLECTION_SORT_OPTIONS = ['title', 'series', 'author', 'publishedYear', 'addedAt', 'duration', 'rating']

// Cache external lookups (keyed by asin:XXX or isbn:XXX or title:XXX) for 7 days
const externalKidLookupCache = new LRUCache({
  max: 2000,
  ttl: 1000 * 60 * 60 * 24 * 7
})

function normalizeStringList(arr, maxItems = 100) {
  if (!Array.isArray(arr)) return []
  const seen = new Set()
  const out = []
  for (const raw of arr) {
    if (typeof raw !== 'string') continue
    const val = raw.trim()
    if (!val) continue
    const key = val.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(val)
    if (out.length >= maxItems) break
  }
  return out
}

/**
 * Normalize and validate a Smart Collection configuration object.
 * @param {any} input
 */
function normalizeSmartCollectionConfig(input) {
  if (!input || typeof input !== 'object') return null

  const preset = input.preset === 'kids' ? 'kids' : 'custom'
  const syncMode = input.syncMode === 'add_only' ? 'add_only' : 'replace'
  const matchMode = input.matchMode === 'any' ? 'any' : 'all'
  const sortBy = SMART_COLLECTION_SORT_OPTIONS.includes(input.sortBy) ? input.sortBy : 'title'
  const sortDesc = Boolean(input.sortDesc)
  const minRatingRaw = input.minServerRating !== null && input.minServerRating !== undefined && input.minServerRating !== '' ? Number(input.minServerRating) : null
  const minServerRating = minRatingRaw !== null && Number.isFinite(minRatingRaw) && minRatingRaw >= 1 && minRatingRaw <= 5 ? minRatingRaw : null

  return {
    enabled: input.enabled !== false,
    preset,
    autoSyncOnScan: Boolean(input.autoSyncOnScan),
    syncMode,
    matchMode,
    sortBy,
    sortDesc,
    genres: normalizeStringList(input.genres),
    excludeGenres: normalizeStringList(input.excludeGenres),
    tags: normalizeStringList(input.tags),
    excludeTags: normalizeStringList(input.excludeTags),
    authors: normalizeStringList(input.authors),
    narrators: normalizeStringList(input.narrators),
    languages: normalizeStringList(input.languages),
    excludeExplicit: preset === 'kids' ? true : Boolean(input.excludeExplicit),
    minServerRating,
    useExternalKidLookup: preset === 'kids' ? Boolean(input.useExternalKidLookup) : false,
    kidIncludeYoungAdult: preset === 'kids' ? Boolean(input.kidIncludeYoungAdult) : false,
    lastSyncedAt: typeof input.lastSyncedAt === 'number' ? input.lastSyncedAt : null
  }
}

function matchesAnyKeyword(values, keywords) {
  if (!Array.isArray(values) || !values.length) return null
  for (const val of values) {
    if (typeof val !== 'string') continue
    const lower = val.toLowerCase()
    for (const kw of keywords) {
      if (lower.includes(kw)) return val
    }
  }
  return null
}

function listHasAnyExact(bookValues, targetValues) {
  if (!Array.isArray(bookValues) || !bookValues.length || !targetValues.length) return null
  const targetSet = new Set(targetValues.map((v) => v.toLowerCase()))
  for (const val of bookValues) {
    if (typeof val === 'string' && targetSet.has(val.toLowerCase())) {
      return val
    }
  }
  return null
}

/**
 * Evaluate local book metadata against a Smart Collection config.
 * Returns { matched: boolean, excluded: boolean, reason: string|null, needsExternalKidCheck: boolean }
 */
function evaluateBookLocally(book, config) {
  const genres = Array.isArray(book.genres) ? book.genres : []
  const tags = Array.isArray(book.tags) ? book.tags : []
  const narrators = Array.isArray(book.narrators) ? book.narrators : []
  const authors = Array.isArray(book.authors) ? book.authors.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean) : []
  const language = typeof book.language === 'string' ? book.language.trim() : ''

  // Hard exclusions always win
  if (config.excludeExplicit && book.explicit) {
    return { matched: false, excluded: true, reason: null, needsExternalKidCheck: false }
  }
  if (config.excludeGenres.length && listHasAnyExact(genres, config.excludeGenres)) {
    return { matched: false, excluded: true, reason: null, needsExternalKidCheck: false }
  }
  if (config.excludeTags.length && listHasAnyExact(tags, config.excludeTags)) {
    return { matched: false, excluded: true, reason: null, needsExternalKidCheck: false }
  }
  if (config.minServerRating !== null) {
    const avg = Number(book.serverRating?.averageRating ?? book.serverRating?.average ?? 0)
    if (!avg || avg < config.minServerRating) {
      return { matched: false, excluded: true, reason: null, needsExternalKidCheck: false }
    }
  }

  // Kids preset classifier
  if (config.preset === 'kids') {
    if (matchesAnyKeyword(genres, KID_BLOCKED_PATTERNS) || matchesAnyKeyword(tags, KID_BLOCKED_PATTERNS)) {
      return { matched: false, excluded: true, reason: null, needsExternalKidCheck: false }
    }

    const positiveKeywords = config.kidIncludeYoungAdult ? [...KID_POSITIVE_PATTERNS, ...KID_YA_PATTERNS] : KID_POSITIVE_PATTERNS
    const matchedGenre = matchesAnyKeyword(genres, positiveKeywords)
    if (matchedGenre) {
      return { matched: true, excluded: false, reason: `Genre: ${matchedGenre}`, needsExternalKidCheck: false }
    }
    const matchedTag = matchesAnyKeyword(tags, positiveKeywords)
    if (matchedTag) {
      return { matched: true, excluded: false, reason: `Tag: ${matchedTag}`, needsExternalKidCheck: false }
    }

    // Also allow explicit custom genres/tags if the parent added extra ones to a kid smart collection
    if (config.genres.length) {
      const g = listHasAnyExact(genres, config.genres)
      if (g) return { matched: true, excluded: false, reason: `Genre: ${g}`, needsExternalKidCheck: false }
    }
    if (config.tags.length) {
      const t = listHasAnyExact(tags, config.tags)
      if (t) return { matched: true, excluded: false, reason: `Tag: ${t}`, needsExternalKidCheck: false }
    }

    return {
      matched: false,
      excluded: false,
      reason: null,
      needsExternalKidCheck: Boolean(config.useExternalKidLookup)
    }
  }

  // Custom genre / metadata rules
  const activeChecks = []

  if (config.genres.length) {
    const hit = listHasAnyExact(genres, config.genres)
    activeChecks.push({ passed: Boolean(hit), reason: hit ? `Genre: ${hit}` : null })
  }
  if (config.tags.length) {
    const hit = listHasAnyExact(tags, config.tags)
    activeChecks.push({ passed: Boolean(hit), reason: hit ? `Tag: ${hit}` : null })
  }
  if (config.authors.length) {
    const lowerTargets = config.authors.map((a) => a.toLowerCase())
    const hit = authors.find((au) => lowerTargets.some((t) => au.toLowerCase().includes(t)))
    activeChecks.push({ passed: Boolean(hit), reason: hit ? `Author: ${hit}` : null })
  }
  if (config.narrators.length) {
    const hit = listHasAnyExact(narrators, config.narrators)
    activeChecks.push({ passed: Boolean(hit), reason: hit ? `Narrator: ${hit}` : null })
  }
  if (config.languages.length) {
    const hit = language && config.languages.some((l) => l.toLowerCase() === language.toLowerCase()) ? language : null
    activeChecks.push({ passed: Boolean(hit), reason: hit ? `Language: ${hit}` : null })
  }

  if (!activeChecks.length) {
    // Allow rating-only or non-explicit-only rules if explicitly configured
    if (config.minServerRating !== null) {
      return { matched: true, excluded: false, reason: `Rating ≥ ${config.minServerRating}★`, needsExternalKidCheck: false }
    }
    if (config.excludeExplicit || config.excludeGenres.length || config.excludeTags.length) {
      return { matched: true, excluded: false, reason: 'Matches exclusion filters', needsExternalKidCheck: false }
    }
    return { matched: false, excluded: false, reason: null, needsExternalKidCheck: false }
  }

  const passedChecks = activeChecks.filter((c) => c.passed)
  const matched = config.matchMode === 'any' ? passedChecks.length > 0 : passedChecks.length === activeChecks.length

  return {
    matched,
    excluded: false,
    reason: matched ? passedChecks.map((c) => c.reason).filter(Boolean).join(' · ') : null,
    needsExternalKidCheck: false
  }
}

/**
 * Query Audnexus (open-source Audible metadata API) and Open Library (Internet Archive)
 * to check if a book is categorized as Children's / Juvenile / Middle Grade.
 *
 * @param {object} book
 * @param {boolean} [includeYoungAdult=false]
 * @returns {Promise<{ matched: boolean, reason: string|null, source: string|null }>}
 */
async function lookupExternalKidFriendly(book, includeYoungAdult = false) {
  const positiveKeywords = includeYoungAdult ? [...KID_POSITIVE_PATTERNS, ...KID_YA_PATTERNS] : KID_POSITIVE_PATTERNS

  const cacheKey = book.asin
    ? `asin:${book.asin}:ya=${includeYoungAdult ? 1 : 0}`
    : book.isbn
      ? `isbn:${book.isbn}:ya=${includeYoungAdult ? 1 : 0}`
      : `title:${(book.title || '').toLowerCase()}:ya=${includeYoungAdult ? 1 : 0}`

  const cached = externalKidLookupCache.get(cacheKey)
  if (cached !== undefined) {
    return cached
  }

  // 1. Audnexus by ASIN (fast, highest signal for audiobooks)
  if (book.asin && typeof book.asin === 'string') {
    try {
      const resp = await axios.get(`https://api.audnex.us/books/${encodeURIComponent(book.asin.trim())}`, {
        timeout: 4500,
        headers: { 'User-Agent': 'Audiobookshelf-Plus/SmartCollections' }
      })
      const data = resp.data
      if (data && !data.isAdult) {
        const genreNames = Array.isArray(data.genres) ? data.genres.map((g) => g?.name).filter(Boolean) : []
        if (!matchesAnyKeyword(genreNames, KID_BLOCKED_PATTERNS)) {
          const hit = matchesAnyKeyword(genreNames, positiveKeywords)
          if (hit) {
            const res = { matched: true, reason: `Audnexus: ${hit}`, source: 'audnexus' }
            externalKidLookupCache.set(cacheKey, res)
            return res
          }
        }
      } else if (data?.isAdult) {
        const res = { matched: false, reason: null, source: 'audnexus' }
        externalKidLookupCache.set(cacheKey, res)
        return res
      }
    } catch (err) {
      Logger.debug(`[smartCollections] Audnexus lookup skipped for ASIN ${book.asin}: ${err.message}`)
    }
  }

  // 2. Open Library by ISBN or Title/Author
  try {
    let subjects = []
    if (book.isbn && typeof book.isbn === 'string') {
      const cleanIsbn = book.isbn.replace(/[^0-9Xx]/g, '')
      if (cleanIsbn.length >= 10) {
        const resp = await axios.get(`https://openlibrary.org/search.json?isbn=${encodeURIComponent(cleanIsbn)}&fields=subject&limit=1`, {
          timeout: 4500,
          headers: { 'User-Agent': 'Audiobookshelf-Plus/SmartCollections' }
        })
        subjects = resp.data?.docs?.[0]?.subject || []
      }
    }
    if (!subjects.length && book.title) {
      const authorName = Array.isArray(book.authors) && book.authors.length ? (typeof book.authors[0] === 'string' ? book.authors[0] : book.authors[0]?.name || '') : ''
      const params = new URLSearchParams({ title: book.title, fields: 'subject', limit: '1' })
      if (authorName) params.set('author', authorName)
      const resp = await axios.get(`https://openlibrary.org/search.json?${params.toString()}`, {
        timeout: 4500,
        headers: { 'User-Agent': 'Audiobookshelf-Plus/SmartCollections' }
      })
      subjects = resp.data?.docs?.[0]?.subject || []
    }

    if (Array.isArray(subjects) && subjects.length) {
      if (!matchesAnyKeyword(subjects, KID_BLOCKED_PATTERNS)) {
        const hit = matchesAnyKeyword(subjects, positiveKeywords)
        if (hit) {
          const res = { matched: true, reason: `Open Library: ${hit}`, source: 'openlibrary' }
          externalKidLookupCache.set(cacheKey, res)
          return res
        }
      }
    }
  } catch (err) {
    Logger.debug(`[smartCollections] Open Library lookup skipped for "${book.title}": ${err.message}`)
  }

  const miss = { matched: false, reason: null, source: null }
  externalKidLookupCache.set(cacheKey, miss)
  return miss
}

function parseSeriesSequence(seq) {
  if (seq === null || seq === undefined || seq === '') return null
  const num = Number.parseFloat(String(seq).trim())
  return Number.isFinite(num) ? num : null
}

function compareStrings(a, b) {
  return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * Sort evaluated Smart Collection matches according to sortBy & sortDesc.
 * Missing sort keys (e.g. standalone books when sorting by series, or unrated books when sorting by rating)
 * are always placed at the end regardless of direction, then tie-broken by title.
 *
 * @param {object[]} matches
 * @param {string} [sortBy='title']
 * @param {boolean} [sortDesc=false]
 * @returns {object[]}
 */
function sortSmartMatches(matches, sortBy = 'title', sortDesc = false) {
  const field = SMART_COLLECTION_SORT_OPTIONS.includes(sortBy) ? sortBy : 'title'
  const dir = sortDesc ? -1 : 1

  const compareTitle = (a, b) => compareStrings(a.titleSort || a.title, b.titleSort || b.title)

  const compareSeriesSub = (a, b) => {
    const aHas = Boolean(a.seriesName)
    const bHas = Boolean(b.seriesName)
    if (aHas !== bHas) return aHas ? -1 : 1
    if (aHas && bHas) {
      const nameCmp = compareStrings(a.seriesNameSort || a.seriesName, b.seriesNameSort || b.seriesName)
      if (nameCmp !== 0) return nameCmp
      const aNum = parseSeriesSequence(a.seriesSequence)
      const bNum = parseSeriesSequence(b.seriesSequence)
      if (aNum !== null && bNum !== null && aNum !== bNum) return aNum - bNum
      if (aNum !== null && bNum === null) return -1
      if (aNum === null && bNum !== null) return 1
      const seqCmp = compareStrings(a.seriesSequence, b.seriesSequence)
      if (seqCmp !== 0) return seqCmp
    }
    return compareTitle(a, b)
  }

  return [...matches].sort((a, b) => {
    if (field === 'series') {
      const aHas = Boolean(a.seriesName)
      const bHas = Boolean(b.seriesName)
      if (aHas !== bHas) return aHas ? -1 : 1
      if (aHas && bHas) {
        const nameCmp = compareStrings(a.seriesNameSort || a.seriesName, b.seriesNameSort || b.seriesName)
        if (nameCmp !== 0) return nameCmp * dir
        const aNum = parseSeriesSequence(a.seriesSequence)
        const bNum = parseSeriesSequence(b.seriesSequence)
        if (aNum !== null && bNum !== null && aNum !== bNum) return (aNum - bNum) * dir
        if (aNum !== null && bNum === null) return -1
        if (aNum === null && bNum !== null) return 1
        const seqCmp = compareStrings(a.seriesSequence, b.seriesSequence)
        if (seqCmp !== 0) return seqCmp * dir
      }
      return compareTitle(a, b) * dir
    }

    if (field === 'author') {
      const aHas = Boolean(a.authorName)
      const bHas = Boolean(b.authorName)
      if (aHas !== bHas) return aHas ? -1 : 1
      const authorCmp = compareStrings(a.authorName, b.authorName)
      if (authorCmp !== 0) return authorCmp * dir
      return compareSeriesSub(a, b)
    }

    if (field === 'publishedYear') {
      const aYear = Number.parseInt(a.publishedYear, 10)
      const bYear = Number.parseInt(b.publishedYear, 10)
      const aValid = Number.isFinite(aYear)
      const bValid = Number.isFinite(bYear)
      if (aValid !== bValid) return aValid ? -1 : 1
      if (aValid && bValid && aYear !== bYear) return (aYear - bYear) * dir
      return compareTitle(a, b)
    }

    if (field === 'addedAt') {
      const aTime = Number(a.addedAt || 0)
      const bTime = Number(b.addedAt || 0)
      if (aTime !== bTime) return (aTime - bTime) * dir
      return compareTitle(a, b)
    }

    if (field === 'duration') {
      const aDur = Number(a.duration || 0)
      const bDur = Number(b.duration || 0)
      if (aDur !== bDur) return (aDur - bDur) * dir
      return compareTitle(a, b)
    }

    if (field === 'rating') {
      const aRat = Number(a.rating || 0)
      const bRat = Number(b.rating || 0)
      const aValid = aRat > 0
      const bValid = bRat > 0
      if (aValid !== bValid) return aValid ? -1 : 1
      if (aValid && bValid && aRat !== bRat) return (aRat - bRat) * dir
      return compareTitle(a, b)
    }

    // Default: title
    return compareTitle(a, b) * dir
  })
}

/**
 * Evaluate all books in a library against a Smart Collection config.
 *
 * @param {import('../Database')} Database
 * @param {string} libraryId
 * @param {object} rawConfig
 * @param {object} [options]
 * @param {number} [options.maxExternalLookups=40] - Caps external HTTP lookups per run so previews stay snappy
 * @returns {Promise<{ matches: object[], totalScanned: number, externalLookupsUsed: number }>}
 */
async function evaluateSmartCollection(Database, libraryId, rawConfig, options = {}) {
  const config = normalizeSmartCollectionConfig(rawConfig)
  if (!config) {
    return { matches: [], totalScanned: 0, externalLookupsUsed: 0 }
  }

  const maxExternalLookups = Math.max(0, Math.min(200, Number(options.maxExternalLookups ?? 40)))

  const bookIncludes = [
    {
      model: Database.authorModel,
      attributes: ['id', 'name'],
      through: { attributes: [] }
    }
  ]
  if (Database.seriesModel) {
    bookIncludes.push({
      model: Database.seriesModel,
      attributes: ['id', 'name', 'nameIgnorePrefix'],
      through: { attributes: ['sequence'] }
    })
  }

  const items = await Database.libraryItemModel.findAll({
    where: {
      libraryId,
      mediaType: 'book'
    },
    attributes: ['id', 'mediaId', 'mediaType', 'extraData', 'createdAt', 'titleIgnorePrefix', 'authorNamesFirstLast'],
    include: [
      {
        model: Database.bookModel,
        attributes: ['id', 'title', 'asin', 'isbn', 'genres', 'tags', 'narrators', 'language', 'explicit', 'coverPath', 'publishedYear', 'duration'],
        include: bookIncludes
      }
    ]
  })

  const matches = []
  const externalCandidates = []

  const buildMatchEntry = (li, bookData, reason, source) => {
    const primarySeries = Array.isArray(bookData.series) && bookData.series.length ? bookData.series[0] : null
    const seriesName = primarySeries?.name || ''
    const seriesNameSort = primarySeries?.nameIgnorePrefix || seriesName
    const seriesSequence = primarySeries?.bookSeries?.sequence ?? primarySeries?.sequence ?? ''
    const rating = Number(bookData.serverRating?.averageRating ?? bookData.serverRating?.average ?? 0) || 0

    return {
      libraryItemId: li.id,
      bookId: bookData.id,
      title: bookData.title,
      titleSort: li.titleIgnorePrefix || bookData.title || '',
      authorName: li.authorNamesFirstLast || bookData.authors.map((a) => a.name).join(', '),
      seriesName,
      seriesNameSort,
      seriesSequence: seriesSequence !== null && seriesSequence !== undefined ? String(seriesSequence) : '',
      publishedYear: bookData.publishedYear || '',
      addedAt: li.createdAt ? new Date(li.createdAt).valueOf() : 0,
      duration: Number(bookData.duration || 0),
      rating,
      coverPath: bookData.coverPath,
      genres: bookData.genres,
      tags: bookData.tags,
      explicit: bookData.explicit,
      reason,
      source
    }
  }

  for (const li of items) {
    // LibraryItem's afterFind hook moves `li.book` -> `li.media` and deletes `li.book`
    const book = li.media || li.book
    if (!book) continue
    const bookData = {
      id: book.id,
      title: book.title,
      asin: book.asin,
      isbn: book.isbn,
      genres: book.genres || [],
      tags: book.tags || [],
      narrators: book.narrators || [],
      language: book.language || '',
      explicit: Boolean(book.explicit),
      coverPath: book.coverPath || null,
      publishedYear: book.publishedYear || '',
      duration: Number(book.duration || 0),
      authors: book.authors || [],
      series: book.series || [],
      serverRating: li.extraData?.serverRating || null
    }

    const res = evaluateBookLocally(bookData, config)
    if (res.matched) {
      matches.push(buildMatchEntry(li, bookData, res.reason || 'Matched rules', 'local'))
    } else if (res.needsExternalKidCheck) {
      externalCandidates.push({ li, bookData })
    }
  }

  // Run bounded-concurrency external lookups for Kid preset when enabled
  let externalLookupsUsed = 0
  if (config.preset === 'kids' && config.useExternalKidLookup && externalCandidates.length && maxExternalLookups > 0) {
    const slice = externalCandidates.slice(0, maxExternalLookups)
    const CONCURRENCY = 4
    let cursor = 0

    const worker = async () => {
      while (cursor < slice.length) {
        const idx = cursor++
        const { li, bookData } = slice[idx]
        externalLookupsUsed++
        const ext = await lookupExternalKidFriendly(bookData, config.kidIncludeYoungAdult)
        if (ext.matched) {
          matches.push(buildMatchEntry(li, bookData, ext.reason || 'External kid match', ext.source || 'external'))
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, slice.length) }, () => worker()))
  }

  const sortedMatches = sortSmartMatches(matches, config.sortBy, config.sortDesc)

  return {
    matches: sortedMatches,
    totalScanned: items.length,
    externalLookupsUsed
  }
}

/**
 * Sync a Collection's collectionBooks rows with an ordered target list of bookIds.
 * Reorders existing rows so changes to sortBy/sortDesc are persisted immediately.
 *
 * @param {import('../Database')} Database
 * @param {import('../models/Collection')} collection
 * @param {string[]} targetBookIds
 * @param {'replace'|'add_only'} [syncMode='replace']
 * @returns {Promise<{ added: number, removed: number, reordered: number, total: number }>}
 */
async function syncCollectionBooks(Database, collection, targetBookIds, syncMode = 'replace') {
  const uniqueTargetIds = [...new Set(targetBookIds.filter(Boolean))]
  const existingRows = await collection.getCollectionBooks({ order: [['order', 'ASC']] })
  const existingByBookId = new Map(existingRows.map((r) => [r.bookId, r]))
  const targetSet = new Set(uniqueTargetIds)

  const toAdd = uniqueTargetIds.filter((id) => !existingByBookId.has(id))
  const toRemove = syncMode === 'replace' ? existingRows.filter((r) => !targetSet.has(r.bookId)) : []

  // Final desired order: all targetBookIds in their sorted order, followed by any manually-kept rows (add_only mode)
  const preservedManualIds = syncMode === 'add_only' ? existingRows.filter((r) => !targetSet.has(r.bookId)).map((r) => r.bookId) : []
  const finalOrderedIds = [...uniqueTargetIds, ...preservedManualIds]
  const desiredOrderMap = new Map(finalOrderedIds.map((bookId, idx) => [bookId, idx + 1]))

  let reordered = 0
  const transaction = await Database.sequelize.transaction()
  try {
    if (toRemove.length) {
      await Database.collectionBookModel.destroy({
        where: {
          id: toRemove.map((r) => r.id)
        },
        transaction
      })
    }

    if (toAdd.length) {
      const payloads = toAdd.map((bookId) => ({
        collectionId: collection.id,
        bookId,
        order: desiredOrderMap.get(bookId)
      }))
      await Database.collectionBookModel.bulkCreate(payloads, { transaction })
    }

    // Update order on any existing retained rows whose position changed
    for (const row of existingRows) {
      const nextOrder = desiredOrderMap.get(row.bookId)
      if (nextOrder !== undefined && row.order !== nextOrder) {
        await row.update({ order: nextOrder }, { transaction })
        reordered++
      }
    }

    await transaction.commit()
  } catch (err) {
    await transaction.rollback()
    throw err
  }

  // Refresh in-memory collection membership cache AFTER commit so parentalControls allowedCollectionIds stays in sync
  if (toAdd.length || toRemove.length) {
    await refreshCollectionBookCache(Database.sequelize)
  }

  if (toAdd.length || toRemove.length || reordered > 0) {
    collection.changed('updatedAt', true)
    await collection.save()
  }

  return {
    added: toAdd.length,
    removed: toRemove.length,
    reordered,
    total: finalOrderedIds.length
  }
}

/**
 * Auto-sync all Smart Collections configured with `autoSyncOnScan: true` for a library.
 * Called automatically at the end of a library scan.
 *
 * @param {import('../Database')} Database
 * @param {string} libraryId
 */
async function syncAutoSmartCollectionsForLibrary(Database, libraryId) {
  try {
    const library = await Database.libraryModel.findByPk(libraryId)
    if (!library || library.mediaType !== 'book') return
    const smartMap = library.settings?.smartCollections
    if (!smartMap || typeof smartMap !== 'object') return

    const collectionIds = Object.keys(smartMap)
    if (!collectionIds.length) return

    let settingsChanged = false
    for (const colId of collectionIds) {
      const cfg = normalizeSmartCollectionConfig(smartMap[colId])
      if (!cfg || !cfg.enabled || !cfg.autoSyncOnScan) continue

      const collection = await Database.collectionModel.findByPk(colId)
      if (!collection || collection.libraryId !== libraryId) {
        delete smartMap[colId]
        settingsChanged = true
        continue
      }

      const { matches } = await evaluateSmartCollection(Database, libraryId, cfg, { maxExternalLookups: 40 })
      const syncResult = await syncCollectionBooks(
        Database,
        collection,
        matches.map((m) => m.bookId),
        cfg.syncMode
      )
      smartMap[colId] = { ...cfg, lastSyncedAt: Date.now() }
      settingsChanged = true
      Logger.info(`[smartCollections] Auto-synced "${collection.name}" (+${syncResult.added} / -${syncResult.removed}, total=${syncResult.total})`)
    }

    if (settingsChanged) {
      library.settings = { ...library.settings, smartCollections: smartMap }
      library.changed('settings', true)
      await library.save()
    }
  } catch (err) {
    Logger.error(`[smartCollections] Failed to auto-sync smart collections for library ${libraryId}:`, err)
  }
}

module.exports = {
  KID_POSITIVE_PATTERNS,
  KID_YA_PATTERNS,
  KID_BLOCKED_PATTERNS,
  SMART_COLLECTION_SORT_OPTIONS,
  normalizeSmartCollectionConfig,
  sortSmartMatches,
  evaluateBookLocally,
  lookupExternalKidFriendly,
  evaluateSmartCollection,
  syncCollectionBooks,
  syncAutoSmartCollectionsForLibrary
}
