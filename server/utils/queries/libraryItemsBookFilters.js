const Sequelize = require('sequelize')
const Database = require('../../Database')
const Logger = require('../../Logger')
const authorFilters = require('./authorFilters')

const ShareManager = require('../../managers/ShareManager')
const { profile } = require('../profiler')
const stringifySequelizeQuery = require('../stringifySequelizeQuery')
const { buildMediaRestrictionSql } = require('../parentalControls')
const countCache = new Map()

module.exports = {
  /**
   * User permissions to restrict books for explicit content, tags, and parental controls.
   * Wraps Sequelize.literal inside an Op.and plain object so Sequelize v6 never treats a
   * bare `[Literal]` array as a removed raw-replacement clause.
   *
   * @param {import('../../models/User')} user
   * @param {{ mediaAlias?: string }} [options]
   * @returns {{ bookWhere:Sequelize.WhereOptions[], replacements:object }}
   */
  getUserPermissionBookWhereQuery(user, options = {}) {
    const bookWhere = []
    if (!user) return { bookWhere, replacements: {} }

    const mediaAlias = options.mediaAlias || 'book'
    const { sql, replacements } = buildMediaRestrictionSql(user, { mediaAlias, mediaType: 'book' })
    if (sql) {
      bookWhere.push({ [Sequelize.Op.and]: [Sequelize.literal(sql)] })
    }
    return {
      bookWhere,
      replacements
    }
  },

  /**
   * When collapsing series and filtering by progress
   * different where options are required
   *
   * @param {string} value
   * @returns {Sequelize.WhereOptions}
   */
  getCollapseSeriesMediaProgressFilter(value) {
    const mediaWhere = {}
    if (value === 'not-finished') {
      mediaWhere['$books.mediaProgresses.isFinished$'] = {
        [Sequelize.Op.or]: [null, false]
      }
    } else if (value === 'not-started') {
      mediaWhere[Sequelize.Op.and] = [
        {
          '$books.mediaProgresses.currentTime$': {
            [Sequelize.Op.or]: [null, 0]
          }
        },
        {
          '$books.mediaProgresses.isFinished$': {
            [Sequelize.Op.or]: [null, false]
          }
        }
      ]
    } else if (value === 'finished') {
      mediaWhere['$books.mediaProgresses.isFinished$'] = true
    } else if (value === 'in-progress') {
      mediaWhere[Sequelize.Op.and] = [
        {
          [Sequelize.Op.or]: [
            {
              '$books.mediaProgresses.currentTime$': {
                [Sequelize.Op.gt]: 0
              }
            },
            {
              '$books.mediaProgresses.ebookProgress$': {
                [Sequelize.Op.gt]: 0
              }
            }
          ]
        },
        {
          '$books.mediaProgresses.isFinished$': false
        }
      ]
    }
    return mediaWhere
  },

  /**
   * Build SQLite WHERE predicate matching books with valid EPUB3 Read-Along
   * (SMIL media overlays + embedded audio), either linked via extraData.epub3File
   * or stored as primary book.ebookFile.
   *
   * @param {string} [libraryItemAlias='`libraryItem`']
   * @param {string} [bookAlias='`book`']
   * @returns {string}
   */
  buildReadAlongWhereSql(libraryItemAlias = '`libraryItem`', bookAlias = '`book`') {
    const validLinkedEpub3Sql = `(COALESCE(json_valid(${libraryItemAlias}.extraData), 0) = 1 AND COALESCE(json_extract(${libraryItemAlias}.extraData, '$.epub3File.isEpub3'), 0) = 1 AND COALESCE(json_extract(${libraryItemAlias}.extraData, '$.epub3File.hasMediaOverlays'), 0) = 1 AND COALESCE(json_extract(${libraryItemAlias}.extraData, '$.epub3File.hasEmbeddedAudio'), 0) = 1)`
    const validEbookEpub3Sql = `(COALESCE(json_valid(${bookAlias}.ebookFile), 0) = 1 AND COALESCE(json_extract(${bookAlias}.ebookFile, '$.hasMediaOverlays'), 0) = 1 AND COALESCE(json_extract(${bookAlias}.ebookFile, '$.hasEmbeddedAudio'), 0) = 1)`
    return `(${validLinkedEpub3Sql} OR ${validEbookEpub3Sql})`
  },

  /**
   * Build SQLite WHERE predicate for `audibleRating` or `serverRating` library filters.
   * Accepts an explicit `libraryItemAlias` so collapsed-series queries (`books->libraryItem`)
   * and standard library queries (`libraryItem`) stay alias-safe.
   *
   * @param {'audibleRating' | 'serverRating'} filterGroup
   * @param {string} filterValue
   * @param {string} [libraryItemAlias='`libraryItem`']
   * @returns {string | null}
   */
  buildRatingWhereSql(filterGroup, filterValue, libraryItemAlias = '`libraryItem`') {
    const jsonKey = filterGroup === 'audibleRating' ? 'audibleRating' : 'serverRating'
    const jsonPath = `$.${jsonKey}.averageRating`
    if (filterValue === 'unrated') {
      return `(${libraryItemAlias}.extraData IS NULL OR COALESCE(json_valid(${libraryItemAlias}.extraData), 0) = 0 OR json_extract(${libraryItemAlias}.extraData, '${jsonPath}') IS NULL)`
    }
    if (filterValue === 'rated') {
      return `(COALESCE(json_valid(${libraryItemAlias}.extraData), 0) = 1 AND json_extract(${libraryItemAlias}.extraData, '${jsonPath}') IS NOT NULL)`
    }
    const minRating = parseFloat(filterValue)
    if (!isNaN(minRating) && minRating > 0) {
      return `(COALESCE(json_valid(${libraryItemAlias}.extraData), 0) = 1 AND CAST(json_extract(${libraryItemAlias}.extraData, '${jsonPath}') AS REAL) >= ${minRating})`
    }
    return null
  },

  /**
   * Get where options for Book model
   * @param {string} group
   * @param {[string]} value
   * @returns {object} { Sequelize.WhereOptions, string[] }
   */
  getMediaGroupQuery(group, value) {
    if (!group) return { mediaWhere: {}, replacements: {} }

    let mediaWhere = {}
    const replacements = {}

    if (group === 'progress') {
      if (value === 'not-finished') {
        mediaWhere['$mediaProgresses.isFinished$'] = {
          [Sequelize.Op.or]: [null, false]
        }
      } else if (value === 'not-started') {
        mediaWhere[Sequelize.Op.and] = [
          {
            '$mediaProgresses.currentTime$': {
              [Sequelize.Op.or]: [null, 0]
            }
          },
          {
            '$mediaProgresses.isFinished$': {
              [Sequelize.Op.or]: [null, false]
            }
          }
        ]
      } else if (value === 'finished') {
        mediaWhere['$mediaProgresses.isFinished$'] = true
      } else if (value === 'in-progress') {
        mediaWhere[Sequelize.Op.and] = [
          {
            [Sequelize.Op.or]: [
              {
                '$mediaProgresses.currentTime$': {
                  [Sequelize.Op.gt]: 0
                }
              },
              {
                '$mediaProgresses.ebookProgress$': {
                  [Sequelize.Op.gt]: 0
                }
              }
            ]
          },
          {
            '$mediaProgresses.isFinished$': false
          }
        ]
      } else if (value === 'audio-in-progress') {
        mediaWhere[Sequelize.Op.and] = [
          {
            '$mediaProgresses.currentTime$': {
              [Sequelize.Op.gt]: 0
            }
          },
          {
            '$mediaProgresses.isFinished$': false
          }
        ]
      } else if (value === 'ebook-in-progress') {
        // Filters for ebook only
        mediaWhere = [
          Sequelize.where(Sequelize.fn('json_array_length', Sequelize.col('audioFiles')), 0),
          {
            '$mediaProgresses.ebookProgress$': {
              [Sequelize.Op.gt]: 0
            }
          },
          {
            '$mediaProgresses.isFinished$': false
          }
        ]
      } else if (value === 'ebook-finished') {
        // Filters for ebook only
        mediaWhere = [
          Sequelize.where(Sequelize.fn('json_array_length', Sequelize.col('audioFiles')), 0),
          {
            '$mediaProgresses.isFinished$': true,
            ebookFile: {
              [Sequelize.Op.not]: null
            }
          }
        ]
      }
    } else if (group === 'series' && value === 'no-series') {
      mediaWhere['$series.id$'] = null
    } else if (group === 'abridged') {
      mediaWhere['abridged'] = true
    } else if (group === 'explicit') {
      mediaWhere['explicit'] = true
    } else if (['genres', 'tags', 'narrators'].includes(group)) {
      const canFastPreFilter = typeof value === 'string' && value.length > 0 && !/["\\]/.test(value)
      const preFilter = canFastPreFilter ? `(INSTR(${group}, :filterValue) > 0 OR INSTR(${group}, '\\u') > 0) AND ` : ''
      mediaWhere[group] = Sequelize.literal(`(${preFilter}json_valid(${group}) AND EXISTS (SELECT 1 FROM json_each(${group}) WHERE json_each.value = :filterValue))`)
      replacements.filterValue = value
    } else if (group === 'publishers') {
      mediaWhere['publisher'] = value
    } else if (group === 'languages') {
      mediaWhere['language'] = value
    } else if (group === 'tracks') {
      if (value === 'none') {
        mediaWhere = Sequelize.where(Sequelize.fn('json_array_length', Sequelize.col('audioFiles')), 0)
      } else if (value === 'multi') {
        mediaWhere = Sequelize.where(Sequelize.fn('json_array_length', Sequelize.col('audioFiles')), {
          [Sequelize.Op.gt]: 1
        })
      } else {
        mediaWhere = Sequelize.where(Sequelize.fn('json_array_length', Sequelize.col('audioFiles')), 1)
      }
    } else if (group === 'ebooks') {
      if (value === 'ebook') {
        mediaWhere['ebookFile'] = {
          [Sequelize.Op.not]: null
        }
      } else if (value == 'no-ebook') {
        mediaWhere['ebookFile'] = {
          [Sequelize.Op.eq]: null
        }
      }
    } else if (group === 'missing') {
      if (['asin', 'isbn', 'subtitle', 'publishedYear', 'description', 'publisher', 'language', 'cover'].includes(value)) {
        let key = value
        if (value === 'cover') key = 'coverPath'
        mediaWhere[key] = {
          [Sequelize.Op.or]: [null, '']
        }
      } else if (['genres', 'tags', 'narrators', 'chapters'].includes(value)) {
        mediaWhere[value] = {
          [Sequelize.Op.or]: [null, Sequelize.where(Sequelize.fn('json_array_length', Sequelize.col(value)), 0)]
        }
      } else if (value === 'authors') {
        mediaWhere['$authors.id$'] = null
      } else if (value === 'series') {
        mediaWhere['$series.id$'] = null
      }
    } else if (group === 'publishedDecades') {
      const startYear = parseInt(value)
      const endYear = parseInt(value, 10) + 9
      mediaWhere = Sequelize.where(Sequelize.literal('CAST(publishedYear AS INTEGER)'), {
        [Sequelize.Op.between]: [startYear, endYear]
      })
    }

    return { mediaWhere, replacements }
  },

  /**
   * Get sequelize order
   * @param {string} sortBy
   * @param {boolean} sortDesc
   * @param {boolean} collapseseries
   * @returns {Sequelize.order}
   */
  getOrder(sortBy, sortDesc, collapseseries) {
    const dir = sortDesc ? 'DESC' : 'ASC'

    const getTitleOrder = () => {
      if (global.ServerSettings.sortingIgnorePrefix) {
        return [Sequelize.literal('`libraryItem`.`titleIgnorePrefix` COLLATE NOCASE'), dir]
      } else {
        return [Sequelize.literal('`libraryItem`.`title` COLLATE NOCASE'), dir]
      }
    }

    if (sortBy === 'addedAt') {
      return [[Sequelize.literal('libraryItem.createdAt'), dir]]
    } else if (sortBy === 'size') {
      return [[Sequelize.literal('libraryItem.size'), dir]]
    } else if (sortBy === 'birthtimeMs') {
      return [[Sequelize.literal('libraryItem.birthtime'), dir]]
    } else if (sortBy === 'mtimeMs') {
      return [[Sequelize.literal('libraryItem.mtime'), dir]]
    } else if (sortBy === 'media.duration') {
      return [['duration', dir]]
    } else if (sortBy === 'media.metadata.publishedYear') {
      return [[Sequelize.literal(`CAST(\`book\`.\`publishedYear\` AS INTEGER)`), dir]]
    } else if (sortBy === 'media.metadata.authorNameLF') {
      // Sort by author name last first, secondary sort by title
      return [[Sequelize.literal('`libraryItem`.`authorNamesLastFirst` COLLATE NOCASE'), dir], getTitleOrder()]
    } else if (sortBy === 'media.metadata.authorName') {
      // Sort by author name first last, secondary sort by title
      return [[Sequelize.literal('`libraryItem`.`authorNamesFirstLast` COLLATE NOCASE'), dir], getTitleOrder()]
    } else if (sortBy === 'media.metadata.title') {
      if (collapseseries) {
        return [[Sequelize.literal('display_title COLLATE NOCASE'), dir]]
      }
      return [getTitleOrder()]
    } else if (sortBy === 'sequence') {
      const nullDir = sortDesc ? 'DESC NULLS FIRST' : 'ASC NULLS LAST'
      return [[Sequelize.literal(`CAST(\`series.bookSeries.sequence\` AS FLOAT) ${nullDir}`)]]
    } else if (sortBy === 'progress') {
      return [[Sequelize.literal(`mediaProgresses.updatedAt ${dir} NULLS LAST`)]]
    } else if (sortBy === 'progress.createdAt') {
      return [[Sequelize.literal(`mediaProgresses.createdAt ${dir} NULLS LAST`)]]
    } else if (sortBy === 'progress.finishedAt') {
      return [[Sequelize.literal(`mediaProgresses.finishedAt ${dir} NULLS LAST`)]]
    } else if (sortBy === 'audibleRating') {
      return [[Sequelize.literal(`CAST(CASE WHEN COALESCE(json_valid(libraryItem.extraData), 0) = 1 THEN json_extract(libraryItem.extraData, '$.audibleRating.averageRating') ELSE NULL END AS REAL) ${dir} NULLS LAST`)]]
    } else if (sortBy === 'serverRating') {
      return [[Sequelize.literal(`CAST(CASE WHEN COALESCE(json_valid(libraryItem.extraData), 0) = 1 THEN json_extract(libraryItem.extraData, '$.serverRating.averageRating') ELSE NULL END AS REAL) ${dir} NULLS LAST`)]]
    } else if (sortBy === 'random') {
      return [Database.sequelize.random()]
    }
    return []
  },

  /**
   * Fast covering-index SQL path for unfiltered collapsed-series calculation.
   * Avoids touching the books table or libraryItems overflow blobs entirely.
   *
   * @param {string} libraryId
   * @returns {Promise<{ booksToExclude: string[], bookSeriesToInclude: Array<{ id: string, numBooks: number, libraryItemIds: string[] }> }>}
   */
  async getCollapseSeriesBooksToExcludeFast(libraryId) {
    const [rows] = await Database.sequelize.query(
      `SELECT bs.id AS bsId, bs.seriesId, bs.bookId, li.id AS libraryItemId
       FROM bookSeries bs
       INNER JOIN series s ON s.id = bs.seriesId AND s.libraryId = :libraryId
       INNER JOIN libraryItems li ON li.mediaId = bs.bookId AND li.mediaType = 'book' AND li.libraryId = :libraryId
       ORDER BY bs.seriesId ASC, CAST(bs.sequence AS FLOAT) ASC NULLS LAST`,
      {
        replacements: { libraryId },
        raw: true
      }
    )

    const seriesGroups = new Map()
    for (const row of rows) {
      let group = seriesGroups.get(row.seriesId)
      if (!group) {
        group = []
        seriesGroups.set(row.seriesId, group)
      }
      group.push(row)
    }

    const bookSeriesToInclude = []
    const booksToIncludeSet = new Set()
    const booksToExcludeSet = new Set()

    for (const group of seriesGroups.values()) {
      let found = false
      const libraryItemIds = group.map((r) => r.libraryItemId)
      const numBooks = group.length
      for (const row of group) {
        if (!found && !booksToIncludeSet.has(row.bookId)) {
          booksToIncludeSet.add(row.bookId)
          bookSeriesToInclude.push({
            id: row.bsId,
            numBooks,
            libraryItemIds
          })
          booksToExcludeSet.delete(row.bookId)
          found = true
        } else if (!booksToIncludeSet.has(row.bookId)) {
          booksToExcludeSet.add(row.bookId)
        }
      }
    }

    return {
      booksToExclude: [...booksToExcludeSet],
      bookSeriesToInclude
    }
  },

  /**
   * When collapsing series get first book in each series
   * to know which books to exclude from primary query.
   * Additionally use this query to get the number of books in each series
   *
   * @param {Sequelize.ModelStatic} bookFindOptions
   * @param {Sequelize.WhereOptions} seriesWhere
   * @returns {object} { booksToExclude, bookSeriesToInclude }
   */
  async getCollapseSeriesBooksToExclude(bookFindOptions, seriesWhere, replacements = {}) {
    const allSeries = await Database.seriesModel.findAll({
      attributes: ['id', 'name', [Sequelize.literal('(SELECT count(*) FROM bookSeries bs WHERE bs.seriesId = series.id)'), 'numBooks']],
      distinct: true,
      subQuery: false,
      replacements,
      where: seriesWhere,
      include: [
        {
          model: Database.bookModel,
          attributes: ['id'],
          through: {
            attributes: ['id', 'seriesId', 'bookId', 'sequence']
          },
          ...bookFindOptions,
          required: true
        }
      ],
      order: [Sequelize.literal('CAST(`books.bookSeries.sequence` AS FLOAT) ASC NULLS LAST')]
    })
    const bookSeriesToInclude = []
    const booksToIncludeSet = new Set()
    const booksToExcludeSet = new Set()
    allSeries.forEach((s) => {
      let found = false
      for (const book of s.books) {
        if (!found && !booksToIncludeSet.has(book.id)) {
          booksToIncludeSet.add(book.id)
          bookSeriesToInclude.push({
            id: book.bookSeries.id,
            numBooks: bookFindOptions?.where ? s.books.length : s.dataValues.numBooks,
            libraryItemIds: s.books?.map((b) => b.libraryItem.id) || []
          })
          booksToExcludeSet.delete(book.id)
          found = true
        } else if (!booksToIncludeSet.has(book.id)) {
          booksToExcludeSet.add(book.id)
        }
      }
    })
    return { booksToExclude: [...booksToExcludeSet], bookSeriesToInclude }
  },

  clearCountCache(hook) {
    Logger.debug(`[LibraryItemsBookFilters] book.${hook}: Clearing count cache`)
    countCache.clear()
  },

  async findAndCountAll(findOptions, limit, offset, useCountCache) {
    const model = Database.bookModel
    if (useCountCache) {
      const countCacheKey = stringifySequelizeQuery(findOptions)
      Logger.debug(`[LibraryItemsBookFilters] countCacheKey: ${countCacheKey}`)
      if (!countCache.has(countCacheKey)) {
        const count = await model.count(findOptions)
        countCache.set(countCacheKey, count)
      }

      findOptions.limit = limit || null
      findOptions.offset = offset

      const rows = await model.findAll(findOptions)

      return { rows, count: countCache.get(countCacheKey) }
    }

    findOptions.limit = limit || null
    findOptions.offset = offset

    return await model.findAndCountAll(findOptions)
  },

  /**
   * Get library items for book media type using filter and sort
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {string|null} filterGroup
   * @param {string|null} filterValue
   * @param {string} sortBy
   * @param {string} sortDesc
   * @param {boolean} collapseseries
   * @param {string[]} include
   * @param {number} limit
   * @param {number} offset
   * @param {boolean} isHomePage for home page shelves
   * @returns {{ libraryItems: import('../../models/LibraryItem')[], count: number }}
   */
  async getFilteredLibraryItems(libraryId, user, filterGroup, filterValue, sortBy, sortDesc, collapseseries, include, limit, offset, isHomePage = false) {
    // TODO: Handle collapse sub-series
    if (filterGroup === 'series' && collapseseries) {
      collapseseries = false
    }
    if (filterGroup !== 'series' && sortBy === 'sequence') {
      sortBy = 'media.metadata.title'
    }
    const includeRSSFeed = include.includes('rssfeed')
    const includeMediaItemShare = !!user?.isAdminOrUp && include.includes('share')

    let bookAttributes = null

    const libraryItemWhere = {
      libraryId
    }

    let seriesInclude = {
      model: Database.bookSeriesModel,
      attributes: ['id', 'seriesId', 'sequence', 'createdAt'],
      include: {
        model: Database.seriesModel,
        attributes: ['id', 'name', 'nameIgnorePrefix']
      },
      order: [['createdAt', 'ASC']],
      separate: true
    }

    let authorInclude = {
      model: Database.bookAuthorModel,
      attributes: ['authorId', 'createdAt'],
      include: {
        model: Database.authorModel,
        attributes: ['id', 'name']
      },
      order: [['createdAt', 'ASC']],
      separate: true
    }

    const sortOrder = this.getOrder(sortBy, sortDesc, collapseseries)

    const libraryItemIncludes = []
    const bookIncludes = []

    if (filterGroup === 'feed-open' || includeRSSFeed) {
      const rssFeedRequired = filterGroup === 'feed-open'
      libraryItemIncludes.push({
        model: Database.feedModel,
        required: rssFeedRequired,
        separate: !rssFeedRequired
      })
    }

    if (filterGroup === 'share-open') {
      bookIncludes.push({
        model: Database.mediaItemShareModel,
        required: true
      })
    } else if (filterGroup === 'ebooks' && filterValue === 'supplementary') {
      // TODO: Temp workaround for filtering supplementary ebook
      libraryItemWhere['libraryFiles'] = {
        [Sequelize.Op.substring]: `"isSupplementary":true`
      }
    } else if (filterGroup === 'ebooks' && filterValue === 'no-supplementary') {
      libraryItemWhere['libraryFiles'] = {
        [Sequelize.Op.notLike]: Sequelize.literal(`\'%"isSupplementary":true%\'`)
      }
    } else if (filterGroup === 'missing' && filterValue === 'authors') {
      authorInclude = {
        model: Database.authorModel,
        attributes: ['id'],
        through: {
          attributes: []
        }
      }
    } else if ((filterGroup === 'series' && filterValue === 'no-series') || (filterGroup === 'missing' && filterValue === 'series')) {
      seriesInclude = {
        model: Database.seriesModel,
        attributes: ['id'],
        through: {
          attributes: []
        }
      }
    } else if (filterGroup === 'authors') {
      bookIncludes.push({
        model: Database.authorModel,
        attributes: ['id', 'name'],
        where: {
          id: filterValue
        },
        through: {
          attributes: []
        }
      })
    } else if (filterGroup === 'series') {
      bookIncludes.push({
        model: Database.seriesModel,
        attributes: ['id', 'name'],
        where: {
          id: filterValue
        },
        through: {
          attributes: ['sequence']
        }
      })
      if (sortBy !== 'sequence') {
        // Secondary sort by sequence
        sortOrder.push([Sequelize.literal('CAST(`series.bookSeries.sequence` AS FLOAT) ASC NULLS LAST')])
      }
    } else if (filterGroup === 'issues') {
      libraryItemWhere[Sequelize.Op.or] = [
        {
          isMissing: true
        },
        {
          isInvalid: true
        }
      ]
    } else if (filterGroup === 'progress' && user) {
      const mediaProgressWhere = {
        userId: user.id
      }
      // Respect hide from continue listening for home page shelf
      if (isHomePage) {
        mediaProgressWhere.hideFromContinueListening = false
      }
      bookIncludes.push({
        model: Database.mediaProgressModel,
        attributes: ['id', 'isFinished', 'currentTime', 'ebookProgress', 'updatedAt', 'createdAt', 'finishedAt'],
        where: mediaProgressWhere,
        required: false
      })
    } else if (filterGroup === 'recent') {
      libraryItemWhere['createdAt'] = {
        [Sequelize.Op.gte]: new Date(new Date() - 60 * 24 * 60 * 60 * 1000) // 60 days ago
      }
    } else if (filterGroup === 'audibleRating' || filterGroup === 'serverRating') {
      const ratingSql = this.buildRatingWhereSql(filterGroup, filterValue, '`libraryItem`')
      if (ratingSql) {
        libraryItemWhere[Sequelize.Op.and] = [Sequelize.literal(ratingSql)]
      }
    } else if (filterGroup === 'personalRating') {
      const bookRatings = user?.extraData?.bookRatings || {}
      const entries = Object.entries(bookRatings).filter(([, r]) => Number.isInteger(Number(r)) && Number(r) >= 1 && Number(r) <= 5)
      if (filterValue === 'unrated') {
        const ratedIds = entries.map(([id]) => id)
        if (ratedIds.length) {
          libraryItemWhere.id = {
            [Sequelize.Op.notIn]: ratedIds
          }
        }
      } else if (filterValue === 'rated') {
        const ratedIds = entries.map(([id]) => id)
        libraryItemWhere.id = {
          [Sequelize.Op.in]: ratedIds.length ? ratedIds : ['__no_rated_items__']
        }
      } else if (filterValue === '4plus' || filterValue === '3plus') {
        const minStars = filterValue === '4plus' ? 4 : 3
        const matchingIds = entries.filter(([, r]) => Number(r) >= minStars).map(([id]) => id)
        libraryItemWhere.id = {
          [Sequelize.Op.in]: matchingIds.length ? matchingIds : ['__no_rated_items__']
        }
      } else {
        const exactStars = parseInt(filterValue, 10)
        if (exactStars >= 1 && exactStars <= 5) {
          const matchingIds = entries.filter(([, r]) => Number(r) === exactStars).map(([id]) => id)
          libraryItemWhere.id = {
            [Sequelize.Op.in]: matchingIds.length ? matchingIds : ['__no_rated_items__']
          }
        }
      }
    }

    // When sorting by progress but not filtering by progress, include media progresses
    if (filterGroup !== 'progress' && ['progress.createdAt', 'progress.finishedAt', 'progress'].includes(sortBy)) {
      bookIncludes.push({
        model: Database.mediaProgressModel,
        attributes: ['id', 'isFinished', 'currentTime', 'ebookProgress', 'updatedAt', 'createdAt', 'finishedAt'],
        where: {
          userId: user.id
        },
        required: false
      })
    }

    let { mediaWhere, replacements } = this.getMediaGroupQuery(filterGroup, filterValue)
    let bookWhere = Array.isArray(mediaWhere) ? mediaWhere : [mediaWhere]

    if (filterGroup === 'read-along') {
      bookWhere.push(Sequelize.literal(this.buildReadAlongWhereSql('`libraryItem`', '`book`')))
    }

    // User permissions
    const userPermissionBookWhere = this.getUserPermissionBookWhereQuery(user)
    replacements = { ...replacements, ...userPermissionBookWhere.replacements }
    bookWhere.push(...userPermissionBookWhere.bookWhere)

    // Handle collapsed series
    let collapseSeriesBookSeries = []
    if (collapseseries) {
      let collapseResult
      if (!filterGroup && !userPermissionBookWhere.bookWhere.length) {
        collapseResult = await this.getCollapseSeriesBooksToExcludeFast(libraryId)
      } else {
        // Series.belongsToMany(Book) aliases the joined books table as `books` (plural), not `book`
        const collapseUserPerm = this.getUserPermissionBookWhereQuery(user, { mediaAlias: 'books' })
        const collapseReplacements = { ...replacements, ...collapseUserPerm.replacements }

        let seriesBookWhere = null
        let seriesWhere = null
        if (filterGroup === 'progress') {
          seriesWhere = this.getCollapseSeriesMediaProgressFilter(filterValue)
          seriesBookWhere = collapseUserPerm.bookWhere.length ? collapseUserPerm.bookWhere : null
        } else if (filterGroup === 'missing' && filterValue === 'authors') {
          seriesWhere = {
            ['$books.authors.id$']: null
          }
          seriesBookWhere = collapseUserPerm.bookWhere.length ? collapseUserPerm.bookWhere : null
        } else if (filterGroup === 'read-along') {
          seriesBookWhere = {
            [Sequelize.Op.and]: [Sequelize.literal(this.buildReadAlongWhereSql('`books->libraryItem`', '`books`')), ...collapseUserPerm.bookWhere]
          }
        } else {
          const baseMediaWhere = Array.isArray(mediaWhere) ? [...mediaWhere] : [mediaWhere]
          seriesBookWhere = [...baseMediaWhere, ...collapseUserPerm.bookWhere]
        }

        const collapseLibraryItemIncludes = filterGroup === 'feed-open' ? [{ model: Database.feedModel, required: true, attributes: [] }] : []
        const collapseLibraryItemWhere = { ...libraryItemWhere }
        if (filterGroup === 'audibleRating' || filterGroup === 'serverRating') {
          const collapseRatingSql = this.buildRatingWhereSql(filterGroup, filterValue, '`books->libraryItem`')
          if (collapseRatingSql) {
            collapseLibraryItemWhere[Sequelize.Op.and] = [Sequelize.literal(collapseRatingSql)]
          }
        }
        const collapseBookIncludes = [
          {
            model: Database.libraryItemModel,
            attributes: ['id'],
            required: true,
            where: collapseLibraryItemWhere,
            include: collapseLibraryItemIncludes
          },
          ...bookIncludes
        ]
        if (filterGroup === 'missing' && filterValue === 'authors') {
          collapseBookIncludes.push(authorInclude)
        }

        const bookFindOptions = {
          where: seriesBookWhere,
          include: collapseBookIncludes
        }
        collapseResult = await this.getCollapseSeriesBooksToExclude(bookFindOptions, seriesWhere, collapseReplacements)
      }

      const { booksToExclude, bookSeriesToInclude } = collapseResult
      if (booksToExclude.length) {
        bookWhere.push({
          id: {
            [Sequelize.Op.notIn]: booksToExclude
          }
        })
      }
      collapseSeriesBookSeries = bookSeriesToInclude

      // Only compute display_title when sorting by title (avoids correlated subquery on other sorts)
      if (sortBy === 'media.metadata.title') {
        if (!bookAttributes?.include) bookAttributes = { include: [] }
        const titleCol = global.ServerSettings.sortingIgnorePrefix ? '`libraryItem`.`titleIgnorePrefix`' : '`libraryItem`.`title`'
        if (bookSeriesToInclude.length) {
          const seriesNameCol = global.ServerSettings.sortingIgnorePrefix ? 's.nameIgnorePrefix' : 's.name'
          bookAttributes.include.push([Sequelize.literal(`IFNULL((SELECT ${seriesNameCol} FROM bookSeries AS bs INNER JOIN series AS s ON bs.seriesId = s.id WHERE bs.bookId = book.id AND bs.id IN (${bookSeriesToInclude.map((v) => `"${v.id}"`).join(', ')})), ${titleCol})`), 'display_title'])
        } else {
          bookAttributes.include.push([Sequelize.literal(titleCol), 'display_title'])
        }
      }
    }

    const useCountCache = !filterGroup && !userPermissionBookWhere.bookWhere.length
    let books = []
    let count = 0

    if (limit && limit > 0) {
      // 2-step ID-first selection + hydration avoids hauling large audioFiles/chapters/libraryFiles
      // overflow blobs through SQLite sort temp B-trees and skipped OFFSET rows.
      const step1LibraryItemIncludes = filterGroup === 'feed-open' ? [{ model: Database.feedModel, required: true, attributes: [] }] : []
      const step1Includes = [
        {
          model: Database.libraryItemModel,
          attributes: [],
          required: true,
          where: libraryItemWhere,
          include: step1LibraryItemIncludes
        }
      ]
      if (!seriesInclude.separate) {
        step1Includes.push({ ...seriesInclude, attributes: [] })
      }
      if (!authorInclude.separate) {
        step1Includes.push({ ...authorInclude, attributes: [] })
      }
      for (const bi of bookIncludes) {
        step1Includes.push({
          ...bi,
          attributes: []
        })
      }

      const step1Attributes = bookAttributes?.include?.length ? ['id', ...bookAttributes.include] : ['id']
      const countOptions = {
        where: bookWhere,
        distinct: true,
        col: 'id',
        replacements,
        include: step1Includes,
        subQuery: false
      }

      const getCount = async () => {
        if (useCountCache) {
          const countCacheKey = stringifySequelizeQuery(countOptions)
          if (!countCache.has(countCacheKey)) {
            const c = await Database.bookModel.count(countOptions)
            countCache.set(countCacheKey, c)
          }
          return countCache.get(countCacheKey)
        }
        return Database.bookModel.count(countOptions)
      }

      const [selection, totalCount] = await Promise.all([
        Database.bookModel.findAll({
          attributes: step1Attributes,
          where: bookWhere,
          replacements,
          include: step1Includes,
          order: sortOrder,
          limit,
          offset,
          subQuery: false,
          raw: true
        }),
        getCount()
      ])
      count = totalCount

      const selectedIds = []
      const seenIds = new Set()
      for (const row of selection) {
        if (row.id && !seenIds.has(row.id)) {
          seenIds.add(row.id)
          selectedIds.push(row.id)
        }
      }

      if (selectedIds.length) {
        const hydrateBookIncludes = [
          {
            model: Database.libraryItemModel,
            required: true,
            where: { libraryId },
            include: libraryItemIncludes
          },
          seriesInclude,
          authorInclude
        ]
        if (filterGroup === 'series' && filterValue && filterValue !== 'no-series') {
          hydrateBookIncludes.push(...bookIncludes)
        }

        const hydratedBooks = await Database.bookModel.findAll({
          where: {
            id: {
              [Sequelize.Op.in]: selectedIds
            }
          },
          include: hydrateBookIncludes,
          subQuery: false
        })

        const booksById = new Map(hydratedBooks.map((b) => [b.id, b]))
        books = selectedIds.map((id) => booksById.get(id)).filter(Boolean)
      }
    } else {
      const findOptions = {
        where: bookWhere,
        distinct: true,
        attributes: bookAttributes,
        replacements,
        include: [
          {
            model: Database.libraryItemModel,
            required: true,
            where: libraryItemWhere,
            include: libraryItemIncludes
          },
          seriesInclude,
          authorInclude,
          ...bookIncludes
        ],
        order: sortOrder,
        subQuery: false
      }

      const findAndCountAll = process.env.QUERY_PROFILING ? profile(this.findAndCountAll) : this.findAndCountAll
      const result = await findAndCountAll(findOptions, limit, offset, useCountCache)
      books = result.rows
      count = result.count
    }

    const collapseSeriesMap = collapseseries && collapseSeriesBookSeries.length ? new Map(collapseSeriesBookSeries.map((cbs) => [cbs.id, cbs])) : null

    const libraryItems = books.map((bookExpanded) => {
      const libraryItem = bookExpanded.libraryItem
      const book = bookExpanded

      if (filterGroup === 'series' && book.series?.length) {
        // For showing sequence on book cover when filtering for series
        libraryItem.series = {
          id: book.series[0].id,
          name: book.series[0].name,
          sequence: book.series[0].bookSeries?.sequence || null
        }
      }

      delete book.libraryItem

      book.series =
        book.bookSeries?.map((bs) => {
          const series = bs.series
          delete bs.series
          series.bookSeries = bs
          return series
        }) || []
      delete book.bookSeries

      book.authors = book.bookAuthors?.map((ba) => ba.author) || []
      delete book.bookAuthors

      // For showing details of collapsed series
      if (collapseSeriesMap && book.series?.length) {
        const collapsedSeries = book.series.find((bs) => collapseSeriesMap.has(bs.bookSeries.id))
        if (collapsedSeries) {
          const collapseSeriesObj = collapseSeriesMap.get(collapsedSeries.bookSeries.id)
          libraryItem.collapsedSeries = {
            id: collapsedSeries.id,
            name: collapsedSeries.name,
            nameIgnorePrefix: collapsedSeries.nameIgnorePrefix,
            sequence: collapsedSeries.bookSeries.sequence,
            numBooks: collapseSeriesObj?.numBooks || 0,
            libraryItemIds: collapseSeriesObj?.libraryItemIds || []
          }
        }
      }

      if (libraryItem.feeds?.length) {
        libraryItem.rssFeed = libraryItem.feeds[0]
      }

      if (includeMediaItemShare) {
        libraryItem.mediaItemShare = ShareManager.findByMediaItemId(libraryItem.mediaId)
      }

      libraryItem.media = book

      return libraryItem
    })

    return {
      libraryItems,
      count
    }
  },

  /**
   * Get library items for continue series shelf
   * A series is included on the shelf if it meets the following:
   * 1. Has at least 1 finished book
   * 2. Has no books in progress
   * 3. Has at least 1 unfinished book
   * TODO: Reduce queries
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<{ libraryItems:import('../../models/LibraryItem')[], count:number }>}
   */
  async getContinueSeriesLibraryItems(library, user, include, limit, offset) {
    const libraryId = library.id
    const libraryItemIncludes = []
    if (include.includes('rssfeed')) {
      libraryItemIncludes.push({
        model: Database.feedModel
      })
    }

    const bookWhere = []
    // User permissions
    const userPermissionBookWhere = this.getUserPermissionBookWhereQuery(user)
    bookWhere.push(...userPermissionBookWhere.bookWhere)

    const hiddenSeriesIds = user.extraData?.seriesHideFromContinueListening || []
    const onlyLater = !!library.settings.onlyShowLaterBooksInContinueSeries

    const cteBookRestriction = buildMediaRestrictionSql(user, { mediaAlias: 'b', mediaType: 'book' })
    const cteBookRestrictionClause = cteBookRestriction.sql ? ` AND ${cteBookRestriction.sql}` : ''

    const cteReplacements = {
      libraryId,
      userId: user.id,
      ...cteBookRestriction.replacements
    }
    let hiddenClause = ''
    if (hiddenSeriesIds.length) {
      cteReplacements.hiddenSeriesIds = hiddenSeriesIds
      hiddenClause = ' AND s.id NOT IN (:hiddenSeriesIds)'
    }

    const laterWhereClause = onlyLater
      ? `WHERE EXISTS (
           SELECT 1
           FROM bookSeries bs2
           INNER JOIN books b ON b.id = bs2.bookId
           LEFT OUTER JOIN mediaProgresses mp2 ON mp2.mediaItemId = bs2.bookId AND mp2.userId = :userId
           WHERE bs2.seriesId = sp.seriesId
             AND (mp2.isFinished = 0 OR mp2.isFinished IS NULL)
             AND CAST(bs2.sequence AS FLOAT) > sp.max_seq${cteBookRestrictionClause}
         )`
      : ''

    // Single grouped CTE pass replaces 4 correlated subqueries executed twice by findAndCountAll
    const [matchingSeriesRows] = await Database.sequelize.query(
      `WITH series_progress AS (
         SELECT
           s.id AS seriesId,
           MAX(mp.updatedAt) AS recent_progress,
           SUM(CASE WHEN mp.isFinished = 1 THEN 1 ELSE 0 END) AS finished_cnt,
           SUM(CASE WHEN mp.isFinished = 0 AND mp.currentTime > 0 THEN 1 ELSE 0 END) AS in_progress_cnt,
           SUM(CASE WHEN mp.isFinished = 0 OR mp.isFinished IS NULL THEN 1 ELSE 0 END) AS unfinished_cnt,
           MAX(CASE WHEN mp.isFinished = 1 THEN CAST(bs.sequence AS FLOAT) END) AS max_seq
         FROM series s
         INNER JOIN bookSeries bs ON bs.seriesId = s.id
         INNER JOIN books b ON b.id = bs.bookId
         LEFT OUTER JOIN mediaProgresses mp ON mp.mediaItemId = bs.bookId AND mp.userId = :userId
         WHERE s.libraryId = :libraryId${hiddenClause}${cteBookRestrictionClause}
         GROUP BY s.id
         HAVING finished_cnt >= 1 AND in_progress_cnt = 0 AND unfinished_cnt >= 1
       )
       SELECT sp.seriesId, sp.recent_progress, sp.max_seq
       FROM series_progress sp
       ${laterWhereClause}
       ORDER BY sp.recent_progress DESC`,
      {
        replacements: cteReplacements,
        raw: true
      }
    )

    const count = matchingSeriesRows.length
    if (!count) {
      return { libraryItems: [], count: 0 }
    }

    const startIdx = offset || 0
    const pageRows = limit ? matchingSeriesRows.slice(startIdx, startIdx + limit) : matchingSeriesRows.slice(startIdx)
    if (!pageRows.length) {
      return { libraryItems: [], count }
    }

    const pageSeriesIds = pageRows.map((r) => r.seriesId)
    const maxSeqBySeriesId = new Map(pageRows.map((r) => [r.seriesId, r.max_seq]))

    // Fast path for unrestricted users: select ONLY the 1 next unfinished book per series (<= limit books total)
    if (!bookWhere.length) {
      const [candidateRows] = await Database.sequelize.query(
        `SELECT bs.seriesId, s.name AS seriesName, bs.bookId, bs.sequence
         FROM bookSeries bs
         INNER JOIN series s ON s.id = bs.seriesId
         LEFT OUTER JOIN mediaProgresses mp ON mp.mediaItemId = bs.bookId AND mp.userId = :userId
         WHERE bs.seriesId IN (:pageSeriesIds)
           AND (mp.isFinished IS NULL OR mp.isFinished = 0)
         ORDER BY bs.seriesId ASC, CAST(bs.sequence AS FLOAT) ASC NULLS LAST`,
        {
          replacements: {
            userId: user.id,
            pageSeriesIds
          },
          raw: true
        }
      )

      const nextBookBySeriesId = new Map()
      for (const row of candidateRows) {
        if (nextBookBySeriesId.has(row.seriesId)) continue
        if (onlyLater) {
          const maxSeq = maxSeqBySeriesId.get(row.seriesId)
          if (!(parseFloat(row.sequence) > maxSeq)) continue
        }
        nextBookBySeriesId.set(row.seriesId, row)
      }

      const selectedEntries = pageSeriesIds.map((sid) => nextBookBySeriesId.get(sid)).filter(Boolean)
      if (!selectedEntries.length) {
        return { libraryItems: [], count }
      }

      const selectedBookIds = [...new Set(selectedEntries.map((e) => e.bookId))]
      const hydratedBooks = await Database.bookModel.findAll({
        where: {
          id: {
            [Sequelize.Op.in]: selectedBookIds
          }
        },
        include: [
          {
            model: Database.libraryItemModel,
            include: libraryItemIncludes
          },
          {
            model: Database.bookAuthorModel,
            attributes: ['authorId', 'createdAt'],
            include: {
              model: Database.authorModel,
              attributes: ['id', 'name']
            },
            order: [['createdAt', 'ASC']],
            separate: true
          }
        ],
        subQuery: false
      })

      const booksById = new Map(hydratedBooks.map((b) => [b.id, b]))
      const libraryItems = selectedEntries
        .map((entry) => {
          const book = booksById.get(entry.bookId)
          if (!book?.libraryItem) return null
          const libraryItem = book.libraryItem
          delete book.libraryItem

          book.authors = book.bookAuthors?.map((ba) => ba.author) || []
          delete book.bookAuthors
          book.series = []

          libraryItem.series = {
            id: entry.seriesId,
            name: entry.seriesName,
            sequence: entry.sequence
          }
          if (libraryItem.feeds?.length) {
            libraryItem.rssFeed = libraryItem.feeds[0]
          }
          libraryItem.media = book
          return libraryItem
        })
        .filter(Boolean)

      return {
        libraryItems,
        count
      }
    }

    const hydratedSeries = await Database.seriesModel.findAll({
      where: {
        id: {
          [Sequelize.Op.in]: pageSeriesIds
        }
      },
      replacements: {
        userId: user.id,
        ...userPermissionBookWhere.replacements
      },
      include: {
        model: Database.bookSeriesModel,
        attributes: ['bookId', 'sequence'],
        separate: true,
        subQuery: false,
        order: [[Sequelize.literal('CAST(sequence AS FLOAT) ASC NULLS LAST')]],
        where: {
          '$book.mediaProgresses.isFinished$': {
            [Sequelize.Op.or]: [null, 0]
          }
        },
        include: {
          model: Database.bookModel,
          where: bookWhere,
          include: [
            {
              model: Database.libraryItemModel,
              include: libraryItemIncludes
            },
            {
              model: Database.authorModel,
              through: {
                attributes: []
              }
            },
            {
              model: Database.mediaProgressModel,
              where: {
                userId: user.id
              },
              required: false
            }
          ]
        }
      },
      subQuery: false
    })

    const seriesById = new Map(hydratedSeries.map((s) => [s.id, s]))
    const orderedSeries = pageSeriesIds.map((id) => seriesById.get(id)).filter(Boolean)

    const libraryItems = orderedSeries
      .map((s) => {
        if (!s.bookSeries.length) return null // this is only possible if user has restricted books in series

        let bookIndex = 0
        // if the library setting is toggled, only show later entries in series, otherwise skip
        if (onlyLater) {
          const maxSeq = maxSeqBySeriesId.get(s.id)
          bookIndex = s.bookSeries.findIndex(function (b) {
            return parseFloat(b.dataValues.sequence) > maxSeq
          })
          if (bookIndex === -1) {
            // no later books than maxSequence
            return null
          }
        }

        const libraryItem = s.bookSeries[bookIndex].book.libraryItem
        const book = s.bookSeries[bookIndex].book
        delete book.libraryItem

        book.series = []

        libraryItem.series = {
          id: s.id,
          name: s.name,
          sequence: s.bookSeries[bookIndex].sequence
        }
        if (libraryItem.feeds?.length) {
          libraryItem.rssFeed = libraryItem.feeds[0]
        }
        libraryItem.media = book
        return libraryItem
      })
      .filter((s) => s)

    return {
      libraryItems,
      count
    }
  },

  /**
   * Get book library items for the "Discover" shelf
   * Random selection of books that are not started
   *  - only includes the first book of a not-started series
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {string[]} include
   * @param {number} limit
   * @returns {Promise<{ libraryItems: import('../../models/LibraryItem')[], count: number }>}
   */
  async getDiscoverLibraryItems(libraryId, user, include, limit) {
    const userPermissionBookWhere = this.getUserPermissionBookWhereQuery(user)
    const discoverSeriesRestriction = buildMediaRestrictionSql(user, { mediaAlias: 'b2', mediaType: 'book' })

    const discoverSeriesWhere = [
      {
        libraryId
      },
      Sequelize.literal(`NOT EXISTS (SELECT 1 FROM bookSeries bs INNER JOIN mediaProgresses mp ON mp.mediaItemId = bs.bookId WHERE bs.seriesId = series.id AND mp.userId = :userId AND (mp.isFinished = 1 OR mp.currentTime > 0))`)
    ]
    if (discoverSeriesRestriction.sql) {
      discoverSeriesWhere.push(
        Sequelize.literal(`EXISTS (SELECT 1 FROM bookSeries bs2 INNER JOIN books b2 ON b2.id = bs2.bookId WHERE bs2.seriesId = series.id AND ${discoverSeriesRestriction.sql})`)
      )
    }

    // Step 1: Get the first book of up to `limit` random series that haven't been started yet
    const seriesNotStarted = await Database.seriesModel.findAll({
      where: discoverSeriesWhere,
      replacements: {
        userId: user.id,
        ...userPermissionBookWhere.replacements,
        ...discoverSeriesRestriction.replacements
      },
      attributes: ['id'],
      include: {
        model: Database.bookSeriesModel,
        attributes: ['bookId', 'sequence'],
        separate: true,
        required: true,
        include: {
          model: Database.bookModel,
          attributes: ['id'],
          where: userPermissionBookWhere.bookWhere
        },
        order: [[Sequelize.literal('CAST(sequence AS FLOAT) ASC NULLS LAST')]],
        limit: 1
      },
      subQuery: false,
      limit,
      order: Database.sequelize.random()
    })

    const booksFromSeriesToInclude = seriesNotStarted.map((se) => se.bookSeries?.[0]?.bookId).filter((bid) => bid)

    // optional include rssFeed
    const libraryItemIncludes = []
    if (include.includes('rssfeed')) {
      libraryItemIncludes.push({
        model: Database.feedModel
      })
    }

    const seriesFilterOr = [Sequelize.literal(`NOT EXISTS (SELECT 1 FROM bookSeries bs WHERE bs.bookId = book.id)`)]
    if (booksFromSeriesToInclude.length) {
      seriesFilterOr.push({
        id: {
          [Sequelize.Op.in]: booksFromSeriesToInclude
        }
      })
    }

    const discoverWhere = [
      {
        '$mediaProgresses.isFinished$': {
          [Sequelize.Op.or]: [null, 0]
        },
        '$mediaProgresses.currentTime$': {
          [Sequelize.Op.or]: [null, 0]
        },
        [Sequelize.Op.or]: seriesFilterOr
      },
      ...userPermissionBookWhere.bookWhere
    ]

    const baseDiscoverInclude = [
      {
        model: Database.libraryItemModel,
        attributes: [],
        where: {
          libraryId
        }
      },
      {
        model: Database.mediaProgressModel,
        attributes: [],
        where: {
          userId: user.id
        },
        required: false
      }
    ]

    // Step 2a+2b: Single lightweight ID scan replaces double full-scan + ORDER BY RANDOM() temp B-tree
    const eligibleRows = await Database.bookModel.findAll({
      attributes: ['id'],
      where: discoverWhere,
      replacements: userPermissionBookWhere.replacements,
      include: baseDiscoverInclude,
      subQuery: false,
      raw: true
    })

    const uniqueEligibleIds = []
    const seenEligible = new Set()
    for (const row of eligibleRows) {
      if (row.id && !seenEligible.has(row.id)) {
        seenEligible.add(row.id)
        uniqueEligibleIds.push(row.id)
      }
    }

    const count = uniqueEligibleIds.length
    if (!count) {
      return {
        libraryItems: [],
        count: 0
      }
    }

    // Partial Fisher-Yates shuffle to pick `limit` uniform random IDs in O(limit)
    const sampleSize = Math.min(limit || count, count)
    for (let i = 0; i < sampleSize; i++) {
      const j = i + Math.floor(Math.random() * (count - i))
      const tmp = uniqueEligibleIds[i]
      uniqueEligibleIds[i] = uniqueEligibleIds[j]
      uniqueEligibleIds[j] = tmp
    }
    const selectedIds = uniqueEligibleIds.slice(0, sampleSize)

    // Step 2c: Hydrate selected IDs with full metadata for API response
    const books = await Database.bookModel.findAll({
      where: {
        id: {
          [Sequelize.Op.in]: selectedIds
        }
      },
      include: [
        {
          model: Database.libraryItemModel,
          where: {
            libraryId
          },
          include: libraryItemIncludes
        },
        {
          model: Database.bookAuthorModel,
          attributes: ['authorId'],
          include: {
            model: Database.authorModel
          },
          separate: true
        },
        {
          model: Database.bookSeriesModel,
          attributes: ['seriesId', 'sequence'],
          include: {
            model: Database.seriesModel
          },
          separate: true
        }
      ],
      subQuery: false
    })

    const booksById = new Map(books.map((b) => [b.id, b]))
    const orderedBooks = selectedIds.map((id) => booksById.get(id)).filter(Boolean)

    // Step 3: Map books to library items
    const libraryItems = orderedBooks.map((bookExpanded) => {
      const libraryItem = bookExpanded.libraryItem
      const book = bookExpanded
      delete book.libraryItem

      book.series =
        book.bookSeries?.map((bs) => {
          const series = bs.series
          delete bs.series
          series.bookSeries = bs
          return series
        }) || []
      delete book.bookSeries

      book.authors = book.bookAuthors?.map((ba) => ba.author) || []
      delete book.bookAuthors

      libraryItem.media = book

      if (libraryItem.feeds?.length) {
        libraryItem.rssFeed = libraryItem.feeds[0]
      }

      return libraryItem
    })

    return {
      libraryItems,
      count
    }
  },

  /**
   * Get book library items in a collection
   * @param {oldCollection} collection
   * @returns {Promise<import('../../models/LibraryItem')[]>}
   */
  async getLibraryItemsForCollection(collection) {
    if (!collection?.books?.length) {
      Logger.error(`[libraryItemsBookFilters] Invalid collection`, collection)
      return []
    }

    const books = await Database.bookModel.findAll({
      include: [
        {
          model: Database.libraryItemModel,
          where: {
            id: {
              [Sequelize.Op.in]: collection.books
            }
          }
        },
        {
          model: Database.authorModel,
          through: {
            attributes: []
          }
        },
        {
          model: Database.seriesModel,
          through: {
            attributes: ['sequence']
          }
        }
      ]
    })

    return books.map((book) => {
      const libraryItem = book.libraryItem
      delete book.libraryItem
      libraryItem.media = book
      return libraryItem
    })
  },

  /**
   * Get library items for series
   * @param {import('../../models/Series')} series
   * @param {import('../../models/User')} [user]
   * @returns {Promise<import('../../models/LibraryItem')[]>}
   */
  async getLibraryItemsForSeries(series, user) {
    const { libraryItems } = await this.getFilteredLibraryItems(series.libraryId, user, 'series', series.id, null, null, false, [], null, null)
    return libraryItems
  },

  /**
   * Search books, authors, series
   * @param {import('../../models/User')} user
   * @param {import('../../models/Library')} library
   * @param {string} query
   * @param {number} limit
   * @param {number} offset
   * @returns {{book:object[], narrators:object[], authors:object[], tags:object[], series:object[]}}
   */
  async search(user, library, query, limit, offset) {
    const userPermissionBookWhere = this.getUserPermissionBookWhereQuery(user)

    const textSearchQuery = await Database.createTextSearchQuery(query)

    const matchTitle = textSearchQuery.matchExpression('book.title')
    const matchSubtitle = textSearchQuery.matchExpression('book.subtitle')
    const matchJsonValue = textSearchQuery.matchExpression('json_each.value')
    const matchName = textSearchQuery.matchExpression('name')
    const canPreFilterJson = typeof query === 'string' && query.length > 0 && !/["\\]/.test(query)
    const jsonPreFilter = (col) => (canPreFilterJson ? `(${textSearchQuery.matchExpression(col)} OR INSTR(${col}, '\\u') > 0) AND ` : '')

    const rawBookRestriction = buildMediaRestrictionSql(user, { mediaAlias: 'b', mediaType: 'book', libraryItemIdExpr: 'li.id' })
    const rawBookCond = rawBookRestriction.sql ? ` AND ${rawBookRestriction.sql}` : ''
    const rawSearchReplacements = {
      ...rawBookRestriction.replacements,
      libraryId: library.id,
      limit,
      offset
    }

    // Execute all 6 independent search queries concurrently
    const [books, [narratorResults], [tagResults], [genreResults], allSeries, authorMatches] = await Promise.all([
      // Search title, subtitle, asin, isbn
      Database.bookModel.findAll({
        where: [
          {
            [Sequelize.Op.or]: [
              Sequelize.literal(matchTitle),
              Sequelize.literal(matchSubtitle),
              {
                asin: {
                  [Sequelize.Op.substring]: query
                }
              },
              {
                isbn: {
                  [Sequelize.Op.substring]: query
                }
              }
            ]
          },
          ...userPermissionBookWhere.bookWhere
        ],
        replacements: userPermissionBookWhere.replacements,
        include: [
          {
            model: Database.libraryItemModel,
            where: {
              libraryId: library.id
            }
          },
          {
            model: Database.bookSeriesModel,
            include: {
              model: Database.seriesModel
            },
            separate: true
          },
          {
            model: Database.bookAuthorModel,
            include: {
              model: Database.authorModel
            },
            separate: true
          }
        ],
        subQuery: false,
        distinct: true,
        limit,
        offset
      }),
      // Search narrators (scoped to accessible books)
      Database.sequelize.query(`SELECT value, count(*) AS numBooks FROM books b INNER JOIN libraryItems li ON b.id = li.mediaId AND li.mediaType = 'book' AND li.libraryId = :libraryId, json_each(b.narrators) WHERE ${jsonPreFilter('b.narrators')}json_valid(b.narrators) AND ${matchJsonValue}${rawBookCond} GROUP BY value LIMIT :limit OFFSET :offset;`, {
        replacements: rawSearchReplacements,
        raw: true
      }),
      // Search tags (scoped to accessible books)
      Database.sequelize.query(`SELECT value, count(*) AS numItems FROM books b INNER JOIN libraryItems li ON b.id = li.mediaId AND li.mediaType = 'book' AND li.libraryId = :libraryId, json_each(b.tags) WHERE ${jsonPreFilter('b.tags')}json_valid(b.tags) AND ${matchJsonValue}${rawBookCond} GROUP BY value ORDER BY numItems DESC LIMIT :limit OFFSET :offset;`, {
        replacements: rawSearchReplacements,
        raw: true
      }),
      // Search genres (scoped to accessible books)
      Database.sequelize.query(`SELECT value, count(*) AS numItems FROM books b INNER JOIN libraryItems li ON b.id = li.mediaId AND li.mediaType = 'book' AND li.libraryId = :libraryId, json_each(b.genres) WHERE ${jsonPreFilter('b.genres')}json_valid(b.genres) AND ${matchJsonValue}${rawBookCond} GROUP BY value ORDER BY numItems DESC LIMIT :limit OFFSET :offset;`, {
        replacements: rawSearchReplacements,
        raw: true
      }),
      // Search series
      Database.seriesModel.findAll({
        where: {
          [Sequelize.Op.and]: [
            Sequelize.literal(matchName),
            {
              libraryId: library.id
            }
          ]
        },
        replacements: userPermissionBookWhere.replacements,
        include: {
          separate: true,
          model: Database.bookSeriesModel,
          include: {
            model: Database.bookModel,
            where: userPermissionBookWhere.bookWhere,
            include: {
              model: Database.libraryItemModel
            }
          }
        },
        subQuery: false,
        distinct: true,
        limit,
        offset
      }),
      // Search authors (scoped to accessible books)
      authorFilters.search(library.id, textSearchQuery, limit, offset, user)
    ])

    const itemMatches = []
    for (const book of books) {
      const libraryItem = book.libraryItem
      delete book.libraryItem

      book.series = book.bookSeries.map((bs) => {
        const series = bs.series
        delete bs.series
        series.bookSeries = bs
        return series
      })
      delete book.bookSeries

      book.authors = book.bookAuthors.map((ba) => ba.author)
      delete book.bookAuthors

      libraryItem.media = book
      itemMatches.push({
        libraryItem: libraryItem.toOldJSONExpanded()
      })
    }

    const narratorMatches = narratorResults.map((row) => ({
      name: row.value,
      numBooks: row.numBooks
    }))

    const tagMatches = tagResults.map((row) => ({
      name: row.value,
      numItems: row.numItems
    }))

    const genreMatches = genreResults.map((row) => ({
      name: row.value,
      numItems: row.numItems
    }))

    const seriesMatches = []
    for (const series of allSeries) {
      const booksInSeries = series.bookSeries.map((bs) => {
        const libraryItem = bs.book.libraryItem
        libraryItem.media = bs.book
        libraryItem.media.authors = []
        libraryItem.media.series = []
        return libraryItem.toOldJSON()
      })
      if (booksInSeries.length) {
        seriesMatches.push({
          series: series.toOldJSON(),
          books: booksInSeries
        })
      }
    }

    return {
      book: itemMatches,
      narrators: narratorMatches,
      tags: tagMatches,
      genres: genreMatches,
      series: seriesMatches,
      authors: authorMatches
    }
  },

  /**
   * Genres with num books
   * @param {string} libraryId
   * @returns {{genre:string, count:number}[]}
   */
  async getGenresWithCount(libraryId) {
    const genres = []
    const [genreResults] = await Database.sequelize.query(`SELECT value, count(*) AS numItems FROM books b, libraryItems li, json_each(b.genres) WHERE json_valid(b.genres) AND b.id = li.mediaId AND li.libraryId = :libraryId GROUP BY value ORDER BY numItems DESC;`, {
      replacements: {
        libraryId
      },
      raw: true
    })
    for (const row of genreResults) {
      genres.push({
        genre: row.value,
        count: row.numItems
      })
    }
    return genres
  },

  /**
   * Get stats for book library
   * @param {string} libraryId
   * @returns {Promise<{ totalSize:number, totalDuration:number, numAudioFiles:number, totalItems:number}>}
   */
  async getBookLibraryStats(libraryId) {
    const readAlongSql = this.buildReadAlongWhereSql('li', 'b')
    const [statResults] = await Database.sequelize.query(`SELECT SUM(li.size) AS totalSize, SUM(b.duration) AS totalDuration, SUM(json_array_length(b.audioFiles)) AS numAudioFiles, COUNT(*) AS totalItems, SUM(CASE WHEN ${readAlongSql} THEN 1 ELSE 0 END) AS numReadAlongBooks FROM libraryItems li, books b WHERE b.id = li.mediaId AND li.libraryId = :libraryId;`, {
      replacements: {
        libraryId
      }
    })
    return {
      totalSize: statResults?.[0]?.totalSize || 0,
      totalDuration: statResults?.[0]?.totalDuration || 0,
      numAudioFiles: statResults?.[0]?.numAudioFiles || 0,
      totalItems: statResults?.[0]?.totalItems || 0,
      numReadAlongBooks: statResults?.[0]?.numReadAlongBooks || 0
    }
  },

  /**
   * Get longest books in library
   * @param {string} libraryId
   * @param {number} limit
   * @returns {Promise<{ id:string, title:string, duration:number }[]>}
   */
  async getLongestBooks(libraryId, limit) {
    const books = await Database.bookModel.findAll({
      attributes: ['id', 'title', 'duration'],
      include: {
        model: Database.libraryItemModel,
        attributes: ['id', 'libraryId'],
        where: {
          libraryId
        }
      },
      order: [['duration', 'DESC']],
      limit
    })
    return books.map((book) => {
      return {
        id: book.libraryItem.id,
        title: book.title,
        duration: book.duration
      }
    })
  },

  /**
   * 2-step distinct ID selection + hydration for custom dynamic Home shelves.
   * Always enforces per-user explicit content and tag permissions.
   *
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {object} shelfConfig
   * @param {string[]} include
   * @param {number} defaultLimit
   * @returns {Promise<{ libraryItems: import('../../models/LibraryItem')[], count: number }>}
   */
  async getBooksForCustomShelf(libraryId, user, shelfConfig, include = [], defaultLimit = 12) {
    const filter = shelfConfig?.filter || {}
    const limit = Math.max(1, Math.min(50, Number(shelfConfig?.limit) || defaultLimit || 12))
    const sortBy = shelfConfig?.sortBy || 'addedAt'
    const dir = shelfConfig?.sortDesc === false ? 'ASC' : 'DESC'

    const userPermissionBookWhere = this.getUserPermissionBookWhereQuery(user)
    const bookWhere = [...userPermissionBookWhere.bookWhere]
    const replacements = { ...userPermissionBookWhere.replacements }

    const step1Includes = [
      {
        model: Database.libraryItemModel,
        required: true,
        attributes: [],
        where: { libraryId }
      }
    ]

    // Genres
    if (Array.isArray(filter.genres) && filter.genres.length) {
      replacements.filterGenres = filter.genres
      if (filter.genresMatch === 'all') {
        replacements.filterGenresCount = filter.genres.length
        bookWhere.push(Sequelize.literal(`(COALESCE(json_valid(book.genres), 0) = 1 AND (SELECT count(DISTINCT json_each.value) FROM json_each(book.genres) WHERE json_each.value IN (:filterGenres)) = :filterGenresCount)`))
      } else {
        bookWhere.push(Sequelize.literal(`(COALESCE(json_valid(book.genres), 0) = 1 AND EXISTS (SELECT 1 FROM json_each(book.genres) WHERE json_each.value IN (:filterGenres)))`))
      }
    }

    // Tags (AND-ed with user tag permissions)
    if (Array.isArray(filter.tags) && filter.tags.length) {
      replacements.filterTags = filter.tags
      if (filter.tagsMatch === 'all') {
        replacements.filterTagsCount = filter.tags.length
        bookWhere.push(Sequelize.literal(`(COALESCE(json_valid(book.tags), 0) = 1 AND (SELECT count(DISTINCT json_each.value) FROM json_each(book.tags) WHERE json_each.value IN (:filterTags)) = :filterTagsCount)`))
      } else {
        bookWhere.push(Sequelize.literal(`(COALESCE(json_valid(book.tags), 0) = 1 AND EXISTS (SELECT 1 FROM json_each(book.tags) WHERE json_each.value IN (:filterTags)))`))
      }
    }

    // Narrators
    if (Array.isArray(filter.narrators) && filter.narrators.length) {
      replacements.filterNarrators = filter.narrators
      if (filter.narratorsMatch === 'all') {
        replacements.filterNarratorsCount = filter.narrators.length
        bookWhere.push(Sequelize.literal(`(COALESCE(json_valid(book.narrators), 0) = 1 AND (SELECT count(DISTINCT json_each.value) FROM json_each(book.narrators) WHERE json_each.value IN (:filterNarrators)) = :filterNarratorsCount)`))
      } else {
        bookWhere.push(Sequelize.literal(`(COALESCE(json_valid(book.narrators), 0) = 1 AND EXISTS (SELECT 1 FROM json_each(book.narrators) WHERE json_each.value IN (:filterNarrators)))`))
      }
    }

    // Authors
    if (Array.isArray(filter.authors) && filter.authors.length) {
      replacements.filterAuthorIds = filter.authors
      if (filter.authorsMatch === 'all') {
        replacements.filterAuthorIdsCount = filter.authors.length
        bookWhere.push(Sequelize.literal(`(SELECT count(DISTINCT ba.authorId) FROM bookAuthors ba WHERE ba.bookId = book.id AND ba.authorId IN (:filterAuthorIds)) = :filterAuthorIdsCount`))
      } else {
        bookWhere.push(Sequelize.literal(`EXISTS (SELECT 1 FROM bookAuthors ba WHERE ba.bookId = book.id AND ba.authorId IN (:filterAuthorIds))`))
      }
    }

    // Series (supports specific series IDs and/or 'no-series')
    if (Array.isArray(filter.series) && filter.series.length) {
      const includeNoSeries = filter.series.includes('no-series')
      const seriesIds = filter.series.filter((id) => id !== 'no-series')
      const seriesPredicates = []
      if (seriesIds.length) {
        replacements.filterSeriesIds = seriesIds
        seriesPredicates.push(Sequelize.literal(`EXISTS (SELECT 1 FROM bookSeries bs WHERE bs.bookId = book.id AND bs.seriesId IN (:filterSeriesIds))`))
      }
      if (includeNoSeries) {
        seriesPredicates.push(Sequelize.literal(`NOT EXISTS (SELECT 1 FROM bookSeries bs WHERE bs.bookId = book.id)`))
      }
      if (seriesPredicates.length === 1) {
        bookWhere.push(seriesPredicates[0])
      } else if (seriesPredicates.length > 1) {
        bookWhere.push({ [Sequelize.Op.or]: seriesPredicates })
      }
    }

    // Progress
    if (filter.progress && user?.id) {
      step1Includes.push({
        model: Database.mediaProgressModel,
        required: false,
        attributes: [],
        where: { userId: user.id }
      })

      if (filter.progress === 'not-started') {
        bookWhere.push(Sequelize.literal(`COALESCE(mediaProgresses.isFinished, 0) = 0 AND COALESCE(mediaProgresses.currentTime, 0) <= 0 AND COALESCE(mediaProgresses.ebookProgress, 0) <= 0`))
      } else if (filter.progress === 'in-progress') {
        bookWhere.push(Sequelize.literal(`COALESCE(mediaProgresses.isFinished, 0) = 0 AND (COALESCE(mediaProgresses.currentTime, 0) > 0 OR COALESCE(mediaProgresses.ebookProgress, 0) > 0)`))
      } else if (filter.progress === 'finished') {
        bookWhere.push(Sequelize.literal(`COALESCE(mediaProgresses.isFinished, 0) = 1`))
      } else if (filter.progress === 'not-finished') {
        bookWhere.push(Sequelize.literal(`COALESCE(mediaProgresses.isFinished, 0) = 0`))
      }
    }

    // Has Ebook (includes linked EPUB3 files as well as primary ebookFile)
    if (filter.hasEbook === true) {
      bookWhere.push(Sequelize.literal(`(book.ebookFile IS NOT NULL OR (COALESCE(json_valid(libraryItem.extraData), 0) = 1 AND json_extract(libraryItem.extraData, '$.epub3File') IS NOT NULL))`))
    } else if (filter.hasEbook === false) {
      bookWhere.push(Sequelize.literal(`(book.ebookFile IS NULL AND (libraryItem.extraData IS NULL OR COALESCE(json_valid(libraryItem.extraData), 0) = 0 OR json_extract(libraryItem.extraData, '$.epub3File') IS NULL))`))
    }

    // Has EPUB3 Read-Along (requires valid EPUB3 with SMIL media overlays and embedded audio)
    const validLinkedEpub3Sql = `(COALESCE(json_valid(libraryItem.extraData), 0) = 1 AND COALESCE(json_extract(libraryItem.extraData, '$.epub3File.isEpub3'), 0) = 1 AND COALESCE(json_extract(libraryItem.extraData, '$.epub3File.hasMediaOverlays'), 0) = 1 AND COALESCE(json_extract(libraryItem.extraData, '$.epub3File.hasEmbeddedAudio'), 0) = 1)`
    const validEbookEpub3Sql = `(COALESCE(json_valid(book.ebookFile), 0) = 1 AND COALESCE(json_extract(book.ebookFile, '$.hasMediaOverlays'), 0) = 1 AND COALESCE(json_extract(book.ebookFile, '$.hasEmbeddedAudio'), 0) = 1)`
    if (filter.hasEpub3 === true) {
      bookWhere.push(Sequelize.literal(`(${validLinkedEpub3Sql} OR ${validEbookEpub3Sql})`))
    } else if (filter.hasEpub3 === false) {
      bookWhere.push(Sequelize.literal(`(NOT ${validLinkedEpub3Sql} AND NOT ${validEbookEpub3Sql})`))
    }

    // Explicit
    if (filter.explicit === true) {
      bookWhere.push({ explicit: true })
    } else if (filter.explicit === false) {
      bookWhere.push(Sequelize.literal(`(book.explicit = 0 OR book.explicit IS NULL)`))
    }

    // Operator-based Filter Rules (contains / not_contains / equals / not_equals combined with AND/OR)
    if (Array.isArray(filter.rules) && filter.rules.length) {
      const escapeLike = (s) => String(s).replace(/[\\%_]/g, '\\$&')
      const rulePredicates = []

      filter.rules.forEach((rule, idx) => {
        if (!rule || typeof rule.value !== 'string' || !rule.value.trim()) return
        const field = rule.field
        const op = rule.operator
        const rawLower = rule.value.trim().toLowerCase()
        const paramKey = `ruleVal${idx}`
        const isLike = op === 'contains' || op === 'not_contains'
        const isNegated = op === 'not_contains' || op === 'not_equals'
        replacements[paramKey] = isLike ? `%${escapeLike(rawLower)}%` : rawLower

        const cmpExpr = (colExpr) => (isLike ? `LOWER(${colExpr}) LIKE :${paramKey} ESCAPE '\\'` : `LOWER(${colExpr}) = :${paramKey}`)

        if (field === 'genre' || field === 'tag' || field === 'narrator') {
          const col = field === 'genre' ? 'book.genres' : field === 'tag' ? 'book.tags' : 'book.narrators'
          const subq = `EXISTS (SELECT 1 FROM json_each(${col}) WHERE ${cmpExpr('CAST(json_each.value AS TEXT)')})`
          if (isNegated) {
            rulePredicates.push(Sequelize.literal(`(${col} IS NULL OR COALESCE(json_valid(${col}), 0) = 0 OR NOT ${subq})`))
          } else {
            rulePredicates.push(Sequelize.literal(`(COALESCE(json_valid(${col}), 0) = 1 AND ${subq})`))
          }
        } else if (field === 'author') {
          const subq = `EXISTS (SELECT 1 FROM bookAuthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = book.id AND ${cmpExpr("COALESCE(a.name, '')")})`
          rulePredicates.push(Sequelize.literal(isNegated ? `NOT ${subq}` : subq))
        } else if (field === 'series') {
          const subq = `EXISTS (SELECT 1 FROM bookSeries bs JOIN series s ON s.id = bs.seriesId WHERE bs.bookId = book.id AND ${cmpExpr("COALESCE(s.name, '')")})`
          rulePredicates.push(Sequelize.literal(isNegated ? `NOT ${subq}` : subq))
        } else if (field === 'title' || field === 'publisher' || field === 'language') {
          const col = field === 'title' ? 'book.title' : field === 'publisher' ? 'book.publisher' : 'book.language'
          if (isLike) {
            rulePredicates.push(Sequelize.literal(`LOWER(COALESCE(${col}, '')) ${isNegated ? 'NOT LIKE' : 'LIKE'} :${paramKey} ESCAPE '\\'`))
          } else {
            rulePredicates.push(Sequelize.literal(`LOWER(COALESCE(${col}, '')) ${isNegated ? '!=' : '='} :${paramKey}`))
          }
        }
      })

      if (rulePredicates.length === 1) {
        bookWhere.push(rulePredicates[0])
      } else if (rulePredicates.length > 1) {
        if (filter.rulesMatch === 'any') {
          bookWhere.push({ [Sequelize.Op.or]: rulePredicates })
        } else {
          bookWhere.push({ [Sequelize.Op.and]: rulePredicates })
        }
      }
    }

    // Order
    let order = [[Sequelize.literal(`libraryItem.createdAt ${dir}`)]]
    if (sortBy === 'title') {
      const titleCol = global.ServerSettings?.sortingIgnorePrefix ? 'libraryItem.titleIgnorePrefix' : 'libraryItem.title'
      order = [[Sequelize.literal(`${titleCol} COLLATE NOCASE ${dir}`)]]
    } else if (sortBy === 'author') {
      order = [[Sequelize.literal(`libraryItem.authorNamesFirstLast COLLATE NOCASE ${dir}`)]]
    } else if (sortBy === 'publishedYear') {
      order = [[Sequelize.literal(`CASE WHEN book.publishedYear IS NULL OR book.publishedYear = '' THEN 1 ELSE 0 END ASC, CAST(book.publishedYear AS INTEGER) ${dir}`)]]
    } else if (sortBy === 'duration') {
      order = [[Sequelize.literal(`COALESCE(book.duration, 0) ${dir}`)]]
    } else if (sortBy === 'random') {
      order = Database.sequelize.random()
    }

    // Step 1: Select distinct ordered book IDs + total count
    const whereClause = bookWhere.length ? { [Sequelize.Op.and]: bookWhere } : {}
    const [selection, count] = await Promise.all([
      Database.bookModel.findAll({
        attributes: ['id'],
        where: whereClause,
        replacements,
        include: step1Includes,
        order,
        limit,
        subQuery: false
      }),
      Database.bookModel.count({
        where: whereClause,
        replacements,
        include: step1Includes,
        distinct: true,
        col: 'id'
      })
    ])

    const selectedIds = selection.map((b) => b.id).filter(Boolean)
    if (!selectedIds.length) {
      return { libraryItems: [], count: 0 }
    }

    // Step 2: Hydrate selected IDs
    const libraryItemIncludes = []
    if (include?.includes('rssfeed')) {
      libraryItemIncludes.push({ model: Database.feedModel })
    }

    const books = await Database.bookModel.findAll({
      where: {
        id: { [Sequelize.Op.in]: selectedIds }
      },
      include: [
        {
          model: Database.libraryItemModel,
          where: { libraryId },
          include: libraryItemIncludes
        },
        {
          model: Database.bookAuthorModel,
          attributes: ['authorId'],
          include: { model: Database.authorModel },
          separate: true
        },
        {
          model: Database.bookSeriesModel,
          attributes: ['seriesId', 'sequence'],
          include: { model: Database.seriesModel },
          separate: true
        }
      ],
      subQuery: false
    })

    const booksById = new Map(books.map((b) => [b.id, b]))
    const orderedBooks = selectedIds.map((id) => booksById.get(id)).filter(Boolean)

    const libraryItems = orderedBooks.map((bookExpanded) => {
      const libraryItem = bookExpanded.libraryItem
      const book = bookExpanded
      delete book.libraryItem

      book.series =
        book.bookSeries?.map((bs) => {
          const series = bs.series
          delete bs.series
          series.bookSeries = bs
          return series
        }) || []
      delete book.bookSeries

      book.authors = book.bookAuthors?.map((ba) => ba.author) || []
      delete book.bookAuthors

      libraryItem.media = book
      if (libraryItem.feeds?.length) {
        libraryItem.rssFeed = libraryItem.feeds[0]
      }
      return libraryItem
    })

    return { libraryItems, count }
  }
}
