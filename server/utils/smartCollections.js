const axios = require('axios')
const { LRUCache } = require('lru-cache')
const Logger = require('../Logger')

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
  const minRatingRaw = input.minServerRating !== null && input.minServerRating !== undefined && input.minServerRating !== '' ? Number(input.minServerRating) : null
  const minServerRating = minRatingRaw !== null && Number.isFinite(minRatingRaw) && minRatingRaw >= 1 && minRatingRaw <= 5 ? minRatingRaw : null

  return {
    enabled: input.enabled !== false,
    preset,
    autoSyncOnScan: Boolean(input.autoSyncOnScan),
    syncMode,
    matchMode,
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

  const items = await Database.libraryItemModel.findAll({
    where: {
      libraryId,
      mediaType: 'book'
    },
    attributes: ['id', 'mediaId', 'mediaType', 'extraData'],
    include: [
      {
        model: Database.bookModel,
        attributes: ['id', 'title', 'asin', 'isbn', 'genres', 'tags', 'narrators', 'language', 'explicit', 'coverPath'],
        include: [
          {
            model: Database.authorModel,
            attributes: ['id', 'name'],
            through: { attributes: [] }
          }
        ]
      }
    ]
  })

  const matches = []
  const externalCandidates = []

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
      authors: book.authors || [],
      serverRating: li.extraData?.serverRating || null
    }

    const res = evaluateBookLocally(bookData, config)
    if (res.matched) {
      matches.push({
        libraryItemId: li.id,
        bookId: book.id,
        title: book.title,
        authorName: bookData.authors.map((a) => a.name).join(', '),
        coverPath: bookData.coverPath,
        genres: bookData.genres,
        tags: bookData.tags,
        explicit: bookData.explicit,
        reason: res.reason || 'Matched rules',
        source: 'local'
      })
    } else if (res.needsExternalKidCheck) {
      externalCandidates.push({ libraryItemId: li.id, bookData })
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
        const { libraryItemId, bookData } = slice[idx]
        externalLookupsUsed++
        const ext = await lookupExternalKidFriendly(bookData, config.kidIncludeYoungAdult)
        if (ext.matched) {
          matches.push({
            libraryItemId,
            bookId: bookData.id,
            title: bookData.title,
            authorName: bookData.authors.map((a) => a.name).join(', '),
            coverPath: bookData.coverPath,
            genres: bookData.genres,
            tags: bookData.tags,
            explicit: bookData.explicit,
            reason: ext.reason || 'External kid match',
            source: ext.source || 'external'
          })
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, slice.length) }, () => worker()))
  }

  matches.sort((a, b) => (a.title || '').localeCompare(b.title || ''))

  return {
    matches,
    totalScanned: items.length,
    externalLookupsUsed
  }
}

/**
 * Sync a Collection's collectionBooks rows with a target list of bookIds.
 *
 * @param {import('../Database')} Database
 * @param {import('../models/Collection')} collection
 * @param {string[]} targetBookIds
 * @param {'replace'|'add_only'} [syncMode='replace']
 * @returns {Promise<{ added: number, removed: number, total: number }>}
 */
async function syncCollectionBooks(Database, collection, targetBookIds, syncMode = 'replace') {
  const uniqueTargetIds = [...new Set(targetBookIds.filter(Boolean))]
  const existingRows = await collection.getCollectionBooks({ order: [['order', 'ASC']] })
  const existingSet = new Set(existingRows.map((r) => r.bookId))
  const targetSet = new Set(uniqueTargetIds)

  const toAdd = uniqueTargetIds.filter((id) => !existingSet.has(id))
  const toRemove = syncMode === 'replace' ? existingRows.filter((r) => !targetSet.has(r.bookId)) : []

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
      const startOrder = existingRows.length - toRemove.length + 1
      const payloads = toAdd.map((bookId, idx) => ({
        collectionId: collection.id,
        bookId,
        order: startOrder + idx
      }))
      await Database.collectionBookModel.bulkCreate(payloads, { transaction })
    }

    await transaction.commit()
  } catch (err) {
    await transaction.rollback()
    throw err
  }

  if (toAdd.length || toRemove.length) {
    collection.changed('updatedAt', true)
    await collection.save()
  }

  return {
    added: toAdd.length,
    removed: toRemove.length,
    total: existingRows.length - toRemove.length + toAdd.length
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
  normalizeSmartCollectionConfig,
  evaluateBookLocally,
  lookupExternalKidFriendly,
  evaluateSmartCollection,
  syncCollectionBooks,
  syncAutoSmartCollectionsForLibrary
}
