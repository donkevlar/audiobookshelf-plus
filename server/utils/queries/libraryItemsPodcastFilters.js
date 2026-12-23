const Sequelize = require('sequelize')
const Database = require('../../Database')
const Logger = require('../../Logger')
const { profile } = require('../../utils/profiler')
const stringifySequelizeQuery = require('../stringifySequelizeQuery')
const { buildMediaRestrictionSql } = require('../parentalControls')

const countCache = new Map()

module.exports = {
  /**
   * User permissions to restrict podcasts for explicit content, tags, and parental controls.
   * Wraps Sequelize.literal inside an Op.and plain object so Sequelize v6 never treats a
   * bare `[Literal]` array as a removed raw-replacement clause.
   *
   * @param {import('../../models/User')} user
   * @param {{ mediaAlias?: string }} [options]
   * @returns {{ podcastWhere:Sequelize.WhereOptions[], replacements:object }}
   */
  getUserPermissionPodcastWhereQuery(user, options = {}) {
    const podcastWhere = []
    if (!user) return { podcastWhere, replacements: {} }

    const mediaAlias = options.mediaAlias || 'podcast'
    const { sql, replacements } = buildMediaRestrictionSql(user, { mediaAlias, mediaType: 'podcast' })
    if (sql) {
      podcastWhere.push({ [Sequelize.Op.and]: [Sequelize.literal(sql)] })
    }

    return {
      podcastWhere,
      replacements
    }
  },

  /**
   * Get where options for Podcast model
   * @param {string} group
   * @param {[string]} value
   * @returns {object} { Sequelize.WhereOptions, string[] }
   */
  getMediaGroupQuery(group, value) {
    if (!group) return { mediaWhere: {}, replacements: {} }

    let mediaWhere = {}
    const replacements = {}

    if (['genres', 'tags'].includes(group)) {
      mediaWhere[group] = Sequelize.where(Sequelize.literal(`(SELECT count(*) FROM json_each(${group}) WHERE json_valid(${group}) AND json_each.value = :filterValue)`), {
        [Sequelize.Op.gte]: 1
      })
      replacements.filterValue = value
    } else if (group === 'languages') {
      mediaWhere['language'] = value
    } else if (group === 'explicit') {
      mediaWhere['explicit'] = true
    }

    return {
      mediaWhere,
      replacements
    }
  },

  /**
   * Get sequelize order
   * @param {string} sortBy
   * @param {boolean} sortDesc
   * @returns {Sequelize.order}
   */
  getOrder(sortBy, sortDesc) {
    const dir = sortDesc ? 'DESC' : 'ASC'
    if (sortBy === 'addedAt') {
      return [[Sequelize.literal('libraryItem.createdAt'), dir]]
    } else if (sortBy === 'size') {
      return [[Sequelize.literal('libraryItem.size'), dir]]
    } else if (sortBy === 'birthtimeMs') {
      return [[Sequelize.literal('libraryItem.birthtime'), dir]]
    } else if (sortBy === 'mtimeMs') {
      return [[Sequelize.literal('libraryItem.mtime'), dir]]
    } else if (sortBy === 'media.metadata.author') {
      const nullDir = sortDesc ? 'DESC NULLS FIRST' : 'ASC NULLS LAST'
      return [[Sequelize.literal(`\`podcast\`.\`author\` COLLATE NOCASE ${nullDir}`)]]
    } else if (sortBy === 'media.metadata.title') {
      if (global.ServerSettings.sortingIgnorePrefix) {
        return [[Sequelize.literal('`libraryItem`.`titleIgnorePrefix` COLLATE NOCASE'), dir]]
      } else {
        return [[Sequelize.literal('`libraryItem`.`title` COLLATE NOCASE'), dir]]
      }
    } else if (sortBy === 'media.numTracks') {
      return [['numEpisodes', dir]]
    } else if (sortBy === 'random') {
      return [Database.sequelize.random()]
    }
    return []
  },

  clearCountCache(model, hook) {
    Logger.debug(`[LibraryItemsPodcastFilters] ${model}.${hook}: Clearing count cache`)
    countCache.clear()
  },

  async findAndCountAll(findOptions, model, limit, offset, useCountCache) {
    if (useCountCache) {
      const countCacheKey = stringifySequelizeQuery(findOptions)
      Logger.debug(`[LibraryItemsPodcastFilters] countCacheKey: ${countCacheKey}`)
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
   * Get library items for podcast media type using filter and sort
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {[string]} filterGroup
   * @param {[string]} filterValue
   * @param {string} sortBy
   * @param {string} sortDesc
   * @param {string[]} include
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<{ libraryItems: import('../../models/LibraryItem')[], count: number }>}
   */
  async getFilteredLibraryItems(libraryId, user, filterGroup, filterValue, sortBy, sortDesc, include, limit, offset) {
    const includeRSSFeed = include.includes('rssfeed')
    const includeNumEpisodesIncomplete = include.includes('numepisodesincomplete')

    const libraryItemWhere = {
      libraryId
    }
    const libraryItemIncludes = []
    if (filterGroup === 'feed-open' || includeRSSFeed) {
      const rssFeedRequired = filterGroup === 'feed-open'
      libraryItemIncludes.push({
        model: Database.feedModel,
        required: rssFeedRequired,
        separate: !rssFeedRequired
      })
    }
    if (filterGroup === 'issues') {
      libraryItemWhere[Sequelize.Op.or] = [
        {
          isMissing: true
        },
        {
          isInvalid: true
        }
      ]
    } else if (filterGroup === 'recent') {
      libraryItemWhere['createdAt'] = {
        [Sequelize.Op.gte]: new Date(new Date() - 60 * 24 * 60 * 60 * 1000) // 60 days ago
      }
    }

    const podcastIncludes = []

    let { mediaWhere, replacements } = this.getMediaGroupQuery(filterGroup, filterValue)
    replacements.userId = user.id

    const podcastWhere = []
    if (Object.keys(mediaWhere).length) podcastWhere.push(mediaWhere)

    const userPermissionPodcastWhere = this.getUserPermissionPodcastWhereQuery(user)
    replacements = { ...replacements, ...userPermissionPodcastWhere.replacements }
    podcastWhere.push(...userPermissionPodcastWhere.podcastWhere)

    const findOptions = {
      where: podcastWhere,
      replacements,
      distinct: true,
      attributes: {
        include: [...podcastIncludes]
      },
      include: [
        {
          model: Database.libraryItemModel,
          required: true,
          where: libraryItemWhere,
          include: libraryItemIncludes
        }
      ],
      order: this.getOrder(sortBy, sortDesc),
      subQuery: false
    }

    const findAndCountAll = process.env.QUERY_PROFILING ? profile(this.findAndCountAll) : this.findAndCountAll

    const { rows: podcasts, count } = await findAndCountAll(findOptions, Database.podcastModel, limit, offset, !filterGroup && !userPermissionPodcastWhere.podcastWhere.length)

    const libraryItems = podcasts.map((podcastExpanded) => {
      const libraryItem = podcastExpanded.libraryItem
      const podcast = podcastExpanded

      delete podcast.libraryItem

      if (libraryItem.feeds?.length) {
        libraryItem.rssFeed = libraryItem.feeds[0]
      }

      if (includeNumEpisodesIncomplete) {
        const numEpisodesComplete = user.mediaProgresses.reduce((acc, mp) => {
          if (mp.podcastId === podcast.id && mp.isFinished) {
            acc += 1
          }
          return acc
        }, 0)
        libraryItem.numEpisodesIncomplete = podcast.numEpisodes - numEpisodesComplete
      }

      libraryItem.media = podcast

      return libraryItem
    })

    return {
      libraryItems,
      count
    }
  },

  /**
   * Get podcast episodes filtered and sorted
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {[string]} filterGroup
   * @param {[string]} filterValue
   * @param {string} sortBy
   * @param {string} sortDesc
   * @param {number} limit
   * @param {number} offset
   * @param {boolean} isHomePage for home page shelves
   * @returns {Promise<{ libraryItems: import('../../models/LibraryItem')[], count: number }>}
   */
  async getFilteredPodcastEpisodes(libraryId, user, filterGroup, filterValue, sortBy, sortDesc, limit, offset, isHomePage = false) {
    if (sortBy === 'progress' && filterGroup !== 'progress') {
      Logger.warn('Cannot sort podcast episodes by progress without filtering by progress')
      sortBy = 'createdAt'
    }

    const podcastEpisodeIncludes = []
    let podcastEpisodeWhere = {}
    let libraryItemWhere = {
      libraryId
    }
    if (filterGroup === 'progress') {
      const mediaProgressWhere = {
        userId: user.id
      }
      // Respect hide from continue listening for home page shelf
      if (isHomePage) {
        mediaProgressWhere.hideFromContinueListening = false
      }
      podcastEpisodeIncludes.push({
        model: Database.mediaProgressModel,
        where: mediaProgressWhere,
        attributes: ['id', 'isFinished', 'currentTime', 'updatedAt']
      })

      if (filterValue === 'in-progress') {
        podcastEpisodeWhere = [
          {
            '$mediaProgresses.isFinished$': false
          },
          {
            '$mediaProgresses.currentTime$': {
              [Sequelize.Op.gt]: 0
            }
          }
        ]
      } else if (filterValue === 'finished') {
        podcastEpisodeWhere['$mediaProgresses.isFinished$'] = true
      }
    } else if (filterGroup === 'recent') {
      podcastEpisodeWhere['createdAt'] = {
        [Sequelize.Op.gte]: new Date(new Date() - 60 * 24 * 60 * 60 * 1000) // 60 days ago
      }
    }

    const podcastEpisodeOrder = []
    if (sortBy === 'createdAt') {
      podcastEpisodeOrder.push(['createdAt', sortDesc ? 'DESC' : 'ASC'])
    } else if (sortBy === 'progress') {
      podcastEpisodeOrder.push([Sequelize.literal('mediaProgresses.updatedAt'), sortDesc ? 'DESC' : 'ASC'])
    }

    const userPermissionPodcastWhere = this.getUserPermissionPodcastWhereQuery(user)

    const findOptions = {
      where: podcastEpisodeWhere,
      replacements: userPermissionPodcastWhere.replacements,
      include: [
        {
          model: Database.podcastModel,
          required: true,
          where: userPermissionPodcastWhere.podcastWhere,
          include: [
            {
              model: Database.libraryItemModel,
              required: true,
              where: libraryItemWhere
            }
          ]
        },
        ...podcastEpisodeIncludes
      ],
      subQuery: false,
      order: podcastEpisodeOrder
    }

    const findAndCountAll = process.env.QUERY_PROFILING ? profile(this.findAndCountAll) : this.findAndCountAll

    const { rows: podcastEpisodes, count } = await findAndCountAll(findOptions, Database.podcastEpisodeModel, limit, offset, !filterGroup && !userPermissionPodcastWhere.podcastWhere.length)

    const libraryItems = podcastEpisodes.map((ep) => {
      const libraryItem = ep.podcast.libraryItem
      const podcast = ep.podcast
      delete podcast.libraryItem
      libraryItem.media = podcast

      libraryItem.recentEpisode = ep.toOldJSON(libraryItem.id)
      return libraryItem
    })

    return {
      libraryItems,
      count
    }
  },

  /**
   * Search podcasts
   * @param {import('../../models/User')} user
   * @param {import('../../models/Library')} library
   * @param {string} query
   * @param {number} limit
   * @param {number} offset
   * @returns {{podcast:object[], tags:object[]}}
   */
  async search(user, library, query, limit, offset) {
    const userPermissionPodcastWhere = this.getUserPermissionPodcastWhereQuery(user)

    const textSearchQuery = await Database.createTextSearchQuery(query)

    const matchTitle = textSearchQuery.matchExpression('podcast.title')
    const matchAuthor = textSearchQuery.matchExpression('podcast.author')

    // Search title, author, itunesId, itunesArtistId
    const podcasts = await Database.podcastModel.findAll({
      where: [
        {
          [Sequelize.Op.or]: [
            Sequelize.literal(matchTitle),
            Sequelize.literal(matchAuthor),
            {
              itunesId: {
                [Sequelize.Op.substring]: query
              }
            },
            {
              itunesArtistId: {
                [Sequelize.Op.substring]: query
              }
            }
          ]
        },
        ...userPermissionPodcastWhere.podcastWhere
      ],
      replacements: userPermissionPodcastWhere.replacements,
      include: [
        {
          model: Database.libraryItemModel,
          where: {
            libraryId: library.id
          }
        }
      ],
      subQuery: false,
      distinct: true,
      limit,
      offset
    })

    const itemMatches = []

    for (const podcast of podcasts) {
      const libraryItem = podcast.libraryItem
      delete podcast.libraryItem
      libraryItem.media = podcast
      libraryItem.media.podcastEpisodes = []
      itemMatches.push({
        libraryItem: libraryItem.toOldJSONExpanded()
      })
    }

    // Search podcast episode title
    const podcastEpisodes = await Database.podcastEpisodeModel.findAll({
      where: [
        Sequelize.literal(textSearchQuery.matchExpression('podcastEpisode.title')),
        {
          '$podcast.libraryItem.libraryId$': library.id
        }
      ],
      replacements: userPermissionPodcastWhere.replacements,
      include: [
        {
          model: Database.podcastModel,
          where: [...userPermissionPodcastWhere.podcastWhere],
          include: [
            {
              model: Database.libraryItemModel
            }
          ]
        }
      ],
      distinct: true,
      offset,
      limit
    })
    const episodeMatches = []
    for (const episode of podcastEpisodes) {
      const libraryItem = episode.podcast.libraryItem
      libraryItem.media = episode.podcast
      libraryItem.media.podcastEpisodes = []
      const oldPodcastEpisodeJson = episode.toOldJSONExpanded(libraryItem.id)
      const libraryItemJson = libraryItem.toOldJSONExpanded()
      libraryItemJson.recentEpisode = oldPodcastEpisodeJson
      episodeMatches.push({
        libraryItem: libraryItemJson
      })
    }

    const matchJsonValue = textSearchQuery.matchExpression('json_each.value')
    const podcastRestriction = buildMediaRestrictionSql(user, { mediaAlias: 'p', mediaType: 'podcast', libraryItemIdExpr: 'li.id' })
    const podcastRestrictionClause = podcastRestriction.sql ? ` AND ${podcastRestriction.sql}` : ''

    // Search tags
    const tagMatches = []
    const [tagResults] = await Database.sequelize.query(`SELECT value, count(*) AS numItems FROM podcasts p, libraryItems li, json_each(p.tags) WHERE json_valid(p.tags) AND ${matchJsonValue} AND p.id = li.mediaId AND li.libraryId = :libraryId${podcastRestrictionClause} GROUP BY value ORDER BY numItems DESC LIMIT :limit OFFSET :offset;`, {
      replacements: {
        libraryId: library.id,
        limit,
        offset,
        ...podcastRestriction.replacements
      },
      raw: true
    })
    for (const row of tagResults) {
      tagMatches.push({
        name: row.value,
        numItems: row.numItems
      })
    }

    // Search genres
    const genreMatches = []
    const [genreResults] = await Database.sequelize.query(`SELECT value, count(*) AS numItems FROM podcasts p, libraryItems li, json_each(p.genres) WHERE json_valid(p.genres) AND ${matchJsonValue} AND p.id = li.mediaId AND li.libraryId = :libraryId${podcastRestrictionClause} GROUP BY value ORDER BY numItems DESC LIMIT :limit OFFSET :offset;`, {
      replacements: {
        libraryId: library.id,
        limit,
        offset,
        ...podcastRestriction.replacements
      },
      raw: true
    })
    for (const row of genreResults) {
      genreMatches.push({
        name: row.value,
        numItems: row.numItems
      })
    }

    return {
      podcast: itemMatches,
      tags: tagMatches,
      genres: genreMatches,
      episodes: episodeMatches
    }
  },

  /**
   * Most recent podcast episodes not finished
   * @param {import('../../models/User')} user
   * @param {import('../../models/Library')} library
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<object[]>}
   */
  async getRecentEpisodes(user, library, limit, offset) {
    const userPermissionPodcastWhere = this.getUserPermissionPodcastWhereQuery(user)

    const findOptions = {
      where: {
        '$mediaProgresses.isFinished$': {
          [Sequelize.Op.or]: [null, false]
        }
      },
      replacements: userPermissionPodcastWhere.replacements,
      include: [
        {
          model: Database.podcastModel,
          where: userPermissionPodcastWhere.podcastWhere,
          required: true,
          include: {
            model: Database.libraryItemModel,
            where: {
              libraryId: library.id
            }
          }
        },
        {
          model: Database.mediaProgressModel,
          where: {
            userId: user.id
          },
          required: false
        }
      ],
      order: [['publishedAt', 'DESC']],
      subQuery: false,
      limit,
      offset
    }

    const findtAll = process.env.QUERY_PROFILING ? profile(Database.podcastEpisodeModel.findAll.bind(Database.podcastEpisodeModel)) : Database.podcastEpisodeModel.findAll.bind(Database.podcastEpisodeModel)

    const episodes = await findtAll(findOptions)

    const episodeResults = episodes.map((ep) => {
      ep.podcast.podcastEpisodes = [] // Not needed
      const oldPodcastJson = ep.podcast.toOldJSON(ep.podcast.libraryItem.id)

      const oldPodcastEpisodeJson = ep.toOldJSONExpanded(ep.podcast.libraryItem.id)

      oldPodcastEpisodeJson.podcast = oldPodcastJson
      oldPodcastEpisodeJson.libraryId = ep.podcast.libraryItem.libraryId
      return oldPodcastEpisodeJson
    })

    return episodeResults
  },

  /**
   * Get stats for podcast library
   * @param {string} libraryId
   * @returns {Promise<{ totalSize:number, totalDuration:number, numAudioFiles:number, totalItems:number}>}
   */
  async getPodcastLibraryStats(libraryId) {
    const [sizeResults] = await Database.sequelize.query(`SELECT SUM(li.size) AS totalSize FROM libraryItems li WHERE li.mediaType = "podcast" AND li.libraryId = :libraryId;`, {
      replacements: {
        libraryId
      }
    })
    const [statResults] = await Database.sequelize.query(`SELECT SUM(json_extract(pe.audioFile, '$.duration')) AS totalDuration, COUNT(DISTINCT(li.id)) AS totalItems, COUNT(pe.id) AS numAudioFiles FROM libraryItems li, podcasts p LEFT OUTER JOIN podcastEpisodes pe ON pe.podcastId = p.id WHERE p.id = li.mediaId AND li.libraryId = :libraryId;`, {
      replacements: {
        libraryId
      }
    })
    return {
      totalDuration: statResults?.[0]?.totalDuration || 0,
      numAudioFiles: statResults?.[0]?.numAudioFiles || 0,
      totalItems: statResults?.[0]?.totalItems || 0,
      totalSize: sizeResults?.[0]?.totalSize || 0
    }
  },

  /**
   * Genres with num podcasts
   * @param {string} libraryId
   * @returns {{genre:string, count:number}[]}
   */
  async getGenresWithCount(libraryId) {
    const genres = []
    const [genreResults] = await Database.sequelize.query(`SELECT value, count(*) AS numItems FROM podcasts p, libraryItems li, json_each(p.genres) WHERE json_valid(p.genres) AND p.id = li.mediaId AND li.libraryId = :libraryId GROUP BY value ORDER BY numItems DESC;`, {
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
   * Get longest podcasts in library
   * @param {string} libraryId
   * @param {number} limit
   * @returns {Promise<{ id:string, title:string, duration:number }[]>}
   */
  async getLongestPodcasts(libraryId, limit) {
    const podcasts = await Database.podcastModel.findAll({
      attributes: ['id', 'title', [Sequelize.literal(`(SELECT SUM(json_extract(pe.audioFile, '$.duration')) FROM podcastEpisodes pe WHERE pe.podcastId = podcast.id)`), 'duration']],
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
    return podcasts.map((podcast) => {
      return {
        id: podcast.libraryItem.id,
        title: podcast.title,
        duration: podcast.dataValues.duration
      }
    })
  },

  /**
   * 2-step distinct ID selection + hydration for custom dynamic Podcast Home shelves.
   *
   * @param {string} libraryId
   * @param {import('../../models/User')} user
   * @param {object} shelfConfig
   * @param {string[]} include
   * @param {number} defaultLimit
   * @returns {Promise<{ libraryItems: import('../../models/LibraryItem')[], count: number }>}
   */
  async getPodcastsForCustomShelf(libraryId, user, shelfConfig, include = [], defaultLimit = 12) {
    const filter = shelfConfig?.filter || {}
    const limit = Math.max(1, Math.min(50, Number(shelfConfig?.limit) || defaultLimit || 12))
    const sortBy = shelfConfig?.sortBy || 'addedAt'
    const dir = shelfConfig?.sortDesc === false ? 'ASC' : 'DESC'

    const userPermissionPodcastWhere = this.getUserPermissionPodcastWhereQuery(user)
    const podcastWhere = [...userPermissionPodcastWhere.podcastWhere]
    const replacements = { ...userPermissionPodcastWhere.replacements }

    const step1Includes = [
      {
        model: Database.libraryItemModel,
        required: true,
        attributes: [],
        where: { libraryId }
      }
    ]

    if (Array.isArray(filter.genres) && filter.genres.length) {
      replacements.filterGenres = filter.genres
      if (filter.genresMatch === 'all') {
        replacements.filterGenresCount = filter.genres.length
        podcastWhere.push(Sequelize.literal(`(COALESCE(json_valid(podcast.genres), 0) = 1 AND (SELECT count(DISTINCT json_each.value) FROM json_each(podcast.genres) WHERE json_each.value IN (:filterGenres)) = :filterGenresCount)`))
      } else {
        podcastWhere.push(Sequelize.literal(`(COALESCE(json_valid(podcast.genres), 0) = 1 AND EXISTS (SELECT 1 FROM json_each(podcast.genres) WHERE json_each.value IN (:filterGenres)))`))
      }
    }

    if (Array.isArray(filter.tags) && filter.tags.length) {
      replacements.filterTags = filter.tags
      if (filter.tagsMatch === 'all') {
        replacements.filterTagsCount = filter.tags.length
        podcastWhere.push(Sequelize.literal(`(COALESCE(json_valid(podcast.tags), 0) = 1 AND (SELECT count(DISTINCT json_each.value) FROM json_each(podcast.tags) WHERE json_each.value IN (:filterTags)) = :filterTagsCount)`))
      } else {
        podcastWhere.push(Sequelize.literal(`(COALESCE(json_valid(podcast.tags), 0) = 1 AND EXISTS (SELECT 1 FROM json_each(podcast.tags) WHERE json_each.value IN (:filterTags)))`))
      }
    }

    if (filter.explicit === true) {
      podcastWhere.push({ explicit: true })
    } else if (filter.explicit === false) {
      podcastWhere.push(Sequelize.literal(`(podcast.explicit = 0 OR podcast.explicit IS NULL)`))
    }

    // Operator-based Filter Rules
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

        if (field === 'genre' || field === 'tag') {
          const col = field === 'genre' ? 'podcast.genres' : 'podcast.tags'
          const subq = `EXISTS (SELECT 1 FROM json_each(${col}) WHERE ${cmpExpr('CAST(json_each.value AS TEXT)')})`
          if (isNegated) {
            rulePredicates.push(Sequelize.literal(`(${col} IS NULL OR COALESCE(json_valid(${col}), 0) = 0 OR NOT ${subq})`))
          } else {
            rulePredicates.push(Sequelize.literal(`(COALESCE(json_valid(${col}), 0) = 1 AND ${subq})`))
          }
        } else if (field === 'author' || field === 'title' || field === 'language') {
          const col = field === 'author' ? 'podcast.author' : field === 'title' ? 'podcast.title' : 'podcast.language'
          if (isLike) {
            rulePredicates.push(Sequelize.literal(`LOWER(COALESCE(${col}, '')) ${isNegated ? 'NOT LIKE' : 'LIKE'} :${paramKey} ESCAPE '\\'`))
          } else {
            rulePredicates.push(Sequelize.literal(`LOWER(COALESCE(${col}, '')) ${isNegated ? '!=' : '='} :${paramKey}`))
          }
        }
      })

      if (rulePredicates.length === 1) {
        podcastWhere.push(rulePredicates[0])
      } else if (rulePredicates.length > 1) {
        if (filter.rulesMatch === 'any') {
          podcastWhere.push({ [Sequelize.Op.or]: rulePredicates })
        } else {
          podcastWhere.push({ [Sequelize.Op.and]: rulePredicates })
        }
      }
    }

    let order = [[Sequelize.literal(`libraryItem.createdAt ${dir}`)]]
    if (sortBy === 'title') {
      const titleCol = global.ServerSettings?.sortingIgnorePrefix ? 'libraryItem.titleIgnorePrefix' : 'libraryItem.title'
      order = [[Sequelize.literal(`${titleCol} COLLATE NOCASE ${dir}`)]]
    } else if (sortBy === 'author') {
      order = [[Sequelize.literal(`podcast.author COLLATE NOCASE ${dir}`)]]
    } else if (sortBy === 'numEpisodes') {
      order = [[Sequelize.literal(`(SELECT count(*) FROM podcastEpisodes pe WHERE pe.podcastId = podcast.id) ${dir}`)]]
    } else if (sortBy === 'random') {
      order = Database.sequelize.random()
    }

    const whereClause = podcastWhere.length ? { [Sequelize.Op.and]: podcastWhere } : {}
    const [selection, count] = await Promise.all([
      Database.podcastModel.findAll({
        attributes: ['id'],
        where: whereClause,
        replacements,
        include: step1Includes,
        order,
        limit,
        subQuery: false
      }),
      Database.podcastModel.count({
        where: whereClause,
        replacements,
        include: step1Includes,
        distinct: true,
        col: 'id'
      })
    ])

    const selectedIds = selection.map((p) => p.id).filter(Boolean)
    if (!selectedIds.length) {
      return { libraryItems: [], count: 0 }
    }

    const libraryItemIncludes = []
    if (include?.includes('rssfeed')) {
      libraryItemIncludes.push({ model: Database.feedModel })
    }

    const podcasts = await Database.podcastModel.findAll({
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
          model: Database.podcastEpisodeModel,
          attributes: ['id', 'audioFile'],
          separate: true
        }
      ],
      subQuery: false
    })

    const podcastsById = new Map(podcasts.map((p) => [p.id, p]))
    const ordered = selectedIds.map((id) => podcastsById.get(id)).filter(Boolean)

    const libraryItems = ordered.map((podcastExpanded) => {
      const libraryItem = podcastExpanded.libraryItem
      const podcast = podcastExpanded
      delete podcast.libraryItem
      libraryItem.media = podcast
      if (libraryItem.feeds?.length) {
        libraryItem.rssFeed = libraryItem.feeds[0]
      }
      return libraryItem
    })

    return { libraryItems, count }
  }
}
