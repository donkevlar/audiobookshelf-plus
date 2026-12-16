const express = require('express')
const Path = require('path')

const Logger = require('../Logger')
const SocketAuthority = require('../SocketAuthority')

const fs = require('../libs/fsExtra')
const { isClientAbortError } = require('../utils/audioStreamHelper')

class HlsRouter {
  constructor(auth, playbackSessionManager) {
    this.auth = auth
    this.playbackSessionManager = playbackSessionManager

    this.router = express()
    this.router.disable('x-powered-by')
    this.init()
  }

  init() {
    this.router.get('/:stream/:file', this.streamFileRequest.bind(this))
  }

  parseSegmentFilename(filename) {
    var basename = Path.basename(filename, Path.extname(filename))
    var num_part = basename.split('-')[1]
    return Number(num_part)
  }

  /**
   * Ensure filepath is inside streamDir
   * Used to prevent arbitrary file reads
   * @see https://nodejs.org/api/path.html#pathrelativefrom-to
   *
   * @param {string} streamDir
   * @param {string} filepath
   * @returns {boolean}
   */
  validateStreamFilePath(streamDir, filepath) {
    const relative = Path.relative(streamDir, filepath)
    return relative && !relative.startsWith('..') && !Path.isAbsolute(relative)
  }

  /**
   * Wait briefly for an upcoming HLS segment that FFmpeg is actively transcoding
   * so clients do not receive premature 404s during startup or seeks.
   *
   * @param {express.Request} req
   * @param {import('../objects/Stream')} stream
   * @param {string} fullFilePath
   * @param {number} segNum
   * @param {number} [timeoutMs=4000]
   * @returns {Promise<boolean>}
   */
  async waitForSegment(req, stream, fullFilePath, segNum, timeoutMs = 4000) {
    if (typeof stream.isSegmentPending !== 'function' || !stream.isSegmentPending(segNum)) {
      return false
    }

    let aborted = false
    const onClose = () => {
      aborted = true
    }
    req.once('close', onClose)

    const deadline = Date.now() + timeoutMs
    try {
      while (!aborted && Date.now() < deadline) {
        if (await fs.pathExists(fullFilePath)) {
          return true
        }
        if (!stream.isSegmentPending(segNum)) {
          return await fs.pathExists(fullFilePath)
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      return !aborted && (await fs.pathExists(fullFilePath))
    } finally {
      req.removeListener('close', onClose)
    }
  }

  /**
   * GET /hls/:stream/:file
   * File must have extname .ts or .m3u8
   *
   * @param {express.Request} req
   * @param {express.Response} res
   */
  async streamFileRequest(req, res) {
    const streamId = req.params.stream
    // Ensure stream is open
    const stream = this.playbackSessionManager.getStream(streamId)
    if (!stream) {
      Logger.error(`[HlsRouter] Stream "${streamId}" does not exist`)
      return res.sendStatus(404)
    }

    // Ensure stream filepath is valid
    const streamDir = Path.join(this.playbackSessionManager.StreamsPath, streamId)
    const fullFilePath = Path.join(streamDir, req.params.file)
    if (!this.validateStreamFilePath(streamDir, fullFilePath)) {
      Logger.error(`[HlsRouter] Invalid file parameter "${req.params.file}"`)
      return res.sendStatus(400)
    }

    const fileExt = Path.extname(req.params.file)
    if (fileExt !== '.ts' && fileExt !== '.m3u8') {
      Logger.error(`[HlsRouter] Invalid file parameter "${req.params.file}" extname. Must be .ts or .m3u8`)
      return res.sendStatus(400)
    }

    let exists = await fs.pathExists(fullFilePath)
    if (!exists && fileExt === '.ts') {
      const segNum = this.parseSegmentFilename(req.params.file)
      exists = await this.waitForSegment(req, stream, fullFilePath, segNum)
    }

    if (!exists) {
      if (res.writableEnded || req.aborted) return
      Logger.warn('File path does not exist', fullFilePath)

      if (fileExt === '.ts') {
        const segNum = this.parseSegmentFilename(req.params.file)

        if (stream.isResetting) {
          Logger.info(`[HlsRouter] Stream ${streamId} is currently resetting`)
        } else {
          const startTimeForReset = await stream.checkSegmentNumberRequest(segNum)
          if (startTimeForReset) {
            // HLS.js will restart the stream at the new time
            Logger.info(`[HlsRouter] Resetting Stream - notify client @${startTimeForReset}s`)
            SocketAuthority.clientEmitter(stream.user.id, 'stream_reset', {
              startTime: startTimeForReset,
              streamId: stream.id
            })
          }
        }
      }
      return res.sendStatus(404)
    }

    if (res.writableEnded || req.aborted) return

    res.setHeader('X-Accel-Buffering', 'no')
    if (fileExt === '.ts') {
      res.setHeader('Content-Type', 'video/mp2t')
      res.setHeader('Cache-Control', 'private, max-age=3600')
    } else {
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl')
      res.setHeader('Cache-Control', 'no-cache')
    }

    res.sendFile(fullFilePath, { cacheControl: false }, (error) => {
      if (error && !isClientAbortError(error)) {
        Logger.error(`[HlsRouter] Failed to send HLS file "${fullFilePath}"`, error)
        if (!res.headersSent) {
          res.sendStatus(error.code === 'ENOENT' ? 404 : 500)
        }
      }
    })
  }
}
module.exports = HlsRouter
