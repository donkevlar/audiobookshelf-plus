const { xmlToJSON } = require('../index')
const htmlSanitizer = require('../htmlSanitizer')

/**
 * @typedef MetadataCreatorObject
 * @property {string} value
 * @property {string} role
 * @property {string} fileAs
 *
 * @example
 * <dc:creator xmlns:ns0="http://www.idpf.org/2007/opf" ns0:role="aut" ns0:file-as="Steinbeck, John">John Steinbeck</dc:creator>
 * <dc:creator opf:role="aut" opf:file-as="Orwell, George">George Orwell</dc:creator>
 *
 * @param {Object} metadata
 * @returns {MetadataCreatorObject[]}
 */
function parseCreators(metadata) {
  if (!metadata['dc:creator']?.length) return null
  return metadata['dc:creator'].map((c) => {
    if (typeof c !== 'object' || !c['$'] || !c['_']) return false
    const namespace =
      Object.keys(c['$'])
        .find((key) => key.startsWith('xmlns:'))
        ?.split(':')[1] || 'opf'
    const creator = {
      value: c['_'],
      role: c['$'][`${namespace}:role`] || null,
      fileAs: c['$'][`${namespace}:file-as`] || null
    }

    const id = c['$']['id']
    if (id && metadata.meta.refines?.some((r) => r.refines === `#${id}`)) {
      const creatorMeta = metadata.meta.refines.filter((r) => r.refines === `#${id}`)
      if (creatorMeta) {
        creator.role = creatorMeta.find((r) => r.property === 'role')?.value || creator.role || null
        creator.fileAs = creatorMeta.find((r) => r.property === 'file-as')?.value || creator.fileAs || null
      }
    }

    return creator
  })
}

function fetchCreators(creators, role) {
  if (!creators?.length) return null
  return [...new Set(creators.filter((c) => c.role === role && c.value).map((c) => c.value))]
}

function fetchTagString(metadata, tag) {
  if (!metadata[tag] || !metadata[tag].length) return null
  let value = metadata[tag][0]

  /*
    EXAMPLES:

    "dc:title": [
      {
        "_": "The Quest for Character",
        "$": {
          "opf:file-as": "Quest for Character What the Story of Socrates and Alcibiades"
        }
      }
    ]

    OR

    "dc:title": [
      "The Quest for Character"
    ]
  */
  if (typeof value === 'object') value = value._
  if (typeof value !== 'string') return null
  return value
}

function fetchDate(metadata) {
  const date = fetchTagString(metadata, 'dc:date')
  if (!date) return null
  const dateSplit = date.split('-')
  if (!dateSplit.length || dateSplit[0].length !== 4 || isNaN(dateSplit[0])) return null
  return dateSplit[0]
}

function fetchPublisher(metadata) {
  return fetchTagString(metadata, 'dc:publisher')
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Extract all ISBN and ASIN identifiers from OPF <dc:identifier> elements.
 * Supports both legacy EPUB 2 opf:scheme attributes and EPUB 3 prefixed values
 * such as "audible:B094WYX4YZ", "asin:B08V4QSV6W", "urn:isbn:9780593820285",
 * ONIX codelist 5 refines, and ISBN-named ids.
 *
 * @param {Object} metadata
 * @returns {{ isbns: string[], asins: string[] }}
 */
function extractAllIdentifiers(metadata) {
  const isbns = []
  const audibleAsins = []
  const schemeAsins = []
  const otherAsins = []

  const pushUnique = (arr, val) => {
    const cleaned = typeof val === 'string' ? val.trim() : ''
    if (cleaned && !arr.includes(cleaned)) arr.push(cleaned)
  }

  const rawIdentifiers = metadata['dc:identifier']
  if (!Array.isArray(rawIdentifiers) || !rawIdentifiers.length) {
    return { isbns: [], asins: [] }
  }

  const refines = metadata.meta?.refines || []

  for (const item of rawIdentifiers) {
    let rawVal = ''
    let attrs = {}
    if (typeof item === 'string') {
      rawVal = item.trim()
    } else if (item && typeof item === 'object') {
      rawVal = typeof item._ === 'string' ? item._.trim() : ''
      attrs = item.$ || {}
    }
    if (!rawVal) continue

    const namespace =
      Object.keys(attrs)
        .find((key) => key.startsWith('xmlns:'))
        ?.split(':')[1] || 'opf'
    const scheme = (attrs[`${namespace}:scheme`] || attrs.scheme || '').trim().toLowerCase()
    const idAttr = (attrs.id || '').trim()

    const isOnixIsbn =
      !!idAttr &&
      refines.some((r) => r.refines === `#${idAttr}` && r.property === 'identifier-type' && (r.value === '15' || r.value === '02'))

    const audibleMatch = rawVal.match(/^audible:(.+)$/i)
    if (audibleMatch) {
      const val = audibleMatch[1].trim()
      if (val && !UUID_REGEX.test(val)) pushUnique(audibleAsins, val)
      continue
    }

    const isbnPrefixMatch = rawVal.match(/^(?:urn:)?isbn:(.+)$/i)
    if (isbnPrefixMatch) {
      pushUnique(isbns, isbnPrefixMatch[1].trim())
      continue
    }

    const asinPrefixMatch = rawVal.match(/^(?:asin|amazon|mobi-asin):(.+)$/i)
    if (asinPrefixMatch) {
      const val = asinPrefixMatch[1].trim()
      if (val && !UUID_REGEX.test(val)) pushUnique(otherAsins, val)
      continue
    }

    if (scheme === 'isbn' || isOnixIsbn) {
      pushUnique(isbns, rawVal)
      continue
    }

    if (scheme === 'audible') {
      if (!UUID_REGEX.test(rawVal)) pushUnique(audibleAsins, rawVal)
      continue
    }

    if (scheme === 'asin' || scheme === 'mobi-asin' || scheme === 'amazon') {
      if (!UUID_REGEX.test(rawVal)) pushUnique(schemeAsins, rawVal)
      continue
    }

    if (/isbn/i.test(idAttr)) {
      const digits = rawVal.replace(/[-\s]/g, '')
      if (/^(?:\d{9}[\dX]|\d{13})$/i.test(digits)) {
        pushUnique(isbns, rawVal)
      }
    }
  }

  const asins = []
  for (const v of [...audibleAsins, ...schemeAsins, ...otherAsins]) {
    pushUnique(asins, v)
  }

  return { isbns, asins }
}

/**
 * @example
 * <dc:identifier xmlns:ns4="http://www.idpf.org/2007/opf" ns4:scheme="ISBN">9781440633904</dc:identifier>
 * <dc:identifier opf:scheme="ISBN">9780141187761</dc:identifier>
 *
 * @param {Object} metadata
 * @param {string} scheme
 * @returns {string}
 */
function fetchIdentifier(metadata, scheme) {
  if (!metadata['dc:identifier']?.length) return null
  const identifierObj = metadata['dc:identifier'].find((i) => {
    if (!i['$']) return false
    const namespace =
      Object.keys(i['$'])
        .find((key) => key.startsWith('xmlns:'))
        ?.split(':')[1] || 'opf'
    return i['$'][`${namespace}:scheme`] === scheme
  })
  return identifierObj?.['_'] || null
}

function fetchISBN(metadata) {
  return fetchIdentifier(metadata, 'ISBN') || extractAllIdentifiers(metadata).isbns[0] || null
}

function fetchASIN(metadata) {
  const { asins } = extractAllIdentifiers(metadata)
  return asins[0] || fetchIdentifier(metadata, 'ASIN') || null
}

function fetchTitle(metadata) {
  return fetchTagString(metadata, 'dc:title')
}

function fetchSubtitle(metadata) {
  return fetchTagString(metadata, 'dc:subtitle')
}

function fetchDescription(metadata) {
  let description = fetchTagString(metadata, 'dc:description')
  if (!description) return null
  // check if description is HTML or plain text. only plain text allowed
  // calibre stores < and > as &lt; and &gt;
  description = description.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  return htmlSanitizer.stripAllTags(description)
}

function fetchGenres(metadata) {
  if (!metadata['dc:subject'] || !metadata['dc:subject'].length) return []
  return [...new Set(metadata['dc:subject'].filter((g) => g && typeof g === 'string'))]
}

function fetchLanguage(metadata) {
  return fetchTagString(metadata, 'dc:language')
}

function fetchSeries(metadataMeta) {
  if (!metadataMeta) return []
  const result = []
  for (let i = 0; i < metadataMeta.length; i++) {
    if (metadataMeta[i].$?.name === 'calibre:series' && metadataMeta[i].$.content?.trim()) {
      const name = metadataMeta[i].$.content.trim()
      let sequence = null
      if (metadataMeta[i + 1]?.$?.name === 'calibre:series_index' && metadataMeta[i + 1].$?.content?.trim()) {
        sequence = metadataMeta[i + 1].$.content.trim()
      }
      result.push({ name, sequence })
    }
  }

  // If one series was found with no series_index then check if any series_index meta can be found
  //   this is to support when calibre:series_index is not directly underneath calibre:series
  if (result.length === 1 && !result[0].sequence) {
    const seriesIndexMeta = metadataMeta.find((m) => m.$?.name === 'calibre:series_index' && m.$.content?.trim())
    if (seriesIndexMeta) {
      result[0].sequence = seriesIndexMeta.$.content.trim()
    }
  }

  // Remove duplicates
  const dedupedResult = result.filter((se, idx) => result.findIndex((s) => s.name === se.name) === idx)

  return dedupedResult
}

function fetchNarrators(creators, metadata) {
  const narrators = fetchCreators(creators, 'nrt')
  if (narrators?.length) return narrators
  try {
    const narratorsJSON = JSON.parse(fetchTagString(metadata.meta, 'calibre:user_metadata:#narrators').replace(/&quot;/g, '"'))
    return narratorsJSON['#value#']
  } catch {
    return null
  }
}

function fetchTags(metadata) {
  if (!metadata['dc:tag'] || !metadata['dc:tag'].length) return []
  return [...new Set(metadata['dc:tag'].filter((tag) => tag && typeof tag === 'string'))]
}

function stripPrefix(str) {
  if (!str) return ''
  return str.split(':').pop()
}

module.exports.parseOpfMetadataJson = (json) => {
  // Handle <package ...> or with prefix <ns0:package ...>
  const packageKey = Object.keys(json).find((key) => stripPrefix(key) === 'package')
  if (!packageKey) return null
  const prefix = packageKey.split(':').shift()
  let metadata = prefix ? json[packageKey][`${prefix}:metadata`] || json[packageKey].metadata : json[packageKey].metadata
  if (!metadata) return null
  if (Array.isArray(metadata)) {
    if (!metadata.length) return null
    metadata = metadata[0]
  }

  const metadataMeta = prefix ? metadata[`${prefix}:meta`] || metadata.meta : metadata.meta

  metadata.meta = {}
  if (metadataMeta?.length) {
    metadataMeta.forEach((meta) => {
      if (meta?.['$']?.name) {
        metadata.meta[meta['$'].name] = [meta['$'].content || '']
      } else if (meta?.['$']?.refines) {
        // https://www.w3.org/TR/epub-33/#sec-meta-elem

        if (!metadata.meta.refines) {
          metadata.meta.refines = []
        }
        metadata.meta.refines.push({
          value: meta._,
          refines: meta['$'].refines,
          property: meta['$'].property
        })
      }
    })
  }
  const creators = parseCreators(metadata)
  const authors = (fetchCreators(creators, 'aut') || []).map((au) => au?.trim()).filter((au) => au)
  const narrators = (fetchNarrators(creators, metadata) || []).map((nrt) => nrt?.trim()).filter((nrt) => nrt)
  const { isbns, asins } = extractAllIdentifiers(metadata)
  return {
    title: fetchTitle(metadata),
    subtitle: fetchSubtitle(metadata),
    authors,
    narrators,
    publishedYear: fetchDate(metadata),
    publisher: fetchPublisher(metadata),
    isbn: fetchISBN(metadata),
    isbns,
    asin: fetchASIN(metadata),
    asins,
    description: fetchDescription(metadata),
    genres: fetchGenres(metadata),
    language: fetchLanguage(metadata),
    series: fetchSeries(metadataMeta),
    tags: fetchTags(metadata)
  }
}

module.exports.parseOpfMetadataXML = async (xml) => {
  const json = await xmlToJSON(xml)
  if (!json) return null

  return this.parseOpfMetadataJson(json)
}
