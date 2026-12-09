const assert = require('assert')
const { normalizeSmartCollectionConfig, sortSmartMatches, evaluateBookLocally, evaluateSmartCollection, syncCollectionBooks } = require('../../../server/utils/smartCollections')

describe('smartCollections', () => {
  it('normalizes custom and kids presets safely', () => {
    const custom = normalizeSmartCollectionConfig({
      preset: 'custom',
      genres: ['Sci-Fi', 'sci-fi', '  Fantasy  '],
      minServerRating: '4.5',
      matchMode: 'any',
      syncMode: 'add_only',
      autoSyncOnScan: true
    })
    assert.strictEqual(custom.preset, 'custom')
    assert.deepStrictEqual(custom.genres, ['Sci-Fi', 'Fantasy'])
    assert.strictEqual(custom.minServerRating, 4.5)
    assert.strictEqual(custom.matchMode, 'any')
    assert.strictEqual(custom.syncMode, 'add_only')
    assert.strictEqual(custom.autoSyncOnScan, true)

    const kids = normalizeSmartCollectionConfig({
      preset: 'kids',
      excludeExplicit: false,
      useExternalKidLookup: true,
      kidIncludeYoungAdult: true
    })
    assert.strictEqual(kids.preset, 'kids')
    assert.strictEqual(kids.excludeExplicit, true) // always forced on for kids preset
    assert.strictEqual(kids.useExternalKidLookup, true)
    assert.strictEqual(kids.kidIncludeYoungAdult, true)
  })

  it('matches custom genre, tag, rating, and exclusion rules', () => {
    const cfg = normalizeSmartCollectionConfig({
      preset: 'custom',
      genres: ['Fantasy', 'Sci-Fi'],
      excludeGenres: ['Horror'],
      excludeExplicit: true,
      minServerRating: 4
    })

    // Good match (uses LibraryItem's real extraData.serverRating.averageRating shape)
    const r1 = evaluateBookLocally({ genres: ['Fantasy'], tags: [], explicit: false, serverRating: { averageRating: 4.5, numRatings: 2 } }, cfg)
    assert.strictEqual(r1.matched, true)
    assert.ok(r1.reason.includes('Fantasy'))

    // Excluded by genre
    const r2 = evaluateBookLocally({ genres: ['Fantasy', 'Horror'], tags: [], explicit: false, serverRating: { averageRating: 4.5 } }, cfg)
    assert.strictEqual(r2.matched, false)

    // Excluded by explicit
    const r3 = evaluateBookLocally({ genres: ['Sci-Fi'], tags: [], explicit: true, serverRating: { averageRating: 4.8 } }, cfg)
    assert.strictEqual(r3.matched, false)

    // Excluded by rating
    const r4 = evaluateBookLocally({ genres: ['Sci-Fi'], tags: [], explicit: false, serverRating: { averageRating: 3.5 } }, cfg)
    assert.strictEqual(r4.matched, false)
  })

  it('classifies kid-friendly books locally and blocks dark/crime/thriller genres', () => {
    const cfg = normalizeSmartCollectionConfig({
      preset: 'kids',
      useExternalKidLookup: true,
      kidIncludeYoungAdult: false
    })

    // Local children's genre matches immediately without external lookup
    const kidBook = evaluateBookLocally({ genres: ["Children's Audiobooks", 'Adventure'], tags: [], explicit: false }, cfg)
    assert.strictEqual(kidBook.matched, true)
    assert.strictEqual(kidBook.needsExternalKidCheck, false)

    // Adult horror, dark fantasy, crime, murder, and thriller are excluded immediately without external lookup
    for (const genre of ['Horror', 'Dark Fantasy', 'Grimdark', 'Crime', 'Murder Mystery', 'Psychological Thriller']) {
      const blocked = evaluateBookLocally({ genres: [genre], tags: [], explicit: false }, cfg)
      assert.strictEqual(blocked.matched, false, `Expected "${genre}" to be rejected`)
      assert.strictEqual(blocked.excluded, true, `Expected "${genre}" to be excluded`)
      assert.strictEqual(blocked.needsExternalKidCheck, false, `Expected "${genre}" to skip external lookup`)
    }

    // "Fairy Tales" alone should not auto-match dark adult fiction (e.g. Between Two Fires)
    const darkFairyTale = evaluateBookLocally({ genres: ['Fantasy', 'Historical Fiction'], tags: ['Fairy Tales'], explicit: false }, cfg)
    assert.strictEqual(darkFairyTale.matched, false)

    // Young Adult excluded unless kidIncludeYoungAdult is true
    const yaBook = evaluateBookLocally({ genres: ['Young Adult'], tags: [], explicit: false }, cfg)
    assert.strictEqual(yaBook.matched, false)
    assert.strictEqual(yaBook.needsExternalKidCheck, true)

    const cfgWithYa = normalizeSmartCollectionConfig({ preset: 'kids', kidIncludeYoungAdult: true })
    const yaAllowed = evaluateBookLocally({ genres: ['Young Adult'], tags: [], explicit: false }, cfgWithYa)
    assert.strictEqual(yaAllowed.matched, true)
  })

  it('reads books from li.media (afterFind hook shape) and requests mediaType in evaluateSmartCollection', async () => {
    let capturedQuery = null
    const mockDb = {
      bookModel: 'BookModel',
      authorModel: 'AuthorModel',
      libraryItemModel: {
        async findAll(query) {
          capturedQuery = query
          // Simulate LibraryItem afterFind hook: `book` is deleted, `media` is populated when `mediaType` is selected
          return [
            {
              id: 'li-1',
              mediaId: 'bk-1',
              mediaType: 'book',
              extraData: {},
              media: {
                id: 'bk-1',
                title: 'Captain Underpants',
                genres: ["Children's Audiobooks"],
                tags: [],
                narrators: [],
                language: 'English',
                explicit: false,
                coverPath: null,
                authors: [{ id: 'au-1', name: 'Dav Pilkey' }]
              }
            }
          ]
        }
      }
    }

    const res = await evaluateSmartCollection(mockDb, 'lib-1', { preset: 'kids', useExternalKidLookup: false })
    assert.ok(capturedQuery.attributes.includes('mediaType'), 'evaluateSmartCollection must select mediaType for LibraryItem afterFind hook')
    assert.strictEqual(res.totalScanned, 1)
    assert.strictEqual(res.matches.length, 1)
    assert.strictEqual(res.matches[0].bookId, 'bk-1')
    assert.strictEqual(res.matches[0].title, 'Captain Underpants')
  })

  it('sorts matches by series (with numeric sequence), author, year, duration, rating, and direction', () => {
    const sample = [
      { bookId: 'b1', title: 'Standalone Zebra', titleSort: 'Standalone Zebra', authorName: 'Zoe', seriesName: '', seriesSequence: '', publishedYear: '2022', addedAt: 100, duration: 500, rating: 0 },
      { bookId: 'b2', title: 'Book Ten', titleSort: 'Book Ten', authorName: 'Alice', seriesName: 'Magic Tree House', seriesSequence: '10', publishedYear: '2015', addedAt: 300, duration: 200, rating: 4.2 },
      { bookId: 'b3', title: 'Book Two', titleSort: 'Book Two', authorName: 'Alice', seriesName: 'Magic Tree House', seriesSequence: '2', publishedYear: '2010', addedAt: 200, duration: 300, rating: 4.9 },
      { bookId: 'b4', title: 'Book One', titleSort: 'Book One', authorName: 'Alice', seriesName: 'Magic Tree House', seriesSequence: '1', publishedYear: '2009', addedAt: 400, duration: 100, rating: 4.5 },
      { bookId: 'b5', title: 'Alpha Story', titleSort: 'Alpha Story', authorName: 'Bob', seriesName: 'Adventure Club', seriesSequence: '1', publishedYear: '', addedAt: 50, duration: 400, rating: 3.8 }
    ]

    // Series Asc: Adventure Club #1 -> Magic Tree House #1, #2, #10 -> Standalone last
    const bySeries = sortSmartMatches(sample, 'series', false).map((m) => m.bookId)
    assert.deepStrictEqual(bySeries, ['b5', 'b4', 'b3', 'b2', 'b1'])

    // Author Asc: Alice (sorted by series #1, #2, #10) -> Bob -> Zoe
    const byAuthor = sortSmartMatches(sample, 'author', false).map((m) => m.bookId)
    assert.deepStrictEqual(byAuthor, ['b4', 'b3', 'b2', 'b5', 'b1'])

    // Published Year Desc: 2022 -> 2015 -> 2010 -> 2009 -> missing year last
    const byYearDesc = sortSmartMatches(sample, 'publishedYear', true).map((m) => m.bookId)
    assert.deepStrictEqual(byYearDesc, ['b1', 'b2', 'b3', 'b4', 'b5'])

    // Rating Desc: 4.9 -> 4.5 -> 4.2 -> 3.8 -> unrated last
    const byRatingDesc = sortSmartMatches(sample, 'rating', true).map((m) => m.bookId)
    assert.deepStrictEqual(byRatingDesc, ['b3', 'b4', 'b2', 'b5', 'b1'])

    // AddedAt Desc: 400 -> 300 -> 200 -> 100 -> 50
    const byAddedDesc = sortSmartMatches(sample, 'addedAt', true).map((m) => m.bookId)
    assert.deepStrictEqual(byAddedDesc, ['b4', 'b2', 'b3', 'b1', 'b5'])

    // Duration Asc: 100 -> 200 -> 300 -> 400 -> 500
    const byDurationAsc = sortSmartMatches(sample, 'duration', false).map((m) => m.bookId)
    assert.deepStrictEqual(byDurationAsc, ['b4', 'b2', 'b3', 'b5', 'b1'])
  })

  it('reorders existing collectionBooks rows when syncCollectionBooks receives a new sorted order', async () => {
    const updatedOrders = {}
    const existingRows = [
      { id: 'r1', bookId: 'b1', order: 1, async update(vals) { updatedOrders[this.bookId] = vals.order; this.order = vals.order } },
      { id: 'r2', bookId: 'b2', order: 2, async update(vals) { updatedOrders[this.bookId] = vals.order; this.order = vals.order } },
      { id: 'r3', bookId: 'b3', order: 3, async update(vals) { updatedOrders[this.bookId] = vals.order; this.order = vals.order } }
    ]
    let savedCollection = false
    const mockCollection = {
      id: 'col-1',
      async getCollectionBooks() { return existingRows },
      changed() {},
      async save() { savedCollection = true }
    }
    const mockDb = {
      sequelize: {
        async transaction() {
          return { async commit() {}, async rollback() {} }
        }
      },
      collectionBookModel: {
        async destroy() {},
        async bulkCreate() {}
      }
    }

    const res = await syncCollectionBooks(mockDb, mockCollection, ['b3', 'b1', 'b2'], 'replace')
    assert.strictEqual(res.added, 0)
    assert.strictEqual(res.removed, 0)
    assert.strictEqual(res.reordered, 3)
    assert.deepStrictEqual(updatedOrders, { b3: 1, b1: 2, b2: 3 })
    assert.strictEqual(savedCollection, true)
  })
})
