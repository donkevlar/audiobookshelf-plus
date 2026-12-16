const { expect } = require('chai')
const sinon = require('sinon')
const Path = require('path')
const os = require('os')
const fs = require('fs')
const { Sequelize } = require('sequelize')

const Database = require('../../../server/Database')
const SocketAuthority = require('../../../server/SocketAuthority')
const Epub3Scanner = require('../../../server/scanner/Epub3Scanner')
const LibraryItemScanner = require('../../../server/scanner/LibraryItemScanner')
const LibraryController = require('../../../server/controllers/LibraryController')
const LibraryItemController = require('../../../server/controllers/LibraryItemController')
const { ScanResult } = require('../../../server/utils/constants')
const parseEpub3MediaOverlays = require('../../../server/utils/parsers/parseEpub3MediaOverlays')
const archiver = require('../../../server/libs/archiver')

function createSampleEpub3(outPath, { title, author, isbn = '', extraIdentifiers = [], epubVersion = '3.0', includeSmil = true, includeAudio = true }) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outPath)
    const archive = archiver('zip', { zlib: { level: 0 } })
    output.on('close', resolve)
    archive.on('error', reject)
    archive.pipe(output)

    archive.append(
      `<?xml version="1.0" encoding="UTF-8"?>
       <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
         <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
       </container>`,
      { name: 'META-INF/container.xml' }
    )

    const isbnTag = isbn ? `<dc:identifier opf:scheme="ISBN">${isbn}</dc:identifier>` : ''
    const extraIdTags = extraIdentifiers.map((id) => `<dc:identifier>${id}</dc:identifier>`).join('\n')
    const authorTag = author ? `<dc:creator opf:role="aut">${author}</dc:creator>` : ''
    const smilAttr = includeSmil ? ' media-overlay="smil1"' : ''
    const smilManifest = includeSmil ? '<item id="smil1" href="ch1.smil" media-type="application/smil+xml"/>' : ''
    const audioManifest = includeSmil ? '<item id="aud1" href="ch1.mp3" media-type="audio/mpeg"/>' : ''
    archive.append(
      `<?xml version="1.0" encoding="UTF-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" xmlns:opf="http://www.idpf.org/2007/opf" version="${epubVersion}">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
           <dc:title>${title}</dc:title>
           ${authorTag}
           ${isbnTag}
           ${extraIdTags}
           <meta property="media:duration">00:00:12.000</meta>
         </metadata>
         <manifest>
           <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"${smilAttr}/>
           ${smilManifest}
           ${audioManifest}
         </manifest>
         <spine><itemref idref="ch1"/></spine>
       </package>`,
      { name: 'OEBPS/content.opf' }
    )
    archive.append('<html><body><p id="s1">Line 1</p></body></html>', { name: 'OEBPS/ch1.xhtml' })
    if (includeSmil) {
      archive.append(
        `<?xml version="1.0" encoding="UTF-8"?>
         <smil xmlns="http://www.w3.org/ns/SMIL" version="3.0">
           <body><par><text src="ch1.xhtml#s1"/><audio src="ch1.mp3" clipBegin="0s" clipEnd="12s"/></par></body>
         </smil>`,
        { name: 'OEBPS/ch1.smil' }
      )
    }
    if (includeAudio) {
      archive.append(Buffer.from('MP3DATA'), { name: 'OEBPS/ch1.mp3' })
    }
    archive.finalize()
  })
}

describe('Epub3Scanner & Separate EPUB3 Folder Configuration', () => {
  let tmpRoot
  let audiobookDir
  let epub3Dir
  let outsideDir
  let library
  let stdFolder
  let existingAudiobookItem

  beforeEach(async () => {
    parseEpub3MediaOverlays.clearCache()
    sinon.stub(SocketAuthority, 'emitter')
    sinon.stub(SocketAuthority, 'libraryItemEmitter')
    sinon.stub(SocketAuthority, 'libraryItemsEmitter')

    global.ServerSettings = {}
    tmpRoot = fs.mkdtempSync(Path.join(os.tmpdir(), 'abs-epub3-scanner-'))
    audiobookDir = Path.join(tmpRoot, 'audiobooks')
    epub3Dir = Path.join(tmpRoot, 'epub3')
    outsideDir = Path.join(tmpRoot, 'outside')
    fs.mkdirSync(audiobookDir, { recursive: true })
    fs.mkdirSync(epub3Dir, { recursive: true })
    fs.mkdirSync(outsideDir, { recursive: true })

    Database.sequelize = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
    Database.sequelize.uppercaseFirst = (str) => (str ? `${str[0].toUpperCase()}${str.substr(1)}` : '')
    await Database.buildModels()

    library = await Database.libraryModel.create({
      name: 'Books & Read-Alongs',
      mediaType: 'book',
      settings: {
        ...Database.libraryModel.getDefaultLibrarySettingsForMediaType('book'),
        epub3Folders: [{ id: 'epub3-folder-1', fullPath: epub3Dir.replace(/\\/g, '/') }],
        epub3AutoMatchExistingBooks: true
      }
    })
    stdFolder = await Database.libraryFolderModel.create({
      path: audiobookDir.replace(/\\/g, '/'),
      libraryId: library.id
    })
    library.libraryFolders = [stdFolder]

    const book = await Database.bookModel.create({
      title: 'Dune',
      isbn: '978-0441172719',
      duration: 75600,
      audioFiles: [
        {
          index: 1,
          ino: 'audio-1',
          duration: 75600,
          metadata: { filename: 'Dune.m4b', ext: '.m4b', path: Path.posix.join(stdFolder.path, 'Dune/Dune.m4b'), relPath: 'Dune.m4b', size: 100000 }
        }
      ],
      chapters: [{ id: 0, start: 0, end: 75600, title: 'Book One' }],
      tags: [],
      genres: [],
      narrators: []
    })
    const author = await Database.authorModel.create({
      name: 'Frank Herbert',
      lastFirst: 'Herbert, Frank',
      libraryId: library.id
    })
    await Database.bookAuthorModel.create({ bookId: book.id, authorId: author.id })

    existingAudiobookItem = await Database.libraryItemModel.create({
      ino: 'item-ino-1',
      path: Path.posix.join(stdFolder.path, 'Dune'),
      relPath: 'Dune',
      isFile: false,
      mediaId: book.id,
      mediaType: 'book',
      libraryId: library.id,
      libraryFolderId: stdFolder.id,
      libraryFiles: [{ ino: 'audio-1', metadata: { filename: 'Dune.m4b', ext: '.m4b', path: Path.posix.join(stdFolder.path, 'Dune/Dune.m4b'), relPath: 'Dune.m4b', size: 100000 } }],
      extraData: {}
    })
  })

  afterEach(async () => {
    sinon.restore()
    await Database.sequelize.sync({ force: true })
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  })

  it('auto-matches EPUB3 in separate folder to existing m4b audiobook and imports unmatched EPUB3 as standalone', async () => {
    const duneEpubPath = Path.join(epub3Dir, 'Dune.epub')
    const standaloneEpubPath = Path.join(epub3Dir, 'Project Hail Mary.epub')

    await createSampleEpub3(duneEpubPath, { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719' })
    await createSampleEpub3(standaloneEpubPath, { title: 'Project Hail Mary', author: 'Andy Weir' })

    const stats = await Epub3Scanner.scanEpub3Folders(library)
    expect(stats.discovered).to.equal(2)
    expect(stats.linked).to.equal(1)
    expect(stats.standaloneAdded).to.equal(1)

    // Existing m4b audiobook now has linked EPUB3 without altering its audioFiles
    const reloadedAudiobook = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    expect(reloadedAudiobook.hasEpub3).to.be.true
    expect(reloadedAudiobook.epub3File).to.not.be.null
    expect(reloadedAudiobook.epub3File.hasMediaOverlays).to.be.true
    expect(reloadedAudiobook.media.audioFiles).to.have.lengthOf(1)

    const expandedJson = reloadedAudiobook.toOldJSONExpanded()
    const minifiedJson = reloadedAudiobook.toOldJSONMinified()
    expect(minifiedJson.hasEpub3).to.be.true
    expect(expandedJson.hasEpub3).to.be.true
    expect(expandedJson.epub3File.metadata.filename).to.equal('Dune.epub')

    // Unmatched EPUB3 was imported as a standalone book item with mobile-safe non-null folderId and duration=0
    const allItems = await Database.libraryItemModel.findAllExpandedWhere({ libraryId: library.id })
    expect(allItems).to.have.lengthOf(2)
    const standalone = allItems.find((i) => i.extraData?.isEpub3Standalone)
    expect(standalone).to.not.be.undefined
    expect(standalone.libraryFolderId).to.be.null
    expect(standalone.media.title).to.equal('Project Hail Mary')
    expect(standalone.media.duration).to.equal(0)
    expect(standalone.epub3File.duration).to.equal(12)

    const standaloneMinified = standalone.toOldJSONMinified()
    const standaloneExpanded = standalone.toOldJSONExpanded()
    expect(standaloneMinified.folderId).to.equal('epub3-folder-1')
    expect(standaloneExpanded.folderId).to.equal('epub3-folder-1')
    expect(standaloneExpanded.isEpub3Standalone).to.be.true

    // Single-item rescan works cleanly on standalone EPUB3 item
    const rescanResult = await LibraryItemScanner.scanLibraryItem(standalone.id)
    expect(rescanResult).to.equal(ScanResult.UPDATED)
  })

  it('rejects linking a corrupt/non-EPUB file masquerading as .epub', async () => {
    const fakeEpubPath = Path.join(epub3Dir, 'NotAnEpub.epub')
    fs.writeFileSync(fakeEpubPath, 'plain text not a zip archive')

    const reloaded = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    let err = null
    try {
      await Epub3Scanner.linkEpub3ToLibraryItem(library, reloaded, fakeEpubPath)
    } catch (e) {
      err = e
    }
    expect(err).to.not.be.null
    expect(err.message).to.include('not a valid EPUB')
  })

  it('migrates MediaProgress when linking replaces an existing standalone EPUB3 item', async () => {
    const epubPath = Path.join(epub3Dir, 'StandaloneThenLinked.epub')
    await createSampleEpub3(epubPath, { title: 'Unmatched Initially', author: 'Other Author' })

    await Epub3Scanner.scanEpub3Folders(library)
    const allItems = await Database.libraryItemModel.findAllExpandedWhere({ libraryId: library.id })
    const standalone = allItems.find((i) => i.extraData?.isEpub3Standalone)
    expect(standalone).to.not.be.undefined

    const user = await Database.userModel.create({
      username: 'reader1',
      type: 'user',
      isActive: true
    })
    await Database.mediaProgressModel.create({
      userId: user.id,
      mediaItemId: standalone.mediaId,
      mediaItemType: 'book',
      duration: 12,
      currentTime: 6,
      ebookLocation: 'epubcfi(/6/2!/4/2)',
      ebookProgress: 0.5,
      extraData: { libraryItemId: standalone.id }
    })

    const targetBook = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    await Epub3Scanner.linkEpub3ToLibraryItem(library, targetBook, epubPath, { removeStandaloneItem: true })

    // Standalone item was removed and MediaProgress was migrated to the target audiobook
    const deletedStandalone = await Database.libraryItemModel.findByPk(standalone.id)
    expect(deletedStandalone).to.be.null

    const migratedProgress = await Database.mediaProgressModel.findOne({
      where: { userId: user.id, mediaItemId: targetBook.mediaId }
    })
    expect(migratedProgress).to.not.be.null
    expect(migratedProgress.currentTime).to.equal(6)
    expect(migratedProgress.ebookLocation).to.equal('epubcfi(/6/2!/4/2)')
    expect(migratedProgress.extraData.libraryItemId).to.equal(targetBook.id)
  })

  it('allows default admin (canDelete=false) through LibraryItemController.middleware for DELETE /epub3/link', async () => {
    const req = {
      params: { id: existingAudiobookItem.id },
      method: 'DELETE',
      path: `/items/${existingAudiobookItem.id}/epub3/link`,
      user: {
        username: 'admin',
        isAdminOrUp: true,
        canUpdate: true,
        canDelete: false,
        checkCanAccessLibraryItem: () => true
      }
    }
    const res = {
      statusCode: null,
      sendStatus(code) {
        this.statusCode = code
        return this
      }
    }
    let nextCalled = false
    await LibraryItemController.middleware(req, res, () => {
      nextCalled = true
    })
    expect(nextCalled).to.be.true
    expect(res.statusCode).to.be.null
  })

  it('rejects linking an EPUB3 file outside configured epub3Folders', async () => {
    const rogueEpubPath = Path.join(outsideDir, 'Rogue.epub')
    await createSampleEpub3(rogueEpubPath, { title: 'Rogue', author: 'Unknown' })

    const reloaded = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    let err = null
    try {
      await Epub3Scanner.linkEpub3ToLibraryItem(library, reloaded, rogueEpubPath)
    } catch (e) {
      err = e
    }
    expect(err).to.not.be.null
    expect(err.message).to.include('configured EPUB3 folders')
  })

  it('supports manual link, sync offset update, and clean unlink', async () => {
    const manualEpubPath = Path.join(epub3Dir, 'Dune-Manual.epub')
    await createSampleEpub3(manualEpubPath, { title: 'Unrelated Title', author: 'Someone' })

    const reloaded = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    const { libraryItem: linked } = await Epub3Scanner.linkEpub3ToLibraryItem(library, reloaded, manualEpubPath, {
      syncMode: 'audiobook',
      audioOffset: 2.5
    })
    expect(linked.epub3File.syncMode).to.equal('audiobook')
    expect(linked.epub3File.audioOffset).to.equal(2.5)

    const updated = await Epub3Scanner.updateEpub3SyncConfig(linked, {
      syncMode: 'embedded',
      audioOffset: -1.25
    })
    expect(updated.epub3File.syncMode).to.equal('embedded')
    expect(updated.epub3File.audioOffset).to.equal(-1.25)

    const unlinked = await Epub3Scanner.unlinkEpub3FromLibraryItem(updated)
    expect(unlinked.epub3File).to.be.null
    expect(unlinked.media.audioFiles).to.have.lengthOf(1)
  })

  it('rejects overlapping epub3Folders and standard folders in LibraryController validation', async () => {
    const subPath = Path.join(audiobookDir, 'nested-epub3')
    const res = await LibraryController.normalizeAndValidateEpub3Folders([subPath], [audiobookDir.replace(/\\/g, '/')])
    expect(res.error).to.be.a('string')
    expect(res.error).to.include('overlap')
  })

  it('respects audiobooksOnly: still links matched EPUB3 to audiobooks, skips standalone imports, and removes existing standalone EPUB3 items on rescan', async () => {
    const duneEpubPath = Path.join(epub3Dir, 'Dune.epub')
    const unmatchedEpubPath = Path.join(epub3Dir, 'Project Hail Mary.epub')

    await createSampleEpub3(duneEpubPath, { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719' })
    await createSampleEpub3(unmatchedEpubPath, { title: 'Project Hail Mary', author: 'Andy Weir' })

    // First scan with audiobooksOnly = false creates a standalone item for Project Hail Mary
    const initialStats = await Epub3Scanner.scanEpub3Folders(library)
    expect(initialStats.linked).to.equal(1)
    expect(initialStats.standaloneAdded).to.equal(1)

    let allItems = await Database.libraryItemModel.findAllExpandedWhere({ libraryId: library.id })
    expect(allItems).to.have.lengthOf(2)

    // Now enable audiobooksOnly and rescan: standalone item must be removed (file kept on disk),
    // while Dune keeps its linked EPUB3 for read-along, and unmatched EPUB3 remains visible as unlinked in status.
    library.settings = { ...library.settings, audiobooksOnly: true }
    library.changed('settings', true)
    await library.save()

    const audiobooksOnlyStats = await Epub3Scanner.scanEpub3Folders(library)
    expect(audiobooksOnlyStats.standaloneRemoved).to.equal(1)
    expect(audiobooksOnlyStats.standaloneAdded).to.equal(0)
    expect(audiobooksOnlyStats.skippedStandalone).to.equal(1)

    allItems = await Database.libraryItemModel.findAllExpandedWhere({ libraryId: library.id })
    expect(allItems).to.have.lengthOf(1)
    expect(allItems[0].id).to.equal(existingAudiobookItem.id)
    expect(allItems[0].hasEpub3).to.be.true
    expect(fs.existsSync(unmatchedEpubPath)).to.be.true

    // Unmatched file is still listed in getLibraryEpub3Status as unlinked for manual linking
    const status = await Epub3Scanner.getLibraryEpub3Status(library)
    const unmatchedStatus = status.files.find((f) => f.filename === 'Project Hail Mary.epub')
    expect(unmatchedStatus).to.not.be.undefined
    expect(unmatchedStatus.linkedLibraryItemId).to.be.null
    expect(unmatchedStatus.isStandalone).to.be.false
  })

  it('validates EPUB3 files before syncing: skips EPUB2, EPUB3 without overlays, and EPUB3 without embedded audio, rejects manual link, and unlinks legacy invalid links', async () => {
    const epub2Path = Path.join(epub3Dir, 'Dune-epub2.epub')
    const noOverlaysPath = Path.join(epub3Dir, 'Dune-no-smil.epub')
    const noAudioPath = Path.join(epub3Dir, 'Dune-no-audio.epub')

    await createSampleEpub3(epub2Path, { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719', epubVersion: '2.0', includeSmil: false, includeAudio: false })
    await createSampleEpub3(noOverlaysPath, { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719', epubVersion: '3.0', includeSmil: false, includeAudio: false })
    await createSampleEpub3(noAudioPath, { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719', epubVersion: '3.0', includeSmil: true, includeAudio: false })

    // Simulate a legacy invalid link that existed prior to validation
    existingAudiobookItem.extraData = {
      epub3File: {
        ino: '999',
        metadata: { path: noAudioPath.replace(/\\/g, '/') },
        isEpub3: true,
        hasMediaOverlays: true,
        hasEmbeddedAudio: false
      }
    }
    existingAudiobookItem.changed('extraData', true)
    await existingAudiobookItem.save()

    // LibraryItem.hasEpub3 must immediately return false for invalid linked epub3File
    const preScanItem = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    expect(preScanItem.hasEpub3).to.be.false

    // Scan must skip all 3 invalid files and unlink the legacy invalid link
    const stats = await Epub3Scanner.scanEpub3Folders(library)
    expect(stats.discovered).to.equal(0)
    expect(stats.invalidSkipped).to.equal(3)
    expect(stats.linked).to.equal(0)
    expect(stats.standaloneAdded).to.equal(0)
    expect(stats.unlinked).to.equal(1)

    const postScanItem = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    expect(postScanItem.extraData?.epub3File).to.be.undefined
    expect(postScanItem.hasEpub3).to.be.false

    // Status endpoint reports all 3 as invalid with clear reasons and no suggested matches
    const status = await Epub3Scanner.getLibraryEpub3Status(library)
    expect(status.files).to.have.lengthOf(3)
    for (const f of status.files) {
      expect(f.isValidEpub3).to.be.false
      expect(f.validationError).to.be.a('string').and.not.be.empty
      expect(f.suggestedMatches).to.deep.equal([])
    }

    // Manual linking must reject each invalid file
    for (const invalidPath of [epub2Path, noOverlaysPath, noAudioPath]) {
      let err = null
      try {
        await Epub3Scanner.linkEpub3ToLibraryItem(library, postScanItem, invalidPath)
      } catch (e) {
        err = e
      }
      expect(err).to.be.an('error')
      expect(err.message).to.include('Cannot link EPUB3:')
    }
  })

  it('keeps "Read-along Books" filtered row disabled until a valid EPUB3 is added, then auto-enables once and respects manual disable', async () => {
    const { getDefaultBookHomeShelves, READ_ALONG_SHELF_ID } = require('../../../server/utils/homeShelves')

    // Default book home shelves include "Read-along Books" disabled by default
    const defaults = getDefaultBookHomeShelves(false)
    const defaultReadAlong = defaults.find((s) => s.id === READ_ALONG_SHELF_ID)
    expect(defaultReadAlong).to.not.be.undefined
    expect(defaultReadAlong.label).to.equal('Read-along Books')
    expect(defaultReadAlong.kind).to.equal('filter')
    expect(defaultReadAlong.enabled).to.be.false
    expect(defaultReadAlong.filter.hasEpub3).to.be.true

    // Scanning an invalid EPUB (no audio) must NOT auto-enable the row
    const invalidPath = Path.join(epub3Dir, 'Invalid.epub')
    await createSampleEpub3(invalidPath, { title: 'Dune', author: 'Frank Herbert', includeSmil: true, includeAudio: false })
    await Epub3Scanner.scanEpub3Folders(library)
    await library.reload()
    expect(library.settings?.homeShelves || null).to.be.null

    // Scanning a valid EPUB3 auto-enables "Read-along Books"
    const validPath = Path.join(epub3Dir, 'Dune-valid.epub')
    await createSampleEpub3(validPath, { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719' })
    await Epub3Scanner.scanEpub3Folders(library)
    await library.reload()

    const enabledRow = (library.settings?.homeShelves || []).find((s) => s.id === READ_ALONG_SHELF_ID)
    expect(enabledRow).to.not.be.undefined
    expect(enabledRow.label).to.equal('Read-along Books')
    expect(enabledRow.enabled).to.be.true
    expect(enabledRow.filter.hasEpub3).to.be.true

    // If an admin manually disables the row, subsequent EPUB3 additions must NOT force it back on
    library.settings = {
      ...library.settings,
      homeShelves: library.settings.homeShelves.map((s) => (s.id === READ_ALONG_SHELF_ID ? { ...s, enabled: false } : s))
    }
    library.changed('settings', true)
    await library.save()

    const secondValidPath = Path.join(epub3Dir, 'ProjectHailMary.epub')
    await createSampleEpub3(secondValidPath, { title: 'Project Hail Mary', author: 'Andy Weir' })
    await Epub3Scanner.scanEpub3Folders(library)
    await library.reload()

    const stillDisabledRow = (library.settings?.homeShelves || []).find((s) => s.id === READ_ALONG_SHELF_ID)
    expect(stillDisabledRow.enabled).to.be.false
  })

  it('auto-matches via EPUB3 audible: ASIN and improved core-title normalization without false-matching sequels', async () => {
    const addAudiobook = async ({ title, authorName, asin = null, folderName }) => {
      const book = await Database.bookModel.create({
        title,
        asin,
        duration: 50000,
        audioFiles: [{ index: 1, ino: `a-${folderName}`, duration: 50000, metadata: { filename: `${folderName}.m4b`, ext: '.m4b', path: Path.posix.join(stdFolder.path, `${folderName}/${folderName}.m4b`), relPath: `${folderName}.m4b`, size: 1000 } }],
        chapters: [],
        tags: [],
        genres: [],
        narrators: []
      })
      const existingAuthor = await Database.authorModel.findOne({ where: { name: authorName, libraryId: library.id } })
      const author = existingAuthor || (await Database.authorModel.create({ name: authorName, lastFirst: authorName, libraryId: library.id }))
      await Database.bookAuthorModel.create({ bookId: book.id, authorId: author.id })
      return Database.libraryItemModel.create({
        ino: `item-${folderName}`,
        path: Path.posix.join(stdFolder.path, folderName),
        relPath: folderName,
        isFile: false,
        mediaId: book.id,
        mediaType: 'book',
        libraryId: library.id,
        libraryFolderId: stdFolder.id,
        libraryFiles: [],
        extraData: {}
      })
    }

    const cookbook = await addAudiobook({ title: "The Dungeon Anarchist's Cookbook (Unabridged)", authorName: 'Matt Dinniman', asin: 'B094WYX4YZ', folderName: 'Cookbook' })
    const bystander = await addAudiobook({ title: 'The Bystander', authorName: 'Rob M. Lastrel', folderName: 'Bystander' })
    const empire = await addAudiobook({ title: 'Empire of the Vampire', authorName: 'Jay Kristoff', folderName: 'Empire' })
    const bedlam = await addAudiobook({ title: 'The Eye of the Bedlam Bride (Unabridged)', authorName: 'Matt Dinniman', folderName: 'Bedlam' })
    const hwfwm1 = await addAudiobook({ title: 'He Who Fights with Monsters 1 (Unabridged)', authorName: 'Travis Deverell Shirtaloon', folderName: 'HWFWM1' })
    const hwfwm10 = await addAudiobook({ title: 'He Who Fights with Monsters 10 (Unabridged)', authorName: 'Travis Deverell Shirtaloon', folderName: 'HWFWM10' })

    // 1. Audible ASIN match even with Kindle ASIN present + series suffix vs (Unabridged)
    await createSampleEpub3(Path.join(epub3Dir, 'Cookbook.epub'), {
      title: "The Dungeon Anarchist's Cookbook (Dungeon Crawler Carl)",
      author: 'Matt Dinniman',
      extraIdentifiers: ['asin:B08V4QSV6W', 'audible:B094WYX4YZ']
    })
    // 2. Subtitle + parenthetical series suffix with no ASIN match
    await createSampleEpub3(Path.join(epub3Dir, 'Bystander.epub'), {
      title: 'The Bystander: A Horror Movie LitRPG (The Game at Carousel Book 1)',
      author: 'Rob M. Lastrel'
    })
    // 3. "Series # - Title" pattern + "Last, First" author
    await createSampleEpub3(Path.join(epub3Dir, 'Empire.epub'), {
      title: 'Empire of the Vampire 1 - Empire of the Vampire',
      author: 'Kristoff, Jay'
    })
    // 4. Missing (Unabridged) suffix
    await createSampleEpub3(Path.join(epub3Dir, 'Bedlam.epub'), {
      title: 'The Eye of the Bedlam Bride',
      author: 'Matt Dinniman'
    })
    // 5. Subtitle vs (Unabridged) on numbered sequel (must match 10, never 1)
    await createSampleEpub3(Path.join(epub3Dir, 'HWFWM10.epub'), {
      title: 'He Who Fights with Monsters 10: A LitRPG Adventure',
      author: 'Shirtaloon'
    })
    // 6. Distinct sequel "Dune Messiah" must NOT match existing "Dune"
    await createSampleEpub3(Path.join(epub3Dir, 'DuneMessiah.epub'), {
      title: 'Dune Messiah',
      author: 'Frank Herbert'
    })

    library.settings = { ...library.settings, audiobooksOnly: true }
    library.changed('settings', true)
    await library.save()

    const stats = await Epub3Scanner.scanEpub3Folders(library)
    expect(stats.linked).to.equal(5)

    const reloadedCookbook = await Database.libraryItemModel.getExpandedById(cookbook.id)
    const reloadedBystander = await Database.libraryItemModel.getExpandedById(bystander.id)
    const reloadedEmpire = await Database.libraryItemModel.getExpandedById(empire.id)
    const reloadedBedlam = await Database.libraryItemModel.getExpandedById(bedlam.id)
    const reloadedHwfwm1 = await Database.libraryItemModel.getExpandedById(hwfwm1.id)
    const reloadedHwfwm10 = await Database.libraryItemModel.getExpandedById(hwfwm10.id)
    const reloadedDune = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)

    expect(reloadedCookbook.epub3File?.metadata?.filename).to.equal('Cookbook.epub')
    expect(reloadedBystander.epub3File?.metadata?.filename).to.equal('Bystander.epub')
    expect(reloadedEmpire.epub3File?.metadata?.filename).to.equal('Empire.epub')
    expect(reloadedBedlam.epub3File?.metadata?.filename).to.equal('Bedlam.epub')
    expect(reloadedHwfwm10.epub3File?.metadata?.filename).to.equal('HWFWM10.epub')
    expect(reloadedHwfwm1.epub3File).to.be.null
    expect(reloadedDune.epub3File).to.be.null
  })

  it('detects co-located readalong/ EPUB3 subfolder inside audiobook dir even when audiobooksOnly is true and epub3Folders is empty', async () => {
    const scanUtils = require('../../../server/utils/scandir')

    // Enable audiobooksOnly and clear separate epub3Folders
    library.settings = { ...library.settings, audiobooksOnly: true, epub3Folders: [] }
    library.changed('settings', true)
    await library.save()

    // Create audiobook dir with readalong/ subfolder containing a valid EPUB3
    const duneDir = Path.join(audiobookDir, 'Dune')
    const readalongDir = Path.join(duneDir, 'readalong')
    fs.mkdirSync(readalongDir, { recursive: true })
    const colocatedEpubPath = Path.join(readalongDir, 'Dune (Readalong).epub')
    await createSampleEpub3(colocatedEpubPath, { title: 'Dune', author: 'Frank Herbert' })

    // Verify Watcher grouping recognizes readalong/*.epub under parent book dir when audiobooksOnly is true
    const grouped = scanUtils.groupFileItemsIntoLibraryItemDirs(
      'book',
      [{ name: 'Dune (Readalong).epub', path: 'Dune/readalong/Dune (Readalong).epub', reldirpath: 'Dune/readalong', fullpath: colocatedEpubPath.replace(/\\/g, '/'), extension: '.epub', deep: 2 }],
      true,
      true
    )
    expect(grouped).to.deep.equal({ Dune: ['readalong/Dune (Readalong).epub'] })

    // Scan attaches co-located EPUB3 onto extraData.epub3File (not media.ebookFile)
    const stats = await Epub3Scanner.scanEpub3Folders(library)
    expect(stats.linked).to.equal(1)

    let reloaded = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    expect(reloaded.hasEpub3).to.be.true
    expect(reloaded.epub3File?.isColocated).to.be.true
    expect(reloaded.epub3File?.metadata?.relPath).to.equal('readalong/Dune (Readalong).epub')
    expect(reloaded.media.ebookFile).to.be.null

    // Subsequent scan with separate epub3Folders configured must preserve the co-located link
    library.settings = { ...library.settings, epub3Folders: [{ id: 'epub3-folder-1', fullPath: epub3Dir.replace(/\\/g, '/') }] }
    library.changed('settings', true)
    await library.save()

    const secondStats = await Epub3Scanner.scanEpub3Folders(library)
    expect(secondStats.unlinked).to.equal(0)
    reloaded = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    expect(reloaded.hasEpub3).to.be.true
    expect(reloaded.epub3File?.isColocated).to.be.true

    // Removing the file from readalong/ unlinks cleanly on next scan
    fs.unlinkSync(colocatedEpubPath)
    const removeStats = await Epub3Scanner.scanEpub3Folders(library)
    expect(removeStats.unlinked).to.equal(1)
    reloaded = await Database.libraryItemModel.getExpandedById(existingAudiobookItem.id)
    expect(reloaded.hasEpub3).to.be.false
    expect(reloaded.epub3File).to.be.null
  })
})
