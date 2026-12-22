import { getServerBaseUrl, serverFetch } from '@/lib/api'
import { getProxiedFileSecurityHeaders } from '@/lib/proxyFileSecurity'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/**
 * Public proxy for the uploaded custom branding icon served at /public/branding/icon on the ABS server.
 * Does not require authentication so the login page can display the custom logo.
 */
export async function GET(request: NextRequest) {
  try {
    const search = request.nextUrl.search || ''
    const backendUrl = `${getServerBaseUrl()}/public/branding/icon${search}`
    const upstream = await serverFetch(backendUrl, {
      method: 'GET',
      cache: 'no-store'
    })

    if (!upstream.ok) {
      return NextResponse.json({ error: 'Branding icon not found' }, { status: upstream.status })
    }

    const body = await upstream.arrayBuffer()
    const secured = getProxiedFileSecurityHeaders(upstream.headers.get('content-type') || 'image/png')

    return new NextResponse(body, {
      status: 200,
      headers: {
        ...secured.headers,
        'Cache-Control': 'public, max-age=3600'
      }
    })
  } catch (error) {
    console.error('[BrandingIconPublicProxy] Error fetching branding icon:', error)
    return NextResponse.json({ error: 'Failed to fetch branding icon' }, { status: 500 })
  }
}
