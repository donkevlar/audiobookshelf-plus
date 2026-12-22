const Sequelize = require('sequelize')
const Logger = require('../../Logger')
const Database = require('../../Database')
const libraryItemsBookFilters = require('./libraryItemsBookFilters')
const libraryItemsPodcastFilters = require('./libraryItemsPodcastFilters')
const { createNewSortInstance } = require('../../libs/fastSort')
const { profile } = require('../../utils/profiler')
const { buildMediaRestrictionSql, hasAnyContentRestrictions } = require('../parentalControls')
const naturalSort = createNewSortInstance({
  comparer: new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
})

module.exports = {
  decode(text) {
    try {
      return Buffer.from(decodeURIComponent(text), 'base64').toString()
    } catch (error) {
      Logger.warn(`[libraryFilters] Failed to decode filter value "${text}": ${error.message}`)
      return null
    }
  },

  /**
   * Get library items using filter and sort
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {object} options
   * @returns {Promise<{ libraryItems:import('../../models/LibraryItem')[], count:number }>}
   */
  async getFilteredLibraryItems(libraryId, user, options) {
    const { filterBy, sortBy, sortDesc, limit, offset, collapseseries, include, mediaType } = options

    let filterValue = null
    let filterGroup = null
    if (filterBy) {
      const searchGroups = ['genres', 'tags', 'series', 'authors', 'progress', 'narrators', 'publishers', 'publishedDecades', 'missing', 'languages', 'tracks', 'ebooks', 'audibleRating', 'personalRating', 'serverRating']
      const group = searchGroups.find((_group) => filterBy.startsWith(_group + '.'))
      filterGroup = group || filterBy
      filterValue = group ? this.decode(filterBy.replace(`${group}.`, '')) : null
    }

    if (mediaType === 'book') {
      return libraryItemsBookFilters.getFilteredLibraryItems(libraryId, user, filterGroup, filterValue, sortBy, sortDesc, collapseseries, include, limit, offset)
    } else {
      return libraryItemsPodcastFilters.getFilteredLibraryItems(libraryId, user, filterGroup, filterValue, sortBy, sortDesc, include, limit, offset)
    }
  },

  /**
   * Get library items for continue listening & continue reading shelves
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {Promise<{ items:import('../../models/LibraryItem')[], count:number }>}
   */
  async getMediaItemsInProgress(library, user, include, limit) {
    if (library.isBook) {
      const { libraryItems, count } = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, user, 'progress', 'in-progress', 'progress', true, false, include, limit, 0, true)
      return {
        items: libraryItems.map((li) => {
          const oldLibraryItem = li.toOldJSONMinified()
          if (li.rssFeed) {
            oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
          }
          if (li.mediaItemShare) {
            oldLibraryItem.mediaItemShare = li.mediaItemShare
          }
          return oldLibraryItem
        }),
        count
      }
    } else {
      const { libraryItems, count } = await libraryItemsPodcastFilters.getFilteredPodcastEpisodes(library.id, user, 'progress', 'in-progress', 'progress', true, limit, 0, true)
      return {
        count,
        items: libraryItems.map((li) => {
          const oldLibraryItem = li.toOldJSONMinified()
          oldLibraryItem.recentEpisode = li.recentEpisode
          return oldLibraryItem
        })
      }
    }
  },

  /**
   * Get library items for most recently added shelf
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {object} { libraryItems:LibraryItem[], count:number }
   */
  async getLibraryItemsMostRecentlyAdded(library, user, include, limit) {
    if (library.isBook) {
      const { libraryItems, count } = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, user, 'recent', null, 'addedAt', true, false, include, limit, 0)
      return {
        libraryItems: libraryItems.map((li) => {
          const oldLibraryItem = li.toOldJSONMinified()
          if (li.rssFeed) {
            oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
          }
          if (li.size && !oldLibraryItem.media.size) {
            oldLibraryItem.media.size = li.size
          }
          if (li.mediaItemShare) {
            oldLibraryItem.mediaItemShare = li.mediaItemShare
          }
          return oldLibraryItem
        }),
        count
      }
    } else {
      const { libraryItems, count } = await libraryItemsPodcastFilters.getFilteredLibraryItems(library.id, user, 'recent', null, 'addedAt', true, include, limit, 0)
      return {
        libraryItems: libraryItems.map((li) => {
          const oldLibraryItem = li.toOldJSONMinified()
          if (li.rssFeed) {
            oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
          }
          if (li.size && !oldLibraryItem.media.size) {
            oldLibraryItem.media.size = li.size
          }
          if (li.numEpisodesIncomplete) {
            oldLibraryItem.numEpisodesIncomplete = li.numEpisodesIncomplete
          }
          return oldLibraryItem
        }),
        count
      }
    }
  },

  /**
   * Get library items for continue series shelf
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {object} { libraryItems:LibraryItem[], count:number }
   */
  async getLibraryItemsContinueSeries(library, user, include, limit) {
    const { libraryItems, count } = await libraryItemsBookFilters.getContinueSeriesLibraryItems(library, user, include, limit, 0)
    return {
      libraryItems: libraryItems.map((li) => {
        const oldLibraryItem = li.toOldJSONMinified()
        if (li.rssFeed) {
          oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
        }
        if (li.series) {
          oldLibraryItem.media.metadata.series = li.series
        }
        if (li.mediaItemShare) {
          oldLibraryItem.mediaItemShare = li.mediaItemShare
        }
        return oldLibraryItem
      }),
      count
    }
  },

  /**
   * Get library items or podcast episodes for the "Listen Again" and "Read Again" shelf
   *
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {Promise<{ items:oldLibraryItem[], count:number }>}
   */
  async getMediaFinished(library, user, include, limit) {
    if (library.isBook) {
      const { libraryItems, count } = await libraryItemsBookFilters.getFilteredLibraryItems(library.id, user, 'progress', 'finished', 'progress', true, false, include, limit, 0)
      return {
        items: libraryItems.map((li) => {
          const oldLibraryItem = li.toOldJSONMinified()
          if (li.rssFeed) {
            oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
          }
          if (li.mediaItemShare) {
            oldLibraryItem.mediaItemShare = li.mediaItemShare
          }
          return oldLibraryItem
        }),
        count
      }
    } else {
      const { libraryItems, count } = await libraryItemsPodcastFilters.getFilteredPodcastEpisodes(library.id, user, 'progress', 'finished', 'progress', true, limit, 0)
      return {
        count,
        items: libraryItems.map((li) => {
          const oldLibraryItem = li.toOldJSONMinified()
          oldLibraryItem.recentEpisode = li.recentEpisode
          return oldLibraryItem
        })
      }
    }
  },

  /**
   * Get series for recent series shelf
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {{ series:any[], count:number}}
   */
  async getSeriesMostRecentlyAdded(library, user, include, limit) {
    if (!library.isBook) return { series: [], count: 0 }

    const seriesIncludes = []
    if (include.includes('rssfeed')) {
      seriesIncludes.push({
        model: Database.feedModel
      })
    }

    const userPermissionBookWhere = libraryItemsBookFilters.getUserPermissionBookWhereQuery(user)

    const seriesWhere = [
      {
        libraryId: library.id,
        createdAt: {
          [Sequelize.Op.gte]: new Date(new Date() - 60 * 24 * 60 * 60 * 1000) // 60 days ago
        }
      }
    ]

    // Handle library setting to hide single book series (uses covering index on bookSeries)
    if (library.settings.hideSingleBookSeries) {
      seriesWhere.push(
        Sequelize.where(Sequelize.literal(`(SELECT count(*) FROM bookSeries bs WHERE bs.seriesId = series.id)`), {
          [Sequelize.Op.gt]: 1
        })
      )
    }

    // Handle user permissions to only include series with at least 1 accessible book
    const bookRestriction = buildMediaRestrictionSql(user, { mediaAlias: 'b', mediaType: 'book' })
    if (bookRestriction.sql) {
      const attrQuery = `SELECT count(*) FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id WHERE bs.seriesId = series.id AND ${bookRestriction.sql}`
      Object.assign(userPermissionBookWhere.replacements, bookRestriction.replacements)
      seriesWhere.push(
        Sequelize.where(Sequelize.literal(`(${attrQuery})`), {
          [Sequelize.Op.gt]: 0
        })
      )
    }

    const { rows: series, count } = await Database.seriesModel.findAndCountAll({
      where: seriesWhere,
      limit,
      offset: 0,
      distinct: true,
      subQuery: false,
      replacements: userPermissionBookWhere.replacements,
      include: [
        {
          model: Database.bookSeriesModel,
          include: {
            model: Database.bookModel,
            where: userPermissionBookWhere.bookWhere,
            include: {
              model: Database.libraryItemModel
            }
          },
          separate: true
        },
        ...seriesIncludes
      ],
      order: [['createdAt', 'DESC']]
    })

    const allOldSeries = []
    for (const s of series) {
      const oldSeries = s.toOldJSON()

      if (s.feeds?.length) {
        oldSeries.rssFeed = s.feeds[0].toOldJSONMinified()
      }

      // TODO: Sort books by sequence in query
      s.bookSeries.sort((a, b) => {
        if (!a.sequence) return 1
        if (!b.sequence) return -1
        return a.sequence.localeCompare(b.sequence, undefined, {
          numeric: true,
          sensitivity: 'base'
        })
      })
      oldSeries.books = s.bookSeries
        .map((bs) => {
          const libraryItem = bs.book.libraryItem
          if (!libraryItem) {
            Logger.warn(`Book series book has no libraryItem`, bs, bs.book, 'series=', series)
            return null
          }

          delete bs.book.libraryItem
          bs.book.authors = [] // Not needed
          bs.book.series = [] // Not needed
          libraryItem.media = bs.book
          const oldLibraryItem = libraryItem.toOldJSONMinified()
          return oldLibraryItem
        })
        .filter((b) => b)
      allOldSeries.push(oldSeries)
    }

    return {
      series: allOldSeries,
      count
    }
  },

  /**
   * Get most recently created authors for "Newest Authors" shelf
   * Author must be linked to at least 1 book
   *
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {number} limit
   * @returns {Promise<{ authors:oldAuthor[], count:number }>}
   */
  async getNewestAuthors(library, user, limit) {
    if (library.mediaType !== 'book') return { authors: [], count: 0 }

    const { bookWhere, replacements: outerReplacements } = libraryItemsBookFilters.getUserPermissionBookWhereQuery(user, { mediaAlias: 'books' })
    const innerRestriction = buildMediaRestrictionSql(user, { mediaAlias: 'b', mediaType: 'book' })
    const innerRestrictionClause = innerRestriction.sql ? ` AND ${innerRestriction.sql}` : ''

    const authorWhere = [
      {
        libraryId: library.id,
        createdAt: {
          [Sequelize.Op.gte]: new Date(new Date() - 60 * 24 * 60 * 60 * 1000) // 60 days ago
        }
      },
      Sequelize.literal(`EXISTS (SELECT 1 FROM bookAuthors ba INNER JOIN books b ON b.id = ba.bookId WHERE ba.authorId = author.id${innerRestrictionClause})`)
    ]

    const { rows: authors, count } = await Database.authorModel.findAndCountAll({
      where: authorWhere,
      replacements: {
        ...outerReplacements,
        ...innerRestriction.replacements
      },
      include: {
        model: Database.bookModel,
        attributes: ['id', 'tags', 'explicit'],
        where: bookWhere.length ? bookWhere : undefined,
        required: false,
        through: {
          attributes: []
        }
      },
      limit,
      distinct: true,
      order: [['createdAt', 'DESC']]
    })

    return {
      authors: authors.map((au) => {
        const numBooks = au.books.length || 0
        return au.toOldJSONExpanded(numBooks)
      }),
      count
    }
  },

  /**
   * Get book library items for the "Discover" shelf
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {Promise<{libraryItems:oldLibraryItem[], count:number}>}
   */
  async getLibraryItemsToDiscover(library, user, include, limit) {
    if (library.mediaType !== 'book') return { libraryItems: [], count: 0 }

    const { libraryItems, count } = await libraryItemsBookFilters.getDiscoverLibraryItems(library.id, user, include, limit)
    return {
      libraryItems: libraryItems.map((li) => {
        const oldLibraryItem = li.toOldJSONMinified()
        if (li.rssFeed) {
          oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
        }
        if (li.mediaItemShare) {
          oldLibraryItem.mediaItemShare = li.mediaItemShare
        }
        return oldLibraryItem
      }),
      count
    }
  },

  /**
   * Get podcast episodes most recently added
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {number} limit
   * @returns {Promise<{libraryItems:oldLibraryItem[], count:number}>}
   */
  async getNewestPodcastEpisodes(library, user, limit) {
    if (library.mediaType !== 'podcast') return { libraryItems: [], count: 0 }

    const { libraryItems, count } = await libraryItemsPodcastFilters.getFilteredPodcastEpisodes(library.id, user, 'recent', null, 'createdAt', true, limit, 0)
    return {
      count,
      libraryItems: libraryItems.map((li) => {
        const oldLibraryItem = li.toOldJSONMinified()
        oldLibraryItem.recentEpisode = li.recentEpisode
        return oldLibraryItem
      })
    }
  },

  /**
   * Get library items for an author, optional use user permissions
   * @param {import('../../models/Author')} author
   * @param {import('../../models/User')} user
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<{ libraryItems:import('../../models/LibraryItem')[], count:number }>}
   */
  async getLibraryItemsForAuthor(author, user, limit, offset) {
    const { libraryItems, count } = await libraryItemsBookFilters.getFilteredLibraryItems(author.libraryId, user, 'authors', author.id, 'addedAt', true, false, [], limit, offset)
    return {
      count,
      libraryItems
    }
  },

  /**
   * Get book library items in a collection
   * @param {oldCollection} collection
   * @returns {Promise<import('../../models/LibraryItem')[]>}
   */
  getLibraryItemsForCollection(collection) {
    return libraryItemsBookFilters.getLibraryItemsForCollection(collection)
  },

  /**
   * Get filter data used in filter menus
   * @param {string} mediaType
   * @param {string} libraryId
   * @returns {Promise<object>}
   */
  /**
   * Get user-scoped filter data when the user has content restrictions (explicit, tags, or parentalControls)
   * so restricted/kid profiles never see adult authors, series, tags, genres, or narrators in dropdowns.
   *
   * @param {string} mediaType
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   */
  async getRestrictedFilterData(mediaType, libraryId, user) {
    const data = {
      authors: [],
      genres: new Set(),
      tags: new Set(),
      series: [],
      narrators: new Set(),
      languages: new Set(),
      publishers: new Set(),
      publishedDecades: new Set(),
      bookCount: 0,
      authorCount: 0,
      seriesCount: 0,
      podcastCount: 0,
      numIssues: 0
    }

    const parseJsonArray = (val) => {
      if (!val || val === '[]') return null
      if (Array.isArray(val)) return val
      try {
        const parsed = JSON.parse(val)
        return Array.isArray(parsed) ? parsed : null
      } catch {
        return null
      }
    }

    if (mediaType === 'podcast') {
      const restriction = buildMediaRestrictionSql(user, { mediaAlias: 'p', mediaType: 'podcast', libraryItemIdExpr: 'li.id' })
      const whereCond = restriction.sql ? ` AND ${restriction.sql}` : ''
      const [podcasts] = await Database.sequelize.query(
        `SELECT p.tags, p.genres, p.language, li.isMissing, li.isInvalid
         FROM libraryItems li
         INNER JOIN podcasts p ON p.id = li.mediaId
         WHERE li.libraryId = :libraryId AND li.mediaType = 'podcast'${whereCond}`,
        {
          replacements: { ...restriction.replacements, libraryId },
          raw: true
        }
      )
      data.podcastCount = podcasts.length
      for (const podcast of podcasts) {
        if (podcast.isMissing || podcast.isInvalid) data.numIssues++
        const tags = parseJsonArray(podcast.tags)
        if (tags?.length) tags.forEach((t) => data.tags.add(t))
        const genres = parseJsonArray(podcast.genres)
        if (genres?.length) genres.forEach((g) => data.genres.add(g))
        if (podcast.language) data.languages.add(podcast.language)
      }
    } else {
      const restriction = buildMediaRestrictionSql(user, { mediaAlias: 'b', mediaType: 'book', libraryItemIdExpr: 'li.id' })
      const whereCond = restriction.sql ? ` AND ${restriction.sql}` : ''
      const replacements = { ...restriction.replacements, libraryId }
      const [[books], [seriesRows], [authorRows]] = await Promise.all([
        Database.sequelize.query(
          `SELECT b.tags, b.genres, b.publisher, b.publishedYear, b.narrators, b.language, li.isMissing, li.isInvalid
           FROM libraryItems li
           INNER JOIN books b ON b.id = li.mediaId
           WHERE li.libraryId = :libraryId AND li.mediaType = 'book'${whereCond}`,
          { replacements, raw: true }
        ),
        Database.sequelize.query(
          `SELECT DISTINCT s.id, s.name
           FROM series s
           INNER JOIN bookSeries bs ON bs.seriesId = s.id
           INNER JOIN books b ON b.id = bs.bookId
           INNER JOIN libraryItems li ON li.mediaId = b.id AND li.mediaType = 'book' AND li.libraryId = :libraryId
           WHERE s.libraryId = :libraryId${whereCond}`,
          { replacements, raw: true }
        ),
        Database.sequelize.query(
          `SELECT DISTINCT a.id, a.name
           FROM authors a
           INNER JOIN bookAuthors ba ON ba.authorId = a.id
           INNER JOIN books b ON b.id = ba.bookId
           INNER JOIN libraryItems li ON li.mediaId = b.id AND li.mediaType = 'book' AND li.libraryId = :libraryId
           WHERE a.libraryId = :libraryId${whereCond}`,
          { replacements, raw: true }
        )
      ])
      data.bookCount = books.length
      data.seriesCount = seriesRows.length
      data.authorCount = authorRows.length
      for (const book of books) {
        if (book.isMissing || book.isInvalid) data.numIssues++
        const tags = parseJsonArray(book.tags)
        if (tags?.length) tags.forEach((t) => data.tags.add(t))
        const genres = parseJsonArray(book.genres)
        if (genres?.length) genres.forEach((g) => data.genres.add(g))
        const narrators = parseJsonArray(book.narrators)
        if (narrators?.length) narrators.forEach((n) => data.narrators.add(n))
        if (book.publisher) data.publishers.add(book.publisher)
        if (book.publishedYear && !isNaN(book.publishedYear) && book.publishedYear > 0 && book.publishedYear < 3000) {
          data.publishedDecades.add((Math.floor(book.publishedYear / 10) * 10).toString())
        }
        if (book.language) data.languages.add(book.language)
      }
      for (const s of seriesRows) data.series.push({ id: s.id, name: s.name || 'No Title' })
      for (const a of authorRows) data.authors.push({ id: a.id, name: a.name })
    }

    data.authors = naturalSort(data.authors).asc((au) => au.name)
    data.genres = naturalSort([...data.genres]).asc()
    data.tags = naturalSort([...data.tags]).asc()
    data.series = naturalSort(data.series).asc((se) => se.name)
    data.narrators = naturalSort([...data.narrators]).asc()
    data.publishers = naturalSort([...data.publishers]).asc()
    data.publishedDecades = naturalSort([...data.publishedDecades]).asc()
    data.languages = naturalSort([...data.languages]).asc()
    data.loadedAt = Date.now()
    return data
  },

  async getFilterData(mediaType, libraryId, user = null) {
    if (user && hasAnyContentRestrictions(user)) {
      return this.getRestrictedFilterData(mediaType, libraryId, user)
    }

    const cachedFilterData = Database.libraryFilterData[libraryId]
    if (cachedFilterData) {
      const cacheElapsed = Date.now() - cachedFilterData.loadedAt
      // Cache library filters for 30 mins
      // TODO: Keep cached filter data up-to-date on updates
      if (cacheElapsed < 1000 * 60 * 30) {
        return cachedFilterData
      }
    }
    const start = Date.now() // Temp for checking load times

    const data = {
      authors: [],
      genres: new Set(),
      tags: new Set(),
      series: [],
      narrators: new Set(),
      languages: new Set(),
      publishers: new Set(),
      publishedDecades: new Set(),
      bookCount: 0, // How many books returned from database query
      authorCount: 0, // How many authors returned from database query
      seriesCount: 0, // How many series returned from database query
      podcastCount: 0, // How many podcasts returned from database query
      numIssues: 0
    }

    const lastLoadedAt = cachedFilterData ? cachedFilterData.loadedAt : 0

    if (mediaType === 'podcast') {
      // Check how many podcasts are in library to determine if we need to load all of the data
      // This is done to handle the edge case of podcasts having been deleted and not having
      // an updatedAt timestamp to trigger a reload of the filter data
      const podcastModelCount = process.env.QUERY_PROFILING ? profile(Database.podcastModel.count.bind(Database.podcastModel)) : Database.podcastModel.count.bind(Database.podcastModel)
      const podcastCountFromDatabase = await podcastModelCount({
        include: {
          model: Database.libraryItemModel,
          attributes: [],
          where: {
            libraryId: libraryId
          }
        }
      })

      // To reduce the cold-start load time, first check if any podcasts
      // have an "updatedAt" timestamp since the last time the filter
      // data was loaded. If so, we can skip loading all of the data.
      // Because many items could change, just check the count of items instead
      // of actually loading the data twice
      const changedPodcasts = await podcastModelCount({
        include: {
          model: Database.libraryItemModel,
          attributes: [],
          where: {
            libraryId: libraryId,
            updatedAt: {
              [Sequelize.Op.gt]: new Date(lastLoadedAt)
            }
          }
        },
        where: {
          updatedAt: {
            [Sequelize.Op.gt]: new Date(lastLoadedAt)
          }
        },
        limit: 1
      })

      if (changedPodcasts === 0) {
        // If nothing has changed, check if the number of podcasts in
        // library is still the same as prior check before updating cache creation time

        if (podcastCountFromDatabase === Database.libraryFilterData[libraryId]?.podcastCount) {
          Logger.debug(`Filter data for ${libraryId} has not changed, returning cached data and updating cache time after ${((Date.now() - start) / 1000).toFixed(2)}s`)
          Database.libraryFilterData[libraryId].loadedAt = Date.now()
          return cachedFilterData
        }
      }

      // Something has changed in the podcasts table, so reload all of the filter data for library
      const findAll = process.env.QUERY_PROFILING ? profile(Database.podcastModel.findAll.bind(Database.podcastModel)) : Database.podcastModel.findAll.bind(Database.podcastModel)
      const podcasts = await findAll({
        include: {
          model: Database.libraryItemModel,
          attributes: [],
          where: {
            libraryId: libraryId
          }
        },
        attributes: ['tags', 'genres', 'language']
      })
      for (const podcast of podcasts) {
        if (podcast.tags?.length) {
          podcast.tags.forEach((tag) => data.tags.add(tag))
        }
        if (podcast.genres?.length) {
          podcast.genres.forEach((genre) => data.genres.add(genre))
        }
        if (podcast.language) {
          data.languages.add(podcast.language)
        }
      }

      // Set podcast count for later comparison
      data.podcastCount = podcastCountFromDatabase
    } else {
      const [bookCountFromDatabase, seriesCountFromDatabase, authorCountFromDatabase] = await Promise.all([
        Database.libraryItemModel.count({
          where: {
            libraryId,
            mediaType: 'book'
          }
        }),
        Database.seriesModel.count({
          where: {
            libraryId
          }
        }),
        Database.authorModel.count({
          where: {
            libraryId
          }
        })
      ])

      // Only run change-detection probes when we have an existing cached entry to revalidate
      if (cachedFilterData && bookCountFromDatabase === cachedFilterData.bookCount && seriesCountFromDatabase === cachedFilterData.seriesCount && authorCountFromDatabase === cachedFilterData.authorCount) {
        const lastLoadedDate = new Date(lastLoadedAt)
        const [[changedItemRows], [changedBookRows], changedSeries, changedAuthors] = await Promise.all([
          Database.sequelize.query(`SELECT 1 AS hit FROM libraryItems WHERE libraryId = :libraryId AND mediaType = 'book' AND updatedAt > :lastLoadedDate LIMIT 1`, {
            replacements: { libraryId, lastLoadedDate },
            raw: true
          }),
          Database.sequelize.query(`SELECT 1 AS hit FROM books b INNER JOIN libraryItems li ON li.mediaId = b.id AND li.mediaType = 'book' AND li.libraryId = :libraryId WHERE b.updatedAt > :lastLoadedDate LIMIT 1`, {
            replacements: { libraryId, lastLoadedDate },
            raw: true
          }),
          Database.seriesModel.findOne({
            attributes: ['id'],
            where: {
              libraryId,
              updatedAt: {
                [Sequelize.Op.gt]: lastLoadedDate
              }
            },
            raw: true
          }),
          Database.authorModel.findOne({
            attributes: ['id'],
            where: {
              libraryId,
              updatedAt: {
                [Sequelize.Op.gt]: lastLoadedDate
              }
            },
            raw: true
          })
        ])

        if (!changedItemRows.length && !changedBookRows.length && !changedSeries && !changedAuthors) {
          Logger.debug(`Filter data for ${libraryId} has not changed, returning cached data and updating cache time after ${((Date.now() - start) / 1000).toFixed(2)}s`)
          Database.libraryFilterData[libraryId].loadedAt = Date.now()
          return cachedFilterData
        }
      }

      // Store the counts for later comparison
      data.bookCount = bookCountFromDatabase
      data.seriesCount = seriesCountFromDatabase
      data.authorCount = authorCountFromDatabase

      // Something has changed (or cold load), reload all filter data using raw queries to avoid Sequelize model instantiation overhead
      const [[books], series, authors] = await Promise.all([
        Database.sequelize.query(
          `SELECT b.tags, b.genres, b.publisher, b.publishedYear, b.narrators, b.language, li.isMissing, li.isInvalid
           FROM libraryItems li
           INNER JOIN books b ON b.id = li.mediaId
           WHERE li.libraryId = :libraryId AND li.mediaType = 'book'`,
          {
            replacements: { libraryId },
            raw: true
          }
        ),
        Database.seriesModel.findAll({
          where: {
            libraryId
          },
          attributes: ['id', 'name'],
          raw: true
        }),
        Database.authorModel.findAll({
          where: {
            libraryId
          },
          attributes: ['id', 'name'],
          raw: true
        })
      ])

      const parseJsonArray = (val) => {
        if (!val || val === '[]') return null
        if (Array.isArray(val)) return val
        try {
          const parsed = JSON.parse(val)
          return Array.isArray(parsed) ? parsed : null
        } catch {
          return null
        }
      }

      for (const book of books) {
        if (book.isMissing || book.isInvalid) data.numIssues++
        const tags = parseJsonArray(book.tags)
        if (tags?.length) {
          for (const tag of tags) data.tags.add(tag)
        }
        const genres = parseJsonArray(book.genres)
        if (genres?.length) {
          for (const genre of genres) data.genres.add(genre)
        }
        const narrators = parseJsonArray(book.narrators)
        if (narrators?.length) {
          for (const narrator of narrators) data.narrators.add(narrator)
        }
        if (book.publisher) data.publishers.add(book.publisher)
        // Check if published year exists and is valid
        if (book.publishedYear && !isNaN(book.publishedYear) && book.publishedYear > 0 && book.publishedYear < 3000) {
          const decade = (Math.floor(book.publishedYear / 10) * 10).toString()
          data.publishedDecades.add(decade)
        }
        if (book.language) data.languages.add(book.language)
      }

      for (const s of series) {
        data.series.push({ id: s.id, name: s.name || 'No Title' })
      }
      for (const a of authors) {
        data.authors.push({ id: a.id, name: a.name })
      }
    }

    data.authors = naturalSort(data.authors).asc((au) => au.name)
    data.genres = naturalSort([...data.genres]).asc()
    data.tags = naturalSort([...data.tags]).asc()
    data.series = naturalSort(data.series).asc((se) => se.name)
    data.narrators = naturalSort([...data.narrators]).asc()
    data.publishers = naturalSort([...data.publishers]).asc()
    data.publishedDecades = naturalSort([...data.publishedDecades]).asc()
    data.languages = naturalSort([...data.languages]).asc()
    data.loadedAt = Date.now()
    Database.libraryFilterData[libraryId] = data

    Logger.debug(`Loaded filterdata in ${((Date.now() - start) / 1000).toFixed(2)}s`)
    return data
  },

  /**
   * Execute a custom dynamic filtered Home shelf for either Book or Podcast libraries.
   *
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {object} shelfConfig
   * @param {string[]} include
   * @param {number} defaultLimit
   * @returns {Promise<{ libraryItems: object[], count: number }>}
   */
  async getCustomFilterShelf(library, user, shelfConfig, include, defaultLimit) {
    const loader = library.isBook ? libraryItemsBookFilters.getBooksForCustomShelf.bind(libraryItemsBookFilters) : libraryItemsPodcastFilters.getPodcastsForCustomShelf.bind(libraryItemsPodcastFilters)
    const { libraryItems, count } = await loader(library.id, user, shelfConfig, include, defaultLimit)
    return {
      libraryItems: libraryItems.map((li) => {
        const oldLibraryItem = li.toOldJSONMinified()
        if (li.rssFeed) {
          oldLibraryItem.rssFeed = li.rssFeed.toOldJSONMinified()
        }
        return oldLibraryItem
      }),
      count
    }
  },

  /**
   * Fetch books from a single Collection for a custom Home shelf.
   *
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {object} shelfConfig
   * @param {string[]} include
   * @param {number} defaultLimit
   */
  async getCollectionBooksShelf(library, user, shelfConfig, include, defaultLimit) {
    if (!library.isBook || !shelfConfig?.collectionId) {
      return { collectionName: null, libraryItems: [], count: 0 }
    }
    const limit = Math.max(1, Math.min(50, Number(shelfConfig.limit) || defaultLimit || 20))
    return Database.collectionModel.getHomeShelfForCollection(shelfConfig.collectionId, library.id, user, include, limit)
  },

  /**
   * Fetch all accessible Collections in a Book library for an "All Collections" Home shelf.
   *
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {object} shelfConfig
   * @param {string[]} include
   * @param {number} defaultLimit
   */
  async getAllCollectionsShelf(library, user, shelfConfig, include, defaultLimit) {
    if (!library.isBook) {
      return { collections: [], count: 0 }
    }
    const limit = Math.max(1, Math.min(50, Number(shelfConfig?.limit) || defaultLimit || 12))
    return Database.collectionModel.getHomeShelfAllCollections(library.id, user, include, limit)
  }
}
