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

  it('executes restricted/kid profile SQLite queries across personalized shelves, collapsed series, newest authors, and search without Sequelize literal or alias errors', async () => {
    const { Sequelize } = require('sequelize')
    const Database = require('../../../server/Database')
    const libraryItemsBookFilters = require('../../../server/utils/queries/libraryItemsBookFilters')
    const libraryFilters = require('../../../server/utils/queries/libraryFilters')
    const seriesFilters = require('../../../server/utils/queries/seriesFilters')

    const prevSequelize = Database.sequelize
    const prevServerSettings = global.ServerSettings
    const prevSupportsUnaccent = Database.supportsUnaccent
    const prevSupportsUnicodeFoldings = Database.supportsUnicodeFoldings
    global.ServerSettings = { sortingPrefixes: ['the', 'a'], sortingIgnorePrefix: false }
    Database.supportsUnaccent = false
    Database.supportsUnicodeFoldings = false
    Database.sequelize = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
    Database.sequelize.uppercaseFirst = (str) => (str ? `${str[0].toUpperCase()}${str.substr(1)}` : '')
    await Database.buildModels()

    try {
      const library = await Database.libraryModel.create({
        name: 'Audio Books',
        mediaType: 'book',
        settings: Database.libraryModel.getDefaultLibrarySettingsForMediaType('book')
      })
      const folder = await Database.libraryFolderModel.create({ path: '/audiobooks', libraryId: library.id })

      const kidUser = await Database.userModel.create({
        username: 'kid_test',
        type: 'user',
        isActive: true,
        permissions: {
          accessAllLibraries: true,
          accessAllTags: true,
          accessExplicitContent: false
        },
        extraData: {
          parentalControls: {
            enabled: true,
            isKidProfile: true,
            allowedCollectionIds: [],
            allowedGenres: [],
            blockedGenres: [],
            blockedTags: [],
            allowedItemIds: [],
            blockedItemIds: [],
            requirePinToSwitchOut: false
          }
        }
      })

      const author = await Database.authorModel.create({ name: 'Test Author', lastFirst: 'Author, Test', libraryId: library.id })
      const kidSeries = await Database.seriesModel.create({ name: 'Kid Series', nameIgnorePrefix: 'Kid Series', libraryId: library.id })
      const explicitSeries = await Database.seriesModel.create({ name: 'Adult Series', nameIgnorePrefix: 'Adult Series', libraryId: library.id })

      const createBookItem = async ({ title, explicit, series, seq, extraData = {} }) => {
        const book = await Database.bookModel.create({
          title,
          titleIgnorePrefix: title,
          explicit,
          duration: 3600,
          genres: ['Fantasy'],
          tags: [],
          narrators: [],
          audioFiles: [],
          chapters: []
        })
        await Database.bookAuthorModel.create({ bookId: book.id, authorId: author.id })
        if (series) {
          await Database.bookSeriesModel.create({ bookId: book.id, seriesId: series.id, sequence: seq })
        }
        return Database.libraryItemModel.create({
          ino: `ino-${title}`,
          path: `/audiobooks/${title}`,
          relPath: title,
          isFile: false,
          mediaId: book.id,
          mediaType: 'book',
          libraryId: library.id,
          libraryFolderId: folder.id,
          title,
          titleIgnorePrefix: title,
          libraryFiles: [],
          extraData
        })
      }

      await createBookItem({
        title: 'Safe Book 1',
        explicit: false,
        series: kidSeries,
        seq: '1',
        extraData: {
          epub3File: { isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: true },
          audibleRating: { averageRating: 4.6, numRatings: 120 },
          serverRating: { averageRating: 4.5, numRatings: 2 }
        }
      })
      await createBookItem({ title: 'Safe Book 2', explicit: false, series: kidSeries, seq: '2' })
      await createBookItem({ title: 'Explicit Book', explicit: true, series: explicitSeries, seq: '1' })

      // 1. Collapsed series Library query (previously crashed with SQLITE_ERROR: no such column: book.explicit)
      const collapsed = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, null, null, null, null, true, [], 50, 0)
      assert.strictEqual(collapsed.count, 1)
      assert.strictEqual(collapsed.libraryItems[0].media.title, 'Safe Book 1')

      // 2. Recent series shelf (previously crashed with Sequelize literal replacements error)
      const recentSeries = await libraryFilters.getSeriesMostRecentlyAdded(library, kidUser, [], 10)
      assert.strictEqual(recentSeries.series.length, 1)
      assert.strictEqual(recentSeries.series[0].name, 'Kid Series')

      // 3. Newest authors shelf (previously crashed with both literal error and book vs books alias error)
      const newestAuthors = await libraryFilters.getNewestAuthors(library, kidUser, 10)
      assert.strictEqual(newestAuthors.authors.length, 1)
      assert.strictEqual(newestAuthors.authors[0].name, 'Test Author')

      // 4. Discover shelf (previously crashed with literal error)
      const discover = await libraryItemsBookFilters.getDiscoverLibraryItems(library.id, kidUser, [], 10)
      assert.ok(discover.libraryItems.length >= 1)
      assert.ok(discover.libraryItems.every((li) => !li.media.explicit))

      // 5. Filtered series tab (previously crashed with literal error)
      const allSeries = await seriesFilters.getFilteredSeries(library, kidUser, null, null, null, [], 20, 0)
      assert.strictEqual(allSeries.series.length, 1)
      assert.strictEqual(allSeries.series[0].name, 'Kid Series')

      // 6. Search (previously crashed with literal error on series lookup)
      const searchRes = await libraryItemsBookFilters.search(kidUser, library, 'Book', 10, 0)
      assert.ok(searchRes.book.length >= 2)
      assert.ok(searchRes.book.every((b) => !b.libraryItem.media.metadata.explicit))

      // 7. Full getPersonalizedShelves for kid user must return multiple shelves and ZERO explicit books
      const shelves = await Database.libraryItemModel.getPersonalizedShelves(library, kidUser, [], 10)
      assert.ok(shelves.length >= 2)
      for (const shelf of shelves) {
        if (shelf.type === 'book') {
          assert.ok(shelf.entities.every((e) => !e.media?.metadata?.explicit))
        }
      }

      // 8. Read-Along filter (collapsed & uncollapsed) returns only valid EPUB3 Read-Along books
      const readAlong = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'read-along', null, null, null, false, [], 50, 0)
      assert.strictEqual(readAlong.count, 1)
      assert.strictEqual(readAlong.libraryItems[0].media.title, 'Safe Book 1')

      const readAlongCollapsed = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'read-along', null, null, null, true, [], 50, 0)
      assert.strictEqual(readAlongCollapsed.count, 1)

      // 9. Audible & Server Rating filters with collapseseries=true (previously crashed with no such column: libraryItem.extraData)
      const audibleRated = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'audibleRating', 'rated', null, null, true, [], 50, 0)
      assert.strictEqual(audibleRated.count, 1)
      assert.strictEqual(audibleRated.libraryItems[0].media.title, 'Safe Book 1')

      const audibleHigh = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'audibleRating', '4', null, null, true, [], 50, 0)
      assert.strictEqual(audibleHigh.count, 1)

      const audibleUnrated = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'audibleRating', 'unrated', null, null, true, [], 50, 0)
      assert.strictEqual(audibleUnrated.count, 1)
      assert.strictEqual(audibleUnrated.libraryItems[0].media.title, 'Safe Book 2')

      const serverRated = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'serverRating', '4', null, null, true, [], 50, 0)
      assert.strictEqual(serverRated.count, 1)
      assert.strictEqual(serverRated.libraryItems[0].media.title, 'Safe Book 1')

      const serverUnrated = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, kidUser, 'serverRating', 'unrated', null, null, true, [], 50, 0)
      assert.strictEqual(serverUnrated.count, 1)
      assert.strictEqual(serverUnrated.libraryItems[0].media.title, 'Safe Book 2')
    } finally {
      await Database.sequelize.close()
      Database.sequelize = prevSequelize
      Database.supportsUnaccent = prevSupportsUnaccent
      Database.supportsUnicodeFoldings = prevSupportsUnicodeFoldings
      global.ServerSettings = prevServerSettings
    }
  })
})
