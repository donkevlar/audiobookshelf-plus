import { attachRefreshedSessionCookies, buildBackendUrl, fetchBackendWithCookieRefresh, invalidPathParamResponse } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Proxy endpoint for EPUB3 Media Overlays manifest (cues, chapters, audio tracks, sync config).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cookieStore = await cookies()
  const baseBackendUrl = buildBackendUrl`/api/items/${id}/epub3/manifest`
  if (!baseBackendUrl) return invalidPathParamResponse()

  const search = request.nextUrl.search || ''
  const backendUrl = `${baseBackendUrl}${search}`

  try {
    const result = await fetchBackendWithCookieRefresh(backendUrl, cookieStore)
    if (!result.ok) {
      return attachRefreshedSessionCookies(NextResponse.json({ error: result.error }, { status: result.status }), result.refreshedTokens)
    }

    const data = await result.upstream.json()
    return attachRefreshedSessionCookies(NextResponse.json(data, { status: 200 }), result.refreshedTokens)
  } catch (error) {
    console.error('[Epub3ManifestProxy] Error fetching manifest:', error)
    return NextResponse.json({ error: 'Failed to fetch EPUB3 manifest' }, { status: 500 })
  }
}
