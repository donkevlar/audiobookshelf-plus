const assert = require('assert')
const { normalizeSmartCollectionConfig, evaluateBookLocally } = require('../../../server/utils/smartCollections')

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

    // Good match
    const r1 = evaluateBookLocally({ genres: ['Fantasy'], tags: [], explicit: false, serverRating: { average: 4.5 } }, cfg)
    assert.strictEqual(r1.matched, true)
    assert.ok(r1.reason.includes('Fantasy'))

    // Excluded by genre
    const r2 = evaluateBookLocally({ genres: ['Fantasy', 'Horror'], tags: [], explicit: false, serverRating: { average: 4.5 } }, cfg)
    assert.strictEqual(r2.matched, false)

    // Excluded by explicit
    const r3 = evaluateBookLocally({ genres: ['Sci-Fi'], tags: [], explicit: true, serverRating: { average: 4.8 } }, cfg)
    assert.strictEqual(r3.matched, false)

    // Excluded by rating
    const r4 = evaluateBookLocally({ genres: ['Sci-Fi'], tags: [], explicit: false, serverRating: { average: 3.5 } }, cfg)
    assert.strictEqual(r4.matched, false)
  })

  it('classifies kid-friendly books locally and flags unmatched books for external lookup when enabled', () => {
    const cfg = normalizeSmartCollectionConfig({
      preset: 'kids',
      useExternalKidLookup: true,
      kidIncludeYoungAdult: false
    })

    // Local children's genre matches immediately without external lookup
    const kidBook = evaluateBookLocally({ genres: ["Children's Audiobooks", 'Adventure'], tags: [], explicit: false }, cfg)
    assert.strictEqual(kidBook.matched, true)
    assert.strictEqual(kidBook.needsExternalKidCheck, false)

    // Adult horror book is excluded immediately without external lookup
    const horrorBook = evaluateBookLocally({ genres: ['Horror'], tags: [], explicit: false }, cfg)
    assert.strictEqual(horrorBook.matched, false)
    assert.strictEqual(horrorBook.needsExternalKidCheck, false)

    // Young Adult excluded unless kidIncludeYoungAdult is true
    const yaBook = evaluateBookLocally({ genres: ['Young Adult'], tags: [], explicit: false }, cfg)
    assert.strictEqual(yaBook.matched, false)
    assert.strictEqual(yaBook.needsExternalKidCheck, true)

    const cfgWithYa = normalizeSmartCollectionConfig({ preset: 'kids', kidIncludeYoungAdult: true })
    const yaAllowed = evaluateBookLocally({ genres: ['Young Adult'], tags: [], explicit: false }, cfgWithYa)
    assert.strictEqual(yaAllowed.matched, true)
  })
})
