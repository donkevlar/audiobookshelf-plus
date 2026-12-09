const SAVED_PROFILES_KEY = 'abs_saved_profiles'
const ACTIVE_PROFILE_KEY = 'abs_active_profile_id'

const AVATAR_GRADIENTS = [
  ['#e50914', '#b20710'], // Netflix Crimson
  ['#0ea5e9', '#0369a1'], // Ocean Blue
  ['#10b981', '#047857'], // Emerald
  ['#f59e0b', '#b45309'], // Amber Gold
  ['#8b5cf6', '#6d28d9'], // Violet
  ['#ec4899', '#be185d'], // Rose Pink
  ['#14b8a6', '#0f766e'], // Teal
  ['#f97316', '#c2410c']  // Sunset Orange
]

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

export function getProfileInitials(username) {
  if (!username || typeof username !== 'string') return '?'
  const cleaned = username.trim()
  if (!cleaned) return '?'
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  return cleaned.slice(0, 2).toUpperCase()
}

export function getProfileAvatarStyle(username) {
  const name = String(username || 'user').toLowerCase()
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  }
  const [from, to] = AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length]
  return {
    background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)`
  }
}

export function getSavedProfiles() {
  if (!hasStorage()) return []
  try {
    const raw = localStorage.getItem(SAVED_PROFILES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((p) => p && p.id && p.username)
      .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
  } catch (err) {
    console.error('[profiles] Failed to read saved profiles', err)
    return []
  }
}

function writeSavedProfiles(profiles) {
  if (!hasStorage()) return
  try {
    localStorage.setItem(SAVED_PROFILES_KEY, JSON.stringify(profiles))
  } catch (err) {
    console.error('[profiles] Failed to persist saved profiles', err)
  }
}

export function getSavedProfile(userId) {
  if (!userId) return null
  return getSavedProfiles().find((p) => p.id === userId) || null
}

export function getActiveProfileId() {
  if (!hasStorage()) return null
  return localStorage.getItem(ACTIVE_PROFILE_KEY) || null
}

export function setActiveProfileId(userId) {
  if (!hasStorage()) return
  if (userId) {
    localStorage.setItem(ACTIVE_PROFILE_KEY, userId)
  } else {
    localStorage.removeItem(ACTIVE_PROFILE_KEY)
  }
}

export function saveProfileSession(user, tokens = {}) {
  if (!user || !user.id || !user.username) return null
  const profiles = getSavedProfiles()
  const existingIdx = profiles.findIndex((p) => p.id === user.id)
  const existing = existingIdx >= 0 ? profiles[existingIdx] : null

  const entry = {
    id: user.id,
    username: user.username,
    type: user.type || existing?.type || 'user',
    isKidProfile: user.parentalControls !== undefined ? Boolean(user.parentalControls?.enabled && user.parentalControls?.isKidProfile) : Boolean(existing?.isKidProfile),
    requirePinOnSwitch: user.requirePinOnSwitch !== undefined ? Boolean(user.requirePinOnSwitch) : Boolean(existing?.requirePinOnSwitch),
    accessToken: tokens.accessToken || user.accessToken || existing?.accessToken || null,
    refreshToken: tokens.refreshToken || user.refreshToken || existing?.refreshToken || null,
    lastUsedAt: Date.now()
  }

  if (existingIdx >= 0) {
    profiles.splice(existingIdx, 1, entry)
  } else {
    profiles.unshift(entry)
  }

  writeSavedProfiles(profiles)
  setActiveProfileId(user.id)
  return entry
}

export function updateProfileTokens(userId, { accessToken, refreshToken } = {}) {
  if (!userId) return null
  const profiles = getSavedProfiles()
  const existing = profiles.find((p) => p.id === userId)
  if (!existing) return null

  if (accessToken) existing.accessToken = accessToken
  if (refreshToken) existing.refreshToken = refreshToken
  existing.lastUsedAt = Date.now()

  writeSavedProfiles(profiles)
  return existing
}

export function removeSavedProfile(userId) {
  if (!userId) return
  const profiles = getSavedProfiles().filter((p) => p.id !== userId)
  writeSavedProfiles(profiles)
  if (getActiveProfileId() === userId) {
    setActiveProfileId(null)
  }
}

export function clearAllSavedProfiles() {
  if (!hasStorage()) return
  localStorage.removeItem(SAVED_PROFILES_KEY)
  localStorage.removeItem(ACTIVE_PROFILE_KEY)
}
