const { expect } = require('chai')
const os = require('os')
const path = require('path')
const fs = require('fs')
const { randomUUID } = require('crypto')

const Database = require('../../../server/Database')
const libraryFilters = require('../../../server/utils/queries/libraryFilters')
const libraryItemsBookFilters = require('../../../server/utils/queries/libraryItemsBookFilters')
const seriesFilters = require('../../../server/utils/queries/seriesFilters')
const LibraryController = require('../../../server/controllers/LibraryController')

describe('Database Performance Optimizations', function () {
  this.timeout(20000)

  let tmpDir
  let prevConfigPath
  let prevMetadataPath
  let prevServerSettings
  let library
  let rootUser
  let restrictedUser
  let author1Id
  let author2Id
  let authorZeroId
  let series1Id
  let series2Id
  let bookIds = {}

  before(async function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-db-opt-test-'))
    prevConfigPath = global.ConfigPath
    prevMetadataPath = global.MetadataPath
    prevServerSettings = global.ServerSettings

    global.ConfigPath = tmpDir
    global.MetadataPath = path.join(tmpDir, 'metadata')
    fs.mkdirSync(global.MetadataPath, { recursive: true })
    global.ServerSettings = {
      sortingIgnorePrefix: true,
      sortingPrefixes: ['the', 'a'],
      allowUserHomeShelves: true
    }

    await Database.init(true)

    const libraryId = randomUUID()
    const folderId = randomUUID()
    const rootUserId = randomUUID()
    const restrictedUserId = randomUUID()

    library = await Database.libraryModel.create({
      id: libraryId,
      name: 'Perf Test Library',
      displayOrder: 1,
      icon: 'audiobookshelf',
      mediaType: 'book',
      provider: 'audible',
      settings: {
        hideSingleBookSeries: true,
        onlyShowLaterBooksInContinueSeries: false
      }
    })
    await Database.libraryFolderModel.create({ id: folderId, path: '/books', libraryId })

    rootUser = await Database.userModel.create({
      id: rootUserId,
      username: 'root',
      type: 'root',
      isActive: true,
      isLocked: false,
      permissions: {
        accessAllLibraries: true,
        accessAllTags: true,
        accessExplicitContent: true,
        selectedTagsNotAccessible: false,
        librariesAccessible: [],
        itemTagsSelected: []
      },
      bookmarks: [],
      extraData: {}
    })

    restrictedUser = await Database.userModel.create({
      id: restrictedUserId,
      username: 'reader',
      type: 'user',
      isActive: true,
      isLocked: false,
      permissions: {
        accessAllLibraries: true,
        accessAllTags: false,
        accessExplicitContent: false,
        selectedTagsNotAccessible: true,
        librariesAccessible: [],
        itemTagsSelected: ['restricted-tag']
      },
      bookmarks: [],
      extraData: {}
    })

    author1Id = randomUUID()
    author2Id = randomUUID()
    authorZeroId = randomUUID()
    await Database.authorModel.bulkCreate([
      { id: author1Id, name: 'Brandon Sanderson', lastFirst: 'Sanderson, Brandon', libraryId },
      { id: author2Id, name: 'Andy Weir', lastFirst: 'Weir, Andy', libraryId },
      { id: authorZeroId, name: 'Empty Author', lastFirst: 'Author, Empty', libraryId }
    ])

    series1Id = randomUUID()
    series2Id = randomUUID()
    const singleSeriesId = randomUUID()
    await Database.seriesModel.bulkCreate([
      { id: series1Id, name: 'The Mistborn Saga', nameIgnorePrefix: 'Mistborn Saga, The', libraryId },
      { id: series2Id, name: 'Unstarted Trilogy', nameIgnorePrefix: 'Unstarted Trilogy', libraryId },
      { id: singleSeriesId, name: 'Single Book Series', nameIgnorePrefix: 'Single Book Series', libraryId }
    ])

    const makeBook = async (key, opts) => {
      const bookId = randomUUID()
      const liId = randomUUID()
      bookIds[key] = { bookId, liId }
      await Database.bookModel.create({
        id: bookId,
        title: opts.title,
        titleIgnorePrefix: opts.titleIgnorePrefix || opts.title,
        duration: opts.duration || 3600,
        explicit: !!opts.explicit,
        genres: opts.genres || ['Fantasy'],
        tags: opts.tags || ['epic'],
        narrators: opts.narrators || ['Michael Kramer'],
        publisher: 'Tor',
        publishedYear: '2020',
        language: 'English',
        audioFiles: [{ index: 1, metadata: { size: 1000 }, exclude: false }],
        chapters: [{ id: 0, start: 0, end: 100, title: 'Ch 1' }, { id: 1, start: 100, end: 200, title: 'Ch 2' }]
      })
      await Database.libraryItemModel.create({
        id: liId,
        ino: String(Math.floor(Math.random() * 1e9)),
        path: `/books/${key}`,
        relPath: key,
        mediaId: bookId,
        mediaType: 'book',
        isFile: false,
        isMissing: false,
        isInvalid: false,
        size: 1200,
        libraryFiles: [{ ino: '1', metadata: { filename: 'a.m4b', size: 1000 } }, { ino: '2', metadata: { filename: 'c.jpg', size: 200 } }],
        extraData: {},
        libraryId,
        libraryFolderId: folderId,
        title: opts.title,
        titleIgnorePrefix: opts.titleIgnorePrefix || opts.title,
        authorNamesFirstLast: opts.authorName,
        authorNamesLastFirst: opts.authorNameLF
      })
      await Database.bookAuthorModel.create({ id: randomUUID(), bookId, authorId: opts.authorId })
      if (opts.seriesId) {
        await Database.bookSeriesModel.create({ id: randomUUID(), bookId, seriesId: opts.seriesId, sequence: opts.sequence })
      }
    }

    await makeBook('mist1', { title: 'The Final Empire', titleIgnorePrefix: 'Final Empire, The', duration: 9000, authorId: author1Id, authorName: 'Brandon Sanderson', authorNameLF: 'Sanderson, Brandon', seriesId: series1Id, sequence: '1', genres: ['Fantasy', 'Epic'] })
    await makeBook('mist2', { title: 'The Well of Ascension', titleIgnorePrefix: 'Well of Ascension, The', duration: 9500, authorId: author1Id, authorName: 'Brandon Sanderson', authorNameLF: 'Sanderson, Brandon', seriesId: series1Id, sequence: '2', genres: ['Fantasy'] })
    await makeBook('mist3', { title: 'The Hero of Ages', titleIgnorePrefix: 'Hero of Ages, The', duration: 9800, authorId: author1Id, authorName: 'Brandon Sanderson', authorNameLF: 'Sanderson, Brandon', seriesId: series1Id, sequence: '3', genres: ['Fantasy'] })
    await makeBook('unstarted1', { title: 'Dawn Book 1', duration: 5000, authorId: author1Id, authorName: 'Brandon Sanderson', authorNameLF: 'Sanderson, Brandon', seriesId: series2Id, sequence: '1', genres: ['Sci-Fi'], narrators: ['Ray Porter'] })
    await makeBook('unstarted2', { title: 'Dawn Book 2', duration: 5500, authorId: author1Id, authorName: 'Brandon Sanderson', authorNameLF: 'Sanderson, Brandon', seriesId: series2Id, sequence: '2', genres: ['Sci-Fi'], narrators: ['Ray Porter'] })
    await makeBook('hailmary', { title: 'Project Hail Mary', duration: 16000, authorId: author2Id, authorName: 'Andy Weir', authorNameLF: 'Weir, Andy', seriesId: singleSeriesId, sequence: '1', genres: ['Sci-Fi'], narrators: ['Ray Porter'], tags: ['favorites'] })
    await makeBook('explicitbook', { title: 'Restricted Book', duration: 2000, authorId: author2Id, authorName: 'Andy Weir', authorNameLF: 'Weir, Andy', explicit: true, tags: ['restricted-tag'], genres: ['Horror'] })

    // Root user finished Mistborn #1 -> Mistborn #2 should appear on Continue Series
    await Database.mediaProgressModel.create({
      id: randomUUID(),
      mediaItemId: bookIds.mist1.bookId,
      mediaItemType: 'book',
      duration: 9000,
      currentTime: 9000,
      isFinished: true,
      hideFromContinueListening: false,
      finishedAt: new Date(),
      userId: rootUser.id
    })
  })

  after(async function () {
    await Database.disconnect()
    global.ConfigPath = prevConfigPath
    global.MetadataPath = prevMetadataPath
    global.ServerSettings = prevServerSettings
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('applies tuned SQLite PRAGMAs and creates non-breaking idx_absplus indexes', async function () {
    const [[jm]] = await Database.sequelize.query('PRAGMA journal_mode')
    const [[cs]] = await Database.sequelize.query('PRAGMA cache_size')
    const [[ts]] = await Database.sequelize.query('PRAGMA temp_store')
    const [[bt]] = await Database.sequelize.query('PRAGMA busy_timeout')

    expect(jm.journal_mode.toLowerCase()).to.equal('wal')
    expect(Number(cs.cache_size)).to.equal(-64000)
    expect(Number(ts.temp_store)).to.equal(2) // MEMORY
    expect(Number(bt.timeout)).to.equal(10000)

    const [psIndexes] = await Database.sequelize.query("PRAGMA index_list('playbackSessions')")
    expect(psIndexes.some((i) => i.name === 'idx_absplus_playback_sessions_user_created')).to.be.true

    const [seriesIndexes] = await Database.sequelize.query("PRAGMA index_list('series')")
    expect(seriesIndexes.some((i) => i.name === 'idx_absplus_series_library_name_ignore_prefix')).to.be.true
  })

  it('returns accurate results for 2-step paginated items, collapsed series, and JSON EXISTS genre filters', async function () {
    // Sort by duration DESC
    const durRes = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      sortBy: 'media.duration',
      sortDesc: true,
      limit: 3,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(durRes.count).to.equal(7)
    expect(durRes.libraryItems).to.have.lengthOf(3)
    expect(durRes.libraryItems[0].media.metadata.title).to.equal('Project Hail Mary')

    // Collapsed series: 3 Mistborn -> 1, 2 Unstarted -> 1, 1 Single Series -> 1, 1 Standalone -> 1 = 4 total
    const collapsed = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 10,
      offset: 0,
      collapseseries: true,
      include: [],
      mediaType: 'book'
    })
    expect(collapsed.count).to.equal(4)
    const mistbornCard = collapsed.libraryItems.find((li) => li.collapsedSeries?.id === series1Id)
    expect(mistbornCard).to.exist
    expect(mistbornCard.collapsedSeries.numBooks).to.equal(3)
    expect(mistbornCard.collapsedSeries.libraryItemIds).to.have.lengthOf(3)

    // Genre filter via short-circuiting EXISTS + INSTR prefilter
    const genreRes = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `genres.${Buffer.from('Sci-Fi').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 10,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(genreRes.count).to.equal(3)
    expect(genreRes.libraryItems.every((li) => li.media.metadata.genres.includes('Sci-Fi'))).to.be.true

    // Clicking on a series: filter=series.<id> with sort=sequence and sort=title (paginated limit > 0)
    const seriesFilter = `series.${Buffer.from(series1Id).toString('base64')}`
    const seriesBySeq = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: seriesFilter,
      sortBy: 'sequence',
      sortDesc: false,
      limit: 50,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(seriesBySeq.count).to.equal(3)
    expect(seriesBySeq.libraryItems.map((li) => li.media.metadata.title)).to.deep.equal([
      'The Final Empire',
      'The Well of Ascension',
      'The Hero of Ages'
    ])
    expect(seriesBySeq.libraryItems[0].media.metadata.series).to.deep.equal({
      id: series1Id,
      name: 'The Mistborn Saga',
      sequence: '1'
    })

    const seriesByTitle = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: seriesFilter,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 50,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(seriesByTitle.count).to.equal(3)
    expect(seriesByTitle.libraryItems).to.have.lengthOf(3)

    // Series detail endpoint (limit=null path)
    const seriesItemsAll = await libraryItemsBookFilters.getLibraryItemsForSeries({ id: series1Id, libraryId: library.id }, rootUser)
    expect(seriesItemsAll).to.have.lengthOf(3)
  })

  it('computes Continue Series and Discover shelves accurately via CTE and single-scan paths', async function () {
    const cont = await libraryItemsBookFilters.getContinueSeriesLibraryItems(library, rootUser, [], 10, 0)
    expect(cont.count).to.equal(1)
    expect(cont.libraryItems).to.have.lengthOf(1)
    expect(cont.libraryItems[0].media.title).to.equal('The Well of Ascension')
    expect(cont.libraryItems[0].series.id).to.equal(series1Id)

    const disc = await libraryItemsBookFilters.getDiscoverLibraryItems(library.id, rootUser, [], 10)
    // Eligible: Dawn Book 1 (first of Unstarted Trilogy), Project Hail Mary (first of Single Book Series), Restricted Book (standalone)
    expect(disc.count).to.equal(3)
    const titles = disc.libraryItems.map((li) => li.media.title)
    expect(titles).to.include('Dawn Book 1')
    expect(titles).to.not.include('Dawn Book 2')
    expect(titles).to.not.include('The Final Empire')
  })

  it('preserves numFiles and numChapters in seriesFilters without loading chapters/libraryFiles blobs', async function () {
    const res = await seriesFilters.getFilteredSeries(library, rootUser, null, 'numBooks', true, [], 10, 0)
    // hideSingleBookSeries=true hides Single Book Series -> 2 series (Mistborn=3, Unstarted=2)
    expect(res.count).to.equal(2)
    expect(res.series[0].name).to.equal('The Mistborn Saga')
    expect(res.series[0].books).to.have.lengthOf(3)
    expect(res.series[0].books[0].numFiles).to.equal(2)
    expect(res.series[0].books[0].media.numChapters).to.equal(2)
  })

  it('computes SQL authors pagination/numBooks, narrators aggregation, filterdata, and parallel search accurately', async function () {
    const callCtrl = (method, reqExtra = {}) =>
      new Promise((resolve, reject) => {
        const req = { library, user: rootUser, query: {}, params: {}, ...reqExtra }
        const res = { json: resolve, status: () => res, send: resolve, sendStatus: resolve }
        Promise.resolve(LibraryController[method](req, res)).catch(reject)
      })

    // Admin sees Empty Author (0 books), sorted by numBooks DESC -> Sanderson(5), Weir(2), Empty(0)
    const adminAuthors = await callCtrl('getAuthors', { query: { sort: 'numBooks', desc: '1', limit: 2, page: 0 } })
    expect(adminAuthors.total).to.equal(3)
    expect(adminAuthors.results).to.have.lengthOf(2)
    expect(adminAuthors.results[0].name).to.equal('Brandon Sanderson')
    expect(adminAuthors.results[0].numBooks).to.equal(5)
    expect(adminAuthors.results[1].name).to.equal('Andy Weir')
    expect(adminAuthors.results[1].numBooks).to.equal(2)

    // Restricted non-admin user: hides Empty Author AND excludes explicit/restricted-tag book -> Weir has 1 book
    const restrictedAuthors = await callCtrl('getAuthors', { user: restrictedUser, query: { sort: 'numBooks', desc: '1', limit: 10, page: 0 } })
    expect(restrictedAuthors.total).to.equal(2)
    const weir = restrictedAuthors.results.find((a) => a.name === 'Andy Weir')
    expect(weir.numBooks).to.equal(1)

    // Narrators SQL json_each aggregation
    const narratorsRes = await callCtrl('getNarrators')
    const ray = narratorsRes.narrators.find((n) => n.name === 'Ray Porter')
    expect(ray.numBooks).to.equal(3)

    // Filterdata cold + unchanged revalidation
    delete Database.libraryFilterData[library.id]
    const fdCold = await libraryFilters.getFilterData('book', library.id)
    expect(fdCold.bookCount).to.equal(7)
    expect(fdCold.genres).to.include('Sci-Fi')
    // Expire cache timestamp to trigger revalidation path without DB changes
    Database.libraryFilterData[library.id].loadedAt = Date.now() - 1000 * 60 * 35
    const fdWarm = await libraryFilters.getFilterData('book', library.id)
    expect(fdWarm.bookCount).to.equal(7)

    // Parallel search
    const searchRes = await libraryItemsBookFilters.search(rootUser, library, 'Porter', 12, 0)
    expect(searchRes.narrators).to.have.lengthOf(1)
    expect(searchRes.narrators[0].name).to.equal('Ray Porter')
    expect(searchRes.narrators[0].numBooks).to.equal(3)
  })

  it('supports personal 5-star ratings and filtering/sorting by personal or Audible ratings', async function () {
    // Set Audible ratings on two books (one high 4.9, one 3.8)
    const hailMaryLi = await Database.libraryItemModel.findByPk(bookIds.hailmary.liId)
    hailMaryLi.extraData = { audibleRating: { asin: 'B08G9PRS1K', averageRating: 4.9, numRatings: 300000, fetchedAt: Date.now() } }
    hailMaryLi.changed('extraData', true)
    await hailMaryLi.save()

    const mist1Li = await Database.libraryItemModel.findByPk(bookIds.mist1.liId)
    mist1Li.extraData = { audibleRating: { asin: 'B002V0QR5Q', averageRating: 3.8, numRatings: 50000, fetchedAt: Date.now() } }
    mist1Li.changed('extraData', true)
    await mist1Li.save()

    // Set personal ratings for rootUser
    await rootUser.setBookRating(bookIds.hailmary.liId, 5)
    await rootUser.setBookRating(bookIds.mist1.liId, 3)
    expect(rootUser.toOldJSONForBrowser().bookRatings[bookIds.hailmary.liId]).to.equal(5)

    // Filter by personalRating.5
    const fiveStar = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `personalRating.${Buffer.from('5').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 20,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(fiveStar.count).to.equal(1)
    expect(fiveStar.libraryItems[0].id).to.equal(bookIds.hailmary.liId)

    // Filter by personalRating.3plus (both 5 and 3)
    const threePlus = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `personalRating.${Buffer.from('3plus').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 20,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(threePlus.count).to.equal(2)

    // Filter by personalRating.unrated (7 - 2 = 5)
    const personalUnrated = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `personalRating.${Buffer.from('unrated').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 20,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(personalUnrated.count).to.equal(5)

    // Filter by audibleRating.4.5 (only Project Hail Mary)
    const audibleHigh = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `audibleRating.${Buffer.from('4.5').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 20,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(audibleHigh.count).to.equal(1)
    expect(audibleHigh.libraryItems[0].id).to.equal(bookIds.hailmary.liId)

    // Filter by audibleRating.unrated (5 books without audibleRating)
    const audibleUnrated = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `audibleRating.${Buffer.from('unrated').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 20,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(audibleUnrated.count).to.equal(5)

    // Sort by audibleRating DESC -> Hail Mary (4.9) then Final Empire (3.8)
    const sortedByAudible = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      sortBy: 'audibleRating',
      sortDesc: true,
      limit: 10,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(sortedByAudible.libraryItems[0].id).to.equal(bookIds.hailmary.liId)
    expect(sortedByAudible.libraryItems[1].id).to.equal(bookIds.mist1.liId)

    // Clear personal rating
    await rootUser.setBookRating(bookIds.hailmary.liId, null)
    expect(rootUser.toOldJSONForBrowser().bookRatings[bookIds.hailmary.liId]).to.be.undefined
  })

  it('batch-syncs Audible ratings via LibraryController.syncAudibleRatings (afterFind media.asin regression)', async function () {
    const AudibleRatingProvider = require('../../../server/providers/AudibleRatingProvider')

    // Assign ASINs to two books that do not yet have cached ratings
    await Database.bookModel.update({ asin: 'B000TEST01' }, { where: { id: bookIds.mist3.bookId } })
    await Database.bookModel.update({ asin: 'B000TEST02' }, { where: { id: bookIds.mist2.bookId } })

    const origBatch = AudibleRatingProvider.fetchRatingsBatch
    AudibleRatingProvider.fetchRatingsBatch = async (asins) => {
      const map = new Map()
      for (const a of asins) {
        map.set(a, {
          asin: a,
          region: 'us',
          averageRating: a === 'B000TEST01' ? 4.8 : 4.4,
          numRatings: 12000,
          numReviews: 500,
          fetchedAt: Date.now()
        })
      }
      return map
    }

    try {
      const syncRes = await new Promise((resolve, reject) => {
        const req = { user: rootUser, library, query: {} }
        const res = {
          json: (payload) => resolve(payload),
          status: (code) => ({ send: (msg) => reject(new Error(`HTTP ${code}: ${msg}`)) }),
          sendStatus: (code) => reject(new Error(`HTTP ${code}`))
        }
        LibraryController.syncAudibleRatings(req, res).catch(reject)
      })

      expect(syncRes.total).to.equal(2)
      expect(syncRes.updated).to.equal(2)
      expect(syncRes.skipped).to.equal(0)
      expect(syncRes.notFound).to.equal(0)

      const updatedMist3 = await Database.libraryItemModel.findByPk(bookIds.mist3.liId)
      expect(updatedMist3.extraData?.audibleRating?.averageRating).to.equal(4.8)

      const updatedMist2 = await Database.libraryItemModel.findByPk(bookIds.mist2.liId)
      expect(updatedMist2.extraData?.audibleRating?.averageRating).to.equal(4.4)
    } finally {
      AudibleRatingProvider.fetchRatingsBatch = origBatch
    }
  })

  it('calculates, filters, sorts, and clears serverRating across all users', async function () {
    const li = await Database.libraryItemModel.getExpandedById(bookIds.hailmary.liId)
    expect(li.toOldJSONMinified().serverRating).to.be.null

    // Two users rate the same book: 5 and 3 -> average 4.0 across 2 users
    await rootUser.setBookRating(bookIds.hailmary.liId, 5)
    await restrictedUser.setBookRating(bookIds.hailmary.liId, 3)

    const avg = await Database.libraryItemModel.recalculateServerRating(li)
    expect(avg).to.deep.equal({ averageRating: 4, numRatings: 2 })
    expect(li.toOldJSONMinified().serverRating).to.deep.equal({ averageRating: 4, numRatings: 2 })

    // Filter by serverRating >= 4
    const highServer = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      filterBy: `serverRating.${Buffer.from('4').toString('base64')}`,
      sortBy: 'media.metadata.title',
      sortDesc: false,
      limit: 20,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(highServer.count).to.equal(1)
    expect(highServer.libraryItems[0].id).to.equal(bookIds.hailmary.liId)

    // Sort by serverRating DESC puts hailmary first
    const sortedServer = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
      sortBy: 'serverRating',
      sortDesc: true,
      limit: 10,
      offset: 0,
      collapseseries: false,
      include: [],
      mediaType: 'book'
    })
    expect(sortedServer.libraryItems[0].id).to.equal(bookIds.hailmary.liId)

    // Clearing all user ratings removes serverRating completely
    await rootUser.setBookRating(bookIds.hailmary.liId, null)
    await restrictedUser.setBookRating(bookIds.hailmary.liId, null)
    const cleared = await Database.libraryItemModel.recalculateServerRating(li)
    expect(cleared).to.be.null
    expect(li.toOldJSONMinified().serverRating).to.be.null
  })

  it('filters library items by read-along across linked EPUB3, primary ebookFile, progress sort, and collapsed series', async function () {
    const mist1Li = await Database.libraryItemModel.findByPk(bookIds.mist1.liId)
    const mist2Li = await Database.libraryItemModel.findByPk(bookIds.mist2.liId)
    const unstarted1Li = await Database.libraryItemModel.findByPk(bookIds.unstarted1.liId)
    const hailmaryBook = await Database.bookModel.findByPk(bookIds.hailmary.bookId)
    const unstarted2Book = await Database.bookModel.findByPk(bookIds.unstarted2.bookId)

    const prevMist1Extra = mist1Li.extraData
    const prevMist2Extra = mist2Li.extraData
    const prevUnstarted1Extra = unstarted1Li.extraData
    const prevHailmaryEbook = hailmaryBook.ebookFile
    const prevUnstarted2Ebook = unstarted2Book.ebookFile

    try {
      await mist1Li.update({
        extraData: { ...(prevMist1Extra || {}), epub3File: { isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: true } }
      })
      await mist2Li.update({
        extraData: { ...(prevMist2Extra || {}), epub3File: { isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: true } }
      })
      // Incomplete linked EPUB3 (no embedded audio) should NOT match
      await unstarted1Li.update({
        extraData: { ...(prevUnstarted1Extra || {}), epub3File: { isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: false } }
      })
      // Primary ebookFile with EPUB3 read-along SHOULD match
      await hailmaryBook.update({
        ebookFile: { ebookFormat: 'epub', hasMediaOverlays: true, hasEmbeddedAudio: true, metadata: { size: 500 } }
      })
      // Regular ebook without media overlays should NOT match
      await unstarted2Book.update({
        ebookFile: { ebookFormat: 'epub', hasMediaOverlays: false, hasEmbeddedAudio: false, metadata: { size: 300 } }
      })

      const normalRes = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
        filterBy: 'read-along',
        sortBy: 'media.metadata.title',
        sortDesc: false,
        limit: 20,
        offset: 0,
        collapseseries: false,
        include: [],
        mediaType: 'book'
      })
      expect(normalRes.count).to.equal(3)
      expect(normalRes.libraryItems.map((i) => i.id).sort()).to.deep.equal([bookIds.mist1.liId, bookIds.mist2.liId, bookIds.hailmary.liId].sort())

      // Progress sort joins mediaProgresses (which also has an extraData column) — must not cause ambiguous column error
      const progressSortRes = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
        filterBy: 'read-along',
        sortBy: 'progress',
        sortDesc: true,
        limit: 20,
        offset: 0,
        collapseseries: false,
        include: [],
        mediaType: 'book'
      })
      expect(progressSortRes.count).to.equal(3)

      // Collapsed series should collapse mist1 + mist2 into one series entry + hailmary = 2 items
      const collapsedRes = await Database.libraryItemModel.getByFilterAndSort(library, rootUser, {
        filterBy: 'read-along',
        sortBy: 'media.metadata.title',
        sortDesc: false,
        limit: 20,
        offset: 0,
        collapseseries: true,
        include: [],
        mediaType: 'book'
      })
      expect(collapsedRes.count).to.equal(2)
      expect(collapsedRes.libraryItems.map((i) => i.id).sort()).to.deep.equal([bookIds.mist1.liId, bookIds.hailmary.liId].sort())

      // Library stats should report exact numReadAlongBooks
      const bookStats = await libraryItemsBookFilters.getBookLibraryStats(library.id)
      expect(bookStats.numReadAlongBooks).to.equal(3)
    } finally {
      await mist1Li.update({ extraData: prevMist1Extra })
      await mist2Li.update({ extraData: prevMist2Extra })
      await unstarted1Li.update({ extraData: prevUnstarted1Extra })
      await hailmaryBook.update({ ebookFile: prevHailmaryEbook })
      await unstarted2Book.update({ ebookFile: prevUnstarted2Ebook })
    }
  })

  it('syncs embedded Read-Along sessions via syncLocalSession and aggregates readAlongTime alongside totalTime', async function () {
    const PlaybackSessionManager = require('../../../server/managers/PlaybackSessionManager')
    const playbackSessionManager = new PlaybackSessionManager()
    const ApiRouter = require('../../../server/routers/ApiRouter')
    const date = require('../../../server/libs/dateAndTime')

    const standaloneBook = await Database.bookModel.findByPk(bookIds.unstarted1.bookId)
    const standaloneLi = await Database.libraryItemModel.findByPk(bookIds.unstarted1.liId)
    const prevDuration = standaloneBook.duration
    const prevExtraData = standaloneLi.extraData

    const audioSessionId = randomUUID()
    const readAlongSessionId = randomUUID()
    const todayStr = date.format(new Date(), 'YYYY-MM-DD')
    const dayOfWeek = date.format(new Date(), 'dddd')

    try {
      // Simulate a standalone EPUB3 item where book.duration = 0 and duration lives on extraData.epub3File.duration
      await standaloneBook.update({ duration: 0 })
      await standaloneLi.update({
        extraData: {
          ...(prevExtraData || {}),
          isEpub3Standalone: true,
          epub3File: { isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: true, duration: 1800 }
        }
      })

      const deviceInfo = null
      const now = Date.now()
      const fullRootUser = await Database.userModel.getUserById(rootUser.id)

      // 1. Standard audiobook session (300s)
      const audioRes = await playbackSessionManager.syncLocalSession(
        fullRootUser,
        {
          id: audioSessionId,
          libraryItemId: bookIds.mist1.liId,
          mediaType: 'book',
          playMethod: 0,
          mediaPlayer: 'html5',
          startTime: 0,
          currentTime: 300,
          timeListening: 300,
          date: todayStr,
          dayOfWeek,
          startedAt: now - 300000,
          updatedAt: now
        },
        deviceInfo
      )
      expect(audioRes.success).to.equal(true)

      // 2. Embedded Read-Along session (120s, updated later to 180s) on standalone EPUB3 item
      const raRes1 = await playbackSessionManager.syncLocalSession(
        fullRootUser,
        {
          id: readAlongSessionId,
          libraryItemId: bookIds.unstarted1.liId,
          mediaType: 'book',
          playMethod: 0,
          mediaPlayer: 'epub3-read-along',
          startTime: 0,
          currentTime: 120,
          duration: 1800,
          timeListening: 120,
          ebookLocation: 'epubcfi(/6/4!/4/2/1:0)',
          ebookProgress: 0.067,
          date: todayStr,
          dayOfWeek,
          startedAt: now - 120000,
          updatedAt: now + 1000
        },
        deviceInfo
      )
      expect(raRes1.success).to.equal(true)

      const raRes2 = await playbackSessionManager.syncLocalSession(
        fullRootUser,
        {
          id: readAlongSessionId,
          libraryItemId: bookIds.unstarted1.liId,
          mediaType: 'book',
          playMethod: 0,
          mediaPlayer: 'epub3-read-along',
          startTime: 0,
          currentTime: 180,
          duration: 1800,
          timeListening: 180,
          ebookLocation: 'epubcfi(/6/4!/4/4/1:0)',
          ebookProgress: 0.1,
          date: todayStr,
          dayOfWeek,
          startedAt: now - 120000,
          updatedAt: now + 60000
        },
        deviceInfo
      )
      expect(raRes2.success).to.equal(true)

      // Verify stored PlaybackSession row has fallback EPUB3 duration and updated listening time
      const storedRaSession = await Database.getPlaybackSession(readAlongSessionId)
      expect(storedRaSession).to.not.be.null
      expect(storedRaSession.duration).to.equal(1800)
      expect(storedRaSession.timeListening).to.equal(180)
      expect(storedRaSession.mediaPlayer).to.equal('epub3-read-along')

      // Verify MediaProgress received both audio time and ebookLocation/ebookProgress
      const updatedUser = await Database.userModel.getUserById(rootUser.id)
      const raProgress = updatedUser.getMediaProgress(bookIds.unstarted1.bookId)
      expect(raProgress).to.not.be.null
      expect(raProgress.currentTime).to.equal(180)
      expect(raProgress.ebookLocation).to.equal('epubcfi(/6/4!/4/4/1:0)')
      expect(raProgress.ebookProgress).to.equal(0.1)

      // Verify listening stats include BOTH sessions in totalTime/today/days and isolate Read-Along in readAlongTime
      const stats = await ApiRouter.prototype.getUserListeningStatsHelpers.call(ApiRouter.prototype, rootUser.id)
      expect(stats.totalTime).to.equal(480)
      expect(stats.today).to.equal(480)
      expect(stats.days[todayStr]).to.equal(480)
      expect(stats.readAlongTime).to.equal(180)
      expect(stats.readAlongToday).to.equal(180)
      expect(stats.readAlongSessions).to.equal(1)
      expect(stats.items[bookIds.unstarted1.liId].timeListening).to.equal(180)
      expect(stats.items[bookIds.mist1.liId].timeListening).to.equal(300)
    } finally {
      await Database.playbackSessionModel.destroy({ where: { id: [audioSessionId, readAlongSessionId] } })
      await Database.mediaProgressModel.destroy({ where: { userId: rootUser.id, mediaItemId: bookIds.unstarted1.bookId } })
      await standaloneBook.update({ duration: prevDuration })
      await standaloneLi.update({ extraData: prevExtraData })
    }
  })
})
