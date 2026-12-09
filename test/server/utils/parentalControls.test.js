const assert = require('assert')
const {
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
  setCollectionBookMembershipCache
} = require('../../../server/utils/parentalControls')

function makeUser(overrides = {}) {
  const user = {
    id: 'user-1',
    type: 'user',
    isActive: true,
    canAccessExplicitContent: false,
    permissions: {
      accessAllLibraries: true,
      accessAllTags: true,
      selectedTagsNotAccessible: false,
      itemTagsSelected: []
    },
    extraData: {},
    checkCanAccessLibraryItemWithTags(tags) {
      if (this.permissions.accessAllTags) return true
      const sel = this.permissions.itemTagsSelected || []
      if (this.permissions.selectedTagsNotAccessible) {
        if (!tags?.length) return true
        return tags.every((t) => !sel.includes(t))
      }
      if (!tags?.length) return false
      return sel.some((t) => tags.includes(t))
    },
    ...overrides
  }
  return user
}

describe('parentalControls', () => {
  it('normalizes parentalControls safely and deduplicates case-insensitively', () => {
    const pc = normalizeParentalControls({
      enabled: true,
      isKidProfile: true,
      allowedGenres: [' Fantasy ', 'fantasy', '', 'Children'],
      blockedGenres: ['Horror', 'HORROR'],
      blockedTags: ['Scary'],
      requirePinToSwitchOut: true
    })
    assert.strictEqual(pc.enabled, true)
    assert.strictEqual(pc.isKidProfile, true)
    assert.strictEqual(pc.requirePinToSwitchOut, true)
    assert.deepStrictEqual(pc.allowedGenres, ['Fantasy', 'Children'])
    assert.deepStrictEqual(pc.blockedGenres, ['Horror'])
    assert.deepStrictEqual(pc.blockedTags, ['Scary'])
  })

  it('never applies parentalControls to root or admin users', () => {
    const admin = makeUser({
      type: 'admin',
      canAccessExplicitContent: true,
      extraData: { parentalControls: { enabled: true, isKidProfile: true, blockedGenres: ['Horror'] } }
    })
    assert.strictEqual(getUserParentalControls(admin).enabled, false)
    assert.strictEqual(hasAnyContentRestrictions(admin), false)
    assert.strictEqual(canUserAccessMedia(admin, { explicit: true, genres: ['Horror'], tags: [] }, 'li-1'), true)
  })

  it('enforces allowedGenres, blockedGenres, blockedTags, and per-item overrides in priority order', () => {
    const kid = makeUser({
      extraData: {
        parentalControls: {
          enabled: true,
          isKidProfile: true,
          allowedGenres: ['Children', 'Fantasy'],
          blockedGenres: ['Horror'],
          blockedTags: ['Scary'],
          allowedItemIds: ['li-approved'],
          blockedItemIds: ['li-blocked']
        }
      }
    })

    // Allowed genre passes
    assert.strictEqual(canUserAccessMedia(kid, { explicit: false, genres: ['fantasy'], tags: [] }, 'li-1'), true)
    // Missing allowed genre denied
    assert.strictEqual(canUserAccessMedia(kid, { explicit: false, genres: ['Biography'], tags: [] }, 'li-2'), false)
    // Blocked genre wins over allowed genre
    assert.strictEqual(canUserAccessMedia(kid, { explicit: false, genres: ['Fantasy', 'Horror'], tags: [] }, 'li-3'), false)
    // Blocked tag wins over allowed genre
    assert.strictEqual(canUserAccessMedia(kid, { explicit: false, genres: ['Children'], tags: ['scary'] }, 'li-4'), false)
    // Explicit content denied
    assert.strictEqual(canUserAccessMedia(kid, { explicit: true, genres: ['Children'], tags: [] }, 'li-5'), false)
    // Per-item block denies an otherwise allowed book
    assert.strictEqual(canUserAccessMedia(kid, { explicit: false, genres: ['Children'], tags: [] }, 'li-blocked'), false)
    // Per-item allow approves an otherwise blocked/unmatched book
    assert.strictEqual(canUserAccessMedia(kid, { explicit: false, genres: ['History'], tags: ['Scary'] }, 'li-approved'), true)
  })

  it('builds parameterized NULL-safe SQL predicates for books', () => {
    const kid = makeUser({
      extraData: {
        parentalControls: {
          enabled: true,
          allowedGenres: ['Children'],
          blockedGenres: ['Horror'],
          blockedTags: ['Scary'],
          allowedItemIds: ['li-allow'],
          blockedItemIds: ['li-block']
        }
      }
    })
    const { sql, replacements } = buildMediaRestrictionSql(kid, { mediaAlias: 'b', mediaType: 'book', libraryItemIdExpr: 'li.id' })
    assert.ok(sql.includes('COALESCE(b.explicit, 0) = 0'))
    assert.ok(sql.includes('LOWER(json_each.value) IN (:pcAllowedGenres)'))
    assert.ok(sql.includes('LOWER(json_each.value) IN (:pcBlockedGenres)'))
    assert.ok(sql.includes('LOWER(json_each.value) IN (:pcBlockedTags)'))
    assert.ok(sql.includes('li.id IN (:pcAllowedItemIds)'))
    assert.ok(sql.includes('li.id NOT IN (:pcBlockedItemIds)'))
    assert.deepStrictEqual(replacements.pcAllowedGenres, ['children'])
    assert.deepStrictEqual(replacements.pcBlockedGenres, ['horror'])
    assert.deepStrictEqual(replacements.pcBlockedTags, ['scary'])
  })

  it('validates, hashes, verifies, and throttles 4-6 digit PINs', async () => {
    assert.strictEqual(isValidPin('1234'), true)
    assert.strictEqual(isValidPin('123456'), true)
    assert.strictEqual(isValidPin('123'), false)
    assert.strictEqual(isValidPin('abcd'), false)
    assert.strictEqual(isValidPin('1234567'), false)

    const hash = await hashPin('4829')
    assert.strictEqual(await verifyPin('4829', hash), true)
    assert.strictEqual(await verifyPin('0000', hash), false)

    const key = 'test-ip:user-pin'
    clearPinFailures(key)
    for (let i = 0; i < 10; i++) {
      assert.strictEqual(isPinRateLimited(key), false)
      recordPinFailure(key)
    }
    assert.strictEqual(isPinRateLimited(key), true)
    clearPinFailures(key)
    assert.strictEqual(isPinRateLimited(key), false)
  })

  it('enforces allowedCollectionIds in both JS and SQL checks', () => {
    setCollectionBookMembershipCache(
      new Map([
        ['col-kids', new Set(['book-1', 'book-2'])],
        ['col-adult', new Set(['book-3'])]
      ])
    )
    const kid = makeUser({
      extraData: {
        parentalControls: {
          enabled: true,
          isKidProfile: true,
          allowedCollectionIds: ['col-kids'],
          allowedItemIds: ['li-override']
        }
      }
    })

    // Book in allowed collection passes
    assert.strictEqual(canUserAccessMedia(kid, { id: 'book-1', explicit: false, genres: [], tags: [] }, 'li-1', { mediaType: 'book' }), true)
    // Book outside allowed collection denied
    assert.strictEqual(canUserAccessMedia(kid, { id: 'book-3', explicit: false, genres: [], tags: [] }, 'li-3', { mediaType: 'book' }), false)
    // Per-item allow override still passes even if not in collection
    assert.strictEqual(canUserAccessMedia(kid, { id: 'book-99', explicit: false, genres: [], tags: [] }, 'li-override', { mediaType: 'book' }), true)
    // Podcasts are unaffected by book collection allow-list
    assert.strictEqual(canUserAccessMedia(kid, { id: 'pod-1', explicit: false, genres: [], tags: [], episodes: [] }, 'li-pod', { mediaType: 'podcast' }), true)

    const { sql, replacements } = buildMediaRestrictionSql(kid, { mediaAlias: 'b', mediaType: 'book', libraryItemIdExpr: 'li.id' })
    assert.ok(sql.includes('EXISTS (SELECT 1 FROM collectionBooks _pc_cb WHERE _pc_cb.bookId = b.id AND _pc_cb.collectionId IN (:pcAllowedCollectionIds))'))
    assert.deepStrictEqual(replacements.pcAllowedCollectionIds, ['col-kids'])

    setCollectionBookMembershipCache(new Map())
  })
})
