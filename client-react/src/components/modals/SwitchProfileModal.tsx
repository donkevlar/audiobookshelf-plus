'use client'

import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import TextInput from '@/components/ui/TextInput'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { withBasePath } from '@/lib/basePath'
import { loadSavedProfiles, removeSavedProfile, type SavedProfile, upsertSavedProfile } from '@/lib/profiles'
import { getUserDefaultUrlPath } from '@/lib/userPermissions'
import { useCallback, useEffect, useState } from 'react'

interface SwitchProfileModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function SwitchProfileModal({ isOpen, onClose }: SwitchProfileModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { user } = useUser()
  const [profiles, setProfiles] = useState<SavedProfile[]>([])
  const [mode, setMode] = useState<'list' | 'pin' | 'add'>('list')
  const [selectedProfile, setSelectedProfile] = useState<SavedProfile | null>(null)
  const [pin, setPin] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [processing, setProcessing] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setProfiles(loadSavedProfiles())
      setMode('list')
      setSelectedProfile(null)
      setPin('')
      setUsername('')
      setPassword('')
      setError('')
    }
  }, [isOpen])

  const executeSwitch = useCallback(
    async (profile: SavedProfile, enteredPin?: string) => {
      setProcessing(true)
      setError('')
      try {
        const res = await fetch(withBasePath('/internal-api/profile-switch'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'switch',
            refreshToken: profile.refreshToken,
            pin: enteredPin || undefined
          })
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          if (data?.code === 'PROFILE_PIN_REQUIRED') {
            setSelectedProfile(profile)
            setMode('pin')
            setPin('')
            return
          }
          setError(data?.error || t('ToastProfileSwitchFailed'))
          return
        }

        if (data?.user && data?.refreshToken) {
          upsertSavedProfile({
            userId: data.user.id,
            username: data.user.username,
            type: data.user.type,
            isKidProfile: Boolean(data.user.parentalControls?.enabled && data.user.parentalControls?.isKidProfile),
            hasProfilePin: data.user.hasProfilePin,
            requirePinOnSwitch: data.user.requirePinOnSwitch,
            refreshToken: data.refreshToken,
            lastUsedAt: Date.now()
          })
        }

        window.location.href = withBasePath(getUserDefaultUrlPath(data?.userDefaultLibraryId ?? null))
      } catch (err) {
        console.error('[SwitchProfileModal] Switch failed:', err)
        setError(t('ToastProfileSwitchFailed'))
      } finally {
        setProcessing(false)
      }
    },
    [t]
  )

  const handleSelectProfile = (profile: SavedProfile) => {
    if (profile.userId === user.id) {
      onClose()
      return
    }
    const currentIsKid = Boolean(user.parentalControls?.enabled && user.parentalControls?.isKidProfile)
    const needsPin =
      (currentIsKid && user.parentalControls?.requirePinToSwitchOut) || (profile.requirePinOnSwitch && profile.hasProfilePin)
    if (needsPin) {
      setSelectedProfile(profile)
      setMode('pin')
      setPin('')
      setError('')
      return
    }
    void executeSwitch(profile)
  }

  const handleAddProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) return
    setProcessing(true)
    setError('')
    try {
      const res = await fetch(withBasePath('/internal-api/profile-switch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'add', username: username.trim(), password })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || t('ErrorLoginFailed'))
        return
      }
      if (data?.user && data?.refreshToken) {
        upsertSavedProfile({
          userId: data.user.id,
          username: data.user.username,
          type: data.user.type,
          isKidProfile: data.user.isKidProfile,
          hasProfilePin: data.user.hasProfilePin,
          requirePinOnSwitch: data.user.requirePinOnSwitch,
          refreshToken: data.refreshToken,
          lastUsedAt: Date.now()
        })
      }
      showToast(t('ToastProfileAdded'), { type: 'success' })
      window.location.href = withBasePath(getUserDefaultUrlPath(data?.userDefaultLibraryId ?? null))
    } catch (err) {
      console.error('[SwitchProfileModal] Add profile failed:', err)
      setError(t('ErrorLoginFailed'))
    } finally {
      setProcessing(false)
    }
  }

  const handleRemoveSaved = (userId: string) => {
    setProfiles(removeSavedProfile(userId))
  }

  return (
    <Modal isOpen={isOpen} processing={processing} onClose={onClose}>
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-foreground text-lg font-semibold">{t('HeaderSwitchProfile')}</h2>
          {mode !== 'list' ? (
            <Btn size="small" onClick={() => setMode('list')}>
              {t('ButtonBack')}
            </Btn>
          ) : (
            <Btn size="small" onClick={() => setMode('add')}>
              {t('ButtonAddProfile')}
            </Btn>
          )}
        </div>

        {error ? <p className="text-error mb-3 text-sm">{error}</p> : null}

        {mode === 'list' && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {profiles.length === 0 ? (
              <div className="col-span-full py-6 text-center">
                <p className="text-foreground-muted mb-3 text-sm">{t('MessageNoSavedProfiles')}</p>
                <Btn size="small" color="bg-success" onClick={() => setMode('add')}>
                  {t('ButtonAddProfile')}
                </Btn>
              </div>
            ) : (
              profiles.map((profile) => {
                const isCurrent = profile.userId === user.id
                return (
                  <div
                    key={profile.userId}
                    className={`relative flex flex-col items-center rounded-xl border p-4 transition-all ${
                      isCurrent ? 'border-accent bg-primary/60' : 'border-border bg-primary/25 hover:bg-primary/45'
                    }`}
                  >
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSaved(profile.userId)}
                        className="material-symbols text-foreground-muted hover:text-error absolute end-1.5 top-1.5 text-base"
                        aria-label={t('ButtonRemove')}
                      >
                        close
                      </button>
                    )}
                    <button type="button" onClick={() => handleSelectProfile(profile)} className="flex flex-col items-center gap-2">
                      <div className="bg-bg border-border flex h-14 w-14 items-center justify-center rounded-full border text-xl font-bold uppercase">
                        {profile.username.slice(0, 1)}
                      </div>
                      <span className="text-foreground text-sm font-semibold">{profile.username}</span>
                      <div className="flex items-center gap-1">
                        {profile.isKidProfile && (
                          <span className="rounded bg-emerald-600/30 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">{t('LabelKidProfile')}</span>
                        )}
                        {profile.hasProfilePin && <span className="material-symbols text-foreground-muted text-sm">lock</span>}
                      </div>
                    </button>
                  </div>
                )
              })
            )}
          </div>
        )}

        {mode === 'pin' && selectedProfile && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void executeSwitch(selectedProfile, pin)
            }}
            className="space-y-4"
          >
            <p className="text-foreground-muted text-sm">{t('MessageEnterProfilePin', { 0: selectedProfile.username })}</p>
            <TextInput label={t('LabelProfilePin')} type="password" value={pin} onChange={setPin} />
            <div className="flex justify-end">
              <Btn type="submit" color="bg-success" loading={processing} disabled={!pin.trim()}>
                {t('ButtonUnlock')}
              </Btn>
            </div>
          </form>
        )}

        {mode === 'add' && (
          <form onSubmit={(e) => void handleAddProfile(e)} className="space-y-4">
            <TextInput label={t('LabelUsername')} value={username} onChange={setUsername} />
            <TextInput label={t('LabelPassword')} type="password" value={password} onChange={setPassword} />
            <div className="flex justify-end">
              <Btn type="submit" color="bg-success" loading={processing} disabled={!username.trim() || !password}>
                {t('ButtonSignIn')}
              </Btn>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
