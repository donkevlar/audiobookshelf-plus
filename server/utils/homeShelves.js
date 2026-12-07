const BUILTIN_BOOK_SHELVES = [
  { id: 'continue-listening', label: 'Continue Listening', labelStringKey: 'LabelContinueListening' },
  { id: 'continue-reading', label: 'Continue Reading', labelStringKey: 'LabelContinueReading' },
  { id: 'continue-series', label: 'Continue Series', labelStringKey: 'LabelContinueSeries' },
  { id: 'recently-added', label: 'Recently Added', labelStringKey: 'LabelRecentlyAdded' },
  { id: 'recent-series', label: 'Recent Series', labelStringKey: 'LabelRecentSeries' },
  { id: 'discover', label: 'Discover', labelStringKey: 'LabelDiscover' },
  { id: 'listen-again', label: 'Listen Again', labelStringKey: 'LabelListenAgain' },
  { id: 'read-again', label: 'Read Again', labelStringKey: 'LabelReadAgain' },
  { id: 'newest-authors', label: 'Newest Authors', labelStringKey: 'LabelNewestAuthors' }
]

const BUILTIN_PODCAST_SHELVES = [
  { id: 'continue-listening', label: 'Continue Listening', labelStringKey: 'LabelContinueListening' },
  { id: 'newest-episodes', label: 'Newest Episodes', labelStringKey: 'LabelNewestEpisodes' },
  { id: 'recently-added', label: 'Recently Added', labelStringKey: 'LabelRecentlyAdded' },
  { id: 'listen-again', label: 'Listen Again', labelStringKey: 'LabelListenAgain' }
]

const BOOK_BUILTIN_IDS = new Set(BUILTIN_BOOK_SHELVES.map((s) => s.id))
const PODCAST_BUILTIN_IDS = new Set(BUILTIN_PODCAST_SHELVES.map((s) => s.id))

const BOOK_SORT_FIELDS = new Set(['addedAt', 'title', 'author', 'publishedYear', 'duration', 'random'])
const PODCAST_SORT_FIELDS = new Set(['addedAt', 'title', 'author', 'numEpisodes', 'random'])
const VALID_PROGRESS_FILTERS = new Set(['not-started', 'in-progress', 'finished', 'not-finished'])
const VALID_MATCH_MODES = new Set(['any', 'all'])
const BOOK_RULE_FIELDS = new Set(['genre', 'tag', 'author', 'narrator', 'series', 'title', 'publisher', 'language'])
const PODCAST_RULE_FIELDS = new Set(['genre', 'tag', 'author', 'title', 'language'])
const VALID_RULE_OPERATORS = new Set(['contains', 'not_contains', 'equals', 'not_equals'])

const MAX_HOME_SHELVES = 30
const MAX_LABEL_LEN = 80
const MAX_FILTER_ARRAY_LEN = 50
const MAX_FILTER_RULES = 20
const MAX_RULE_VALUE_LEN = 120

function normalizeStringArray(val) {
  if (!Array.isArray(val)) return []
  const cleaned = val
    .filter((v) => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, MAX_FILTER_ARRAY_LEN)
  return Array.from(new Set(cleaned))
}

function normalizeNullableBool(val) {
  if (val === true) return true
  if (val === false) return false
  return null
}

function normalizeRules(rawRules, isPodcast) {
  if (!Array.isArray(rawRules)) return []
  const allowedFields = isPodcast ? PODCAST_RULE_FIELDS : BOOK_RULE_FIELDS
  const normalized = []
  for (const r of rawRules) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue
    const field = typeof r.field === 'string' ? r.field.trim() : ''
    const operator = typeof r.operator === 'string' ? r.operator.trim() : ''
    const value = typeof r.value === 'string' ? r.value.trim().slice(0, MAX_RULE_VALUE_LEN) : ''
    if (!allowedFields.has(field) || !VALID_RULE_OPERATORS.has(operator) || !value) continue
    normalized.push({ field, operator, value })
    if (normalized.length >= MAX_FILTER_RULES) break
  }
  return normalized
}

/**
 * Validate and normalize `library.settings.homeShelves`.
 * Returns `{ homeShelves, error }`.
 *
 * @param {any} rawHomeShelves
 * @param {'book'|'podcast'} mediaType
 * @returns {{ homeShelves: Array<object>|null, error: string|null }}
 */
function normalizeAndValidateHomeShelves(rawHomeShelves, mediaType) {
  if (rawHomeShelves === null || rawHomeShelves === undefined) {
    return { homeShelves: null, error: null }
  }
  if (!Array.isArray(rawHomeShelves)) {
    return { homeShelves: null, error: 'Invalid request. Settings "homeShelves" must be an array or null' }
  }
  if (rawHomeShelves.length > MAX_HOME_SHELVES) {
    return { homeShelves: null, error: `Invalid request. Settings "homeShelves" cannot exceed ${MAX_HOME_SHELVES} rows` }
  }

  const isPodcast = mediaType === 'podcast'
  const validBuiltinIds = isPodcast ? PODCAST_BUILTIN_IDS : BOOK_BUILTIN_IDS
  const validSortFields = isPodcast ? PODCAST_SORT_FIELDS : BOOK_SORT_FIELDS

  const seenIds = new Set()
  const normalized = []

  for (let i = 0; i < rawHomeShelves.length; i++) {
    const entry = rawHomeShelves[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { homeShelves: null, error: `Invalid homeShelves entry at index ${i}` }
    }

    const kind = entry.kind
    if (!['builtin', 'filter', 'collection', 'collections'].includes(kind)) {
      return { homeShelves: null, error: `Invalid shelf kind "${kind}" at index ${i}` }
    }

    if (isPodcast && (kind === 'collection' || kind === 'collections')) {
      return { homeShelves: null, error: 'Collection shelves are only supported on book libraries' }
    }

    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    if (!id || id.length > 100) {
      return { homeShelves: null, error: `Invalid shelf id at index ${i}` }
    }
    if (seenIds.has(id)) {
      return { homeShelves: null, error: `Duplicate shelf id "${id}"` }
    }
    seenIds.add(id)

    const enabled = entry.enabled !== false

    let limit = null
    if (entry.limit !== null && entry.limit !== undefined && entry.limit !== '') {
      const parsedLimit = Number(entry.limit)
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
        return { homeShelves: null, error: `Shelf limit must be an integer between 1 and 50 at index ${i}` }
      }
      limit = parsedLimit
    }

    const rawLabel = typeof entry.label === 'string' ? entry.label.trim().slice(0, MAX_LABEL_LEN) : ''
    const label = rawLabel || null

    if (kind === 'builtin') {
      if (!validBuiltinIds.has(id)) {
        return { homeShelves: null, error: `Unknown built-in shelf id "${id}" for ${mediaType} library` }
      }
      normalized.push({
        id,
        kind: 'builtin',
        enabled,
        label,
        limit
      })
    } else if (kind === 'filter') {
      if (!label) {
        return { homeShelves: null, error: `Dynamic filtered row at index ${i} requires a non-empty label` }
      }
      const sortBy = typeof entry.sortBy === 'string' && validSortFields.has(entry.sortBy) ? entry.sortBy : 'addedAt'
      const sortDesc = entry.sortDesc !== false
      const rawFilter = entry.filter && typeof entry.filter === 'object' && !Array.isArray(entry.filter) ? entry.filter : {}

      const filter = {
        genres: normalizeStringArray(rawFilter.genres),
        genresMatch: VALID_MATCH_MODES.has(rawFilter.genresMatch) ? rawFilter.genresMatch : 'any',
        tags: normalizeStringArray(rawFilter.tags),
        tagsMatch: VALID_MATCH_MODES.has(rawFilter.tagsMatch) ? rawFilter.tagsMatch : 'any',
        explicit: normalizeNullableBool(rawFilter.explicit),
        rulesMatch: VALID_MATCH_MODES.has(rawFilter.rulesMatch) ? rawFilter.rulesMatch : 'all',
        rules: normalizeRules(rawFilter.rules, isPodcast)
      }

      if (!isPodcast) {
        filter.authors = normalizeStringArray(rawFilter.authors)
        filter.authorsMatch = VALID_MATCH_MODES.has(rawFilter.authorsMatch) ? rawFilter.authorsMatch : 'any'
        filter.narrators = normalizeStringArray(rawFilter.narrators)
        filter.narratorsMatch = VALID_MATCH_MODES.has(rawFilter.narratorsMatch) ? rawFilter.narratorsMatch : 'any'
        filter.series = normalizeStringArray(rawFilter.series)
        filter.progress = VALID_PROGRESS_FILTERS.has(rawFilter.progress) ? rawFilter.progress : null
        filter.hasEbook = normalizeNullableBool(rawFilter.hasEbook)
        filter.hasEpub3 = normalizeNullableBool(rawFilter.hasEpub3)
      }

      normalized.push({
        id,
        kind: 'filter',
        enabled,
        label,
        limit: limit ?? 12,
        filter,
        sortBy,
        sortDesc
      })
    } else if (kind === 'collection') {
      const collectionId = typeof entry.collectionId === 'string' ? entry.collectionId.trim() : ''
      if (!collectionId || collectionId.length > 100) {
        return { homeShelves: null, error: `Collection shelf at index ${i} requires a valid collectionId` }
      }
      normalized.push({
        id,
        kind: 'collection',
        enabled,
        collectionId,
        label,
        limit: limit ?? 20
      })
    } else if (kind === 'collections') {
      normalized.push({
        id,
        kind: 'collections',
        enabled,
        label,
        limit: limit ?? 12
      })
    }
  }

  return { homeShelves: normalized, error: null }
}

const READ_ALONG_SHELF_ID = 'read-along-books'

/**
 * Create the default "Read-along Books" filtered home shelf (EPUB3 Read-Along Only).
 *
 * @param {boolean} [enabled=false]
 * @returns {Object}
 */
function createReadAlongDefaultShelf(enabled = false) {
  return {
    id: READ_ALONG_SHELF_ID,
    kind: 'filter',
    enabled: !!enabled,
    label: 'Read-along Books',
    limit: 12,
    filter: {
      genres: [],
      genresMatch: 'any',
      tags: [],
      tagsMatch: 'any',
      authors: [],
      authorsMatch: 'any',
      narrators: [],
      narratorsMatch: 'any',
      series: [],
      progress: null,
      hasEbook: null,
      hasEpub3: true,
      explicit: null,
      rulesMatch: 'all',
      rules: []
    },
    sortBy: 'addedAt',
    sortDesc: true
  }
}

/**
 * Build the default book library home shelves list including the "Read-along Books" filtered row.
 *
 * @param {boolean} [readAlongEnabled=false]
 * @returns {Array<Object>}
 */
function getDefaultBookHomeShelves(readAlongEnabled = false) {
  const shelves = BUILTIN_BOOK_SHELVES.map((b) => ({
    id: b.id,
    kind: 'builtin',
    enabled: true,
    label: null,
    limit: null
  }))
  const recentlyAddedIdx = shelves.findIndex((s) => s.id === 'recently-added')
  const insertIdx = recentlyAddedIdx >= 0 ? recentlyAddedIdx + 1 : shelves.length
  shelves.splice(insertIdx, 0, createReadAlongDefaultShelf(readAlongEnabled))
  return shelves
}

/**
 * Automatically enable the "Read-along Books" filtered home shelf on a book library
 * the first time a valid EPUB3 book is added/linked. Respects subsequent manual disables.
 *
 * @param {import('../models/Library')} library
 * @returns {Promise<boolean>} true if library.settings was updated
 */
async function autoEnableReadAlongShelf(library) {
  if (!library || !library.isBook) return false
  const settings = library.settings || {}
  if (settings.readAlongShelfAutoEnabled) return false

  let nextShelves
  if (!Array.isArray(settings.homeShelves) || !settings.homeShelves.length) {
    nextShelves = getDefaultBookHomeShelves(true)
  } else {
    nextShelves = settings.homeShelves.map((s) => ({ ...s }))
    const existingIdx = nextShelves.findIndex((s) => s && s.id === READ_ALONG_SHELF_ID)
    if (existingIdx >= 0) {
      nextShelves[existingIdx] = {
        ...nextShelves[existingIdx],
        enabled: true
      }
    } else {
      const recentlyAddedIdx = nextShelves.findIndex((s) => s && s.id === 'recently-added')
      const insertIdx = recentlyAddedIdx >= 0 ? recentlyAddedIdx + 1 : nextShelves.length
      nextShelves.splice(insertIdx, 0, createReadAlongDefaultShelf(true))
    }
  }

  library.settings = {
    ...settings,
    homeShelves: nextShelves,
    readAlongShelfAutoEnabled: true
  }
  library.changed('settings', true)
  await library.save()
  return true
}

module.exports = {
  BUILTIN_BOOK_SHELVES,
  BUILTIN_PODCAST_SHELVES,
  BOOK_BUILTIN_IDS,
  PODCAST_BUILTIN_IDS,
  BOOK_RULE_FIELDS,
  PODCAST_RULE_FIELDS,
  VALID_RULE_OPERATORS,
  READ_ALONG_SHELF_ID,
  createReadAlongDefaultShelf,
  getDefaultBookHomeShelves,
  autoEnableReadAlongShelf,
  normalizeAndValidateHomeShelves
}
