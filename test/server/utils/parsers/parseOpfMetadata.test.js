const chai = require('chai')
const expect = chai.expect
const { parseOpfMetadataXML } = require('../../../../server/utils/parsers/parseOpfMetadata')

describe('parseOpfMetadata - test series', async () => {
  it('test one series', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <metadata>
                  <meta name="calibre:series" content="Serie"/>
                  <meta name="calibre:series_index" content="1"/>
              </metadata>
            </package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([{ name: 'Serie', sequence: '1' }])
  })

  it('test more then 1 series - in correct order', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <metadata>
                  <meta name="calibre:series" content="Serie 1"/>
                  <meta name="calibre:series_index" content="1"/>
                  <meta name="calibre:series" content="Serie 2"/>
                  <meta name="calibre:series_index" content="2"/>
                  <meta name="calibre:series" content="Serie 3"/>
                  <meta name="calibre:series_index" content="3"/>
              </metadata>
            </package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([
      { name: 'Serie 1', sequence: '1' },
      { name: 'Serie 2', sequence: '2' },
      { name: 'Serie 3', sequence: '3' }
    ])
  })

  it('test messed order of series content and index', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <metadata>
                  <meta name="calibre:series" content="Serie 1"/>
                  <meta name="calibre:series_index" content="1"/>
                  <meta name="calibre:series_index" content="2"/>
                  <meta name="calibre:series_index" content="3"/>
                  <meta name="calibre:series" content="Serie 3"/>
              </metadata>
            </package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([
      { name: 'Serie 1', sequence: '1' },
      { name: 'Serie 3', sequence: null }
    ])
  })

  it('test different values of series content and index', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <metadata>
                  <meta name="calibre:series" content="Serie 1"/>
                  <meta name="calibre:series_index"/>
                  <meta name="calibre:series" content="Serie 2"/>
                  <meta name="calibre:series_index" content="abc"/>
                  <meta name="calibre:series" content="Serie 3"/>
                  <meta name="calibre:series_index" content=""/>
              </metadata>
            </package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([
      { name: 'Serie 1', sequence: null },
      { name: 'Serie 2', sequence: 'abc' },
      { name: 'Serie 3', sequence: null }
    ])
  })

  it('test empty series content', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <metadata>
                  <meta name="calibre:series" content=""/>
                  <meta name="calibre:series_index" content=""/>
              </metadata>
            </package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([])
  })

  it('test series and index using an xml namespace', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <ns0:package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <ns0:metadata>
                  <ns0:meta name="calibre:series" content="Serie 1"/>
                  <ns0:meta name="calibre:series_index" content=""/>
              </ns0:metadata>
            </ns0:package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([{ name: 'Serie 1', sequence: null }])
  })

  it('test series and series index not directly underneath', async () => {
    const opf = `
            <?xml version='1.0' encoding='UTF-8'?>
            <package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xml:lang="en" version="3.0" unique-identifier="bookid">
              <metadata>
                  <meta name="calibre:series" content="Serie 1"/>
                  <meta name="calibre:title_sort" content="Test Title"/>
                  <meta name="calibre:series_index" content="1"/>
              </metadata>
            </package>
        `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.series).to.deep.equal([{ name: 'Serie 1', sequence: '1' }])
  })

  it('test author is parsed from refines meta', async () => {
    const opf = `
        <package version="3.0" unique-identifier="uuid_id" prefix="rendition: http://www.idpf.org/vocab/rendition/#" xmlns="http://www.idpf.org/2007/opf">
          <metadata>
            <dc:creator id="create1">Nevil Shute</dc:creator>
            <meta refines="#create1" property="role" scheme="marc:relators">aut</meta>
            <meta refines="#create1" property="file-as">Shute, Nevil</meta>
          </metadata>
        </package>
      `
    const parsedOpf = await parseOpfMetadataXML(opf)
    expect(parsedOpf.authors).to.deep.equal(['Nevil Shute'])
  })

  it('parses EPUB 3 prefixed identifiers (audible:, asin:, urn:isbn:, EbookISBN) and ignores UUID asins', async () => {
    const opf = `
      <package version="3.0" xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
        <metadata>
          <dc:identifier id="uuid_id">uuid:ff1c42aa-fe98-4154-8ada-78e7325b848c</dc:identifier>
          <dc:identifier>asin:B08V4QSV6W</dc:identifier>
          <dc:identifier>asin:c84d56eb-ccf9-492f-b618-1c89a6c24290</dc:identifier>
          <dc:identifier id="isbn1" opf:scheme="onix:codelist5">urn:isbn:9780593820285</dc:identifier>
          <meta refines="#isbn1" property="identifier-type" scheme="onix:codelist5">15</meta>
          <dc:identifier id="EbookISBN">9780593135211</dc:identifier>
          <dc:identifier>audible:B094WYX4YZ</dc:identifier>
        </metadata>
      </package>
    `
    const parsedOpf = await parseOpfMetadataXML(opf)
    // Audible ASIN is prioritized first, Kindle ASIN is preserved, UUID ASIN is ignored
    expect(parsedOpf.asin).to.equal('B094WYX4YZ')
    expect(parsedOpf.asins).to.deep.equal(['B094WYX4YZ', 'B08V4QSV6W'])
    expect(parsedOpf.isbn).to.equal('9780593820285')
    expect(parsedOpf.isbns).to.deep.equal(['9780593820285', '9780593135211'])
  })
})
