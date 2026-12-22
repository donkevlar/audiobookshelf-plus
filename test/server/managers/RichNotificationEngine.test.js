/* global FormData */
const { expect } = require('chai')
const sinon = require('sinon')
const axios = require('axios')
const Notification = require('../../../server/objects/Notification')
const NotificationSettings = require('../../../server/objects/settings/NotificationSettings')
const NotificationManager = require('../../../server/managers/NotificationManager')
const Database = require('../../../server/Database')

describe('Rich Webhook Notification Engine (Bookshelf Traveler Cards)', () => {
  afterEach(() => {
    sinon.restore()
    NotificationManager.recentDeliveries.clear()
  })

  it('builds a Bookshelf Traveler–style Discord embed card for onBookAdded with cover image, fields, color, and footer', () => {
    const notif = new Notification()
    notif.setData({
      eventName: 'onBookAdded',
      deliveryType: 'discord',
      embedColor: '#1AD691',
      coverStyle: 'image',
      urls: ['https://discord.com/api/webhooks/123/abc'],
      titleTemplate: '{{bookTitle}}',
      bodyTemplate: 'Recently added to {{libraryName}} by {{bookAuthor}}.',
      enabled: true
    })

    const payload = notif.getDiscordPayload(
      {
        libraryItemId: 'item-123',
        libraryId: 'lib-1',
        libraryName: 'Audiobooks',
        bookTitle: 'Project Hail Mary',
        bookAuthor: 'Andy Weir',
        bookNarrator: 'Ray Porter',
        bookDuration: '16h 10m',
        hasEpub3: 'Yes',
        addedAt: '2026-12-04T12:00:00.000Z',
        itemUrl: 'https://books.example.com/library/lib-1/item/item-123',
        coverUrl: 'https://books.example.com/api/items/item-123/cover'
      },
      {
        serverTitle: 'Audiobookshelf Plus',
        publicUrl: 'https://books.example.com',
        logoUrl: 'https://books.example.com/public/branding/icon'
      }
    )

    expect(payload.username).to.equal('Audiobookshelf Plus')
    expect(payload.avatar_url).to.equal('https://books.example.com/public/branding/icon')
    expect(payload.embeds).to.have.lengthOf(1)
    const embed = payload.embeds[0]
    expect(embed.title).to.equal('Project Hail Mary')
    expect(embed.url).to.equal('https://books.example.com/library/lib-1/item/item-123')
    expect(embed.color).to.equal(0x1ad691)
    expect(embed.image.url).to.equal('https://books.example.com/api/items/item-123/cover')
    expect(embed.footer.text).to.equal('Audiobookshelf Plus • Audiobooks')
    const fieldNames = embed.fields.map((f) => f.name)
    expect(fieldNames).to.include.members(['Author', 'Narrator', 'Duration', 'Library', 'Read-Along', 'Added'])
  })

  it('supports thumbnail and none coverStyle options for Discord cards', () => {
    const notif = new Notification()
    notif.setData({
      eventName: 'onBookFinished',
      deliveryType: 'discord',
      coverStyle: 'thumbnail',
      urls: ['https://discord.com/api/webhooks/123/abc'],
      titleTemplate: 'Recently Finished | {{bookTitle}}',
      bodyTemplate: '{{username}} finished {{bookTitle}}',
      enabled: true
    })

    const thumbPayload = notif.getDiscordPayload({
      bookTitle: 'Dune',
      bookAuthor: 'Frank Herbert',
      username: 'kevin',
      coverUrl: 'https://books.example.com/api/items/dune/cover'
    })
    expect(thumbPayload.embeds[0].thumbnail.url).to.equal('https://books.example.com/api/items/dune/cover')
    expect(thumbPayload.embeds[0].image).to.equal(undefined)

    notif.update({ coverStyle: 'none' })
    const noCoverPayload = notif.getDiscordPayload({
      bookTitle: 'Dune',
      bookAuthor: 'Frank Herbert',
      username: 'kevin',
      coverUrl: 'https://books.example.com/api/items/dune/cover'
    })
    expect(noCoverPayload.embeds[0].thumbnail).to.equal(undefined)
    expect(noCoverPayload.embeds[0].image).to.equal(undefined)
  })

  it('builds a clean generic JSON webhook payload', () => {
    const notif = new Notification()
    notif.setData({
      eventName: 'onBookFinished',
      deliveryType: 'webhook',
      urls: ['https://hooks.example.com/abs'],
      titleTemplate: '{{bookTitle}} finished',
      bodyTemplate: '{{username}} finished {{bookTitle}}',
      enabled: true
    })

    const payload = notif.getWebhookPayload(
      { libraryId: 'lib-1', bookTitle: 'Dune', username: 'kevin', itemUrl: 'https://books.example.com/item/1' },
      { serverTitle: 'Audiobookshelf Plus', publicUrl: 'https://books.example.com' }
    )
    expect(payload.event).to.equal('onBookFinished')
    expect(payload.title).to.equal('Dune finished')
    expect(payload.body).to.equal('kevin finished Dune')
    expect(payload.itemUrl).to.equal('https://books.example.com/item/1')
    expect(payload.serverTitle).to.equal('Audiobookshelf Plus')
  })

  it('marks NotificationSettings useable without Apprise when a direct Discord/Webhook notification is enabled and filters by libraryId', () => {
    const settings = new NotificationSettings()
    expect(settings.isUseable).to.equal(false)

    settings.update({ publicUrl: 'https://books.example.com/' })
    expect(settings.publicUrl).to.equal('https://books.example.com')

    settings.createNotification({
      eventName: 'onBookAdded',
      libraryId: 'lib-audiobooks',
      deliveryType: 'discord',
      urls: ['https://discord.com/api/webhooks/123/abc'],
      titleTemplate: '{{bookTitle}}',
      bodyTemplate: '{{bookAuthor}}',
      enabled: true
    })

    expect(settings.isUseable).to.equal(true)
    expect(settings.getActiveNotificationsForEvent('onBookAdded', 'lib-audiobooks')).to.have.lengthOf(1)
    expect(settings.getActiveNotificationsForEvent('onBookAdded', 'lib-other')).to.have.lengthOf(0)
  })

  it('posts directly to Discord webhook URLs without requiring Apprise API URL and deduplicates rapid repeats', async () => {
    const settings = new NotificationSettings()
    settings.update({ publicUrl: 'https://books.example.com' })
    settings.createNotification({
      eventName: 'onBookAdded',
      deliveryType: 'discord',
      urls: ['https://discord.com/api/webhooks/999/secret'],
      titleTemplate: '{{bookTitle}}',
      bodyTemplate: 'Added {{bookTitle}}',
      enabled: true
    })
    const notif = settings.notifications[0]

    sinon.stub(Database, 'notificationSettings').get(() => settings)
    sinon.stub(Database, 'serverSettings').get(() => ({ branding: { title: 'Audiobookshelf Plus' } }))
    const postStub = sinon.stub(axios, 'post').resolves({ status: 204, data: '' })

    const ok = await NotificationManager.sendNotification(notif, {
      libraryItemId: 'li-1',
      bookTitle: 'Dune',
      bookAuthor: 'Frank Herbert'
    })
    expect(ok).to.equal(true)
    expect(postStub.calledOnce).to.equal(true)
    expect(postStub.firstCall.args[0]).to.equal('https://discord.com/api/webhooks/999/secret')
    expect(postStub.firstCall.args[1].embeds[0].title).to.equal('Dune')

    // Deduplication check
    expect(NotificationManager.isDuplicateDelivery(notif.id, 'onBookAdded', { libraryItemId: 'li-1' })).to.equal(false)
    expect(NotificationManager.isDuplicateDelivery(notif.id, 'onBookAdded', { libraryItemId: 'li-1' })).to.equal(true)
  })

  it('builds v3 /library/:libraryId/item/:id URLs with /item/:id fallback when libraryId is omitted', () => {
    const settings = new NotificationSettings()
    settings.update({ publicUrl: 'https://books.example.com' })
    sinon.stub(Database, 'notificationSettings').get(() => settings)

    expect(NotificationManager.buildItemUrls('item-123', 'lib-1')).to.deep.equal({
      itemUrl: 'https://books.example.com/library/lib-1/item/item-123',
      coverUrl: 'https://books.example.com/api/items/item-123/cover'
    })
    expect(NotificationManager.buildItemUrls('item-123')).to.deep.equal({
      itemUrl: 'https://books.example.com/item/item-123',
      coverUrl: 'https://books.example.com/api/items/item-123/cover'
    })

    const notif = new Notification()
    notif.setData({ eventName: 'onBookAdded', deliveryType: 'discord', titleTemplate: '{{bookTitle}}', bodyTemplate: '{{bookAuthor}}', enabled: true })
    const withLib = notif.getDiscordPayload({ libraryItemId: 'item-123', libraryId: 'lib-1', bookTitle: 'Dune', bookAuthor: 'Frank Herbert' }, { publicUrl: 'https://books.example.com' })
    expect(withLib.embeds[0].url).to.equal('https://books.example.com/library/lib-1/item/item-123')
    const withoutLib = notif.getDiscordPayload({ libraryItemId: 'item-123', bookTitle: 'Dune', bookAuthor: 'Frank Herbert' }, { publicUrl: 'https://books.example.com' })
    expect(withoutLib.embeds[0].url).to.equal('https://books.example.com/item/item-123')
  })

  it('uploads local coverPath directly to Discord as multipart attachment://cover.png so private/LAN servers always show artwork', async () => {
    const Path = require('path')
    const logoPath = Path.join(process.cwd(), 'images', 'Logo.png')
    const settings = new NotificationSettings()
    settings.createNotification({
      eventName: 'onBookAdded',
      deliveryType: 'discord',
      coverStyle: 'image',
      urls: ['https://discord.com/api/webhooks/999/secret'],
      titleTemplate: '{{bookTitle}}',
      bodyTemplate: 'Added {{bookTitle}}',
      enabled: true
    })
    const notif = settings.notifications[0]

    sinon.stub(Database, 'notificationSettings').get(() => settings)
    sinon.stub(Database, 'serverSettings').get(() => ({ branding: { title: 'Audiobookshelf Plus' } }))
    const fetchStub = sinon.stub(global, 'fetch').resolves({ ok: true, status: 200 })

    const ok = await NotificationManager.sendNotification(notif, {
      libraryItemId: 'li-cover-test',
      bookTitle: 'Project Hail Mary',
      bookAuthor: 'Andy Weir',
      coverPath: logoPath
    })

    expect(ok).to.equal(true)
    expect(fetchStub.calledOnce).to.equal(true)
    const [url, init] = fetchStub.firstCall.args
    expect(url).to.equal('https://discord.com/api/webhooks/999/secret')
    expect(init.body).to.be.instanceOf(FormData)
    const payloadJson = JSON.parse(init.body.get('payload_json'))
    expect(payloadJson.embeds[0].image.url).to.equal('attachment://cover.png')
    expect(init.body.get('files[0]')).to.not.equal(null)
  })
})
