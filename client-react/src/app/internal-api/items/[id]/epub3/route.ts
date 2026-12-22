import { buildBackendUrl, invalidPathParamResponse, proxyBackendBufferedResponse } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'

/**
 * Proxy endpoint for linked or primary EPUB3 files (supports ?lite=1 for fast audio-stripped loading).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cookieStore = await cookies()
  const baseBackendUrl = buildBackendUrl`/api/items/${id}/epub3`
  if (!baseBackendUrl) return invalidPathParamResponse()

  const search = request.nextUrl.search || ''
  const backendUrl = `${baseBackendUrl}${search}`

  return proxyBackendBufferedResponse(request, cookieStore, backendUrl, {
    logLabel: 'Epub3Proxy',
    errorMessage: 'Failed to fetch EPUB3 file',
    defaultContentType: 'application/epub+zip',
    cacheControl: 'private, no-cache'
  })
}
