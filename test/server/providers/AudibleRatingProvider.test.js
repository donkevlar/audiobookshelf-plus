const { expect } = require('chai')
const sinon = require('sinon')
const axios = require('axios').default

const AudibleRatingProvider = require('../../../server/providers/AudibleRatingProvider')
const ServerSettings = require('../../../server/objects/settings/ServerSettings')

describe('AudibleRatingProvider', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('resolves Audible region codes from library provider strings', function () {
    expect(AudibleRatingProvider.resolveRegionFromProvider('audible.uk')).to.equal('uk')
    expect(AudibleRatingProvider.resolveRegionFromProvider('audible.ca')).to.equal('ca')
    expect(AudibleRatingProvider.resolveRegionFromProvider('audible.de')).to.equal('de')
    expect(AudibleRatingProvider.resolveRegionFromProvider('audible')).to.equal('us')
    expect(AudibleRatingProvider.resolveRegionFromProvider('google')).to.equal('us')
    expect(AudibleRatingProvider.resolveRegionFromProvider(null)).to.equal('us')
  })

  it('normalizes valid ASINs and rejects invalid ones', function () {
    expect(AudibleRatingProvider.normalizeAsin('b08g9prs1k')).to.equal('B08G9PRS1K')
    expect(AudibleRatingProvider.normalizeAsin(' B08G9PRS1K ')).to.equal('B08G9PRS1K')
    expect(AudibleRatingProvider.normalizeAsin('not-an-asin')).to.be.null
    expect(AudibleRatingProvider.normalizeAsin('')).to.be.null
  })

  it('parses Audible catalog product ratings with star distribution and sub-ratings', function () {
    const parsed = AudibleRatingProvider.parseProductRating(
      {
        asin: 'B08G9PRS1K',
        rating: {
          num_reviews: 4512,
          overall_distribution: {
            average_rating: 4.864,
            num_ratings: 142890,
            num_one_star_ratings: 500,
            num_two_star_ratings: 890,
            num_three_star_ratings: 3500,
            num_four_star_ratings: 18000,
            num_five_star_ratings: 120000
          },
          performance_distribution: { average_rating: 4.91 },
          story_distribution: { average_rating: 4.83 }
        }
      },
      'uk'
    )

    expect(parsed).to.exist
    expect(parsed.asin).to.equal('B08G9PRS1K')
    expect(parsed.region).to.equal('uk')
    expect(parsed.averageRating).to.equal(4.86)
    expect(parsed.numRatings).to.equal(142890)
    expect(parsed.numReviews).to.equal(4512)
    expect(parsed.performanceRating).to.equal(4.91)
    expect(parsed.storyRating).to.equal(4.83)
    expect(parsed.audibleUrl).to.equal('https://www.audible.co.uk/pd/B08G9PRS1K')
    expect(parsed.distribution).to.deep.equal({
      1: 500,
      2: 890,
      3: 3500,
      4: 18000,
      5: 120000
    })
    expect(AudibleRatingProvider.isCacheFresh(parsed)).to.be.true
  })

  it('returns null for products with zero ratings', function () {
    expect(
      AudibleRatingProvider.parseProductRating({
        asin: 'B08G9PRS1K',
        rating: { overall_distribution: { average_rating: 0, num_ratings: 0 } }
      })
    ).to.be.null
  })

  it('decodes Audible HTML-escaped review text safely into plain text', function () {
    const decoded = AudibleRatingProvider.decodeReviewText('Amazing &amp; thrilling!&lt;br/&gt;Don&#39;t miss it &lt;script&gt;alert(1)&lt;/script&gt;')
    expect(decoded).to.equal("Amazing & thrilling!\nDon't miss it alert(1)")
  })

  it('fetches single rating, batch ratings, and reviews from Audible catalog API', async function () {
    const getStub = sinon.stub(axios, 'get')
    getStub.onCall(0).resolves({
      status: 200,
      data: {
        product: {
          asin: 'B08G9PRS1K',
          rating: {
            num_reviews: 100,
            overall_distribution: { average_rating: 4.8, num_ratings: 2500, num_five_star_ratings: 2000 }
          }
        }
      }
    })
    getStub.onCall(1).resolves({
      status: 200,
      data: {
        products: [
          {
            asin: 'B08G9PRS1K',
            rating: { overall_distribution: { average_rating: 4.8, num_ratings: 2500 } }
          },
          {
            asin: 'B002V0QR5Q',
            rating: { overall_distribution: { average_rating: 4.7, num_ratings: 9000 } }
          }
        ]
      }
    })
    getStub.onCall(2).resolves({
      status: 200,
      data: {
        customer_reviews: [
          {
            author_name: 'Jane',
            title: 'Masterpiece',
            body: 'Loved every minute.&lt;br/&gt;Ray Porter shines.',
            ratings: { overall_rating: 5, performance_rating: 5, story_rating: 5 },
            submission_date: '2026-01-15T00:00:00Z',
            review_content_scores: { num_helpful_votes: 42 }
          }
        ]
      }
    })

    const single = await AudibleRatingProvider.fetchRating('B08G9PRS1K', 'us')
    expect(single.averageRating).to.equal(4.8)

    const batch = await AudibleRatingProvider.fetchRatingsBatch(['B08G9PRS1K', 'B002V0QR5Q'], 'us')
    expect(batch.size).to.equal(2)
    expect(batch.get('B002V0QR5Q').numRatings).to.equal(9000)

    const reviews = await AudibleRatingProvider.fetchReviews('B08G9PRS1K', 'us', 5)
    expect(reviews).to.have.lengthOf(1)
    expect(reviews[0].author).to.equal('Jane')
    expect(reviews[0].body).to.equal('Loved every minute.\nRay Porter shines.')
    expect(reviews[0].helpfulCount).to.equal(42)
  })

  it('exposes showAudibleRatings in ServerSettings with default true and patchable support', function () {
    expect(ServerSettings.patchableSettingsKeys.has('showAudibleRatings')).to.be.true
    const prevMetadata = global.MetadataPath
    global.MetadataPath = '/tmp'
    try {
      const defaults = new ServerSettings({})
      expect(defaults.showAudibleRatings).to.be.true
      expect(defaults.toJSONForBrowser().showAudibleRatings).to.be.true

      const hidden = new ServerSettings({ showAudibleRatings: false })
      expect(hidden.showAudibleRatings).to.be.false
      expect(hidden.toJSONForBrowser().showAudibleRatings).to.be.false
    } finally {
      global.MetadataPath = prevMetadata
    }
  })
})
