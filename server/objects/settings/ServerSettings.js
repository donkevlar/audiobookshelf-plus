const Path = require('path')
const packageJson = require('../../../package.json')
const { BookshelfView } = require('../../utils/constants')
const Logger = require('../../Logger')
const User = require('../../models/User')
const { sanitize } = require('../../utils/htmlSanitizer')

const PATCHABLE_SETTINGS_KEYS = new Set([
  'scannerParseSubtitle',
  'scannerFindCovers',
  'scannerCoverProvider',
  'scannerPreferMatchedMetadata',
  'scannerDisableWatcher',
  'storeCoverWithItem',
  'storeMetadataWithItem',
  'allowIframe',
  'allowedOrigins',
  'backupSchedule',
  'backupsToKeep',
  'maxBackupSize',
  'logLevel',
  'homeBookshelfView',
  'bookshelfView',
  'dateFormat',
  'timeFormat',
  'language',
  'chromecastEnabled',
  'sortingIgnorePrefix',
  'brandingTitle',
  'brandingSubtitle',
  'brandingLogoUrl',
  'brandingColorScheme',
  'brandingCustomColors',
  'brandingAllowUserColorOverride',
  'allowUserHomeShelves',
  'showAudibleRatings'
])

const VALID_BRANDING_SCHEMES = new Set([
  'default',
  'midnight-slate',
  'warm-espresso',
  'forest-sage',
  'nordic-graphite',
  'deep-indigo',
  'oled-obsidian',
  'crimson-velvet',
  'amber-library',
  'ocean-abyss',
  'royal-plum',
  'solarized-dark',
  'custom'
])
const BRANDING_COLOR_KEYS = ['bg', 'primary', 'secondary', 'accent']
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/

class ServerSettings {
  static patchableSettingsKeys = PATCHABLE_SETTINGS_KEYS
  static validBrandingSchemes = VALID_BRANDING_SCHEMES

  /**
   * Validate a custom branding logo URL: allows only http(s) URLs or safe relative single-slash paths.
   * Rejects javascript:, data:, vbscript:, protocol-relative //, and whitespace/control characters.
   *
   * @param {string} val
   * @returns {boolean}
   */
  static isValidBrandingLogoUrl(val) {
    if (typeof val !== 'string') return false
    const trimmed = val.trim()
    if (!trimmed || trimmed.length > 500) return false
    if (/[\s\x00-\x1f]/.test(trimmed)) return false
    if (trimmed.startsWith('/')) {
      return !trimmed.startsWith('//') && !trimmed.startsWith('/\\')
    }
    try {
      const parsed = new URL(trimmed)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }

  /**
   * Validate and normalize branding fields in a settings update payload.
   * Mutates `payload` in place with normalized values.
   *
   * @param {Object} payload
   * @returns {string|null} error message if invalid, otherwise null
   */
  static validateBrandingUpdate(payload) {
    if (payload.brandingTitle !== undefined) {
      if (payload.brandingTitle === null || payload.brandingTitle === '') {
        payload.brandingTitle = 'Audiobookshelf Plus'
      } else if (typeof payload.brandingTitle !== 'string') {
        return 'brandingTitle must be a string'
      } else {
        const trimmed = payload.brandingTitle.trim()
        if (trimmed.length > 80) return 'brandingTitle must be 80 characters or fewer'
        payload.brandingTitle = trimmed || 'Audiobookshelf Plus'
      }
    }

    if (payload.brandingSubtitle !== undefined) {
      if (payload.brandingSubtitle === null || payload.brandingSubtitle === '') {
        payload.brandingSubtitle = null
      } else if (typeof payload.brandingSubtitle !== 'string') {
        return 'brandingSubtitle must be a string'
      } else {
        const trimmed = payload.brandingSubtitle.trim()
        if (trimmed.length > 160) return 'brandingSubtitle must be 160 characters or fewer'
        payload.brandingSubtitle = trimmed || null
      }
    }

    if (payload.brandingLogoUrl !== undefined) {
      if (payload.brandingLogoUrl === null || payload.brandingLogoUrl === '') {
        payload.brandingLogoUrl = null
      } else if (!ServerSettings.isValidBrandingLogoUrl(payload.brandingLogoUrl)) {
        return 'brandingLogoUrl must be an http(s) URL or a relative path starting with /'
      } else {
        payload.brandingLogoUrl = payload.brandingLogoUrl.trim()
      }
    }

    if (payload.brandingColorScheme !== undefined) {
      if (typeof payload.brandingColorScheme !== 'string' || !VALID_BRANDING_SCHEMES.has(payload.brandingColorScheme)) {
        return 'Invalid brandingColorScheme'
      }
    }

    if (payload.brandingAllowUserColorOverride !== undefined) {
      payload.brandingAllowUserColorOverride = !!payload.brandingAllowUserColorOverride
    }

    if (payload.allowUserHomeShelves !== undefined) {
      payload.allowUserHomeShelves = !!payload.allowUserHomeShelves
    }

    if (payload.brandingCustomColors !== undefined) {
      if (payload.brandingCustomColors === null) {
        payload.brandingCustomColors = null
      } else if (typeof payload.brandingCustomColors !== 'object' || Array.isArray(payload.brandingCustomColors)) {
        return 'brandingCustomColors must be an object or null'
      } else {
        const normalized = {}
        for (const key of BRANDING_COLOR_KEYS) {
          const val = payload.brandingCustomColors[key]
          if (val === undefined || val === null || val === '') continue
          if (typeof val !== 'string' || !HEX_COLOR_REGEX.test(val.trim())) {
            return `Invalid hex color for brandingCustomColors.${key}`
          }
          normalized[key] = val.trim().toLowerCase()
        }
        payload.brandingCustomColors = Object.keys(normalized).length ? normalized : null
      }
    }

    return null
  }
  constructor(settings) {
    this.id = 'server-settings'
    /** @type {string} JWT secret key ONLY used when JWT_SECRET_KEY is not set in ENV */
    this.tokenSecret = null

    // Scanner
    this.scannerParseSubtitle = false
    this.scannerFindCovers = false
    this.scannerCoverProvider = 'google'
    this.scannerPreferMatchedMetadata = false
    this.scannerDisableWatcher = false

    // Metadata - choose to store inside users library item folder
    this.storeCoverWithItem = false
    this.storeMetadataWithItem = false
    this.metadataFileFormat = 'json'

    // Security/Rate limits
    this.rateLimitLoginRequests = 10
    this.rateLimitLoginWindow = 10 * 60 * 1000 // 10 Minutes
    this.allowIframe = false

    // Backups
    this.backupPath = Path.join(global.MetadataPath, 'backups')
    this.backupSchedule = false // If false then auto-backups are disabled
    this.backupsToKeep = 2
    this.maxBackupSize = 1

    // Logger
    this.loggerDailyLogsToKeep = 7
    this.loggerScannerLogsToKeep = 2

    // Bookshelf Display
    this.homeBookshelfView = BookshelfView.DETAIL
    this.bookshelfView = BookshelfView.DETAIL

    // Podcasts
    this.podcastEpisodeSchedule = '0 * * * *' // Every hour

    // Sorting
    this.sortingIgnorePrefix = false
    this.sortingPrefixes = ['the', 'a']

    // Misc Flags
    this.chromecastEnabled = false
    this.dateFormat = 'MM/dd/yyyy'
    this.timeFormat = 'HH:mm'
    this.language = 'en-us'
    this.allowedOrigins = []

    this.logLevel = Logger.logLevel

    this.version = packageJson.version
    this.buildNumber = packageJson.buildNumber

    // Branding
    this.brandingTitle = 'Audiobookshelf Plus'
    this.brandingSubtitle = null
    this.brandingLogoUrl = null
    this.brandingColorScheme = 'default'
    this.brandingCustomColors = null
    this.brandingAllowUserColorOverride = true
    this.allowUserHomeShelves = true
    this.showAudibleRatings = true

    // Auth settings
    this.authLoginCustomMessage = null
    this.authActiveAuthMethods = ['local']

    // openid settings
    this.authOpenIDIssuerURL = null
    this.authOpenIDAuthorizationURL = null
    this.authOpenIDTokenURL = null
    this.authOpenIDUserInfoURL = null
    this.authOpenIDJwksURL = null
    this.authOpenIDLogoutURL = null
    this.authOpenIDClientID = null
    this.authOpenIDClientSecret = null
    this.authOpenIDTokenSigningAlgorithm = 'RS256'
    this.authOpenIDButtonText = 'Login with OpenId'
    this.authOpenIDAutoLaunch = false
    this.authOpenIDAutoRegister = false
    this.authOpenIDMatchExistingBy = null
    this.authOpenIDMobileRedirectURIs = ['audiobookshelf://oauth']
    this.authOpenIDGroupClaim = ''
    this.authOpenIDAdvancedPermsClaim = ''
    this.authOpenIDSubfolderForRedirectURLs = undefined

    if (settings) {
      this.construct(settings)
    }
  }

  construct(settings) {
    this.tokenSecret = settings.tokenSecret
    this.scannerFindCovers = !!settings.scannerFindCovers
    this.scannerCoverProvider = settings.scannerCoverProvider || 'google'
    this.scannerParseSubtitle = settings.scannerParseSubtitle
    this.scannerPreferMatchedMetadata = !!settings.scannerPreferMatchedMetadata
    this.scannerDisableWatcher = !!settings.scannerDisableWatcher

    this.storeCoverWithItem = !!settings.storeCoverWithItem
    this.storeMetadataWithItem = !!settings.storeMetadataWithItem
    this.metadataFileFormat = settings.metadataFileFormat || 'json'

    this.rateLimitLoginRequests = !isNaN(settings.rateLimitLoginRequests) ? Number(settings.rateLimitLoginRequests) : 10
    this.rateLimitLoginWindow = !isNaN(settings.rateLimitLoginWindow) ? Number(settings.rateLimitLoginWindow) : 10 * 60 * 1000 // 10 Minutes
    this.allowIframe = !!settings.allowIframe

    this.backupPath = settings.backupPath || Path.join(global.MetadataPath, 'backups')
    this.backupSchedule = settings.backupSchedule || false
    this.backupsToKeep = settings.backupsToKeep || 2
    this.maxBackupSize = settings.maxBackupSize === 0 ? 0 : settings.maxBackupSize || 1

    this.loggerDailyLogsToKeep = settings.loggerDailyLogsToKeep || 7
    this.loggerScannerLogsToKeep = settings.loggerScannerLogsToKeep || 2

    this.homeBookshelfView = settings.homeBookshelfView || BookshelfView.STANDARD
    this.bookshelfView = settings.bookshelfView || BookshelfView.STANDARD

    this.sortingIgnorePrefix = !!settings.sortingIgnorePrefix
    this.sortingPrefixes = settings.sortingPrefixes || ['the']
    this.chromecastEnabled = !!settings.chromecastEnabled
    this.dateFormat = settings.dateFormat || 'MM/dd/yyyy'
    this.timeFormat = settings.timeFormat || 'HH:mm'
    this.language = settings.language || 'en-us'
    this.allowedOrigins = settings.allowedOrigins || []
    this.logLevel = settings.logLevel || Logger.logLevel
    this.version = settings.version || null
    this.buildNumber = settings.buildNumber || 0 // Added v2.4.5

    // Branding
    this.brandingTitle = typeof settings.brandingTitle === 'string' && settings.brandingTitle.trim() ? settings.brandingTitle.trim().slice(0, 80) : 'Audiobookshelf Plus'
    this.brandingSubtitle = typeof settings.brandingSubtitle === 'string' && settings.brandingSubtitle.trim() ? settings.brandingSubtitle.trim().slice(0, 160) : null
    this.brandingLogoUrl = ServerSettings.isValidBrandingLogoUrl(settings.brandingLogoUrl) ? settings.brandingLogoUrl.trim() : null
    this.brandingColorScheme = VALID_BRANDING_SCHEMES.has(settings.brandingColorScheme) ? settings.brandingColorScheme : 'default'
    this.brandingAllowUserColorOverride = settings.brandingAllowUserColorOverride !== false
    this.allowUserHomeShelves = settings.allowUserHomeShelves !== false
    this.showAudibleRatings = settings.showAudibleRatings !== false
    if (settings.brandingCustomColors && typeof settings.brandingCustomColors === 'object' && !Array.isArray(settings.brandingCustomColors)) {
      const normalized = {}
      for (const key of BRANDING_COLOR_KEYS) {
        const val = settings.brandingCustomColors[key]
        if (typeof val === 'string' && HEX_COLOR_REGEX.test(val.trim())) {
          normalized[key] = val.trim().toLowerCase()
        }
      }
      this.brandingCustomColors = Object.keys(normalized).length ? normalized : null
    } else {
      this.brandingCustomColors = null
    }

    this.authLoginCustomMessage = sanitize(settings.authLoginCustomMessage) || null // Added v2.8.0
    this.authActiveAuthMethods = settings.authActiveAuthMethods || ['local']

    this.authOpenIDIssuerURL = settings.authOpenIDIssuerURL || null
    this.authOpenIDAuthorizationURL = settings.authOpenIDAuthorizationURL || null
    this.authOpenIDTokenURL = settings.authOpenIDTokenURL || null
    this.authOpenIDUserInfoURL = settings.authOpenIDUserInfoURL || null
    this.authOpenIDJwksURL = settings.authOpenIDJwksURL || null
    this.authOpenIDLogoutURL = settings.authOpenIDLogoutURL || null
    this.authOpenIDClientID = settings.authOpenIDClientID || null
    this.authOpenIDClientSecret = settings.authOpenIDClientSecret || null
    this.authOpenIDTokenSigningAlgorithm = settings.authOpenIDTokenSigningAlgorithm || 'RS256'
    this.authOpenIDButtonText = settings.authOpenIDButtonText || 'Login with OpenId'
    this.authOpenIDAutoLaunch = !!settings.authOpenIDAutoLaunch
    this.authOpenIDAutoRegister = !!settings.authOpenIDAutoRegister
    this.authOpenIDMatchExistingBy = settings.authOpenIDMatchExistingBy || null
    this.authOpenIDMobileRedirectURIs = settings.authOpenIDMobileRedirectURIs || ['audiobookshelf://oauth']
    this.authOpenIDGroupClaim = settings.authOpenIDGroupClaim || ''
    this.authOpenIDAdvancedPermsClaim = settings.authOpenIDAdvancedPermsClaim || ''
    this.authOpenIDSubfolderForRedirectURLs = settings.authOpenIDSubfolderForRedirectURLs

    if (!Array.isArray(this.authActiveAuthMethods)) {
      this.authActiveAuthMethods = ['local']
    }

    // remove uninitialized methods
    // OpenID
    if (this.authActiveAuthMethods.includes('openid') && !this.isOpenIDAuthSettingsValid) {
      this.authActiveAuthMethods.splice(this.authActiveAuthMethods.indexOf('openid', 0), 1)
    }

    // fallback to local
    if (!Array.isArray(this.authActiveAuthMethods) || this.authActiveAuthMethods.length == 0) {
      this.authActiveAuthMethods = ['local']
    }

    // Migrations
    if (settings.storeCoverWithBook != undefined) {
      // storeCoverWithBook was renamed to storeCoverWithItem in 2.0.0
      this.storeCoverWithItem = !!settings.storeCoverWithBook
    }
    if (settings.storeMetadataWithBook != undefined) {
      // storeMetadataWithBook was renamed to storeMetadataWithItem in 2.0.0
      this.storeMetadataWithItem = !!settings.storeMetadataWithBook
    }
    if (settings.homeBookshelfView == undefined) {
      // homeBookshelfView was added in 2.1.3
      this.homeBookshelfView = settings.bookshelfView
    }
    if (settings.metadataFileFormat == undefined) {
      // metadataFileFormat was added in 2.2.21
      // All users using old settings will stay abs until changed
      this.metadataFileFormat = 'abs'
    }

    // As of v2.4.5 only json is supported
    if (this.metadataFileFormat !== 'json') {
      Logger.warn(`[ServerSettings] Invalid metadataFileFormat ${this.metadataFileFormat} (as of v2.4.5 only json is supported)`)
      this.metadataFileFormat = 'json'
    }

    if (this.logLevel !== Logger.logLevel) {
      Logger.setLogLevel(this.logLevel)
    }

    if (process.env.BACKUP_PATH && this.backupPath !== process.env.BACKUP_PATH) {
      Logger.info(`[ServerSettings] Using backup path from environment variable ${process.env.BACKUP_PATH}`)
      this.backupPath = process.env.BACKUP_PATH
    }

    if (process.env.ALLOW_IFRAME === '1' && !this.allowIframe) {
      Logger.info(`[ServerSettings] Using allowIframe from environment variable`)
      this.allowIframe = true
    }
  }

  toJSON() {
    // Use toJSONForBrowser if sending to client
    return {
      id: this.id,
      tokenSecret: this.tokenSecret, // Do not return to client
      scannerFindCovers: this.scannerFindCovers,
      scannerCoverProvider: this.scannerCoverProvider,
      scannerParseSubtitle: this.scannerParseSubtitle,
      scannerPreferMatchedMetadata: this.scannerPreferMatchedMetadata,
      scannerDisableWatcher: this.scannerDisableWatcher,
      storeCoverWithItem: this.storeCoverWithItem,
      storeMetadataWithItem: this.storeMetadataWithItem,
      metadataFileFormat: this.metadataFileFormat,
      rateLimitLoginRequests: this.rateLimitLoginRequests,
      rateLimitLoginWindow: this.rateLimitLoginWindow,
      allowIframe: this.allowIframe,
      backupPath: this.backupPath,
      backupSchedule: this.backupSchedule,
      backupsToKeep: this.backupsToKeep,
      maxBackupSize: this.maxBackupSize,
      loggerDailyLogsToKeep: this.loggerDailyLogsToKeep,
      loggerScannerLogsToKeep: this.loggerScannerLogsToKeep,
      homeBookshelfView: this.homeBookshelfView,
      bookshelfView: this.bookshelfView,
      podcastEpisodeSchedule: this.podcastEpisodeSchedule,
      sortingIgnorePrefix: this.sortingIgnorePrefix,
      sortingPrefixes: [...this.sortingPrefixes],
      chromecastEnabled: this.chromecastEnabled,
      dateFormat: this.dateFormat,
      timeFormat: this.timeFormat,
      language: this.language,
      allowedOrigins: this.allowedOrigins,
      logLevel: this.logLevel,
      version: this.version,
      buildNumber: this.buildNumber,
      brandingTitle: this.brandingTitle,
      brandingSubtitle: this.brandingSubtitle,
      brandingLogoUrl: this.brandingLogoUrl,
      brandingColorScheme: this.brandingColorScheme,
      brandingCustomColors: this.brandingCustomColors,
      brandingAllowUserColorOverride: this.brandingAllowUserColorOverride,
      allowUserHomeShelves: this.allowUserHomeShelves,
      showAudibleRatings: this.showAudibleRatings,
      authLoginCustomMessage: this.authLoginCustomMessage,
      authActiveAuthMethods: this.authActiveAuthMethods,
      authOpenIDIssuerURL: this.authOpenIDIssuerURL,
      authOpenIDAuthorizationURL: this.authOpenIDAuthorizationURL,
      authOpenIDTokenURL: this.authOpenIDTokenURL,
      authOpenIDUserInfoURL: this.authOpenIDUserInfoURL,
      authOpenIDJwksURL: this.authOpenIDJwksURL,
      authOpenIDLogoutURL: this.authOpenIDLogoutURL,
      authOpenIDClientID: this.authOpenIDClientID, // Do not return to client
      authOpenIDClientSecret: this.authOpenIDClientSecret, // Do not return to client
      authOpenIDTokenSigningAlgorithm: this.authOpenIDTokenSigningAlgorithm,
      authOpenIDButtonText: this.authOpenIDButtonText,
      authOpenIDAutoLaunch: this.authOpenIDAutoLaunch,
      authOpenIDAutoRegister: this.authOpenIDAutoRegister,
      authOpenIDMatchExistingBy: this.authOpenIDMatchExistingBy,
      authOpenIDMobileRedirectURIs: this.authOpenIDMobileRedirectURIs, // Do not return to client
      authOpenIDGroupClaim: this.authOpenIDGroupClaim, // Do not return to client
      authOpenIDAdvancedPermsClaim: this.authOpenIDAdvancedPermsClaim, // Do not return to client
      authOpenIDSubfolderForRedirectURLs: this.authOpenIDSubfolderForRedirectURLs
    }
  }

  /**
   * Host timezone used by cron schedulers (not persisted in settings)
   * @returns {string} IANA timezone name, e.g. "America/New_York"
   */
  static getHostTimeZone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    } catch {
      return 'UTC'
    }
  }

  toJSONForBrowser() {
    const json = this.toJSON()
    delete json.tokenSecret
    delete json.authOpenIDClientID
    delete json.authOpenIDClientSecret
    delete json.authOpenIDMobileRedirectURIs
    delete json.authOpenIDGroupClaim
    delete json.authOpenIDAdvancedPermsClaim
    json.timeZone = ServerSettings.getHostTimeZone()
    return json
  }

  get branding() {
    return {
      title: this.brandingTitle || 'Audiobookshelf Plus',
      subtitle: this.brandingSubtitle || null,
      logoUrl: this.brandingLogoUrl || null,
      colorScheme: this.brandingColorScheme || 'default',
      customColors: this.brandingCustomColors || null,
      allowUserColorOverride: this.brandingAllowUserColorOverride !== false,
      allowUserHomeShelves: this.allowUserHomeShelves !== false
    }
  }

  get supportedAuthMethods() {
    return ['local', 'openid']
  }

  /**
   * Auth settings required for openid to be valid
   */
  get isOpenIDAuthSettingsValid() {
    return this.authOpenIDIssuerURL && this.authOpenIDAuthorizationURL && this.authOpenIDTokenURL && this.authOpenIDUserInfoURL && this.authOpenIDJwksURL && this.authOpenIDClientID && this.authOpenIDClientSecret && this.authOpenIDTokenSigningAlgorithm
  }

  get authenticationSettings() {
    return {
      authLoginCustomMessage: this.authLoginCustomMessage,
      authActiveAuthMethods: this.authActiveAuthMethods,
      authOpenIDIssuerURL: this.authOpenIDIssuerURL,
      authOpenIDAuthorizationURL: this.authOpenIDAuthorizationURL,
      authOpenIDTokenURL: this.authOpenIDTokenURL,
      authOpenIDUserInfoURL: this.authOpenIDUserInfoURL,
      authOpenIDJwksURL: this.authOpenIDJwksURL,
      authOpenIDLogoutURL: this.authOpenIDLogoutURL,
      authOpenIDClientID: this.authOpenIDClientID, // Do not return to client
      authOpenIDClientSecret: this.authOpenIDClientSecret, // Do not return to client
      authOpenIDTokenSigningAlgorithm: this.authOpenIDTokenSigningAlgorithm,
      authOpenIDButtonText: this.authOpenIDButtonText,
      authOpenIDAutoLaunch: this.authOpenIDAutoLaunch,
      authOpenIDAutoRegister: this.authOpenIDAutoRegister,
      authOpenIDMatchExistingBy: this.authOpenIDMatchExistingBy,
      authOpenIDMobileRedirectURIs: this.authOpenIDMobileRedirectURIs, // Do not return to client
      authOpenIDGroupClaim: this.authOpenIDGroupClaim, // Do not return to client
      authOpenIDAdvancedPermsClaim: this.authOpenIDAdvancedPermsClaim, // Do not return to client
      authOpenIDSubfolderForRedirectURLs: this.authOpenIDSubfolderForRedirectURLs,

      authOpenIDSamplePermissions: User.getSampleAbsPermissions()
    }
  }

  get authFormData() {
    const clientFormData = {
      authLoginCustomMessage: sanitize(this.authLoginCustomMessage)
    }
    if (this.authActiveAuthMethods.includes('openid')) {
      clientFormData.authOpenIDButtonText = this.authOpenIDButtonText
      clientFormData.authOpenIDAutoLaunch = this.authOpenIDAutoLaunch
    }
    return clientFormData
  }

  /**
   * Update server settings
   *
   * @param {Object} payload
   * @returns {boolean} true if updates were made
   */
  update(payload) {
    let hasUpdates = false
    for (const key in payload) {
      if (!PATCHABLE_SETTINGS_KEYS.has(key)) continue

      const changed = key === 'brandingCustomColors' ? JSON.stringify(this[key]) !== JSON.stringify(payload[key]) : this[key] !== payload[key]
      if (changed) {
        if (key === 'logLevel') {
          Logger.setLogLevel(payload[key])
        }
        this[key] = payload[key]
        hasUpdates = true
      }
    }
    return hasUpdates
  }
}
module.exports = ServerSettings
