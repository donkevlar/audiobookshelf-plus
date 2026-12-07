const fs = require('fs')
const os = require('os')
const Path = require('path')
const { expect } = require('chai')
const { Sequelize } = require('sequelize')
const ServerSettings = require('../../../server/objects/settings/ServerSettings')
const { normalizeAndValidateHomeShelves } = require('../../../server/utils/homeShelves')
const Database = require('../../../server/Database')
const SocketAuthority = require('../../../server/SocketAuthority')
const MiscController = require('../../../server/controllers/MiscController')
const libraryItemsBookFilters = require('../../../server/utils/queries/libraryItemsBookFilters')

// Minimal valid 1x1 transparent PNG bytes
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
)

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    sentFile: null,
    status(code) {
      this.statusCode = code
      return this
    },
    sendStatus(code) {
      this.statusCode = code
      return this
    },
    send(payload) {
      this.body = payload
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
    set(headersObj) {
      Object.assign(this.headers, headersObj)
      return this
    },
    sendFile(filePath, cb) {
      this.sentFile = filePath
      if (cb) cb()
    }
  }
  return res
}

describe('Branding & Home Shelves Validation', () => {
  describe('ServerSettings branding validation', () => {
    it('accepts valid branding title, subtitle, safe logo URLs, presets, and custom hex colors', () => {
      const payload = {
        brandingTitle: '  My Library  ',
        brandingSubtitle: 'Family Audiobooks',
        brandingLogoUrl: 'https://example.com/logo.png',
        brandingColorScheme: 'midnight-slate',
        brandingCustomColors: {
          bg: '#1E293B',
          primary: '#0f172a',
          secondary: '#172133',
          accent: '#38bdf8'
        }
      }
      const err = ServerSettings.validateBrandingUpdate(payload)
      expect(err).to.be.null
      expect(payload.brandingTitle).to.equal('My Library')
      expect(payload.brandingSubtitle).to.equal('Family Audiobooks')
      expect(payload.brandingLogoUrl).to.equal('https://example.com/logo.png')
      expect(payload.brandingCustomColors.bg).to.equal('#1e293b')

      // Relative single-slash logo URLs are valid
      const relPayload = { brandingLogoUrl: '/custom/logo.svg' }
      expect(ServerSettings.validateBrandingUpdate(relPayload)).to.be.null
      expect(relPayload.brandingLogoUrl).to.equal('/custom/logo.svg')
    })

    it('rejects unsafe logo URLs (javascript:, data:, protocol-relative //) and invalid schemes/colors', () => {
      expect(ServerSettings.validateBrandingUpdate({ brandingLogoUrl: 'javascript:alert(1)' })).to.be.a('string')
      expect(ServerSettings.validateBrandingUpdate({ brandingLogoUrl: 'data:image/svg+xml,<svg/>' })).to.be.a('string')
      expect(ServerSettings.validateBrandingUpdate({ brandingLogoUrl: '//evil.example/x.png' })).to.be.a('string')
      expect(ServerSettings.validateBrandingUpdate({ brandingColorScheme: 'neon-pink' })).to.be.a('string')
      expect(ServerSettings.validateBrandingUpdate({ brandingCustomColors: { bg: 'red' } })).to.be.a('string')
      expect(ServerSettings.validateBrandingUpdate({ brandingCustomColors: { accent: '#fff' } })).to.be.a('string')
    })

    it('updates branding fields on ServerSettings instance and exposes branding getter', () => {
      global.MetadataPath = global.MetadataPath || '/tmp'
      const settings = new ServerSettings()
      const changed = settings.update({
        brandingTitle: 'Shelf',
        brandingColorScheme: 'warm-espresso',
        brandingCustomColors: null
      })
      expect(changed).to.be.true
      expect(settings.branding).to.deep.equal({
        title: 'Shelf',
        subtitle: null,
        logoUrl: null,
        colorScheme: 'warm-espresso',
        customColors: null,
        allowUserColorOverride: true,
        allowUserHomeShelves: true
      })
      expect(settings.toJSONForBrowser().brandingTitle).to.equal('Shelf')
    })

    it('accepts all 12 color scheme presets and admin user-customization toggles', () => {
      const presets = [
        'default',
        'midnight-slate',
        'warm-espresso',
        'forest-sage',
        'nordic-graphite',
        'deep-indigo',
        'oled-obsidian',
        'crimson-velvet',
        'amber-library',
        'ocean-abyss',
        'royal-plum',
        'solarized-dark'
      ]
      for (const scheme of presets) {
        expect(ServerSettings.validateBrandingUpdate({ brandingColorScheme: scheme })).to.be.null
      }

      global.MetadataPath = global.MetadataPath || '/tmp'
      const settings = new ServerSettings()
      settings.update({
        brandingAllowUserColorOverride: false,
        allowUserHomeShelves: false
      })
      expect(settings.branding.allowUserColorOverride).to.be.false
      expect(settings.branding.allowUserHomeShelves).to.be.false
    })
  })

  describe('normalizeAndValidateHomeShelves', () => {
    it('accepts null (reset to default) and valid book shelves including disabled Discover, dynamic filters, and collections', () => {
      expect(normalizeAndValidateHomeShelves(null, 'book')).to.deep.equal({ homeShelves: null, error: null })

      const { homeShelves, error } = normalizeAndValidateHomeShelves(
        [
          { id: 'continue-listening', kind: 'builtin', enabled: true },
          { id: 'discover', kind: 'builtin', enabled: false },
          {
            id: 'filter-scifi',
            kind: 'filter',
            enabled: true,
            label: '  Sci-Fi Unread  ',
            limit: 15,
            sortBy: 'publishedYear',
            sortDesc: false,
            filter: {
              genres: ['Sci-Fi', 'Sci-Fi'],
              genresMatch: 'all',
              progress: 'not-started',
              hasEpub3: true
            }
          },
          { id: 'col-1', kind: 'collection', enabled: true, collectionId: 'abc-123', limit: 20 },
          { id: 'all-cols', kind: 'collections', enabled: true, label: 'Curated Sets', limit: 10 }
        ],
        'book'
      )

      expect(error).to.be.null
      expect(homeShelves).to.have.lengthOf(5)
      expect(homeShelves[1]).to.include({ id: 'discover', enabled: false })
      expect(homeShelves[2].label).to.equal('Sci-Fi Unread')
      expect(homeShelves[2].filter.genres).to.deep.equal(['Sci-Fi'])
      expect(homeShelves[2].filter.hasEpub3).to.be.true
      expect(homeShelves[3]).to.include({ kind: 'collection', collectionId: 'abc-123' })
      expect(homeShelves[4]).to.include({ kind: 'collections', label: 'Curated Sets' })
    })

    it('rejects invalid shelf configurations, duplicate IDs, podcast collections, and out-of-range limits', () => {
      expect(normalizeAndValidateHomeShelves('bad', 'book').error).to.be.a('string')
      expect(normalizeAndValidateHomeShelves([{ id: 'unknown', kind: 'builtin', enabled: true }], 'book').error).to.be.a('string')
      expect(normalizeAndValidateHomeShelves([{ id: 'col-1', kind: 'collection', collectionId: 'abc', enabled: true }], 'podcast').error).to.be.a('string')
      expect(normalizeAndValidateHomeShelves([{ id: 'all-cols', kind: 'collections', enabled: true }], 'podcast').error).to.be.a('string')
      expect(normalizeAndValidateHomeShelves([{ id: 'f1', kind: 'filter', label: '   ', enabled: true }], 'book').error).to.be.a('string')
      expect(
        normalizeAndValidateHomeShelves(
          [
            { id: 'discover', kind: 'builtin', enabled: true },
            { id: 'discover', kind: 'builtin', enabled: false }
          ],
          'book'
        ).error
      ).to.be.a('string')
      expect(normalizeAndValidateHomeShelves([{ id: 'discover', kind: 'builtin', enabled: true, limit: 99 }], 'book').error).to.be.a('string')
    })
  })

  describe('MiscController branding icon upload/delete/serve', () => {
    let tmpMetaDir
    let prevMetadataPath
    let prevServerSettings
    let prevUpdateServerSettings
    let prevEmitter

    beforeEach(() => {
      tmpMetaDir = fs.mkdtempSync(Path.join(os.tmpdir(), 'abs-branding-icon-test-'))
      prevMetadataPath = global.MetadataPath
      prevServerSettings = Database.serverSettings
      prevUpdateServerSettings = Database.updateServerSettings
      prevEmitter = SocketAuthority.emitter

      global.MetadataPath = tmpMetaDir
      Database.serverSettings = new ServerSettings()
      Database.updateServerSettings = async () => {}
      SocketAuthority.emitter = () => {}
    })

    afterEach(() => {
      global.MetadataPath = prevMetadataPath
      Database.serverSettings = prevServerSettings
      Database.updateServerSettings = prevUpdateServerSettings
      SocketAuthority.emitter = prevEmitter
      fs.rmSync(tmpMetaDir, { recursive: true, force: true })
    })

    it('uploads a valid PNG icon to MetadataPath/branding, updates brandingLogoUrl, and cleans up temp file', async () => {
      const tmpUpload = Path.join(tmpMetaDir, 'tmp-valid.png')
      fs.writeFileSync(tmpUpload, PNG_1X1)

      const req = {
        user: { username: 'admin', isAdminOrUp: true },
        files: {
          icon: {
            size: PNG_1X1.length,
            tempFilePath: tmpUpload
          }
        }
      }
      const res = createMockRes()

      await MiscController.uploadBrandingIcon(req, res)
      expect(res.statusCode).to.equal(200)
      expect(res.body.logoUrl).to.match(/^\/public\/branding\/icon\?v=\d+$/)
      expect(Database.serverSettings.brandingLogoUrl).to.equal(res.body.logoUrl)
      expect(fs.existsSync(Path.join(tmpMetaDir, 'branding', 'icon.png'))).to.be.true
      expect(fs.existsSync(tmpUpload)).to.be.false
    })

    it('rejects spoofed SVG bytes disguised as .png and cleans up temp file', async () => {
      const tmpUpload = Path.join(tmpMetaDir, 'tmp-spoof.png')
      const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')
      fs.writeFileSync(tmpUpload, svgPayload)

      const req = {
        user: { username: 'admin', isAdminOrUp: true },
        files: {
          icon: {
            size: svgPayload.length,
            tempFilePath: tmpUpload
          }
        }
      }
      const res = createMockRes()

      await MiscController.uploadBrandingIcon(req, res)
      expect(res.statusCode).to.equal(400)
      expect(fs.existsSync(tmpUpload)).to.be.false
      expect(fs.existsSync(Path.join(tmpMetaDir, 'branding', 'icon.png'))).to.be.false
    })

    it('rejects oversized icon files (> 2 MB) and cleans up temp file', async () => {
      const tmpUpload = Path.join(tmpMetaDir, 'tmp-large.png')
      fs.writeFileSync(tmpUpload, PNG_1X1)

      const req = {
        user: { username: 'admin', isAdminOrUp: true },
        files: {
          icon: {
            size: 2 * 1024 * 1024 + 1,
            tempFilePath: tmpUpload
          }
        }
      }
      const res = createMockRes()

      await MiscController.uploadBrandingIcon(req, res)
      expect(res.statusCode).to.equal(400)
      expect(fs.existsSync(tmpUpload)).to.be.false
    })

    it('rejects non-admin icon uploads with 403', async () => {
      const req = {
        user: { username: 'listener', isAdminOrUp: false },
        files: {}
      }
      const res = createMockRes()

      await MiscController.uploadBrandingIcon(req, res)
      expect(res.statusCode).to.equal(403)
    })

    it('serves uploaded icon with nosniff and sandbox CSP headers, returns 404 when missing, and deletes cleanly', async () => {
      const missRes = createMockRes()
      await MiscController.getBrandingIcon({ query: {} }, missRes)
      expect(missRes.statusCode).to.equal(404)

      const brandingDir = Path.join(tmpMetaDir, 'branding')
      fs.mkdirSync(brandingDir, { recursive: true })
      const iconPath = Path.join(brandingDir, 'icon.png')
      fs.writeFileSync(iconPath, PNG_1X1)
      Database.serverSettings.update({ brandingLogoUrl: '/public/branding/icon?v=123' })

      const hitRes = createMockRes()
      await MiscController.getBrandingIcon({ query: { v: '123' } }, hitRes)
      expect(hitRes.sentFile).to.equal(iconPath)
      expect(hitRes.headers['Content-Type']).to.equal('image/png')
      expect(hitRes.headers['X-Content-Type-Options']).to.equal('nosniff')
      expect(hitRes.headers['Content-Security-Policy']).to.equal("default-src 'none'; sandbox")

      const delReq = { user: { username: 'admin', isAdminOrUp: true } }
      const delRes = createMockRes()
      await MiscController.deleteBrandingIcon(delReq, delRes)
      expect(delRes.statusCode).to.equal(200)
      expect(fs.existsSync(iconPath)).to.be.false
      expect(Database.serverSettings.brandingLogoUrl).to.be.null
    })
  })

  describe('libraryItemsBookFilters.getBooksForCustomShelf (SQLite NULL-safe JSON predicates)', () => {
    let libraryId
    let mockUser

    beforeEach(async () => {
      global.ServerSettings = {}
      Database.sequelize = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
      Database.sequelize.uppercaseFirst = (str) => (str ? `${str[0].toUpperCase()}${str.substr(1)}` : '')
      await Database.buildModels()

      const library = await Database.libraryModel.create({ name: 'Books', mediaType: 'book' })
      const folder = await Database.libraryFolderModel.create({ path: '/books', libraryId: library.id })
      libraryId = library.id

      // Book 1: Adventure audio-only book with NULL ebookFile & NULL extraData (most common audiobook)
      const b1 = await Database.bookModel.create({ title: 'Audio Adventure', genres: ['Adventure'], audioFiles: [{}], tags: [], narrators: [], chapters: [], ebookFile: null })
      await Database.libraryItemModel.create({ libraryId, libraryFolderId: folder.id, mediaId: b1.id, mediaType: 'book', title: 'Audio Adventure', libraryFiles: [], extraData: null })

      // Book 2: Adventure with plain EPUB ebook (not EPUB3) and NULL extraData
      const b2 = await Database.bookModel.create({ title: 'Plain Ebook Adventure', genres: ['Adventure'], audioFiles: [], tags: [], narrators: [], chapters: [], ebookFile: { ebookFormat: 'epub', hasMediaOverlays: false } })
      await Database.libraryItemModel.create({ libraryId, libraryFolderId: folder.id, mediaId: b2.id, mediaType: 'book', title: 'Plain Ebook Adventure', libraryFiles: [], extraData: null })

      // Book 3: Adventure with linked EPUB3 in extraData
      const b3 = await Database.bookModel.create({ title: 'Linked EPUB3 Adventure', genres: ['Adventure'], audioFiles: [{}], tags: [], narrators: [], chapters: [], ebookFile: null })
      await Database.libraryItemModel.create({ libraryId, libraryFolderId: folder.id, mediaId: b3.id, mediaType: 'book', title: 'Linked EPUB3 Adventure', libraryFiles: [], extraData: { epub3File: { isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: true, metadata: { path: '/readalong/book3.epub' } } } })

      // Book 4: Adventure with embedded EPUB3 media overlays
      const b4 = await Database.bookModel.create({ title: 'Embedded EPUB3 Adventure', genres: ['Adventure'], audioFiles: [], tags: [], narrators: [], chapters: [], ebookFile: { ebookFormat: 'epub', isEpub3: true, hasMediaOverlays: true, hasEmbeddedAudio: true } })
      await Database.libraryItemModel.create({ libraryId, libraryFolderId: folder.id, mediaId: b4.id, mediaType: 'book', title: 'Embedded EPUB3 Adventure', libraryFiles: [], extraData: null })

      mockUser = {
        id: 'user-1',
        canAccessExplicitContent: true,
        permissions: { accessAllTags: true, itemTagsSelected: [] }
      }
    })

    afterEach(async () => {
      await Database.sequelize.close()
    })

    it('correctly evaluates hasEpub3 false/true and hasEbook false/true with NULL ebookFile and extraData', async () => {
      const noEpub3 = await libraryItemsBookFilters.getBooksForCustomShelf(libraryId, mockUser, {
        limit: 12,
        filter: { genres: ['Adventure'], genresMatch: 'any', hasEpub3: false }
      })
      expect(noEpub3.libraryItems.map((li) => li.media.title)).to.have.members(['Audio Adventure', 'Plain Ebook Adventure'])
      expect(noEpub3.count).to.equal(2)

      const onlyEpub3 = await libraryItemsBookFilters.getBooksForCustomShelf(libraryId, mockUser, {
        limit: 12,
        filter: { genres: ['Adventure'], genresMatch: 'any', hasEpub3: true }
      })
      expect(onlyEpub3.libraryItems.map((li) => li.media.title)).to.have.members(['Linked EPUB3 Adventure', 'Embedded EPUB3 Adventure'])
      expect(onlyEpub3.count).to.equal(2)

      const hasEbook = await libraryItemsBookFilters.getBooksForCustomShelf(libraryId, mockUser, {
        limit: 12,
        filter: { genres: ['Adventure'], hasEbook: true }
      })
      expect(hasEbook.libraryItems.map((li) => li.media.title)).to.have.members(['Plain Ebook Adventure', 'Linked EPUB3 Adventure', 'Embedded EPUB3 Adventure'])

      const noEbook = await libraryItemsBookFilters.getBooksForCustomShelf(libraryId, mockUser, {
        limit: 12,
        filter: { genres: ['Adventure'], hasEbook: false }
      })
      expect(noEbook.libraryItems.map((li) => li.media.title)).to.deep.equal(['Audio Adventure'])
    })

    it('evaluates operator-based filter rules (contains, not_contains, equals, not_equals) with AND and OR', async () => {
      const folder = await Database.libraryFolderModel.findOne({ where: { libraryId } })
      const b5 = await Database.bookModel.create({
        title: 'Dragon Quest',
        genres: ['Action & Adventure, Epic Fantasy'],
        audioFiles: [{}],
        tags: ['Favorite'],
        narrators: [],
        chapters: [],
        ebookFile: null
      })
      await Database.libraryItemModel.create({ libraryId, libraryFolderId: folder.id, mediaId: b5.id, mediaType: 'book', title: 'Dragon Quest', libraryFiles: [], extraData: null })

      const b6 = await Database.bookModel.create({
        title: 'Dark Adventure',
        genres: ['Adventure, Horror, Fantasy'],
        audioFiles: [{}],
        tags: [],
        narrators: [],
        chapters: [],
        ebookFile: null
      })
      await Database.libraryItemModel.create({ libraryId, libraryFolderId: folder.id, mediaId: b6.id, mediaType: 'book', title: 'Dark Adventure', libraryFiles: [], extraData: null })

      // Genre contains "adventure" AND Genre contains "fantasy" AND Genre does not contain "horror"
      const andResult = await libraryItemsBookFilters.getBooksForCustomShelf(libraryId, mockUser, {
        limit: 12,
        filter: {
          rulesMatch: 'all',
          rules: [
            { field: 'genre', operator: 'contains', value: 'adventure' },
            { field: 'genre', operator: 'contains', value: 'fantasy' },
            { field: 'genre', operator: 'not_contains', value: 'horror' }
          ]
        }
      })
      expect(andResult.libraryItems.map((li) => li.media.title)).to.deep.equal(['Dragon Quest'])

      // Title contains "dark" OR Tag equals "favorite"
      const orResult = await libraryItemsBookFilters.getBooksForCustomShelf(libraryId, mockUser, {
        limit: 12,
        filter: {
          rulesMatch: 'any',
          rules: [
            { field: 'title', operator: 'contains', value: 'dark' },
            { field: 'tag', operator: 'equals', value: 'favorite' }
          ]
        }
      })
      expect(orResult.libraryItems.map((li) => li.media.title)).to.have.members(['Dragon Quest', 'Dark Adventure'])
    })
  })
})
