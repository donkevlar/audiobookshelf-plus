/* global FormData, Blob, fetch, AbortSignal */
const Path = require('path')
const axios = require('axios')
const fs = require('../libs/fsExtra')
const Logger = require('../Logger')
const SocketAuthority = require('../SocketAuthority')
const Database = require('../Database')
const { notificationData } = require('../utils/notifications')

const DEDUPE_TTL_MS = 5 * 60 * 1000 // 5 minutes
const MAX_COVER_ATTACHMENT_BYTES = 7 * 1024 * 1024 // Discord webhook limit is 8-10MB

function getImageMimeType(filePath) {
  const ext = Path.extname(filePath || '').toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  return 'image/jpeg'
}

function formatDurationHuman(seconds) {
  const totalSec = Math.max(0, Math.round(Number(seconds) || 0))
  if (!totalSec) return ''
  const hrs = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  if (hrs > 0) return `${hrs}h ${mins}m`
  if (mins > 0) return `${mins}m`
  return `${totalSec}s`
}

class NotificationManager {
  constructor() {
    this.sendingNotification = false
    this.notificationQueue = []
    this.recentDeliveries = new Map()
  }

  getData() {
    return notificationData
  }

  getDeliveryContext() {
    const publicUrl = Database.notificationSettings?.publicUrl || null
    const branding = Database.serverSettings?.branding || {}
    const serverTitle = branding.title || 'Audiobookshelf Plus'
    let logoUrl = null
    if (branding.logoUrl) {
      if (/^https?:\/\//i.test(branding.logoUrl)) {
        logoUrl = branding.logoUrl
      } else if (publicUrl && branding.logoUrl.startsWith('/')) {
        logoUrl = `${publicUrl}${branding.logoUrl}`
      }
    }
    return {
      serverTitle,
      publicUrl,
      logoUrl
    }
  }

  buildItemUrls(libraryItemId, libraryId = null) {
    const publicUrl = Database.notificationSettings?.publicUrl || null
    if (!publicUrl || !libraryItemId) {
      return { itemUrl: '', coverUrl: '' }
    }
    const itemPath = libraryId ? `/library/${libraryId}/item/${libraryItemId}` : `/item/${libraryItemId}`
    return {
      itemUrl: `${publicUrl}${itemPath}`,
      coverUrl: `${publicUrl}/api/items/${libraryItemId}/cover`
    }
  }

  isDuplicateDelivery(notificationId, eventName, eventData) {
    const itemId = eventData?.libraryItemId
    if (!itemId) return false
    const now = Date.now()
    // Opportunistic cleanup
    if (this.recentDeliveries.size > 500) {
      for (const [key, exp] of this.recentDeliveries.entries()) {
        if (exp <= now) this.recentDeliveries.delete(key)
      }
    }
    const dedupeKey = `${notificationId}:${eventName}:${itemId}:${eventData?.userId || ''}`
    const existingExp = this.recentDeliveries.get(dedupeKey)
    if (existingExp && existingExp > now) {
      return true
    }
    this.recentDeliveries.set(dedupeKey, now + DEDUPE_TTL_MS)
    return false
  }

  /**
   * Triggered when a new book is added to a library.
   *
   * @param {import('../models/LibraryItem')} libraryItem
   */
  async onBookAdded(libraryItem) {
    if (!libraryItem?.isBook) return
    if (!Database.notificationSettings?.isUseable) return
    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onBookAdded', libraryItem.libraryId)) {
      return
    }

    try {
      const expanded = libraryItem.media?.authors ? libraryItem : await Database.libraryItemModel.getExpandedById(libraryItem.id)
      if (!expanded?.isBook) return

      const library = await Database.libraryModel.findByPk(expanded.libraryId, { attributes: ['id', 'name'] })
      const book = expanded.media
      const { itemUrl, coverUrl } = this.buildItemUrls(expanded.id, expanded.libraryId)

      const seriesStr = (book.series || [])
        .map((s) => (s.bookSeries?.sequence ? `${s.name} #${s.bookSeries.sequence}` : s.name))
        .filter(Boolean)
        .join(', ')

      const eventData = {
        libraryItemId: expanded.id,
        libraryId: expanded.libraryId,
        libraryName: library?.name || 'Audiobooks',
        bookTitle: book.title || 'Unknown Title',
        bookSubtitle: book.subtitle || '',
        bookAuthor: book.authorName || (book.authors || []).map((a) => a.name).join(', ') || 'Unknown Author',
        bookNarrator: Array.isArray(book.narrators) ? book.narrators.join(', ') : '',
        bookSeries: seriesStr,
        bookDuration: formatDurationHuman(book.duration || expanded.extraData?.epub3File?.duration || 0),
        bookPublishedYear: book.publishedYear || '',
        bookGenres: Array.isArray(book.genres) ? book.genres.join(', ') : '',
        mediaTags: Array.isArray(book.tags) ? book.tags.join(', ') : '',
        bookDescription: book.description || '',
        hasEpub3: expanded.hasEpub3 ? 'Yes' : 'No',
        addedAt: expanded.createdAt ? new Date(expanded.createdAt).toISOString() : new Date().toISOString(),
        itemUrl,
        coverUrl: book.coverPath ? coverUrl : '',
        coverPath: book.coverPath || null
      }
      this.triggerNotification('onBookAdded', eventData)
    } catch (error) {
      Logger.error(`[NotificationManager] onBookAdded error for item "${libraryItem?.id}"`, error)
    }
  }

  /**
   * Triggered when a user transitions an audiobook to finished.
   *
   * @param {import('../models/User')} user
   * @param {string} libraryItemId
   * @param {import('../models/MediaProgress')} mediaProgress
   */
  async onBookFinished(user, libraryItemId, mediaProgress) {
    if (!user || !libraryItemId) return
    if (!Database.notificationSettings?.isUseable) return
    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onBookFinished')) {
      return
    }

    try {
      const expanded = await Database.libraryItemModel.getExpandedById(libraryItemId)
      if (!expanded?.isBook) return
      if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onBookFinished', expanded.libraryId)) {
        return
      }

      const library = await Database.libraryModel.findByPk(expanded.libraryId, { attributes: ['id', 'name'] })
      const book = expanded.media
      const { itemUrl, coverUrl } = this.buildItemUrls(expanded.id, expanded.libraryId)
      const seriesStr = (book.series || [])
        .map((s) => (s.bookSeries?.sequence ? `${s.name} #${s.bookSeries.sequence}` : s.name))
        .filter(Boolean)
        .join(', ')

      const eventData = {
        libraryItemId: expanded.id,
        libraryId: expanded.libraryId,
        libraryName: library?.name || 'Audiobooks',
        bookTitle: book.title || 'Unknown Title',
        bookAuthor: book.authorName || (book.authors || []).map((a) => a.name).join(', ') || 'Unknown Author',
        bookSeries: seriesStr,
        bookDuration: formatDurationHuman(book.duration || mediaProgress?.duration || 0),
        username: user.username || 'Unknown User',
        userId: user.id,
        finishedAt: mediaProgress?.finishedAt ? new Date(mediaProgress.finishedAt).toISOString() : new Date().toISOString(),
        itemUrl,
        coverUrl: book.coverPath ? coverUrl : '',
        coverPath: book.coverPath || null
      }
      this.triggerNotification('onBookFinished', eventData)
    } catch (error) {
      Logger.error(`[NotificationManager] onBookFinished error for item "${libraryItemId}"`, error)
    }
  }

  /**
   * Triggered when a user starts playing an audiobook session.
   *
   * @param {import('../models/User')} user
   * @param {import('../models/LibraryItem')} libraryItem
   * @param {import('../objects/DeviceInfo')} deviceInfo
   */
  async onBookStarted(user, libraryItem, deviceInfo) {
    if (!user || !libraryItem?.isBook) return
    if (!Database.notificationSettings?.isUseable) return
    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onBookStarted', libraryItem.libraryId)) {
      return
    }

    try {
      const library = await Database.libraryModel.findByPk(libraryItem.libraryId, { attributes: ['id', 'name'] })
      const book = libraryItem.media
      const { itemUrl, coverUrl } = this.buildItemUrls(libraryItem.id, libraryItem.libraryId)
      const seriesStr = (book.series || [])
        .map((s) => (s.bookSeries?.sequence ? `${s.name} #${s.bookSeries.sequence}` : s.name))
        .filter(Boolean)
        .join(', ')

      const eventData = {
        libraryItemId: libraryItem.id,
        libraryId: libraryItem.libraryId,
        libraryName: library?.name || 'Audiobooks',
        bookTitle: book.title || 'Unknown Title',
        bookAuthor: book.authorName || (book.authors || []).map((a) => a.name).join(', ') || 'Unknown Author',
        bookSeries: seriesStr,
        bookDuration: formatDurationHuman(book.duration || 0),
        username: user.username || 'Unknown User',
        userId: user.id,
        deviceDescription: deviceInfo?.deviceDescription || 'Unknown Device',
        itemUrl,
        coverUrl: book.coverPath ? coverUrl : '',
        coverPath: book.coverPath || null
      }
      this.triggerNotification('onBookStarted', eventData)
    } catch (error) {
      Logger.error(`[NotificationManager] onBookStarted error for item "${libraryItem?.id}"`, error)
    }
  }

  /**
   *
   * @param {import('../models/LibraryItem')} libraryItem
   * @param {import('../models/PodcastEpisode')} episode
   */
  async onPodcastEpisodeDownloaded(libraryItem, episode) {
    if (!Database.notificationSettings.isUseable) return

    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onPodcastEpisodeDownloaded', libraryItem.libraryId)) {
      Logger.debug(`[NotificationManager] onPodcastEpisodeDownloaded: No active notifications`)
      return
    }

    Logger.debug(`[NotificationManager] onPodcastEpisodeDownloaded: Episode "${episode.title}" for podcast ${libraryItem.media.title}`)
    const library = await Database.libraryModel.findByPk(libraryItem.libraryId)
    const { itemUrl, coverUrl } = this.buildItemUrls(libraryItem.id, libraryItem.libraryId)
    const eventData = {
      libraryItemId: libraryItem.id,
      libraryId: libraryItem.libraryId,
      libraryName: library?.name || 'Unknown',
      mediaTags: (libraryItem.media.tags || []).join(', '),
      podcastTitle: libraryItem.media.title,
      podcastAuthor: libraryItem.media.author || '',
      podcastDescription: libraryItem.media.description || '',
      podcastGenres: (libraryItem.media.genres || []).join(', '),
      episodeId: episode.id,
      episodeTitle: episode.title,
      episodeSubtitle: episode.subtitle || '',
      episodeDescription: episode.description || '',
      itemUrl,
      coverUrl: libraryItem.media.coverPath ? coverUrl : '',
      coverPath: libraryItem.media.coverPath || null
    }
    this.triggerNotification('onPodcastEpisodeDownloaded', eventData)
  }

  /**
   *
   * @param {import('../objects/Backup')} backup
   * @param {number} totalBackupCount
   * @param {boolean} removedOldest - If oldest backup was removed
   */
  async onBackupCompleted(backup, totalBackupCount, removedOldest) {
    if (!Database.notificationSettings.isUseable) return

    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onBackupCompleted')) {
      Logger.debug(`[NotificationManager] onBackupCompleted: No active notifications`)
      return
    }

    Logger.debug(`[NotificationManager] onBackupCompleted: Backup completed`)
    const eventData = {
      completionTime: backup.createdAt,
      backupPath: backup.fullPath,
      backupSize: backup.fileSize,
      backupCount: totalBackupCount || 'Invalid',
      removedOldest: removedOldest || 'false'
    }
    this.triggerNotification('onBackupCompleted', eventData)
  }

  /**
   * Handles scheduled episode download RSS feed request failed
   *
   * @param {string} feedUrl
   * @param {number} numFailed
   * @param {string} title
   */
  async onRSSFeedFailed(feedUrl, numFailed, title) {
    if (!Database.notificationSettings.isUseable) return

    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onRSSFeedFailed')) {
      Logger.debug(`[NotificationManager] onRSSFeedFailed: No active notifications`)
      return
    }

    Logger.debug(`[NotificationManager] onRSSFeedFailed: RSS feed request failed for ${feedUrl}`)
    const eventData = {
      feedUrl: feedUrl,
      numFailed: numFailed || 0,
      title: title || 'Unknown Title'
    }
    this.triggerNotification('onRSSFeedFailed', eventData)
  }

  /**
   * Handles scheduled episode downloads disabled due to too many failed attempts
   *
   * @param {string} feedUrl
   * @param {number} numFailed
   * @param {string} title
   */
  async onRSSFeedDisabled(feedUrl, numFailed, title) {
    if (!Database.notificationSettings.isUseable) return

    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onRSSFeedDisabled')) {
      Logger.debug(`[NotificationManager] onRSSFeedDisabled: No active notifications`)
      return
    }

    Logger.debug(`[NotificationManager] onRSSFeedDisabled: Podcast scheduled episode download disabled due to ${numFailed} failed requests for ${feedUrl}`)
    const eventData = {
      feedUrl: feedUrl,
      numFailed: numFailed || 0,
      title: title || 'Unknown Title'
    }
    this.triggerNotification('onRSSFeedDisabled', eventData)
  }

  /**
   *
   * @param {string} errorMsg
   */
  async onBackupFailed(errorMsg) {
    if (!Database.notificationSettings.isUseable) return

    if (!Database.notificationSettings.getHasActiveNotificationsForEvent('onBackupFailed')) {
      Logger.debug(`[NotificationManager] onBackupFailed: No active notifications`)
      return
    }

    Logger.debug(`[NotificationManager] onBackupFailed: Backup failed (${errorMsg})`)
    const eventData = {
      errorMsg: errorMsg || 'Backup failed'
    }
    this.triggerNotification('onBackupFailed', eventData)
  }

  onTest() {
    this.triggerNotification('onTest')
  }

  /**
   *
   * @param {string} eventName
   * @param {any} eventData
   * @param {boolean} [intentionallyFail=false] - If true, will intentionally fail the notification
   */
  async triggerNotification(eventName, eventData, intentionallyFail = false) {
    if (!Database.notificationSettings.isUseable) return

    // Will queue the notification if sendingNotification and queue is not full
    if (!this.checkTriggerNotification(eventName, eventData)) return

    const notifications = Database.notificationSettings.getActiveNotificationsForEvent(eventName, eventData?.libraryId || null)
    for (const notification of notifications) {
      if (this.isDuplicateDelivery(notification.id, eventName, eventData)) {
        Logger.debug(`[NotificationManager] Skipping duplicate ${eventName} notification ${notification.id}`)
        continue
      }
      Logger.debug(`[NotificationManager] triggerNotification: Sending ${eventName} (${notification.deliveryType}) notification ${notification.id}`)
      const success = intentionallyFail ? false : await this.sendNotification(notification, eventData)

      notification.updateNotificationFired(success)
      if (!success) {
        // Failed notification
        if (notification.numConsecutiveFailedAttempts >= Database.notificationSettings.maxFailedAttempts) {
          Logger.error(`[NotificationManager] triggerNotification: ${notification.eventName}/${notification.id} reached max failed attempts`)
          notification.enabled = false
        } else {
          Logger.error(`[NotificationManager] triggerNotification: ${notification.eventName}/${notification.id} ${notification.numConsecutiveFailedAttempts} failed attempts`)
        }
      }
    }

    await Database.updateSetting(Database.notificationSettings)
    SocketAuthority.adminEmitter('notifications_updated', Database.notificationSettings.toJSON())

    this.notificationFinished()
  }

  /**
   *
   * @param {string} eventName
   * @param {any} eventData
   * @returns {boolean} - TRUE if notification should be triggered now
   */
  checkTriggerNotification(eventName, eventData) {
    if (this.sendingNotification) {
      if (this.notificationQueue.length >= Database.notificationSettings.maxNotificationQueue) {
        Logger.warn(`[NotificationManager] Notification queue is full - ignoring event ${eventName}`)
      } else {
        Logger.debug(`[NotificationManager] Queueing notification ${eventName} (Queue size: ${this.notificationQueue.length})`)
        this.notificationQueue.push({ eventName, eventData })
      }
      return false
    }
    this.sendingNotification = true
    return true
  }

  notificationFinished() {
    // Delay between events then run next notification in queue
    setTimeout(() => {
      this.sendingNotification = false
      if (this.notificationQueue.length) {
        // Send next notification in queue
        const nextNotificationEvent = this.notificationQueue.shift()
        this.triggerNotification(nextNotificationEvent.eventName, nextNotificationEvent.eventData)
      }
    }, Database.notificationSettings.notificationDelay)
  }

  async resolveFallbackLogoPath() {
    const candidates = []
    if (global.MetadataPath) {
      for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
        candidates.push(Path.join(global.MetadataPath, 'branding', `icon.${ext}`))
      }
    }
    if (process.env.REACT_CLIENT_PATH && String(process.env.REACT_CLIENT_PATH).trim()) {
      const reactClientEnv = String(process.env.REACT_CLIENT_PATH).trim()
      const resolvedReactClient = Path.isAbsolute(reactClientEnv) ? reactClientEnv : Path.resolve(global.appRoot || process.cwd(), reactClientEnv)
      candidates.push(Path.join(resolvedReactClient, 'public', 'Logo.png'))
    }
    candidates.push(Path.resolve(process.cwd(), 'public', 'Logo.png'))
    candidates.push(Path.join(global.appRoot || process.cwd(), 'images', 'Logo.png'))

    for (const candidate of candidates) {
      if (await fs.pathExists(candidate)) {
        return candidate
      }
    }
    return null
  }

  async resolveCoverAttachment(coverPath) {
    if (!coverPath || typeof coverPath !== 'string') return null
    try {
      if (!(await fs.pathExists(coverPath))) return null
      const stat = await fs.stat(coverPath)
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_COVER_ATTACHMENT_BYTES) return null
      const buffer = await fs.readFile(coverPath)
      const ext = Path.extname(coverPath).toLowerCase() || '.jpg'
      const safeExt = /^\.(jpe?g|png|webp|gif)$/.test(ext) ? ext : '.jpg'
      return {
        buffer,
        filename: `cover${safeExt}`,
        contentType: getImageMimeType(coverPath)
      }
    } catch (error) {
      Logger.debug(`[NotificationManager] Could not read cover attachment "${coverPath}": ${error.message}`)
      return null
    }
  }

  async sendTestNotification(notification) {
    const eventDef = notificationData.events.find((e) => e.name === notification.eventName)
    if (!eventDef) {
      Logger.error(`[NotificationManager] sendTestNotification: Event not found ${notification.eventName}`)
      return false
    }

    const context = this.getDeliveryContext()
    const testData = {
      ...eventDef.testData
    }
    if (context.publicUrl && !testData.itemUrl) {
      testData.itemUrl = context.publicUrl
    }

    // For book events, populate testData from the most recently added real book (matching title + cover),
    // falling back to hardcoded sample data + Plus logo when no books exist.
    if (['onBookAdded', 'onBookFinished', 'onBookStarted'].includes(notification.eventName)) {
      try {
        const whereClause = { mediaType: 'book' }
        if (notification.libraryId) {
          whereClause.libraryId = notification.libraryId
        }
        const latestItem = await Database.libraryItemModel?.findOne({
          where: whereClause,
          attributes: ['id'],
          order: [['createdAt', 'DESC']]
        })
        if (latestItem?.id) {
          const expanded = await Database.libraryItemModel.getExpandedById(latestItem.id)
          if (expanded?.isBook) {
            const library = await Database.libraryModel.findByPk(expanded.libraryId, { attributes: ['id', 'name'] })
            const book = expanded.media
            const { itemUrl, coverUrl } = this.buildItemUrls(expanded.id, expanded.libraryId)
            const seriesStr = (book.series || [])
              .map((s) => (s.bookSeries?.sequence ? `${s.name} #${s.bookSeries.sequence}` : s.name))
              .filter(Boolean)
              .join(', ')

            testData.libraryItemId = expanded.id
            testData.libraryId = expanded.libraryId
            testData.libraryName = library?.name || testData.libraryName
            testData.bookTitle = book.title || testData.bookTitle
            testData.bookSubtitle = book.subtitle || ''
            testData.bookAuthor = book.authorName || (book.authors || []).map((a) => a.name).join(', ') || testData.bookAuthor
            testData.bookNarrator = Array.isArray(book.narrators) ? book.narrators.join(', ') : ''
            testData.bookSeries = seriesStr
            testData.bookDuration = formatDurationHuman(book.duration || expanded.extraData?.epub3File?.duration || 0)
            testData.bookPublishedYear = book.publishedYear || ''
            testData.bookGenres = Array.isArray(book.genres) ? book.genres.join(', ') : ''
            testData.mediaTags = Array.isArray(book.tags) ? book.tags.join(', ') : ''
            testData.bookDescription = book.description || ''
            testData.hasEpub3 = expanded.hasEpub3 ? 'Yes' : 'No'
            testData.addedAt = expanded.createdAt ? new Date(expanded.createdAt).toISOString() : new Date().toISOString()
            if (itemUrl) testData.itemUrl = itemUrl
            if (book.coverPath && (await fs.pathExists(book.coverPath))) {
              testData.coverPath = book.coverPath
              testData.coverUrl = coverUrl
            }
          }
        }
      } catch {}

      if (!testData.coverPath) {
        const fallbackLogo = await this.resolveFallbackLogoPath()
        if (fallbackLogo) {
          testData.coverPath = fallbackLogo
        }
      }
    } else if (notification.eventName === 'onPodcastEpisodeDownloaded') {
      const fallbackLogo = await this.resolveFallbackLogoPath()
      if (fallbackLogo) {
        testData.coverPath = fallbackLogo
      }
    }

    return this.sendNotification(notification, testData)
  }

  async postDirectWebhookUrls(notification, payload, attachment = null) {
    if (!Array.isArray(notification.urls) || !notification.urls.length) return false
    let allSucceeded = true
    for (const rawUrl of notification.urls) {
      const targetUrl = typeof rawUrl === 'string' ? rawUrl.trim() : ''
      if (!/^https?:\/\//i.test(targetUrl)) {
        Logger.error(`[NotificationManager] Invalid webhook URL for ${notification.eventName}/${notification.id}: "${targetUrl}"`)
        allSucceeded = false
        continue
      }
      try {
        if (attachment && typeof FormData !== 'undefined' && typeof fetch === 'function') {
          const form = new FormData()
          form.append('payload_json', JSON.stringify(payload))
          form.append('files[0]', new Blob([attachment.buffer], { type: attachment.contentType }), attachment.filename)
          const response = await fetch(targetUrl, {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(15000)
          })
          if (!response.ok) {
            const errText = await response.text().catch(() => '')
            throw new Error(`HTTP ${response.status} ${errText}`)
          }
          Logger.debug(`[NotificationManager] Webhook ${notification.deliveryType} (with cover attachment) ${notification.eventName}/${notification.id} status=${response.status}`)
        } else {
          const response = await axios.post(targetUrl, payload, {
            timeout: 10000,
            headers: { 'Content-Type': 'application/json' }
          })
          Logger.debug(`[NotificationManager] Webhook ${notification.deliveryType} ${notification.eventName}/${notification.id} status=${response.status}`)
        }
      } catch (error) {
        Logger.error(`[NotificationManager] Webhook ${notification.deliveryType} ${notification.eventName}/${notification.id} failed`, error?.response?.data || error.message)
        allSucceeded = false
      }
    }
    return allSucceeded
  }

  async sendNotification(notification, eventData) {
    if (notification.deliveryType === 'discord') {
      const context = this.getDeliveryContext()
      let attachment = null
      if (notification.coverStyle !== 'none' && eventData?.coverPath) {
        attachment = await this.resolveCoverAttachment(eventData.coverPath)
        if (attachment) {
          context.attachmentFilename = attachment.filename
        }
      }
      const payload = notification.getDiscordPayload(eventData, context)
      return this.postDirectWebhookUrls(notification, payload, attachment)
    }

    if (notification.deliveryType === 'webhook') {
      const payload = notification.getWebhookPayload(eventData, this.getDeliveryContext())
      return this.postDirectWebhookUrls(notification, payload)
    }

    const payload = notification.getApprisePayload(eventData)
    return axios
      .post(Database.notificationSettings.appriseApiUrl, payload, { timeout: 6000 })
      .then((response) => {
        Logger.debug(`[NotificationManager] sendNotification: ${notification.eventName}/${notification.id} response=`, response.data)
        return true
      })
      .catch((error) => {
        Logger.error(`[NotificationManager] sendNotification: ${notification.eventName}/${notification.id} error=`, error)
        return false
      })
  }
}
module.exports = new NotificationManager()
