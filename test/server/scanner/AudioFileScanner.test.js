const assert = require('assert')
const AudioFileScanner = require('../../../server/scanner/AudioFileScanner')

describe('AudioFileScanner', () => {
  it('detects corrupted Audible promo-reel URL / |adbl| title tags', () => {
    assert.strictEqual(
      AudioFileScanner.isCorruptedTitleTag('https://m.media-amazon.com/images/I/C1IwwWbQscL.mp4 |adbl| A lone astronaut must save the earth'),
      true
    )
    assert.strictEqual(AudioFileScanner.isCorruptedTitleTag('http://example.com/reel.mp4'), true)
    assert.strictEqual(AudioFileScanner.isCorruptedTitleTag('Some promo |adbl| blurb'), true)
    assert.strictEqual(AudioFileScanner.isCorruptedTitleTag('Project Hail Mary'), false)
    assert.strictEqual(AudioFileScanner.isCorruptedTitleTag('1984'), false)
    assert.strictEqual(AudioFileScanner.isCorruptedTitleTag(null), false)
  })

  it('falls back to tagTitle when tagAlbum is a corrupted Audible reel URL', () => {
    const bookMetadata = { title: 'Folder Title' }
    const audioFiles = [
      {
        metaTags: {
          tagAlbum: 'https://m.media-amazon.com/images/I/C1IwwWbQscL.mp4 |adbl| A lone astronaut must save the earth',
          tagTitle: 'Project Hail Mary',
          tagArtist: 'Andy Weir'
        },
        chapters: []
      }
    ]
    const mockScan = { addLog() {} }

    AudioFileScanner.setBookMetadataFromAudioMetaTags('Folder Title', audioFiles, bookMetadata, mockScan)
    assert.strictEqual(bookMetadata.title, 'Project Hail Mary')
    assert.deepStrictEqual(bookMetadata.authors, ['Andy Weir'])
  })

  it('preserves folder title if both tagAlbum and tagTitle are corrupted', () => {
    const bookMetadata = { title: 'Project Hail Mary' }
    const audioFiles = [
      {
        metaTags: {
          tagAlbum: 'https://m.media-amazon.com/images/I/C1IwwWbQscL.mp4 |adbl| Blurb',
          tagTitle: 'https://m.media-amazon.com/images/I/other.mp4'
        },
        chapters: []
      }
    ]
    const mockScan = { addLog() {} }

    AudioFileScanner.setBookMetadataFromAudioMetaTags('Project Hail Mary', audioFiles, bookMetadata, mockScan)
    assert.strictEqual(bookMetadata.title, 'Project Hail Mary')
  })
})
