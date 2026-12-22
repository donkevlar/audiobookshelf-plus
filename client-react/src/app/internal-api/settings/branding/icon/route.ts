import { attachRefreshedSessionCookies, buildBackendUrl, fetchBackendWithCookieRefresh } from '@/lib/serverBackendProxy'
import { proxyMultipartUploadRoute } from '@/lib/proxyMultipartUpload'
import { rejectCrossOriginRequest } from '@/lib/sameOriginRequest'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Proxy endpoint for uploading or removing the custom branding icon.
 */
export async function POST(request: NextRequest) {
  const rejected = rejectCrossOriginRequest(request)
  if (rejected) return rejected

  const cookieStore = await cookies()
  const backendUrl = buildBackendUrl`/api/settings/branding/icon`
  if (!backendUrl) {
    return NextResponse.json({ error: 'Invalid backend URL' }, { status: 400 })
  }

  return proxyMultipartUploadRoute(request, backendUrl, cookieStore, {
    forwardJsonResponse: true,
    logLabel: 'BrandingIconUploadProxy',
    errorMessage: 'Failed to upload branding icon'
  })
}

export async function DELETE(request: NextRequest) {
  const rejected = rejectCrossOriginRequest(request)
  if (rejected) return rejected

  const cookieStore = await cookies()
  const backendUrl = buildBackendUrl`/api/settings/branding/icon`
  if (!backendUrl) {
    return NextResponse.json({ error: 'Invalid backend URL' }, { status: 400 })
  }

  try {
    const result = await fetchBackendWithCookieRefresh(backendUrl, cookieStore, {
      method: 'DELETE'
    })
    if (!result.ok) {
      return attachRefreshedSessionCookies(NextResponse.json({ error: result.error }, { status: result.status }), result.refreshedTokens)
    }

    const data = await result.upstream.json().catch(() => ({}))
    return attachRefreshedSessionCookies(NextResponse.json(data, { status: 200 }), result.refreshedTokens)
  } catch (error) {
    console.error('[BrandingIconDeleteProxy] Error deleting branding icon:', error)
    return NextResponse.json({ error: 'Failed to remove branding icon' }, { status: 500 })
  }
}
