const { expect } = require('chai')
const User = require('../../../server/models/User')
const LibraryItemController = require('../../../server/controllers/LibraryItemController')

/**
 * Create a lightweight User instance that works both when Sequelize has initialized
 * User.prototype attribute getters/setters (full suite) and when run standalone.
 */
function makeUser(props) {
  const user = Object.create(User.prototype)
  user.dataValues = { ...props }
  user._previousDataValues = {}
  user._changed = new Set()
  user._options = {}
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(user, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    })
  }
  return user
}

describe('User epub3ReadAlong permission', () => {
  it('includes epub3ReadAlong: true in default permissions for all user types', () => {
    for (const type of ['root', 'admin', 'user', 'guest']) {
      const defaults = User.getDefaultPermissionsForUserType(type)
      expect(defaults.epub3ReadAlong).to.equal(true)
    }
  })

  it('maps canAccessEpub3ReadAlong in User.permissionMapping for OpenID', () => {
    expect(User.permissionMapping.canAccessEpub3ReadAlong).to.equal('epub3ReadAlong')
  })

  it('defaults canAccessEpub3ReadAlong to true for legacy users without the key', () => {
    const user = makeUser({
      type: 'user',
      isActive: true,
      permissions: { download: true }
    })
    expect(user.canAccessEpub3ReadAlong).to.equal(true)
  })

  it('denies canAccessEpub3ReadAlong when explicitly set to false for non-root users', () => {
    const user = makeUser({
      type: 'user',
      isActive: true,
      permissions: { download: true, epub3ReadAlong: false }
    })
    expect(user.canAccessEpub3ReadAlong).to.equal(false)
  })

  it('allows root user even if epub3ReadAlong is false, and denies inactive users', () => {
    const rootUser = makeUser({
      type: 'root',
      isActive: true,
      permissions: { epub3ReadAlong: false }
    })
    expect(rootUser.canAccessEpub3ReadAlong).to.equal(true)

    const inactiveUser = makeUser({
      type: 'user',
      isActive: false,
      permissions: { epub3ReadAlong: true }
    })
    expect(inactiveUser.canAccessEpub3ReadAlong).to.equal(false)
  })

  it('serializes normalized epub3ReadAlong boolean in toOldJSONForBrowser()', () => {
    const legacyUser = makeUser({
      id: 'u1',
      username: 'legacy',
      email: null,
      type: 'user',
      isActive: true,
      isLocked: false,
      createdAt: new Date(1000),
      permissions: { download: true },
      extraData: {}
    })

    const json1 = legacyUser.toOldJSONForBrowser()
    expect(json1.permissions.epub3ReadAlong).to.equal(true)

    legacyUser.permissions = { download: true, epub3ReadAlong: false }
    const json2 = legacyUser.toOldJSONForBrowser()
    expect(json2.permissions.epub3ReadAlong).to.equal(false)
  })

  it('returns 403 from getEpub3File, getEpub3Manifest, and getEpub3AudioTrack when permission is denied', async () => {
    const makeRes = () => {
      const res = {
        statusCode: null,
        sendStatus(code) {
          this.statusCode = code
          return this
        },
        status(code) {
          this.statusCode = code
          return { send: () => this }
        }
      }
      return res
    }

    const deniedUser = makeUser({
      username: 'restricted',
      type: 'user',
      isActive: true,
      permissions: { epub3ReadAlong: false }
    })

    const req = {
      user: deniedUser,
      libraryItem: { isBook: true },
      params: { trackIndex: '0' },
      query: {}
    }

    const resFile = makeRes()
    await LibraryItemController.getEpub3File(req, resFile)
    expect(resFile.statusCode).to.equal(403)

    const resManifest = makeRes()
    await LibraryItemController.getEpub3Manifest(req, resManifest)
    expect(resManifest.statusCode).to.equal(403)

    const resAudio = makeRes()
    await LibraryItemController.getEpub3AudioTrack(req, resAudio)
    expect(resAudio.statusCode).to.equal(403)
  })
})
