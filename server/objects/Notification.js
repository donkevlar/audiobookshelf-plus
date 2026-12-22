const uuidv4 = require('uuid').v4

const VALID_DELIVERY_TYPES = new Set(['apprise', 'discord', 'webhook'])
const VALID_COVER_STYLES = new Set(['image', 'thumbnail', 'none'])
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/

/**
 * Convert a #RRGGBB hex string to Discord integer color (defaults to Bookshelf Traveler orange #E67E22).
 *
 * @param {string|null|undefined} hex
 * @returns {number}
 */
function hexToDiscordColor(hex) {
  if (typeof hex === 'string' && HEX_COLOR_REGEX.test(hex.trim())) {
    return parseInt(hex.trim().slice(1), 16)
  }
  return 0xe67e22
}

/**
 * Truncate string cleanly for Discord embed limits.
 *
 * @param {any} val
 * @param {number} maxLen
 * @returns {string}
 */
function truncate(val, maxLen) {
  const str = String(val ?? '').trim()
  if (!str) return ''
  if (str.length <= maxLen) return str
  return str.slice(0, Math.max(0, maxLen - 1)).trimEnd() + '…'
}

/**
 * Format an ISO or ms timestamp as a Discord dynamic timestamp (<t:unix:style>).
 *
 * @param {string|number|Date|null|undefined} ts
 * @param {string} [style='f']
 * @returns {string}
 */
function toDiscordTimestamp(ts, style = 'f') {
  if (!ts) return ''
  const ms = ts instanceof Date ? ts.getTime() : typeof ts === 'number' ? ts : Date.parse(ts)
  if (!Number.isFinite(ms)) return String(ts)
  return `<t:${Math.floor(ms / 1000)}:${style}>`
}

class Notification {
  constructor(notification = null) {
    this.id = null
    this.libraryId = null
    this.eventName = ''
    this.urls = []
    this.titleTemplate = ''
    this.bodyTemplate = ''
    this.type = 'info'
    this.deliveryType = 'apprise'
    this.embedColor = '#E67E22'
    this.coverStyle = 'image'
    this.enabled = false

    this.lastFiredAt = null
    this.lastAttemptFailed = false
    this.numConsecutiveFailedAttempts = 0
    this.numTimesFired = 0
    this.createdAt = null

    if (notification) {
      this.construct(notification)
    }
  }

  construct(notification) {
    this.id = notification.id
    this.libraryId = notification.libraryId || null
    this.eventName = notification.eventName
    this.urls = notification.urls || []
    this.titleTemplate = notification.titleTemplate || ''
    this.bodyTemplate = notification.bodyTemplate || ''
    this.type = notification.type || 'info'
    this.deliveryType = VALID_DELIVERY_TYPES.has(notification.deliveryType) ? notification.deliveryType : 'apprise'
    this.embedColor = typeof notification.embedColor === 'string' && HEX_COLOR_REGEX.test(notification.embedColor) ? notification.embedColor : '#E67E22'
    this.coverStyle = VALID_COVER_STYLES.has(notification.coverStyle) ? notification.coverStyle : 'image'
    this.enabled = !!notification.enabled
    this.lastFiredAt = notification.lastFiredAt || null
    this.lastAttemptFailed = !!notification.lastAttemptFailed
    this.numConsecutiveFailedAttempts = notification.numConsecutiveFailedAttempts || 0
    this.numTimesFired = notification.numTimesFired || 0
    this.createdAt = notification.createdAt
  }

  toJSON() {
    return {
      id: this.id,
      libraryId: this.libraryId,
      eventName: this.eventName,
      urls: this.urls,
      titleTemplate: this.titleTemplate,
      bodyTemplate: this.bodyTemplate,
      enabled: this.enabled,
      type: this.type,
      deliveryType: this.deliveryType,
      embedColor: this.embedColor,
      coverStyle: this.coverStyle,
      lastFiredAt: this.lastFiredAt,
      lastAttemptFailed: this.lastAttemptFailed,
      numConsecutiveFailedAttempts: this.numConsecutiveFailedAttempts,
      numTimesFired: this.numTimesFired,
      createdAt: this.createdAt
    }
  }

  setData(payload) {
    this.id = uuidv4()
    this.libraryId = payload.libraryId || null
    this.eventName = payload.eventName
    this.urls = payload.urls
    this.titleTemplate = payload.titleTemplate
    this.bodyTemplate = payload.bodyTemplate
    this.enabled = !!payload.enabled
    this.type = payload.type || null
    this.deliveryType = VALID_DELIVERY_TYPES.has(payload.deliveryType) ? payload.deliveryType : 'apprise'
    this.embedColor = typeof payload.embedColor === 'string' && HEX_COLOR_REGEX.test(payload.embedColor) ? payload.embedColor : '#E67E22'
    this.coverStyle = VALID_COVER_STYLES.has(payload.coverStyle) ? payload.coverStyle : 'image'
    this.createdAt = Date.now()
  }

  update(payload) {
    if (!this.enabled && payload.enabled) {
      // Reset
      this.lastFiredAt = null
      this.lastAttemptFailed = false
      this.numConsecutiveFailedAttempts = 0
    }

    const keysToUpdate = ['libraryId', 'eventName', 'urls', 'titleTemplate', 'bodyTemplate', 'enabled', 'type', 'deliveryType', 'embedColor', 'coverStyle']
    var hasUpdated = false
    for (const key of keysToUpdate) {
      if (payload[key] !== undefined) {
        if (key === 'urls') {
          if (payload[key].join(',') !== this.urls.join(',')) {
            this.urls = [...payload[key]]
            hasUpdated = true
          }
        } else if (key === 'deliveryType') {
          const next = VALID_DELIVERY_TYPES.has(payload[key]) ? payload[key] : 'apprise'
          if (next !== this.deliveryType) {
            this.deliveryType = next
            hasUpdated = true
          }
        } else if (key === 'embedColor') {
          const next = typeof payload[key] === 'string' && HEX_COLOR_REGEX.test(payload[key]) ? payload[key] : '#E67E22'
          if (next !== this.embedColor) {
            this.embedColor = next
            hasUpdated = true
          }
        } else if (key === 'coverStyle') {
          const next = VALID_COVER_STYLES.has(payload[key]) ? payload[key] : 'image'
          if (next !== this.coverStyle) {
            this.coverStyle = next
            hasUpdated = true
          }
        } else if (payload[key] !== this[key]) {
          this[key] = payload[key]
          hasUpdated = true
        }
      }
    }
    return hasUpdated
  }

  updateNotificationFired(success) {
    this.lastFiredAt = Date.now()
    this.lastAttemptFailed = !success
    this.numConsecutiveFailedAttempts = success ? 0 : this.numConsecutiveFailedAttempts + 1
    this.numTimesFired++
  }

  replaceVariablesInTemplate(templateText, data) {
    const ptrn = /{{ ?([a-zA-Z0-9_]+) ?}}/gm
    const safeData = data || {}

    var match
    var updatedTemplate = templateText || ''
    while ((match = ptrn.exec(templateText || '')) != null) {
      if (safeData[match[1]] !== undefined && safeData[match[1]] !== null) {
        updatedTemplate = updatedTemplate.replace(match[0], String(safeData[match[1]]))
      }
    }
    return updatedTemplate
  }

  parseTitleTemplate(data) {
    return this.replaceVariablesInTemplate(this.titleTemplate, data)
  }

  parseBodyTemplate(data) {
    return this.replaceVariablesInTemplate(this.bodyTemplate, data)
  }

  getApprisePayload(data) {
    return {
      urls: this.urls,
      title: this.parseTitleTemplate(data),
      body: this.parseBodyTemplate(data)
    }
  }

  /**
   * Build a Bookshelf Traveler–inspired rich Discord Webhook payload (embed card with cover art,
   * clickable item link, structured metadata fields, accent color, and branding footer).
   *
   * @param {Object} data
   * @param {{ serverTitle?: string, publicUrl?: string|null, logoUrl?: string|null }} [context]
   * @returns {Object}
   */
  getDiscordPayload(data = {}, context = {}) {
    const serverTitle = context.serverTitle || 'Audiobookshelf Plus'
    const publicUrl = context.publicUrl || null
    const parsedTitle = truncate(this.parseTitleTemplate(data) || this.eventName, 256)
    const parsedBody = truncate(this.parseBodyTemplate(data), 1800)

    const fields = []
    const addField = (name, value, inline = true) => {
      const cleaned = truncate(value, 1024)
      if (cleaned) {
        fields.push({ name, value: cleaned, inline })
      }
    }

    if (this.eventName === 'onBookAdded') {
      addField('Author', data.bookAuthor || 'Unknown Author', true)
      if (data.bookNarrator) addField('Narrator', data.bookNarrator, true)
      if (data.bookDuration) addField('Duration', data.bookDuration, true)
      if (data.bookSeries) addField('Series', data.bookSeries, true)
      if (data.libraryName) addField('Library', data.libraryName, true)
      if (data.hasEpub3 === 'Yes' || data.hasEpub3 === true) {
        addField('Read-Along', 'EPUB3 Synced', true)
      }
      if (data.addedAt) addField('Added', toDiscordTimestamp(data.addedAt, 'R'), true)
      if (data.bookDescription) {
        addField('Synopsis', truncate(data.bookDescription.replace(/<[^>]+>/g, ''), 320), false)
      }
    } else if (this.eventName === 'onBookFinished') {
      addField('Finished By', data.username || 'Unknown User', true)
      addField('Author', data.bookAuthor || 'Unknown Author', true)
      if (data.bookDuration) addField('Duration', data.bookDuration, true)
      if (data.bookSeries) addField('Series', data.bookSeries, true)
      if (data.libraryName) addField('Library', data.libraryName, true)
      if (data.finishedAt) addField('Finished', toDiscordTimestamp(data.finishedAt, 'f'), true)
    } else if (this.eventName === 'onBookStarted') {
      addField('Listener', data.username || 'Unknown User', true)
      addField('Author', data.bookAuthor || 'Unknown Author', true)
      if (data.bookDuration) addField('Duration', data.bookDuration, true)
      if (data.bookSeries) addField('Series', data.bookSeries, true)
      if (data.deviceDescription) addField('Device', data.deviceDescription, true)
      if (data.libraryName) addField('Library', data.libraryName, true)
    } else if (this.eventName === 'onPodcastEpisodeDownloaded') {
      addField('Podcast', data.podcastTitle, true)
      if (data.podcastAuthor) addField('Author', data.podcastAuthor, true)
      if (data.libraryName) addField('Library', data.libraryName, true)
      addField('Episode', data.episodeTitle, false)
    } else if (this.eventName === 'onBackupCompleted') {
      addField('Backup Size', data.backupSize, true)
      addField('Backup Count', data.backupCount, true)
      addField('Removed Oldest', data.removedOldest, true)
    } else if (this.eventName === 'onBackupFailed') {
      addField('Error', data.errorMsg, false)
    } else if (this.eventName === 'onRSSFeedFailed' || this.eventName === 'onRSSFeedDisabled') {
      addField('Podcast', data.title, true)
      addField('Failed Attempts', data.numFailed, true)
      addField('Feed URL', data.feedUrl, false)
    }

    const descriptionParts = []
    if (parsedBody) descriptionParts.push(parsedBody)
    if (publicUrl && !parsedBody.includes(publicUrl)) {
      descriptionParts.push(`Open [${serverTitle}](${publicUrl})`)
    }

    const embed = {
      title: parsedTitle,
      description: truncate(descriptionParts.join('\n\n'), 4096),
      color: hexToDiscordColor(this.embedColor),
      fields,
      footer: {
        text: data.libraryName ? `${serverTitle} • ${data.libraryName}` : serverTitle
      },
      timestamp: new Date().toISOString()
    }

    if (data.itemUrl && /^https?:\/\//i.test(data.itemUrl)) {
      embed.url = data.itemUrl
    } else if (publicUrl && data.libraryItemId && !String(data.libraryItemId).endsWith('_test')) {
      embed.url = data.libraryId ? `${publicUrl}/library/${data.libraryId}/item/${data.libraryItemId}` : `${publicUrl}/item/${data.libraryItemId}`
    }

    const attachmentUrl = context.attachmentFilename ? `attachment://${context.attachmentFilename}` : null
    const coverUrl = attachmentUrl || (data.coverUrl && /^https?:\/\//i.test(data.coverUrl) ? data.coverUrl : null)
    if (coverUrl && this.coverStyle !== 'none') {
      if (this.coverStyle === 'thumbnail') {
        embed.thumbnail = { url: coverUrl }
      } else {
        embed.image = { url: coverUrl }
      }
    }

    const payload = {
      username: truncate(serverTitle, 80),
      embeds: [embed]
    }
    if (context.logoUrl && /^https?:\/\//i.test(context.logoUrl)) {
      payload.avatar_url = context.logoUrl
    }
    return payload
  }

  /**
   * Build a clean generic JSON webhook payload for Home Assistant, ntfy, Slack relays, n8n, etc.
   *
   * @param {Object} data
   * @param {{ serverTitle?: string, publicUrl?: string|null }} [context]
   * @returns {Object}
   */
  getWebhookPayload(data = {}, context = {}) {
    return {
      event: this.eventName,
      notificationId: this.id,
      serverTitle: context.serverTitle || 'Audiobookshelf Plus',
      publicUrl: context.publicUrl || null,
      title: this.parseTitleTemplate(data),
      body: this.parseBodyTemplate(data),
      itemUrl: data.itemUrl || null,
      coverUrl: data.coverUrl || null,
      libraryId: data.libraryId || this.libraryId || null,
      timestamp: new Date().toISOString(),
      data
    }
  }
}

Notification.validDeliveryTypes = VALID_DELIVERY_TYPES
Notification.validCoverStyles = VALID_COVER_STYLES
Notification.hexToDiscordColor = hexToDiscordColor

module.exports = Notification
