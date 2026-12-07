const axios = require('axios').default
const Logger = require('../Logger')
const { isValidASIN } = require('../utils/index')

const REGION_TLD_MAP = {
  us: '.com',
  ca: '.ca',
  uk: '.co.uk',
  au: '.com.au',
  fr: '.fr',
  de: '.de',
  jp: '.co.jp',
  it: '.it',
  in: '.in',
  es: '.es'
}

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days
const BATCH_SIZE = 50
const REQUEST_TIMEOUT_MS = 10000
const MIN_REQUEST_INTERVAL_MS = 200

class AudibleRatingProvider {
  constructor() {
    this._lastRequestAt = 0
    this._queue = Promise.resolve()
  }

  /**
   * Resolve an Audible region code from a library's provider string (e.g. 'audible.uk' -> 'uk').
   * Defaults to 'us'.
   *
   * @param {string} [provider]
   * @returns {string}
   */
  resolveRegionFromProvider(provider) {
    if (!provider || typeof provider !== 'string') return 'us'
    const lower = provider.toLowerCase().trim()
    if (lower.startsWith('audible.')) {
      const reg = lower.slice('audible.'.length)
      if (REGION_TLD_MAP[reg]) return reg
    }
    return 'us'
  }

  /**
   * Normalize and validate an ASIN string.
   *
   * @param {string} asin
   * @returns {string|null}
   */
  normalizeAsin(asin) {
    if (!asin || typeof asin !== 'string') return null
    const cleaned = asin.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
    if (!cleaned || !isValidASIN(cleaned)) return null
    return cleaned
  }

  /**
   * Check whether a cached rating object is still within TTL.
   *
   * @param {Object|null|undefined} ratingObj
   * @param {number} [ttlMs]
   * @returns {boolean}
   */
  isCacheFresh(ratingObj, ttlMs = DEFAULT_TTL_MS) {
    if (!ratingObj || typeof ratingObj !== 'object') return false
    if (typeof ratingObj.fetchedAt !== 'number') return false
    return Date.now() - ratingObj.fetchedAt < ttlMs
  }

  /**
   * Decode HTML entities (Audible delivers review text entity-escaped) and
   * convert <br> tags to newlines while stripping any remaining HTML tags
   * so review text renders safely as plain text.
   *
   * @param {string} text
   * @returns {string}
   */
  decodeReviewText(text) {
    if (!text || typeof text !== 'string') return ''
    const decoded = text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&#(\d+);/g, (_, num) => {
        const code = parseInt(num, 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : ''
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = parseInt(hex, 16)
        return Number.isFinite(code) ? String.fromCodePoint(code) : ''
      })
      .replace(/&amp;/g, '&')

    return decoded
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }

  /**
   * Parse an Audible catalog product payload into our compact rating object.
   *
   * @param {Object} product
   * @param {string} region
   * @returns {Object|null}
   */
  parseProductRating(product, region = 'us') {
    if (!product || typeof product !== 'object') return null
    const rating = product.rating
    const overall = rating?.overall_distribution
    const avg = Number(overall?.average_rating)
    const numRatings = Number(overall?.num_ratings)
    if (!Number.isFinite(avg) || avg <= 0 || !Number.isFinite(numRatings) || numRatings <= 0) {
      return null
    }

    const tld = REGION_TLD_MAP[region] || '.com'
    const asin = this.normalizeAsin(product.asin) || product.asin || null
    const perfAvg = Number(rating?.performance_distribution?.average_rating)
    const storyAvg = Number(rating?.story_distribution?.average_rating)

    const distribution = {
      1: Number(overall?.num_one_star_ratings) || 0,
      2: Number(overall?.num_two_star_ratings) || 0,
      3: Number(overall?.num_three_star_ratings) || 0,
      4: Number(overall?.num_four_star_ratings) || 0,
      5: Number(overall?.num_five_star_ratings) || 0
    }
    const hasDistribution = Object.values(distribution).some((c) => c > 0)

    return {
      asin,
      region,
      averageRating: Math.round(avg * 100) / 100,
      numRatings,
      numReviews: Number(rating?.num_reviews) || 0,
      distribution: hasDistribution ? distribution : null,
      performanceRating: Number.isFinite(perfAvg) && perfAvg > 0 ? Math.round(perfAvg * 100) / 100 : null,
      storyRating: Number.isFinite(storyAvg) && storyAvg > 0 ? Math.round(storyAvg * 100) / 100 : null,
      audibleUrl: asin ? `https://www.audible${tld}/pd/${asin}` : null,
      fetchedAt: Date.now()
    }
  }

  /**
   * Throttle outgoing Audible API calls to stay well below rate limits.
   *
   * @template T
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  _enqueue(fn) {
    const run = async () => {
      const wait = MIN_REQUEST_INTERVAL_MS - (Date.now() - this._lastRequestAt)
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait))
      }
      this._lastRequestAt = Date.now()
      return fn()
    }
    const result = this._queue.then(run, run)
    this._queue = result.catch(() => {})
    return result
  }

  /**
   * Execute a throttled GET request against Audible's anonymous catalog API with single 429 retry.
   *
   * @param {string} url
   * @returns {Promise<Object|null>}
   */
  async _getJson(url) {
    const attempt = async (retryOn429) => {
      try {
        const res = await this._enqueue(() =>
          axios.get(url, {
            timeout: REQUEST_TIMEOUT_MS,
            validateStatus: () => true
          })
        )
        if (res.status === 404 || res.status === 400) {
          return null
        }
        if (res.status === 429 && retryOn429) {
          const retryAfterSec = parseInt(res.headers?.['retry-after'], 10)
          const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? Math.min(retryAfterSec * 1000, 10000) : 2000
          Logger.warn(`[AudibleRatingProvider] Rate limited (429), retrying in ${delayMs}ms`)
          await new Promise((resolve) => setTimeout(resolve, delayMs))
          return attempt(false)
        }
        if (res.status < 200 || res.status >= 300) {
          Logger.warn(`[AudibleRatingProvider] Audible API returned HTTP ${res.status} for ${url}`)
          return null
        }
        return res.data || null
      } catch (error) {
        Logger.warn(`[AudibleRatingProvider] Request failed for ${url}: ${error.message}`)
        return null
      }
    }
    return attempt(true)
  }

  /**
   * Fetch Audible rating info for a single ASIN.
   *
   * @param {string} asin
   * @param {string} [region='us']
   * @returns {Promise<Object|null>}
   */
  async fetchRating(asin, region = 'us') {
    const normalized = this.normalizeAsin(asin)
    if (!normalized) return null

    const safeRegion = REGION_TLD_MAP[region] ? region : 'us'
    const tld = REGION_TLD_MAP[safeRegion]
    const url = `https://api.audible${tld}/1.0/catalog/products/${encodeURIComponent(normalized)}?response_groups=rating`
    const data = await this._getJson(url)
    if (!data?.product) return null

    return this.parseProductRating(data.product, safeRegion)
  }

  /**
   * Batch-fetch Audible ratings for up to N ASINs (50 per Audible API request).
   *
   * @param {string[]} asins
   * @param {string} [region='us']
   * @returns {Promise<Map<string, Object>>} Map of normalized ASIN -> rating object
   */
  async fetchRatingsBatch(asins, region = 'us') {
    const results = new Map()
    if (!Array.isArray(asins) || !asins.length) return results

    const safeRegion = REGION_TLD_MAP[region] ? region : 'us'
    const tld = REGION_TLD_MAP[safeRegion]
    const uniqueAsins = [...new Set(asins.map((a) => this.normalizeAsin(a)).filter(Boolean))]

    for (let i = 0; i < uniqueAsins.length; i += BATCH_SIZE) {
      const chunk = uniqueAsins.slice(i, i + BATCH_SIZE)
      const url = `https://api.audible${tld}/1.0/catalog/products?asins=${encodeURIComponent(chunk.join(','))}&response_groups=rating`
      const data = await this._getJson(url)
      const products = Array.isArray(data?.products) ? data.products : []
      for (const product of products) {
        const parsed = this.parseProductRating(product, safeRegion)
        if (parsed?.asin) {
          results.set(parsed.asin, parsed)
        }
      }
    }
    return results
  }

  /**
   * Fetch top helpful Audible customer reviews for an ASIN on demand.
   *
   * @param {string} asin
   * @param {string} [region='us']
   * @param {number} [limit=10]
   * @returns {Promise<Array<Object>>}
   */
  async fetchReviews(asin, region = 'us', limit = 10) {
    const normalized = this.normalizeAsin(asin)
    if (!normalized) return []

    const safeRegion = REGION_TLD_MAP[region] ? region : 'us'
    const tld = REGION_TLD_MAP[safeRegion]
    const safeLimit = Math.max(1, Math.min(25, Number(limit) || 10))
    const url = `https://api.audible${tld}/1.0/catalog/products/${encodeURIComponent(normalized)}/reviews?num_results=${safeLimit}&sort_by=MostHelpful`
    const data = await this._getJson(url)
    const rawReviews = Array.isArray(data?.customer_reviews) ? data.customer_reviews : []

    const reviews = []
    for (const r of rawReviews) {
      const body = this.decodeReviewText(r?.body)
      if (!body) continue
      const overall = Number(r?.ratings?.overall_rating)
      const perf = Number(r?.ratings?.performance_rating)
      const story = Number(r?.ratings?.story_rating)
      reviews.push({
        author: this.decodeReviewText(r?.author_name) || 'Audible Listener',
        title: this.decodeReviewText(r?.title) || null,
        body,
        overallRating: Number.isFinite(overall) && overall > 0 ? overall : null,
        performanceRating: Number.isFinite(perf) && perf > 0 ? perf : null,
        storyRating: Number.isFinite(story) && story > 0 ? story : null,
        submissionDate: r?.submission_date || null,
        helpfulCount: Number(r?.review_content_scores?.num_helpful_votes) || 0
      })
    }
    return reviews
  }
}

module.exports = new AudibleRatingProvider()
