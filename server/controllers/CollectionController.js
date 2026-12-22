const { Request, Response, NextFunction } = require('express')
const Sequelize = require('sequelize')
const Logger = require('../Logger')
const SocketAuthority = require('../SocketAuthority')
const Database = require('../Database')
const htmlSanitizer = require('../utils/htmlSanitizer')

const RssFeedManager = require('../managers/RssFeedManager')
const { normalizeSmartCollectionConfig, evaluateSmartCollection, syncCollectionBooks } = require('../utils/smartCollections')
const { refreshCollectionBookCache } = require('../utils/parentalControls')

/**
 * @typedef RequestUserObject
 * @property {import('../models/User')} user
 *
 * @typedef {Request & RequestUserObject} RequestWithUser
 *
 * @typedef RequestEntityObject
 * @property {import('../models/Collection')} collection
 *
 * @typedef {RequestWithUser & RequestEntityObject} CollectionControllerRequest
 */

class CollectionController {
  constructor() {}

  /**
   * POST: /api/collections
   * Create new collection
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async create(req, res) {
    const reqBody = req.body || {}

    const nameCleaned = htmlSanitizer.stripAllTags(reqBody.name)

    // Validation
    if (!nameCleaned || !reqBody.libraryId) {
      return res.status(400).send('Invalid collection data')
    }
    if (reqBody.description && typeof reqBody.description !== 'string') {
      return res.status(400).send('Invalid collection description')
    }
    if (!req.user.checkCanAccessLibrary(reqBody.libraryId)) {
      Logger.warn(`[CollectionController] User "${req.user.username}" attempted to create collection in inaccessible library ${reqBody.libraryId}`)
      return res.sendStatus(403)
    }
    const libraryItemIds = (reqBody.books || []).filter((b) => !!b && typeof b == 'string')
    if (!libraryItemIds.length) {
      return res.status(400).send('Invalid collection data. No books')
    }

    // Load library items
    const libraryItems = await Database.libraryItemModel.findAll({
      attributes: ['id', 'mediaId', 'mediaType', 'libraryId'],
      where: {
        id: libraryItemIds,
        libraryId: reqBody.libraryId,
        mediaType: 'book'
      }
    })
    if (libraryItems.length !== libraryItemIds.length) {
      return res.status(400).send('Invalid collection data. Invalid books')
    }

    /** @type {import('../models/Collection')} */
    let newCollection = null

    const transaction = await Database.sequelize.transaction()
    try {
      // Create collection
      newCollection = await Database.collectionModel.create(
        {
          libraryId: reqBody.libraryId,
          name: nameCleaned,
          description: reqBody.description || null
        },
        { transaction }
      )

      // Create collectionBooks
      const collectionBookPayloads = libraryItemIds.map((llid, index) => {
        const libraryItem = libraryItems.find((li) => li.id === llid)
        return {
          collectionId: newCollection.id,
          bookId: libraryItem.mediaId,
          order: index + 1
        }
      })
      await Database.collectionBookModel.bulkCreate(collectionBookPayloads, { transaction })

      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      Logger.error('[CollectionController] create:', error)
      return res.status(500).send('Failed to create collection')
    }

    await refreshCollectionBookCache(Database.sequelize)

    const jsonExpanded = await newCollection.getOldJsonExpanded(req.user)
    if (jsonExpanded) SocketAuthority.clientEmitter(req.user.id, 'collection_added', jsonExpanded)
    res.json(jsonExpanded)
  }

  /**
   * GET: /api/collections
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async findAll(req, res) {
    const collectionsExpanded = await Database.collectionModel.getOldCollectionsJsonExpanded(req.user)
    const accessibleCollections = collectionsExpanded.filter((c) => req.user.checkCanAccessLibrary(c.libraryId))
    const libraries = await Database.libraryModel.findAll({ attributes: ['id', 'settings'] })
    const smartByLibrary = new Map(libraries.map((l) => [l.id, l.settings?.smartCollections || {}]))
    for (const c of accessibleCollections) {
      c.smartConfig = smartByLibrary.get(c.libraryId)?.[c.id] || null
    }
    res.json({
      collections: accessibleCollections
    })
  }

  /**
   * GET: /api/collections/:id
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async findOne(req, res) {
    const includeEntities = (req.query.include || '').split(',')

    const collectionExpanded = await req.collection.getOldJsonExpanded(req.user, includeEntities)
    if (!collectionExpanded) {
      // This may happen if the user is restricted from all books
      return res.sendStatus(404)
    }

    const library = await Database.libraryModel.findByPk(req.collection.libraryId, { attributes: ['id', 'settings'] })
    collectionExpanded.smartConfig = library?.settings?.smartCollections?.[req.collection.id] || null

    res.json(collectionExpanded)
  }

  /**
   * PATCH: /api/collections/:id
   * Update collection
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async update(req, res) {
    let wasUpdated = false

    // Update description and name if defined
    const collectionUpdatePayload = {}
    if (req.body.description !== undefined && req.body.description !== req.collection.description) {
      collectionUpdatePayload.description = req.body.description
      wasUpdated = true
    }
    if (req.body.name !== undefined && typeof req.body.name === 'string') {
      const nameCleaned = htmlSanitizer.stripAllTags(req.body.name)
      if (nameCleaned !== req.collection.name) {
        collectionUpdatePayload.name = nameCleaned
        wasUpdated = true
      }
    }

    if (wasUpdated) {
      await req.collection.update(collectionUpdatePayload)
    }

    // If books array is passed in then update order in collection
    let collectionBooksUpdated = false
    if (req.body.books?.length) {
      const collectionBooks = await req.collection.getCollectionBooks({
        include: {
          model: Database.bookModel,
          include: Database.libraryItemModel
        },
        order: [['order', 'ASC']]
      })
      collectionBooks.sort((a, b) => {
        const aIndex = req.body.books.findIndex((lid) => lid === a.book.libraryItem.id)
        const bIndex = req.body.books.findIndex((lid) => lid === b.book.libraryItem.id)
        return aIndex - bIndex
      })
      for (let i = 0; i < collectionBooks.length; i++) {
        if (collectionBooks[i].order !== i + 1) {
          await collectionBooks[i].update({
            order: i + 1
          })
          collectionBooksUpdated = true
        }
      }

      if (collectionBooksUpdated) {
        req.collection.changed('updatedAt', true)
        await req.collection.save()
        wasUpdated = true
      }
    }

    const jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    if (wasUpdated && jsonExpanded) {
      SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    }
    res.json(jsonExpanded)
  }

  /**
   * DELETE: /api/collections/:id
   *
   * @this {import('../routers/ApiRouter')}
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async delete(req, res) {
    const jsonExpanded = await req.collection.getOldJsonExpanded(req.user)

    // Close rss feed - remove from db and emit socket event
    await RssFeedManager.closeFeedForEntityId(req.collection.id)

    if (jsonExpanded) {
      SocketAuthority.clientEmitter(req.user.id, 'collection_removed', jsonExpanded)
    }

    await req.collection.destroy()

    // Clean up any smart collection config stored on library.settings
    const library = await Database.libraryModel.findByPk(req.collection.libraryId)
    if (library?.settings?.smartCollections?.[req.collection.id]) {
      const nextSmart = { ...library.settings.smartCollections }
      delete nextSmart[req.collection.id]
      library.settings = { ...library.settings, smartCollections: nextSmart }
      library.changed('settings', true)
      await library.save()
    }

    res.sendStatus(200)
  }

  /**
   * POST: /api/collections/:id/book
   * Add a single book to a collection
   * Req.body { id: <library item id> }
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async addBook(req, res) {
    const libraryItem = await Database.libraryItemModel.findByPk(req.body.id, {
      attributes: ['libraryId', 'mediaId']
    })
    if (!libraryItem) {
      return res.status(404).send('Book not found')
    }
    if (libraryItem.libraryId !== req.collection.libraryId) {
      return res.status(400).send('Book in different library')
    }

    // Check if book is already in collection
    const collectionBooks = await req.collection.getCollectionBooks()
    if (collectionBooks.some((cb) => cb.bookId === libraryItem.mediaId)) {
      return res.status(400).send('Book already in collection')
    }

    // Create collectionBook record. A second add can pass the check above and hit the unique pair.
    try {
      await Database.collectionBookModel.create({
        collectionId: req.collection.id,
        bookId: libraryItem.mediaId,
        order: collectionBooks.length + 1
      })
    } catch (error) {
      if (error.name !== 'SequelizeUniqueConstraintError') throw error
      return res.status(400).send('Book already in collection')
    }
    const jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    if (jsonExpanded) SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    res.json(jsonExpanded)
  }

  /**
   * DELETE: /api/collections/:id/book/:bookId
   * Remove a single book from a collection. Re-order books
   * Users with update permission can remove books from collections
   * TODO: bookId is actually libraryItemId. Clients need updating to use bookId
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async removeBook(req, res) {
    const libraryItem = await Database.libraryItemModel.findByPk(req.params.bookId, {
      attributes: ['mediaId']
    })
    if (!libraryItem) {
      return res.sendStatus(404)
    }

    // Get books in collection ordered
    const collectionBooks = await req.collection.getCollectionBooks({
      order: [['order', 'ASC']]
    })

    let jsonExpanded = null
    const collectionBookToRemove = collectionBooks.find((cb) => cb.bookId === libraryItem.mediaId)
    if (collectionBookToRemove) {
      // Remove collection book record
      await collectionBookToRemove.destroy()

      // Update order on collection books
      let order = 1
      for (const collectionBook of collectionBooks) {
        if (collectionBook.bookId === libraryItem.mediaId) continue
        if (collectionBook.order !== order) {
          await collectionBook.update({
            order
          })
        }
        order++
      }

      jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
      if (jsonExpanded) SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    } else {
      jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    }
    res.json(jsonExpanded)
  }

  /**
   * POST: /api/collections/:id/batch/add
   * Add multiple books to collection
   * Req.body { books: <Array of library item ids> }
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async addBatch(req, res) {
    // filter out invalid libraryItemIds
    const bookIdsToAdd = (req.body.books || []).filter((b) => !!b && typeof b == 'string')
    if (!bookIdsToAdd.length) {
      return res.status(400).send('Invalid request body')
    }

    // Get library items associated with ids
    const libraryItems = await Database.libraryItemModel.findAll({
      attributes: ['id', 'mediaId', 'mediaType', 'libraryId'],
      where: {
        id: bookIdsToAdd,
        libraryId: req.collection.libraryId,
        mediaType: 'book'
      }
    })
    if (!libraryItems.length) {
      return res.status(400).send('Invalid request body. No valid books')
    }

    // Get collection books already in collection
    /** @type {import('../models/CollectionBook')[]} */
    const collectionBooks = await req.collection.getCollectionBooks()

    let order = collectionBooks.length + 1
    const collectionBooksToAdd = []
    let hasUpdated = false

    // Check and set new collection books to add
    for (const libraryItem of libraryItems) {
      if (!collectionBooks.some((cb) => cb.bookId === libraryItem.mediaId)) {
        collectionBooksToAdd.push({
          collectionId: req.collection.id,
          bookId: libraryItem.mediaId,
          order: order++
        })
        hasUpdated = true
      } else {
        Logger.warn(`[CollectionController] addBatch: Library item ${libraryItem.id} already in collection`)
      }
    }

    let jsonExpanded = null
    if (hasUpdated) {
      await Database.collectionBookModel.bulkCreate(collectionBooksToAdd, { ignoreDuplicates: true })

      jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
      if (jsonExpanded) SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    } else {
      jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    }
    res.json(jsonExpanded)
  }

  /**
   * POST: /api/collections/:id/batch/remove
   * Remove multiple books from collection
   * Req.body { books: <Array of library item ids> }
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async removeBatch(req, res) {
    // filter out invalid libraryItemIds
    const bookIdsToRemove = (req.body.books || []).filter((b) => !!b && typeof b == 'string')
    if (!bookIdsToRemove.length) {
      return res.status(500).send('Invalid request body')
    }

    // Get library items associated with ids
    const libraryItems = await Database.libraryItemModel.findAll({
      where: {
        id: bookIdsToRemove
      },
      include: {
        model: Database.bookModel
      }
    })

    // Get collection books already in collection
    /** @type {import('../models/CollectionBook')[]} */
    const collectionBooks = await req.collection.getCollectionBooks({
      order: [['order', 'ASC']]
    })

    // Remove collection books and update order
    let order = 1
    let hasUpdated = false
    for (const collectionBook of collectionBooks) {
      if (libraryItems.some((li) => li.media.id === collectionBook.bookId)) {
        await collectionBook.destroy()
        hasUpdated = true
        continue
      } else if (collectionBook.order !== order) {
        await collectionBook.update({
          order
        })
        hasUpdated = true
      }
      order++
    }

    let jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    if (hasUpdated && jsonExpanded) {
      SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    }
    res.json(jsonExpanded)
  }

  /**
   * POST: /api/libraries/:id/smart-collections/preview
   * Preview matching books for a Smart Collection rule set without modifying any collection.
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async previewSmartCollection(req, res) {
    if (!req.user.canUpdate) return res.sendStatus(403)
    const library = await Database.libraryModel.findByPk(req.params.id)
    if (!library || !req.user.checkCanAccessLibrary(library.id)) {
      return res.status(404).send('Library not found')
    }
    if (library.mediaType !== 'book') {
      return res.status(400).send('Smart collections are only supported for book libraries')
    }

    const smartConfig = normalizeSmartCollectionConfig(req.body?.smartConfig || req.body)
    if (!smartConfig) {
      return res.status(400).send('Invalid smart collection config')
    }

    const result = await evaluateSmartCollection(Database, library.id, smartConfig, {
      maxExternalLookups: req.body?.maxExternalLookups ?? 40
    })
    res.json({
      smartConfig,
      ...result
    })
  }

  /**
   * POST: /api/libraries/:id/smart-collections
   * Create a new Smart Collection (or update an existing one when collectionId is provided) and sync its books.
   * Body: { collectionId?, name, description?, smartConfig, selectedLibraryItemIds? }
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async createOrUpdateSmartCollection(req, res) {
    if (!req.user.canUpdate) return res.sendStatus(403)
    const library = await Database.libraryModel.findByPk(req.params.id)
    if (!library || !req.user.checkCanAccessLibrary(library.id)) {
      return res.status(404).send('Library not found')
    }
    if (library.mediaType !== 'book') {
      return res.status(400).send('Smart collections are only supported for book libraries')
    }

    const nameCleaned = htmlSanitizer.stripAllTags(req.body?.name || '').trim()
    const description = typeof req.body?.description === 'string' ? req.body.description : null
    const smartConfig = normalizeSmartCollectionConfig(req.body?.smartConfig)
    if (!nameCleaned || !smartConfig) {
      return res.status(400).send('Collection name and valid smartConfig are required')
    }

    // Determine target bookIds (either parent-approved selectedLibraryItemIds or auto-evaluated matches)
    let targetBookIds = []
    let externalLookupsUsed = 0
    if (Array.isArray(req.body?.selectedLibraryItemIds)) {
      const selectedIds = req.body.selectedLibraryItemIds.filter((id) => typeof id === 'string' && id.trim())
      if (selectedIds.length) {
        const items = await Database.libraryItemModel.findAll({
          attributes: ['id', 'mediaId'],
          where: {
            id: selectedIds,
            libraryId: library.id,
            mediaType: 'book'
          }
        })
        const mediaIdByItemId = new Map(items.map((i) => [i.id, i.mediaId]))
        targetBookIds = selectedIds.map((id) => mediaIdByItemId.get(id)).filter(Boolean)
      }
    } else {
      const evalRes = await evaluateSmartCollection(Database, library.id, smartConfig, { maxExternalLookups: 40 })
      targetBookIds = evalRes.matches.map((m) => m.bookId)
      externalLookupsUsed = evalRes.externalLookupsUsed
    }

    let collection = null
    let isNew = false
    if (req.body?.collectionId) {
      collection = await Database.collectionModel.findByPk(req.body.collectionId)
      if (!collection || collection.libraryId !== library.id) {
        return res.status(404).send('Collection not found')
      }
      await collection.update({
        name: nameCleaned,
        description: description !== null ? description : collection.description
      })
    } else {
      collection = await Database.collectionModel.create({
        libraryId: library.id,
        name: nameCleaned,
        description
      })
      isNew = true
    }

    const syncResult = await syncCollectionBooks(Database, collection, targetBookIds, smartConfig.syncMode)

    const savedConfig = {
      ...smartConfig,
      lastSyncedAt: Date.now()
    }
    const nextSmartMap = { ...(library.settings?.smartCollections || {}), [collection.id]: savedConfig }
    library.settings = { ...(library.settings || {}), smartCollections: nextSmartMap }
    library.changed('settings', true)
    await library.save()

    const jsonExpanded = await collection.getOldJsonExpanded(req.user)
    if (jsonExpanded) {
      jsonExpanded.smartConfig = savedConfig
      SocketAuthority.clientEmitter(req.user.id, isNew ? 'collection_added' : 'collection_updated', jsonExpanded)
    }

    res.json({
      collection: jsonExpanded,
      smartConfig: savedConfig,
      syncResult,
      externalLookupsUsed
    })
  }

  /**
   * POST: /api/collections/:id/smart-sync
   * Re-evaluate and sync an existing Smart Collection.
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async syncSmartCollection(req, res) {
    const library = await Database.libraryModel.findByPk(req.collection.libraryId)
    const rawConfig = library?.settings?.smartCollections?.[req.collection.id]
    const smartConfig = normalizeSmartCollectionConfig(rawConfig)
    if (!smartConfig) {
      return res.status(400).send('This collection is not configured as a Smart Collection')
    }

    const { matches, externalLookupsUsed } = await evaluateSmartCollection(Database, library.id, smartConfig, { maxExternalLookups: 40 })
    const syncResult = await syncCollectionBooks(
      Database,
      req.collection,
      matches.map((m) => m.bookId),
      smartConfig.syncMode
    )

    const updatedConfig = { ...smartConfig, lastSyncedAt: Date.now() }
    const nextSmartMap = { ...(library.settings?.smartCollections || {}), [req.collection.id]: updatedConfig }
    library.settings = { ...(library.settings || {}), smartCollections: nextSmartMap }
    library.changed('settings', true)
    await library.save()

    const jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    if (jsonExpanded) {
      jsonExpanded.smartConfig = updatedConfig
      SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    }

    res.json({
      collection: jsonExpanded,
      smartConfig: updatedConfig,
      syncResult,
      externalLookupsUsed
    })
  }

  /**
   * DELETE: /api/collections/:id/smart-config
   * Detach smart rules from a collection without deleting the collection or its books.
   *
   * @param {CollectionControllerRequest} req
   * @param {Response} res
   */
  async removeSmartCollectionConfig(req, res) {
    const library = await Database.libraryModel.findByPk(req.collection.libraryId)
    if (library?.settings?.smartCollections?.[req.collection.id]) {
      const nextSmartMap = { ...library.settings.smartCollections }
      delete nextSmartMap[req.collection.id]
      library.settings = { ...library.settings, smartCollections: nextSmartMap }
      library.changed('settings', true)
      await library.save()
    }

    const jsonExpanded = await req.collection.getOldJsonExpanded(req.user)
    if (jsonExpanded) {
      jsonExpanded.smartConfig = null
      SocketAuthority.clientEmitter(req.user.id, 'collection_updated', jsonExpanded)
    }
    res.json({ collection: jsonExpanded })
  }

  /**
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   * @param {NextFunction} next
   */
  async middleware(req, res, next) {
    if (req.params.id) {
      const collection = await Database.collectionModel.findByPk(req.params.id)
      if (!collection) {
        return res.status(404).send('Collection not found')
      }
      if (!req.user.checkCanAccessLibrary(collection.libraryId)) {
        Logger.warn(`[CollectionController] User "${req.user.username}" attempted to access collection ${collection.id} in inaccessible library ${collection.libraryId}`)
        return res.status(404).send('Collection not found')
      }
      req.collection = collection
    }

    // Users with update permission can remove books from collections or detach smart-config
    const isDetachSmartConfig = req.method === 'DELETE' && req.path.endsWith('/smart-config')
    if (req.method == 'DELETE' && !req.params.bookId && !isDetachSmartConfig && !req.user.canDelete) {
      Logger.warn(`[CollectionController] User "${req.user.username}" attempted to delete without permission`)
      return res.sendStatus(403)
    } else if ((req.method == 'PATCH' || req.method == 'POST' || (req.method == 'DELETE' && (req.params.bookId || isDetachSmartConfig))) && !req.user.canUpdate) {
      Logger.warn(`[CollectionController] User "${req.user.username}" attempted to update without permission`)
      return res.sendStatus(403)
    }

    next()
  }
}
module.exports = new CollectionController()
