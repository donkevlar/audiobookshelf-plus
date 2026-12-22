import { getProxiedFileSecurityHeaders } from '@/lib/proxyFileSecurity'
import { attachRefreshedSessionCookies, buildBackendUrl, fetchBackendWithCookieRefresh, invalidPathParamResponse } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Stream an embedded EPUB3 audio track with HTTP 206 Range forwarding.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; trackIndex: string }> }) {
  const { id, trackIndex } = await params
  const cookieStore = await cookies()
  const baseBackendUrl = buildBackendUrl`/api/items/${id}/epub3/audio/${trackIndex}`
  if (!baseBackendUrl) return invalidPathParamResponse()

  const search = request.nextUrl.search || ''
  const backendUrl = `${baseBackendUrl}${search}`
  const range = request.headers.get('range')

  const result = await fetchBackendWithCookieRefresh(backendUrl, cookieStore, {
    headers: range ? { Range: range } : undefined
  })

  if (!result.ok) {
    return attachRefreshedSessionCookies(NextResponse.json({ error: result.error }, { status: result.status }), result.refreshedTokens)
  }

  const upstream = result.upstream
  const secured = getProxiedFileSecurityHeaders(upstream.headers.get('content-type') || 'audio/mpeg')
  const headers = new Headers()
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(name)
    if (value) headers.set(name, value)
  }
  for (const [name, value] of Object.entries(secured.headers)) {
    headers.set(name, value)
  }
  headers.set('Cache-Control', 'private, no-store')

  return attachRefreshedSessionCookies(new NextResponse(upstream.body, { status: upstream.status, headers }), result.refreshedTokens)
}
