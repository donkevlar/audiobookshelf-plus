const { DataTypes, Model, Sequelize } = require('sequelize')
const { refreshCollectionBookCache } = require('../utils/parentalControls')

class Collection extends Model {
  constructor(values, options) {
    super(values, options)

    /** @type {UUIDV4} */
    this.id
    /** @type {string} */
    this.name
    /** @type {string} */
    this.description
    /** @type {UUIDV4} */
    this.libraryId
    /** @type {Date} */
    this.updatedAt
    /** @type {Date} */
    this.createdAt

    // Expanded properties

    /** @type {import('./Book').BookExpandedWithLibraryItem[]} - only set when expanded */
    this.books
  }

  /**
   * Get all toOldJSONExpanded, items filtered for user permissions
   *
   * @param {import('./User')} user
   * @param {string} [libraryId]
   * @param {string[]} [include]
   * @async
   */
  static async getOldCollectionsJsonExpanded(user, libraryId, include) {
    let collectionWhere = null
    if (libraryId) {
      collectionWhere = {
        libraryId
      }
    }

    // Optionally include rssfeed for collection
    const collectionIncludes = []
    if (include?.includes('rssfeed')) {
      collectionIncludes.push({
        model: this.sequelize.models.feed
      })
    }

    const collections = await this.findAll({
      where: collectionWhere,
      include: [
        {
          model: this.sequelize.models.book,
          include: [
            {
              model: this.sequelize.models.libraryItem
            },
            {
              model: this.sequelize.models.author,
              through: {
                attributes: []
              }
            },
            {
              model: this.sequelize.models.series,
              through: {
                attributes: ['sequence']
              }
            }
          ]
        },
        ...collectionIncludes
      ],
      order: [[this.sequelize.models.book, this.sequelize.models.collectionBook, 'order', 'ASC']]
    })
    const allowedColIds = user?.parentalControls?.enabled && user.parentalControls.allowedCollectionIds?.length ? user.parentalControls.allowedCollectionIds : null

    // TODO: Handle user permission restrictions on initial query
    return collections
      .map((c) => {
        if (allowedColIds && !allowedColIds.includes(c.id)) {
          return null
        }

        // Filter books using user permissions
        const books =
          c.books?.filter((b) => {
            if (user && !user.checkCanAccessMedia(b, b.libraryItem?.id, { collectionId: c.id, mediaType: 'book' })) {
              return false
            }
            return true
          }) || []

        // Users with restricted permissions will not see this collection
        if (!books.length && c.books.length) {
          return null
        }

        c.books = books

        const collectionExpanded = c.toOldJSONExpanded()

        // Map feed if found
        if (c.feeds?.length) {
          collectionExpanded.rssFeed = c.feeds[0].toOldJSON()
        }

        return collectionExpanded
      })
      .filter((c) => c)
  }

  /**
   * Fetch a single Collection's books formatted as minified LibraryItems for a Home shelf.
   * Respects per-user explicit content and tag permissions.
   *
   * @param {string} collectionId
   * @param {string} libraryId
   * @param {import('./User')|null} user
   * @param {string[]} [include]
   * @param {number} [limit=20]
   * @returns {Promise<{ collectionName: string|null, libraryItems: object[], count: number }>}
   */
  static async getHomeShelfForCollection(collectionId, libraryId, user, include = [], limit = 20) {
    const collection = await this.findOne({
      where: {
        id: collectionId,
        libraryId
      },
      include: [
        {
          model: this.sequelize.models.book,
          include: [
            {
              model: this.sequelize.models.libraryItem,
              include: include?.includes('rssfeed') ? [{ model: this.sequelize.models.feed }] : []
            },
            {
              model: this.sequelize.models.author,
              through: { attributes: [] }
            },
            {
              model: this.sequelize.models.series,
              through: { attributes: ['sequence'] }
            }
          ]
        }
      ],
      order: [[this.sequelize.models.book, this.sequelize.models.collectionBook, 'order', 'ASC']]
    })

    if (!collection) {
      return { collectionName: null, libraryItems: [], count: 0 }
    }

    const allowedColIds = user?.parentalControls?.enabled && user.parentalControls.allowedCollectionIds?.length ? user.parentalControls.allowedCollectionIds : null
    if (allowedColIds && !allowedColIds.includes(collection.id)) {
      return { collectionName: null, libraryItems: [], count: 0 }
    }

    const filteredBooks = (collection.books || []).filter((b) => {
      if (!b.libraryItem) return false
      if (user && !user.checkCanAccessMedia(b, b.libraryItem.id, { collectionId: collection.id, mediaType: 'book' })) return false
      return true
    })

    const count = filteredBooks.length
    const sliced = filteredBooks.slice(0, limit)
    const libraryItems = sliced.map((book) => {
      const libraryItem = book.libraryItem
      delete book.libraryItem
      libraryItem.media = book
      const oldLibraryItem = libraryItem.toOldJSONMinified()
      if (libraryItem.feeds?.length) {
        oldLibraryItem.rssFeed = libraryItem.feeds[0].toOldJSONMinified()
      }
      return oldLibraryItem
    })

    return {
      collectionName: collection.name,
      libraryItems,
      count
    }
  }

  /**
   * Fetch all accessible Collections in a library with minified books for a Home "Collections" shelf.
   *
   * @param {string} libraryId
   * @param {import('./User')|null} user
   * @param {string[]} [include]
   * @param {number} [limit=12]
   * @returns {Promise<{ collections: object[], count: number }>}
   */
  static async getHomeShelfAllCollections(libraryId, user, include = [], limit = 12) {
    const collectionIncludes = []
    if (include?.includes('rssfeed')) {
      collectionIncludes.push({ model: this.sequelize.models.feed })
    }

    const collections = await this.findAll({
      where: { libraryId },
      include: [
        {
          model: this.sequelize.models.book,
          include: [
            { model: this.sequelize.models.libraryItem },
            { model: this.sequelize.models.author, through: { attributes: [] } },
            { model: this.sequelize.models.series, through: { attributes: ['sequence'] } }
          ]
        },
        ...collectionIncludes
      ],
      order: [
        ['name', 'ASC'],
        [this.sequelize.models.book, this.sequelize.models.collectionBook, 'order', 'ASC']
      ]
    })

    const allowedColIds = user?.parentalControls?.enabled && user.parentalControls.allowedCollectionIds?.length ? user.parentalControls.allowedCollectionIds : null

    const accessible = collections
      .map((c) => {
        if (allowedColIds && !allowedColIds.includes(c.id)) {
          return null
        }
        const originalLen = c.books?.length || 0
        const books = (c.books || []).filter((b) => {
          if (!b.libraryItem) return false
          if (user && !user.checkCanAccessMedia(b, b.libraryItem.id, { collectionId: c.id, mediaType: 'book' })) return false
          return true
        })

        if (!books.length && originalLen > 0) {
          return null
        }

        const json = c.toOldJSON()
        json.books = books.map((book) => {
          const libraryItem = book.libraryItem
          delete book.libraryItem
          libraryItem.media = book
          return libraryItem.toOldJSONMinified()
        })
        if (c.feeds?.length) {
          json.rssFeed = c.feeds[0].toOldJSON()
        }
        return json
      })
      .filter(Boolean)

    return {
      collections: accessible.slice(0, limit),
      count: accessible.length
    }
  }

  /**
   *
   * @param {string} collectionId
   * @returns {Promise<Collection>}
   */
  static async getExpandedById(collectionId) {
    return this.findByPk(collectionId, {
      include: [
        {
          model: this.sequelize.models.book,
          include: [
            {
              model: this.sequelize.models.libraryItem
            },
            {
              model: this.sequelize.models.author,
              through: {
                attributes: []
              }
            },
            {
              model: this.sequelize.models.series,
              through: {
                attributes: ['sequence']
              }
            }
          ]
        }
      ],
      order: [[this.sequelize.models.book, this.sequelize.models.collectionBook, 'order', 'ASC']]
    })
  }

  /**
   * Remove all collections belonging to library
   * @param {string} libraryId
   * @returns {Promise<number>} number of collections destroyed
   */
  static async removeAllForLibrary(libraryId) {
    if (!libraryId) return 0
    return this.destroy({
      where: {
        libraryId
      }
    })
  }

  /**
   * Initialize model
   * @param {import('../Database').sequelize} sequelize
   */
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true
        },
        name: DataTypes.STRING,
        description: DataTypes.TEXT
      },
      {
        sequelize,
        modelName: 'collection',
        hooks: {
          afterDestroy: () => {
            refreshCollectionBookCache(sequelize)
          },
          afterBulkDestroy: () => {
            refreshCollectionBookCache(sequelize)
          }
        }
      }
    )

    const { library } = sequelize.models

    library.hasMany(Collection)
    Collection.belongsTo(library)
  }

  /**
   * Get all books in collection expanded with library item
   *
   * @returns {Promise<import('./Book').BookExpandedWithLibraryItem[]>}
   */
  getBooksExpandedWithLibraryItem() {
    return this.getBooks({
      include: [
        {
          model: this.sequelize.models.libraryItem
        },
        {
          model: this.sequelize.models.author,
          through: {
            attributes: []
          }
        },
        {
          model: this.sequelize.models.series,
          through: {
            attributes: ['sequence']
          }
        }
      ],
      order: [Sequelize.literal('`collectionBook.order` ASC')]
    })
  }

  /**
   * Get toOldJSONExpanded, items filtered for user permissions
   *
   * @param {import('./User')|null} user
   * @param {string[]} [include]
   * @async
   */
  async getOldJsonExpanded(user, include) {
    this.books = await this.getBooksExpandedWithLibraryItem()

    // Filter books using user permissions
    // TODO: Handle user permission restrictions on initial query
    if (user) {
      const allowedColIds = user.parentalControls?.enabled && user.parentalControls.allowedCollectionIds?.length ? user.parentalControls.allowedCollectionIds : null
      if (allowedColIds && !allowedColIds.includes(this.id)) {
        return null
      }

      const books = this.books.filter((b) => user.checkCanAccessMedia(b, b.libraryItem?.id, { collectionId: this.id, mediaType: 'book' }))

      // Users with restricted permissions will not see this collection
      if (!books.length && this.books.length) {
        return null
      }

      this.books = books
    }

    const collectionExpanded = this.toOldJSONExpanded()

    if (include?.includes('rssfeed')) {
      const feeds = await this.getFeeds()
      if (feeds?.length) {
        collectionExpanded.rssFeed = feeds[0].toOldJSON()
      }
    }

    return collectionExpanded
  }

  /**
   *
   * @param {string[]} [libraryItemIds=[]]
   * @returns
   */
  toOldJSON(libraryItemIds = []) {
    return {
      id: this.id,
      libraryId: this.libraryId,
      name: this.name,
      description: this.description,
      books: [...libraryItemIds],
      lastUpdate: this.updatedAt.valueOf(),
      createdAt: this.createdAt.valueOf()
    }
  }

  toOldJSONExpanded() {
    if (!this.books) {
      throw new Error('Books are required to expand Collection')
    }

    const json = this.toOldJSON()
    json.books = this.books.map((book) => {
      const libraryItem = book.libraryItem
      delete book.libraryItem
      libraryItem.media = book
      return libraryItem.toOldJSONExpanded()
    })

    return json
  }
}

module.exports = Collection
