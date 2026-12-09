const Sequelize = require('sequelize')
const Database = require('../../Database')
const { buildMediaRestrictionSql } = require('../parentalControls')

module.exports = {
  /**
   * Get authors total count
   *
   * @param {string} libraryId
   * @returns {Promise<number>} count
   */
  async getAuthorsTotalCount(libraryId) {
    const authorsCount = await Database.authorModel.count({
      where: {
        libraryId: libraryId
      }
    })
    return authorsCount
  },

  /**
   * Get authors with count of num books
   *
   * @param {string} libraryId
   * @param {number} limit
   * @returns {Promise<{id:string, name:string, count:number}>}
   */
  async getAuthorsWithCount(libraryId, limit) {
    const authors = await Database.bookAuthorModel.findAll({
      include: [
        {
          model: Database.authorModel,
          as: 'author', // Use the correct alias as defined in your associations
          attributes: ['name'],
          where: {
            libraryId: libraryId
          }
        }
      ],
      attributes: ['authorId', [Sequelize.fn('COUNT', Sequelize.col('authorId')), 'count']],
      group: ['authorId', 'author.id'], // Include 'author.id' to satisfy GROUP BY with JOIN
      order: [[Sequelize.literal('count'), 'DESC']],
      limit: limit
    })
    return authors.map((au) => {
      return {
        id: au.authorId,
        name: au.author.name,
        count: au.get('count') // Use get method to access aliased attributes
      }
    })
  },

  /**
   * Search authors (scoped to books accessible by user when user has restrictions)
   *
   * @param {string} libraryId
   * @param {Database.TextQuery} query
   * @param {number} limit
   * @param {number} offset
   * @param {import('../../models/User')|null} [user=null]
   * @returns {Promise<Object[]>} oldAuthor with numBooks
   */
  async search(libraryId, query, limit, offset, user = null) {
    const matchAuthor = query.matchExpression('name')
    const restriction = user ? buildMediaRestrictionSql(user, { mediaAlias: 'b', mediaType: 'book' }) : { sql: null, replacements: {} }

    const whereClauses = [Sequelize.literal(matchAuthor), { libraryId }]
    let numBooksSql = '(SELECT count(*) FROM bookAuthors ba WHERE ba.authorId = author.id)'
    if (restriction.sql) {
      numBooksSql = `(SELECT count(*) FROM bookAuthors ba INNER JOIN books b ON b.id = ba.bookId WHERE ba.authorId = author.id AND ${restriction.sql})`
      if (!user.isAdminOrUp) {
        whereClauses.push(Sequelize.literal(`EXISTS (SELECT 1 FROM bookAuthors ba INNER JOIN books b ON b.id = ba.bookId WHERE ba.authorId = author.id AND ${restriction.sql})`))
      }
    }

    const authors = await Database.authorModel.findAll({
      where: {
        [Sequelize.Op.and]: whereClauses
      },
      attributes: {
        include: [[Sequelize.literal(numBooksSql), 'numBooks']]
      },
      replacements: restriction.replacements,
      limit,
      offset
    })
    const authorMatches = []
    for (const author of authors) {
      const oldAuthor = author.toOldJSONExpanded(Number(author.dataValues.numBooks) || 0)
      authorMatches.push(oldAuthor)
    }
    return authorMatches
  }
}
