import { getServerBaseUrl, serverFetch, setTokenCookies } from '@/lib/api'
import { rejectCrossOriginRequest } from '@/lib/sameOriginRequest'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Switch active browser session to another saved profile (via refresh token + optional PIN)
 * or sign in an additional profile (via username + password) and return the new refresh token
 * so the browser can save it in the profile switcher.
 */
export async function POST(request: NextRequest) {
  const rejected = rejectCrossOriginRequest(request)
  if (rejected) return rejected

  try {
    const body = (await request.json().catch(() => ({}))) as {
      mode?: 'switch' | 'add'
      refreshToken?: string
      pin?: string
      username?: string
      password?: string
    }

    const cookieStore = await cookies()
    const currentAccessToken = cookieStore.get('access_token')?.value ?? null

    if (body.mode === 'add') {
      if (!body.username || !body.password) {
        return NextResponse.json({ error: 'Username and password are required' }, { status: 400 })
      }
      const upstream = await serverFetch(`${getServerBaseUrl()}/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-return-tokens': 'true'
        },
        body: JSON.stringify({ username: body.username, password: body.password })
      })
      const data = await upstream.json().catch(() => ({}))
      if (!upstream.ok) {
        return NextResponse.json({ error: data?.error || 'Login failed' }, { status: upstream.status })
      }
      const accessToken = data?.user?.accessToken
      const refreshToken = data?.user?.refreshToken
      if (!accessToken) {
        return NextResponse.json({ error: 'Missing access token' }, { status: 500 })
      }

      const response = NextResponse.json({
        user: data.user,
        userDefaultLibraryId: data.userDefaultLibraryId ?? null,
        refreshToken: refreshToken ?? null
      })
      setTokenCookies(response, accessToken, refreshToken ?? null)
      return response
    }

    if (!body.refreshToken) {
      return NextResponse.json({ error: 'Missing refresh token' }, { status: 400 })
    }

    const headers: Record<string, string> = {
      'x-refresh-token': body.refreshToken,
      'x-profile-switch': 'true',
      'x-return-tokens': 'true'
    }
    if (body.pin) {
      headers['x-profile-pin'] = body.pin
    }
    if (currentAccessToken) {
      headers['Authorization'] = `Bearer ${currentAccessToken}`
    }

    const upstream = await serverFetch(`${getServerBaseUrl()}/auth/refresh`, {
      method: 'POST',
      headers
    })
    const data = await upstream.json().catch(() => ({}))
    if (!upstream.ok) {
      return NextResponse.json(
        { error: data?.error || 'Profile switch failed', code: data?.code || null },
        { status: upstream.status }
      )
    }

    const accessToken = data?.user?.accessToken
    const refreshToken = data?.user?.refreshToken
    if (!accessToken) {
      return NextResponse.json({ error: 'Missing access token' }, { status: 500 })
    }

    const response = NextResponse.json({
      user: data.user,
      userDefaultLibraryId: data.userDefaultLibraryId ?? null,
      refreshToken: refreshToken ?? body.refreshToken
    })
    setTokenCookies(response, accessToken, refreshToken ?? body.refreshToken)
    return response
  } catch (error) {
    console.error('[ProfileSwitchRoute] Error:', error)
    return NextResponse.json({ error: 'Profile switch failed' }, { status: 500 })
  }
}
