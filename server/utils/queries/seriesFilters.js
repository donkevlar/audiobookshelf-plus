const Sequelize = require('sequelize')
const Logger = require('../../Logger')
const Database = require('../../Database')
const libraryItemsBookFilters = require('./libraryItemsBookFilters')

module.exports = {
  decode(text) {
    try {
      return Buffer.from(decodeURIComponent(text), 'base64').toString()
    } catch (error) {
      Logger.warn(`[seriesFilters] Failed to decode filter value "${text}": ${error.message}`)
      return null
    }
  },

  /**
   * Get series filtered and sorted
   *
   * @param {import('../../models/Library')} library
   * @param {import('../../models/User')} user
   * @param {string} filterBy
   * @param {string} sortBy
   * @param {boolean} sortDesc
   * @param {string[]} include
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<{ series:object[], count:number }>}
   */
  async getFilteredSeries(library, user, filterBy, sortBy, sortDesc, include, limit, offset) {
    let filterValue = null
    let filterGroup = null
    if (filterBy) {
      const searchGroups = ['genres', 'tags', 'authors', 'progress', 'narrators', 'publishers', 'languages']
      const group = searchGroups.find((_group) => filterBy.startsWith(_group + '.'))
      filterGroup = group || filterBy
      filterValue = group ? this.decode(filterBy.replace(`${group}.`, '')) : null
    }

    const seriesIncludes = []
    if (include.includes('rssfeed')) {
      seriesIncludes.push({
        model: Database.feedModel
      })
    }

    const userPermissionBookWhere = libraryItemsBookFilters.getUserPermissionBookWhereQuery(user)

    const seriesWhere = [
      {
        libraryId: library.id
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

    // Handle filters
    // TODO: Simplify and break-out
    let attrQuery = null
    if (['genres', 'tags', 'narrators'].includes(filterGroup)) {
      attrQuery = `SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id WHERE bs.seriesId = series.id AND json_valid(b.${filterGroup}) AND EXISTS (SELECT 1 FROM json_each(b.${filterGroup}) WHERE json_each.value = :filterValue)`
      userPermissionBookWhere.replacements.filterValue = filterValue
    } else if (filterGroup === 'authors') {
      attrQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id INNER JOIN bookAuthors ba ON ba.bookId = b.id WHERE bs.seriesId = series.id AND ba.authorId = :filterValue'
      userPermissionBookWhere.replacements.filterValue = filterValue
    } else if (filterGroup === 'publishers') {
      attrQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id WHERE bs.seriesId = series.id AND b.publisher = :filterValue'
      userPermissionBookWhere.replacements.filterValue = filterValue
    } else if (filterGroup === 'languages') {
      attrQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id WHERE bs.seriesId = series.id AND b.language = :filterValue'
      userPermissionBookWhere.replacements.filterValue = filterValue
    } else if (filterGroup === 'progress') {
      if (filterValue === 'not-finished') {
        attrQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id LEFT OUTER JOIN mediaProgresses mp ON mp.mediaItemId = b.id AND mp.userId = :userId WHERE bs.seriesId = series.id AND (mp.isFinished IS NULL OR mp.isFinished = 0)'
        userPermissionBookWhere.replacements.userId = user.id
      } else if (filterValue === 'finished') {
        const progQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id LEFT OUTER JOIN mediaProgresses mp ON mp.mediaItemId = b.id AND mp.userId = :userId WHERE bs.seriesId = series.id AND (mp.isFinished IS NULL OR mp.isFinished = 0)'
        seriesWhere.push(Sequelize.literal(`NOT EXISTS (${progQuery})`))
        userPermissionBookWhere.replacements.userId = user.id
      } else if (filterValue === 'not-started') {
        const progQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id INNER JOIN mediaProgresses mp ON mp.mediaItemId = b.id AND mp.userId = :userId WHERE bs.seriesId = series.id AND (mp.isFinished = 1 OR mp.currentTime > 0)'
        seriesWhere.push(Sequelize.literal(`NOT EXISTS (${progQuery})`))
        userPermissionBookWhere.replacements.userId = user.id
      } else if (filterValue === 'in-progress') {
        attrQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id INNER JOIN mediaProgresses mp ON mp.mediaItemId = b.id AND mp.userId = :userId WHERE bs.seriesId = series.id AND (mp.currentTime > 0 OR mp.ebookProgress > 0) AND mp.isFinished = 0'
        userPermissionBookWhere.replacements.userId = user.id
      }
    }

    // Handle user permissions to only include series with at least 1 book
    if (userPermissionBookWhere.bookWhere.length) {
      if (!attrQuery) attrQuery = 'SELECT 1 FROM books b INNER JOIN bookSeries bs ON bs.bookId = b.id WHERE bs.seriesId = series.id'

      if (!user.canAccessExplicitContent) {
        attrQuery += ' AND b.explicit = 0'
      }
      if (!user.permissions?.accessAllTags && !user.permissions?.selectedTagsNotAccessible && !user.permissions?.itemTagsSelected?.length) {
        attrQuery += ' AND 0'
      } else if (!user.permissions?.accessAllTags && user.permissions?.itemTagsSelected?.length) {
        if (user.permissions.selectedTagsNotAccessible) {
          attrQuery += ' AND (b.tags IS NULL OR NOT json_valid(b.tags) OR NOT EXISTS (SELECT 1 FROM json_each(b.tags) WHERE json_each.value IN (:userTagsSelected)))'
        } else {
          attrQuery += ' AND (json_valid(b.tags) AND EXISTS (SELECT 1 FROM json_each(b.tags) WHERE json_each.value IN (:userTagsSelected)))'
        }
      }
    }

    if (attrQuery) {
      seriesWhere.push(Sequelize.literal(`EXISTS (${attrQuery})`))
    }

    const order = []
    let seriesAttributes = {
      include: []
    }

    // Handle sort order
    const dir = sortDesc ? 'DESC' : 'ASC'
    if (sortBy === 'numBooks') {
      seriesAttributes.include.push([Sequelize.literal('(SELECT count(*) FROM bookSeries bs WHERE bs.seriesId = series.id)'), 'numBooks'])
      order.push(['numBooks', dir])
    } else if (sortBy === 'addedAt') {
      order.push(['createdAt', dir])
    } else if (sortBy === 'name') {
      if (global.ServerSettings.sortingIgnorePrefix) {
        order.push([Sequelize.literal('nameIgnorePrefix COLLATE NOCASE'), dir])
      } else {
        order.push([Sequelize.literal('`series`.`name` COLLATE NOCASE'), dir])
      }
    } else if (sortBy === 'totalDuration') {
      seriesAttributes.include.push([Sequelize.literal('(SELECT SUM(b.duration) FROM books b, bookSeries bs WHERE bs.seriesId = series.id AND b.id = bs.bookId)'), 'totalDuration'])
      order.push(['totalDuration', dir])
    } else if (sortBy === 'lastBookAdded') {
      seriesAttributes.include.push([Sequelize.literal('(SELECT MAX(b.createdAt) FROM books b, bookSeries bs WHERE bs.seriesId = series.id AND b.id = bs.bookId)'), 'mostRecentBookAdded'])
      order.push(['mostRecentBookAdded', dir])
    } else if (sortBy === 'lastBookUpdated') {
      seriesAttributes.include.push([Sequelize.literal('(SELECT MAX(b.updatedAt) FROM books b, bookSeries bs WHERE bs.seriesId = series.id AND b.id = bs.bookId)'), 'mostRecentBookUpdated'])
      order.push(['mostRecentBookUpdated', dir])
    } else if (sortBy === 'random') {
      order.push(Database.sequelize.random())
    }

    const { rows: series, count } = await Database.seriesModel.findAndCountAll({
      where: seriesWhere,
      limit,
      offset,
      distinct: true,
      subQuery: false,
      attributes: seriesAttributes,
      replacements: userPermissionBookWhere.replacements,
      include: [
        {
          model: Database.bookSeriesModel,
          include: {
            model: Database.bookModel,
            attributes: {
              exclude: ['chapters'],
              include: [[Sequelize.literal('COALESCE(json_array_length(`book`.`chapters`), 0)'), 'numChaptersCount']]
            },
            where: userPermissionBookWhere.bookWhere,
            include: [
              {
                model: Database.libraryItemModel,
                attributes: {
                  exclude: ['libraryFiles'],
                  include: [[Sequelize.literal('COALESCE(json_array_length(`book->libraryItem`.`libraryFiles`), 0)'), 'numFilesCount']]
                }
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
              },
              {
                model: Database.bookSeriesModel,
                attributes: ['id', 'seriesId', 'sequence', 'createdAt'],
                include: {
                  model: Database.seriesModel,
                  attributes: ['id', 'name', 'nameIgnorePrefix']
                },
                order: [['createdAt', 'ASC']],
                separate: true
              }
            ]
          },
          separate: true
        },
        ...seriesIncludes
      ],
      order
    })

    // Map series to old series
    const allOldSeries = []
    for (const s of series) {
      const oldSeries = s.toOldJSON()

      if (s.dataValues.totalDuration) {
        oldSeries.totalDuration = s.dataValues.totalDuration
      }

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
      oldSeries.books = s.bookSeries.map((bs) => {
        const libraryItem = bs.book.libraryItem
        delete bs.book.libraryItem
        bs.book.authors = bs.book.bookAuthors?.map((ba) => ba.author) || []
        delete bs.book.bookAuthors
        bs.book.series =
          bs.book.bookSeries?.map((sbs) => {
            const ser = sbs.series
            delete sbs.series
            ser.bookSeries = sbs
            return ser
          }) || []
        delete bs.book.bookSeries
        libraryItem.media = bs.book
        const oldLibraryItem = libraryItem.toOldJSONMinified()
        return oldLibraryItem
      })
      allOldSeries.push(oldSeries)
    }

    return {
      series: allOldSeries,
      count
    }
  }
}
