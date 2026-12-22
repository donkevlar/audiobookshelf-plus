export interface SavedProfile {
  userId: string
  username: string
  type: 'root' | 'admin' | 'user' | 'guest'
  isKidProfile?: boolean
  hasProfilePin?: boolean
  requirePinOnSwitch?: boolean
  refreshToken: string
  lastUsedAt: number
}

const PROFILES_STORAGE_KEY = 'abs_plus_saved_profiles'

export function loadSavedProfiles(): SavedProfile[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveProfiles(profiles: SavedProfile[]) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles))
  } catch {
    // ignore storage errors
  }
}

export function upsertSavedProfile(profile: SavedProfile): SavedProfile[] {
  const existing = loadSavedProfiles()
  const idx = existing.findIndex((p) => p.userId === profile.userId)
  const next = [...existing]
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...profile, lastUsedAt: Date.now() }
  } else {
    next.push({ ...profile, lastUsedAt: Date.now() })
  }
  saveProfiles(next)
  return next
}

export function removeSavedProfile(userId: string): SavedProfile[] {
  const next = loadSavedProfiles().filter((p) => p.userId !== userId)
  saveProfiles(next)
  return next
}
