'use client'

import { updateProfilePinAction } from '@/app/actions/profileActions'
import Btn from '@/components/ui/Btn'
import TextInput from '@/components/ui/TextInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { useState } from 'react'

export default function AccountProfilePin() {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { user, userIsAdminOrUp, mergeUser } = useUser()

  const [pin, setPin] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [requirePinOnSwitch, setRequirePinOnSwitch] = useState(!!user.requirePinOnSwitch)
  const [saving, setSaving] = useState(false)

  if (user.type === 'guest' || (user.isLocked && !userIsAdminOrUp)) {
    return null
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await updateProfilePinAction({
        pin: pin.trim() || undefined,
        currentPin: currentPin.trim() || undefined,
        requirePinOnSwitch
      })
      if (res?.user) {
        mergeUser(res.user)
      } else {
        mergeUser({
          hasProfilePin: res?.hasProfilePin ?? (!!pin.trim() || user.hasProfilePin),
          requirePinOnSwitch: res?.requirePinOnSwitch ?? requirePinOnSwitch
        })
      }
      setPin('')
      setCurrentPin('')
      showToast(t('ToastProfilePinUpdated'), { type: 'success' })
    } catch (err) {
      console.error('[AccountProfilePin] Update failed:', err)
      const msg = err instanceof Error && err.message ? err.message : t('ToastProfilePinUpdateFailed')
      showToast(msg, { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleRemovePin = async () => {
    setSaving(true)
    try {
      const res = await updateProfilePinAction({
        clearPin: true,
        currentPin: currentPin.trim() || undefined
      })
      if (res?.user) {
        mergeUser(res.user)
      } else {
        mergeUser({ hasProfilePin: false, requirePinOnSwitch: false })
      }
      setPin('')
      setCurrentPin('')
      setRequirePinOnSwitch(false)
      showToast(t('ToastProfilePinRemoved'), { type: 'success' })
    } catch (err) {
      console.error('[AccountProfilePin] Remove failed:', err)
      const msg = err instanceof Error && err.message ? err.message : t('ToastProfilePinUpdateFailed')
      showToast(msg, { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="border-border bg-primary/25 w-full rounded-lg border p-4">
      <h2 className="text-foreground mb-1 text-base font-semibold">{t('HeaderProfilePin')}</h2>
      <p className="text-foreground-muted mb-3 text-xs">{t('MessageProfilePinDescription')}</p>

      <div className="space-y-3">
        {user.hasProfilePin && (
          <TextInput label={t('LabelCurrentProfilePin')} type="password" value={currentPin} onChange={setCurrentPin} />
        )}
        <TextInput
          label={user.hasProfilePin ? t('LabelNewProfilePin') : t('LabelProfilePin')}
          type="password"
          placeholder={t('PlaceholderProfilePin')}
          value={pin}
          onChange={setPin}
        />
        <ToggleSwitch
          value={requirePinOnSwitch}
          size="small"
          label={t('LabelRequirePinOnSwitch')}
          onChange={setRequirePinOnSwitch}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {user.hasProfilePin ? (
            <Btn size="small" color="bg-error" disabled={saving} onClick={() => void handleRemovePin()}>
              {t('ButtonRemovePin')}
            </Btn>
          ) : (
            <div />
          )}
          <Btn size="small" color="bg-success" loading={saving} onClick={() => void handleSave()}>
            {t('ButtonSave')}
          </Btn>
        </div>
      </div>
    </div>
  )
}
