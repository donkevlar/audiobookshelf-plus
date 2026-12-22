const bcrypt = require('../libs/bcryptjs')

const DEFAULT_PARENTAL_CONTROLS = Object.freeze({
  enabled: false,
  isKidProfile: false,
  allowedCollectionIds: [],
  allowedGenres: [],
  blockedGenres: [],
  blockedTags: [],
  allowedItemIds: [],
  blockedItemIds: [],
  requirePinToSwitchOut: false
})

// Live in-memory Map<collectionId, Set<bookId>> kept in sync by CollectionBook/Collection hooks
let collectionBookMembership = new Map()

function setCollectionBookMembershipCache(map) {
  collectionBookMembership = map instanceof Map ? map : new Map()
}

async function refreshCollectionBookCache(sequelize) {
  if (!sequelize) return
  try {
    const [rows] = await sequelize.query('SELECT collectionId, bookId FROM collectionBooks', { raw: true })
    const next = new Map()
    for (const row of rows || []) {
      if (!row?.collectionId || !row?.bookId) continue
      let set = next.get(row.collectionId)
      if (!set) {
        set = new Set()
        next.set(row.collectionId, set)
      }
      set.add(row.bookId)
    }
    collectionBookMembership = next
  } catch (err) {
    // Table may not exist yet during initial migration
  }
}

function isBookInAllowedCollections(bookId, allowedCollectionIds) {
  if (!bookId || !Array.isArray(allowedCollectionIds) || !allowedCollectionIds.length) return false
  for (const colId of allowedCollectionIds) {
    const books = collectionBookMembership.get(colId)
    if (books && books.has(bookId)) return true
  }
  return false
}

const PIN_RE = /^\d{4,6}$/

/**
 * Deduplicate and trim an array of non-empty strings.
 * @param {any} arr
 * @param {number} [maxItems=200]
 * @returns {string[]}
 */
function normalizeStringList(arr, maxItems = 200) {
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
 * Normalize and validate a parentalControls payload.
 * @param {any} input
 * @returns {object}
 */
function normalizeParentalControls(input) {
  if (!input || typeof input !== 'object') {
    return {
      ...DEFAULT_PARENTAL_CONTROLS,
      allowedCollectionIds: [],
      allowedGenres: [],
      blockedGenres: [],
      blockedTags: [],
      allowedItemIds: [],
      blockedItemIds: []
    }
  }

  const enabled = Boolean(input.enabled)
  const isKidProfile = Boolean(input.isKidProfile)
  const allowedCollectionIds = normalizeStringList(input.allowedCollectionIds, 200)
  const allowedGenres = normalizeStringList(input.allowedGenres)
  const blockedGenres = normalizeStringList(input.blockedGenres)
  const blockedTags = normalizeStringList(input.blockedTags)
  const allowedItemIds = normalizeStringList(input.allowedItemIds, 500)
  const blockedItemIds = normalizeStringList(input.blockedItemIds, 500)
  const requirePinToSwitchOut = Boolean(input.requirePinToSwitchOut)

  return {
    enabled,
    isKidProfile: enabled ? isKidProfile : false,
    allowedCollectionIds,
    allowedGenres,
    blockedGenres,
    blockedTags,
    allowedItemIds,
    blockedItemIds,
    requirePinToSwitchOut: enabled ? requirePinToSwitchOut : false
  }
}

/**
 * Get effective parentalControls for a user.
 * Root and admin accounts are never content-restricted by parentalControls.
 * @param {import('../models/User')|null} user
 */
function getUserParentalControls(user) {
  if (!user || user.type === 'root' || user.type === 'admin') {
    return normalizeParentalControls(null)
  }
  const extraData = user.dataValues !== undefined || Object.prototype.hasOwnProperty.call(user, 'extraData') ? user.extraData : null
  return normalizeParentalControls(extraData?.parentalControls)
}

/**
 * Returns true if the user has ANY content restrictions (explicit, tags, or parentalControls).
 * @param {import('../models/User')|null} user
 * @returns {boolean}
 */
function hasAnyContentRestrictions(user) {
  if (!user) return false
  if (!user.canAccessExplicitContent) return true
  if (!user.permissions?.accessAllTags) {
    if (user.permissions?.selectedTagsNotAccessible) {
      if (user.permissions?.itemTagsSelected?.length) return true
    } else {
      return true
    }
  }
  const pc = getUserParentalControls(user)
  if (!pc.enabled) return false
  return Boolean(pc.isKidProfile || pc.allowedCollectionIds.length || pc.allowedGenres.length || pc.blockedGenres.length || pc.blockedTags.length || pc.blockedItemIds.length)
}

/**
 * Check if a media object (Book or Podcast) is accessible to `user`.
 * Single JS source of truth used by User.checkCanAccessLibraryItem and Collection filtering.
 *
 * @param {import('../models/User')} user
 * @param {object} media - Book or Podcast instance/object
 * @param {string|null} [libraryItemId=null]
 * @param {object} [options]
 * @param {string|null} [options.mediaType=null]
 * @param {string|null} [options.collectionId=null]
 * @returns {boolean}
 */
function canUserAccessMedia(user, media, libraryItemId = null, options = {}) {
  if (!user || !media) return false

  const pc = getUserParentalControls(user)
  const itemId = libraryItemId || media.libraryItem?.id || null

  // 1. Explicit parent per-item allow override (still requires library access checked by caller)
  if (pc.enabled && itemId && pc.allowedItemIds.includes(itemId)) {
    return true
  }

  // 2. Explicit parent per-item block override
  if (pc.enabled && itemId && pc.blockedItemIds.includes(itemId)) {
    return false
  }

  // 3. Explicit content flag (blocked if user cannot access explicit content or is a kid profile)
  const isExplicit = Boolean(media.explicit || media.metadata?.explicit)
  if (isExplicit && (!user.canAccessExplicitContent || (pc.enabled && pc.isKidProfile))) {
    return false
  }

  // 4. Standard Audiobookshelf tag permissions (allow-list or deny-list)
  const tags = Array.isArray(media.tags) ? media.tags : Array.isArray(media.metadata?.tags) ? media.metadata.tags : []
  if (typeof user.checkCanAccessLibraryItemWithTags === 'function' && !user.checkCanAccessLibraryItemWithTags(tags)) {
    return false
  }

  if (!pc.enabled) return true

  // 5. Parental blocked tags (deny wins over allow, case-insensitive)
  if (pc.blockedTags.length && tags.length) {
    const blockedTagSet = new Set(pc.blockedTags.map((t) => t.toLowerCase()))
    if (tags.some((t) => typeof t === 'string' && blockedTagSet.has(t.toLowerCase()))) {
      return false
    }
  }

  const genres = Array.isArray(media.genres) ? media.genres : Array.isArray(media.metadata?.genres) ? media.metadata.genres : []

  // 6. Parental blocked genres (deny wins over allow, case-insensitive)
  if (pc.blockedGenres.length && genres.length) {
    const blockedGenreSet = new Set(pc.blockedGenres.map((g) => g.toLowerCase()))
    if (genres.some((g) => typeof g === 'string' && blockedGenreSet.has(g.toLowerCase()))) {
      return false
    }
  }

  // 7. Parental allowed genres (if non-empty, item must have at least one matching genre)
  if (pc.allowedGenres.length) {
    if (!genres.length) return false
    const allowedGenreSet = new Set(pc.allowedGenres.map((g) => g.toLowerCase()))
    if (!genres.some((g) => typeof g === 'string' && allowedGenreSet.has(g.toLowerCase()))) {
      return false
    }
  }

  // 8. Parental allowed collections (applies to books: book must belong to at least one allowed collection)
  const isPodcast = options.mediaType === 'podcast' || Array.isArray(media.episodes)
  if (!isPodcast && pc.allowedCollectionIds.length) {
    const inExplicitCollection = Boolean(options.collectionId && pc.allowedCollectionIds.includes(options.collectionId))
    if (!inExplicitCollection && !isBookInAllowedCollections(media.id, pc.allowedCollectionIds)) {
      return false
    }
  }

  return true
}

/**
 * Build a parameterized SQLite WHERE expression & replacements for Book or Podcast tables.
 * Uses NULL-safe COALESCE / json_valid checks to avoid SQLite three-valued NULL drops.
 *
 * @param {import('../models/User')|null} user
 * @param {object} [options]
 * @param {string} [options.mediaAlias='book'] - SQL alias/table name for books/podcasts
 * @param {string} [options.mediaType='book'] - 'book' or 'podcast'
 * @param {string|null} [options.libraryItemIdExpr=null] - Optional SQL expr for libraryItem.id (e.g. 'li.id')
 * @returns {{ sql: string|null, replacements: object }}
 */
function buildMediaRestrictionSql(user, options = {}) {
  const { mediaAlias = 'book', mediaType = 'book', libraryItemIdExpr = null } = options
  const replacements = {}
  if (!user) return { sql: null, replacements }

  const col = (name) => (mediaAlias ? `${mediaAlias}.${name}` : name)
  const pc = getUserParentalControls(user)
  const conditions = []

  // Explicit content (blocked if user cannot access explicit content or is a kid profile)
  if (!user.canAccessExplicitContent || (pc.enabled && pc.isKidProfile)) {
    conditions.push(`COALESCE(${col('explicit')}, 0) = 0`)
  }

  // Standard tag allow/deny list
  if (!user.permissions?.accessAllTags) {
    const selectedTags = user.permissions?.itemTagsSelected || []
    if (!user.permissions?.selectedTagsNotAccessible && !selectedTags.length) {
      // Empty allow-list denies everything
      conditions.push('0 = 1')
    } else if (selectedTags.length) {
      replacements.userTagsSelected = selectedTags
      if (user.permissions.selectedTagsNotAccessible) {
        conditions.push(`(${col('tags')} IS NULL OR NOT json_valid(${col('tags')}) OR NOT EXISTS (SELECT 1 FROM json_each(${col('tags')}) WHERE json_each.value IN (:userTagsSelected)))`)
      } else {
        conditions.push(`(json_valid(${col('tags')}) AND EXISTS (SELECT 1 FROM json_each(${col('tags')}) WHERE json_each.value IN (:userTagsSelected)))`)
      }
    }
  }

  // Parental controls rules
  if (pc.enabled) {
    if (pc.blockedTags.length) {
      replacements.pcBlockedTags = pc.blockedTags.map((t) => t.toLowerCase())
      conditions.push(`(${col('tags')} IS NULL OR NOT json_valid(${col('tags')}) OR NOT EXISTS (SELECT 1 FROM json_each(${col('tags')}) WHERE LOWER(json_each.value) IN (:pcBlockedTags)))`)
    }

    if (pc.blockedGenres.length) {
      replacements.pcBlockedGenres = pc.blockedGenres.map((g) => g.toLowerCase())
      conditions.push(`(${col('genres')} IS NULL OR NOT json_valid(${col('genres')}) OR NOT EXISTS (SELECT 1 FROM json_each(${col('genres')}) WHERE LOWER(json_each.value) IN (:pcBlockedGenres)))`)
    }

    if (pc.allowedGenres.length) {
      replacements.pcAllowedGenres = pc.allowedGenres.map((g) => g.toLowerCase())
      conditions.push(`(json_valid(${col('genres')}) AND EXISTS (SELECT 1 FROM json_each(${col('genres')}) WHERE LOWER(json_each.value) IN (:pcAllowedGenres)))`)
    }

    if (mediaType === 'book' && pc.allowedCollectionIds.length) {
      replacements.pcAllowedCollectionIds = pc.allowedCollectionIds
      conditions.push(`EXISTS (SELECT 1 FROM collectionBooks _pc_cb WHERE _pc_cb.bookId = ${col('id')} AND _pc_cb.collectionId IN (:pcAllowedCollectionIds))`)
    }

    if (pc.blockedItemIds.length) {
      replacements.pcBlockedItemIds = pc.blockedItemIds
      if (libraryItemIdExpr) {
        conditions.push(`(${libraryItemIdExpr} NOT IN (:pcBlockedItemIds))`)
      } else {
        conditions.push(`NOT EXISTS (SELECT 1 FROM libraryItems _pc_bli WHERE _pc_bli.mediaId = ${col('id')} AND _pc_bli.mediaType = '${mediaType}' AND _pc_bli.id IN (:pcBlockedItemIds))`)
      }
    }
  }

  if (!conditions.length) {
    return { sql: null, replacements }
  }

  let combinedSql = `(${conditions.join(' AND ')})`

  // Explicit parent per-item allow override wraps the whole restriction predicate with OR
  if (pc.enabled && pc.allowedItemIds.length) {
    replacements.pcAllowedItemIds = pc.allowedItemIds
    const allowExpr = libraryItemIdExpr
      ? `(${libraryItemIdExpr} IN (:pcAllowedItemIds))`
      : `EXISTS (SELECT 1 FROM libraryItems _pc_ali WHERE _pc_ali.mediaId = ${col('id')} AND _pc_ali.mediaType = '${mediaType}' AND _pc_ali.id IN (:pcAllowedItemIds))`
    combinedSql = `(${allowExpr} OR ${combinedSql})`
  }

  return { sql: combinedSql, replacements }
}

/**
 * Validate a 4-6 digit numeric PIN.
 * @param {any} pin
 * @returns {boolean}
 */
function isValidPin(pin) {
  return typeof pin === 'string' && PIN_RE.test(pin.trim())
}

/**
 * Hash a validated PIN using bcryptjs.
 * @param {string} pin
 * @returns {Promise<string>}
 */
async function hashPin(pin) {
  return bcrypt.hash(String(pin).trim(), 10)
}

/**
 * Verify a candidate PIN against a stored bcrypt hash.
 * @param {string} pin
 * @param {string|null} hash
 * @returns {Promise<boolean>}
 */
async function verifyPin(pin, hash) {
  if (!pin || !hash || typeof pin !== 'string' || typeof hash !== 'string') return false
  try {
    return await bcrypt.compare(pin.trim(), hash)
  } catch {
    return false
  }
}

// Simple per-IP failed PIN throttle (10 failed attempts / 5 min window) to prevent 4-digit brute force on /auth/refresh
const pinFailureBuckets = new Map()
const PIN_WINDOW_MS = 5 * 60 * 1000
const PIN_MAX_FAILURES = 10

function isPinRateLimited(key) {
  if (!key) return false
  const now = Date.now()
  const bucket = pinFailureBuckets.get(key)
  if (!bucket) return false
  const recent = bucket.filter((ts) => now - ts < PIN_WINDOW_MS)
  if (!recent.length) {
    pinFailureBuckets.delete(key)
    return false
  }
  pinFailureBuckets.set(key, recent)
  return recent.length >= PIN_MAX_FAILURES
}

function recordPinFailure(key) {
  if (!key) return
  const now = Date.now()
  const bucket = (pinFailureBuckets.get(key) || []).filter((ts) => now - ts < PIN_WINDOW_MS)
  bucket.push(now)
  pinFailureBuckets.set(key, bucket)
}

function clearPinFailures(key) {
  if (key) pinFailureBuckets.delete(key)
}

module.exports = {
  DEFAULT_PARENTAL_CONTROLS,
  normalizeParentalControls,
  getUserParentalControls,
  hasAnyContentRestrictions,
  canUserAccessMedia,
  buildMediaRestrictionSql,
  isValidPin,
  hashPin,
  verifyPin,
  isPinRateLimited,
  recordPinFailure,
  clearPinFailures,
  setCollectionBookMembershipCache,
  refreshCollectionBookCache,
  isBookInAllowedCollections
}
