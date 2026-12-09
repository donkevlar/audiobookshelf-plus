const assert = require('assert')
const { normalizeSmartCollectionConfig, evaluateBookLocally, evaluateSmartCollection } = require('../../../server/utils/smartCollections')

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
})
