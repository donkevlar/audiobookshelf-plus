'use client'

import { getBasePath } from '@/lib/basePath'
import { applyBranding, extractBrandingFromServerSettings, resolveEffectiveBranding } from '@/lib/branding'
import { UserMediaProgress } from '@/lib/mediaProgress'
import { getUserPermissionFlags } from '@/lib/userPermissions'
import { AudioBookmark, BrandingConfig, EReaderDevice, MediaProgress, ServerSettings, User, UserLoginResponse } from '@/types/api'
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useSocketEvent } from './SocketContext'

interface UserItemProgressUpdatedPayload {
  id: string // MediaProgress ID
  data?: MediaProgress | null
  deviceDescription?: string // e.g. "Windows 10 / Chrome"
  sessionId?: string // PlaybackSession ID
}

export interface UserContextType {
  user: User
  userCanUpdate: boolean
  userCanDelete: boolean
  userCanDownload: boolean
  userCanUpload: boolean
  userCanAccessEpub3ReadAlong: boolean
  userIsAdminOrUp: boolean
  serverSettings: ServerSettings
  serverBranding: BrandingConfig
  effectiveBranding: BrandingConfig
  userDefaultLibraryId?: string
  ereaderDevices: EReaderDevice[]
  setEreaderDevices: (ereaderDevices: EReaderDevice[]) => void
  Source: string
  userMediaProgress: UserMediaProgress
  getBookmarksForLibraryItem: (libraryItemId: string) => AudioBookmark[]
  mergeServerSettings: (settings: ServerSettings | null | undefined) => void
  mergeUser: (partialUser: Partial<User>) => void
}

export const UserContext = createContext<UserContextType | undefined>(undefined)

export function UserProvider({ children, initialUser }: { children: ReactNode; initialUser: UserLoginResponse }) {
  const [currentUserData, setCurrentUserData] = useState<UserLoginResponse>(initialUser)
  const user = currentUserData.user
  const permissionFlags = getUserPermissionFlags(user)

  useSocketEvent<User>('user_updated', (updatedUser) => {
    if (updatedUser.id === currentUserData.user.id) {
      setCurrentUserData((prev) => ({
        ...prev,
        user: updatedUser
      }))
    }
  })

  useSocketEvent<ServerSettings>('server_settings_updated', (updatedSettings) => {
    if (!updatedSettings) return
    setCurrentUserData((prev) => ({
      ...prev,
      serverSettings: updatedSettings
    }))
  })

  useSocketEvent<{ ereaderDevices?: EReaderDevice[] }>('ereader-devices-updated', (data) => {
    if (!data?.ereaderDevices) return
    setCurrentUserData((prev) => ({
      ...prev,
      ereaderDevices: data.ereaderDevices ?? prev.ereaderDevices
    }))
  })

  useSocketEvent<UserItemProgressUpdatedPayload>('user_item_progress_updated', (payload) => {
    if (!payload?.id) return

    setCurrentUserData((prev) => {
      const currentProgress = prev.user.mediaProgress || []

      const index = currentProgress.findIndex((entry) => entry.id === payload.id)
      const nextProgress = [...currentProgress]

      if (index >= 0) {
        nextProgress[index] = payload.data!
      } else {
        nextProgress.push(payload.data!)
      }

      return {
        ...prev,
        user: {
          ...prev.user,
          mediaProgress: nextProgress
        }
      }
    })
  })

  // To capture if initialUser changes from server refresh
  useEffect(() => {
    setCurrentUserData(initialUser)
  }, [initialUser])

  const setEreaderDevices = useCallback((ereaderDevices: EReaderDevice[]) => {
    setCurrentUserData((prev) => ({
      ...prev,
      ereaderDevices
    }))
  }, [])

  const mergeServerSettings = useCallback((settings: ServerSettings | null | undefined) => {
    if (!settings) {
      return
    }
    setCurrentUserData((prev) => ({
      ...prev,
      serverSettings: settings
    }))
  }, [])

  const mergeUser = useCallback((partialUser: Partial<User>) => {
    setCurrentUserData((prev) => ({
      ...prev,
      user: {
        ...prev.user,
        ...partialUser
      }
    }))
  }, [])

  const serverBranding = useMemo(() => extractBrandingFromServerSettings(currentUserData.serverSettings), [currentUserData.serverSettings])
  const effectiveBranding = useMemo(() => resolveEffectiveBranding(serverBranding, user), [serverBranding, user])

  useEffect(() => {
    applyBranding(effectiveBranding, getBasePath())
  }, [effectiveBranding])

  const userMediaProgress = useMemo(() => new UserMediaProgress(user.mediaProgress || []), [user.mediaProgress])

  const contextValue: UserContextType = {
    user,
    ...permissionFlags,
    serverSettings: currentUserData.serverSettings,
    serverBranding,
    effectiveBranding,
    userDefaultLibraryId: currentUserData.userDefaultLibraryId,
    ereaderDevices: currentUserData.ereaderDevices,
    setEreaderDevices,
    Source: currentUserData.Source,
    userMediaProgress,
    getBookmarksForLibraryItem: (libraryItemId: string) => user.bookmarks?.filter((bm) => bm.libraryItemId === libraryItemId) ?? [],
    mergeServerSettings,
    mergeUser
  }

  return <UserContext.Provider value={contextValue}>{children}</UserContext.Provider>
}

export function useUser() {
  const context = useContext(UserContext)
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider')
  }
  return context
}
