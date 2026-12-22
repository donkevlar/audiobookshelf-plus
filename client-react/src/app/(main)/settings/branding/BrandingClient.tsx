'use client'

import { updateServerSettings } from '@/app/(main)/settings/actions'
import Btn from '@/components/ui/Btn'
import TextInput from '@/components/ui/TextInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { getBasePath, withBasePath } from '@/lib/basePath'
import {
  applyBranding,
  BRANDING_PRESETS,
  DEFAULT_BRANDING,
  getContrastRatio,
  getPresetById,
  HEX_COLOR_RE,
  resolveBrandingLogoUrl
} from '@/lib/branding'
import { BrandingCustomColors, ServerSettings } from '@/types/api'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export default function BrandingClient() {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { serverSettings, effectiveBranding, mergeServerSettings } = useUser()
  const iconInputRef = useRef<HTMLInputElement>(null)

  const [title, setTitle] = useState(serverSettings.brandingTitle || DEFAULT_BRANDING.title)
  const [subtitle, setSubtitle] = useState(serverSettings.brandingSubtitle || '')
  const [logoUrl, setLogoUrl] = useState(serverSettings.brandingLogoUrl || '')
  const [colorScheme, setColorScheme] = useState(serverSettings.brandingColorScheme || 'default')
  const [allowUserColorOverride, setAllowUserColorOverride] = useState(serverSettings.brandingAllowUserColorOverride !== false)
  const [allowUserHomeShelves, setAllowUserHomeShelves] = useState(serverSettings.allowUserHomeShelves !== false)
  const [customColors, setCustomColors] = useState<BrandingCustomColors>(() => {
    const def = BRANDING_PRESETS[0].colors
    return {
      bg: serverSettings.brandingCustomColors?.bg || def.bg,
      primary: serverSettings.brandingCustomColors?.primary || def.primary,
      secondary: serverSettings.brandingCustomColors?.secondary || def.secondary,
      accent: serverSettings.brandingCustomColors?.accent || def.accent
    }
  })
  const [logoFailed, setLogoFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploadingIcon, setUploadingIcon] = useState(false)
  const [removingIcon, setRemovingIcon] = useState(false)

  const loadFromSettings = useCallback((settings: ServerSettings) => {
    setTitle(settings.brandingTitle || DEFAULT_BRANDING.title)
    setSubtitle(settings.brandingSubtitle || '')
    setLogoUrl(settings.brandingLogoUrl || '')
    setColorScheme(settings.brandingColorScheme || 'default')
    setAllowUserColorOverride(settings.brandingAllowUserColorOverride !== false)
    setAllowUserHomeShelves(settings.allowUserHomeShelves !== false)
    const def = BRANDING_PRESETS[0].colors
    setCustomColors({
      bg: settings.brandingCustomColors?.bg || def.bg,
      primary: settings.brandingCustomColors?.primary || def.primary,
      secondary: settings.brandingCustomColors?.secondary || def.secondary,
      accent: settings.brandingCustomColors?.accent || def.accent
    })
    setLogoFailed(false)
  }, [])

  const logoUrlError = useMemo(() => {
    const trimmed = logoUrl.trim()
    if (!trimmed) return null
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return null
    if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) return null
    return t('MessageBrandingLogoUrlInvalid')
  }, [logoUrl, t])

  const isCustomColorsValid = useMemo(() => {
    if (colorScheme !== 'custom') return true
    return (
      HEX_COLOR_RE.test(customColors.bg) &&
      HEX_COLOR_RE.test(customColors.primary) &&
      HEX_COLOR_RE.test(customColors.secondary) &&
      HEX_COLOR_RE.test(customColors.accent)
    )
  }, [colorScheme, customColors])

  const previewLogoSrc = useMemo(() => resolveBrandingLogoUrl(logoUrl, getBasePath()), [logoUrl])
  const accentContrast = useMemo(() => getContrastRatio(customColors.accent, customColors.bg), [customColors.accent, customColors.bg])

  const previewDraft = useCallback(
    (overrides?: {
      title?: string
      subtitle?: string
      logoUrl?: string
      colorScheme?: string
      customColors?: BrandingCustomColors
    }) => {
      const nextScheme = overrides?.colorScheme ?? colorScheme
      const nextColors = overrides?.customColors ?? customColors
      applyBranding(
        {
          title: (overrides?.title ?? title).trim() || DEFAULT_BRANDING.title,
          subtitle: (overrides?.subtitle ?? subtitle).trim() || null,
          logoUrl: (overrides?.logoUrl ?? logoUrl).trim() || null,
          colorScheme: nextScheme,
          customColors: nextScheme === 'custom' ? nextColors : null
        },
        getBasePath(),
        { persist: false }
      )
    },
    [title, subtitle, logoUrl, colorScheme, customColors]
  )

  // Restore effective branding on unmount if there were unsaved preview changes
  useEffect(() => {
    return () => {
      applyBranding(effectiveBranding, getBasePath(), { persist: false })
    }
  }, [effectiveBranding])

  const handleSelectScheme = useCallback(
    (schemeId: string) => {
      setColorScheme(schemeId)
      previewDraft({ colorScheme: schemeId })
    },
    [previewDraft]
  )

  const handleStartCustom = useCallback(() => {
    const preset = getPresetById(colorScheme).colors
    const nextColors: BrandingCustomColors = {
      bg: preset.bg,
      primary: preset.primary,
      secondary: preset.secondary,
      accent: preset.accent
    }
    setCustomColors(nextColors)
    setColorScheme('custom')
    previewDraft({ colorScheme: 'custom', customColors: nextColors })
  }, [colorScheme, previewDraft])

  const handleUpdateCustomColor = useCallback(
    (key: keyof BrandingCustomColors, value: string) => {
      const cleaned = value.trim()
      const next = { ...customColors, [key]: cleaned }
      setCustomColors(next)
      if (HEX_COLOR_RE.test(next.bg) && HEX_COLOR_RE.test(next.primary) && HEX_COLOR_RE.test(next.secondary) && HEX_COLOR_RE.test(next.accent)) {
        previewDraft({ colorScheme: 'custom', customColors: next })
      }
    },
    [customColors, previewDraft]
  )

  const handleIconFileSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      if (file.size > 2 * 1024 * 1024) {
        showToast(t('ToastBrandingIconTooLarge'), { type: 'error' })
        return
      }

      const formData = new FormData()
      formData.append('icon', file)

      setUploadingIcon(true)
      try {
        const res = await fetch(withBasePath('/internal-api/settings/branding/icon'), {
          method: 'POST',
          body: formData
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data?.error || t('ToastBrandingIconUploadFailed'))
        }
        if (data?.serverSettings) {
          mergeServerSettings(data.serverSettings)
        }
        const nextUrl = data?.logoUrl || ''
        setLogoUrl(nextUrl)
        setLogoFailed(false)
        previewDraft({ logoUrl: nextUrl })
        showToast(t('ToastBrandingIconUploaded'), { type: 'success' })
      } catch (err) {
        console.error('[BrandingClient] Icon upload failed:', err)
        showToast(err instanceof Error ? err.message : t('ToastBrandingIconUploadFailed'), { type: 'error' })
      } finally {
        setUploadingIcon(false)
        if (iconInputRef.current) iconInputRef.current.value = ''
      }
    },
    [mergeServerSettings, previewDraft, showToast, t]
  )

  const handleRemoveIcon = useCallback(async () => {
    const current = logoUrl.trim()
    if (current.startsWith('/public/branding/icon')) {
      setRemovingIcon(true)
      try {
        const res = await fetch(withBasePath('/internal-api/settings/branding/icon'), {
          method: 'DELETE'
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data?.error || t('ToastBrandingIconRemoveFailed'))
        }
        if (data?.serverSettings) {
          mergeServerSettings(data.serverSettings)
        }
        setLogoUrl('')
        setLogoFailed(false)
        previewDraft({ logoUrl: '' })
        showToast(t('ToastBrandingIconRemoved'), { type: 'success' })
      } catch (err) {
        console.error('[BrandingClient] Icon remove failed:', err)
        showToast(err instanceof Error ? err.message : t('ToastBrandingIconRemoveFailed'), { type: 'error' })
      } finally {
        setRemovingIcon(false)
      }
    } else {
      setLogoUrl('')
      setLogoFailed(false)
      previewDraft({ logoUrl: '' })
    }
  }, [logoUrl, mergeServerSettings, previewDraft, showToast, t])

  const handleRevert = useCallback(() => {
    loadFromSettings(serverSettings)
    applyBranding(effectiveBranding, getBasePath(), { persist: false })
  }, [effectiveBranding, loadFromSettings, serverSettings])

  const handleResetDefault = useCallback(() => {
    const def = BRANDING_PRESETS[0].colors
    const nextColors: BrandingCustomColors = {
      bg: def.bg,
      primary: def.primary,
      secondary: def.secondary,
      accent: def.accent
    }
    setTitle(DEFAULT_BRANDING.title)
    setSubtitle('')
    setLogoUrl('')
    setColorScheme('default')
    setAllowUserColorOverride(true)
    setAllowUserHomeShelves(true)
    setCustomColors(nextColors)
    setLogoFailed(false)
    previewDraft({
      title: DEFAULT_BRANDING.title,
      subtitle: '',
      logoUrl: '',
      colorScheme: 'default',
      customColors: nextColors
    })
  }, [previewDraft])

  const handleSave = useCallback(async () => {
    if (logoUrlError || !isCustomColorsValid) return
    setSaving(true)
    try {
      const payload: Partial<ServerSettings> = {
        brandingTitle: title.trim() || DEFAULT_BRANDING.title,
        brandingSubtitle: subtitle.trim() || null,
        brandingLogoUrl: logoUrl.trim() || null,
        brandingColorScheme: colorScheme || 'default',
        brandingCustomColors:
          colorScheme === 'custom'
            ? {
                bg: customColors.bg.trim().toLowerCase(),
                primary: customColors.primary.trim().toLowerCase(),
                secondary: customColors.secondary.trim().toLowerCase(),
                accent: customColors.accent.trim().toLowerCase()
              }
            : null,
        brandingAllowUserColorOverride: allowUserColorOverride,
        allowUserHomeShelves: allowUserHomeShelves
      }
      const res = await updateServerSettings(payload)
      if (res?.serverSettings) {
        mergeServerSettings(res.serverSettings)
        loadFromSettings(res.serverSettings)
      }
      showToast(t('ToastBrandingSaved'), { type: 'success' })
    } catch (err) {
      console.error('[BrandingClient] Save failed:', err)
      showToast(t('ToastFailedToUpdate'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }, [
    allowUserColorOverride,
    allowUserHomeShelves,
    colorScheme,
    customColors,
    isCustomColorsValid,
    loadFromSettings,
    logoUrl,
    logoUrlError,
    mergeServerSettings,
    showToast,
    subtitle,
    t,
    title
  ])

  const colorFields: Array<{ key: keyof BrandingCustomColors; label: string }> = [
    { key: 'bg', label: t('LabelBrandingColorBg') },
    { key: 'primary', label: t('LabelBrandingColorPrimary') },
    { key: 'secondary', label: t('LabelBrandingColorSecondary') },
    { key: 'accent', label: t('LabelBrandingColorAccent') }
  ]

  return (
    <div className="space-y-6 pb-8">
      {/* Identity Section */}
      <div className="bg-primary/25 border-border rounded-xl border p-4 sm:p-5">
        <div className="mb-4">
          <h2 className="text-foreground text-lg font-semibold">{t('HeaderBrandingIdentity')}</h2>
          <p className="text-foreground-muted text-xs">{t('MessageBrandingIdentityDescription')}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <TextInput
              label={t('LabelBrandingAppTitle')}
              value={title}
              placeholder={DEFAULT_BRANDING.title}
              onChange={(val) => {
                setTitle(val)
                previewDraft({ title: val })
              }}
            />
            <p className="text-foreground-muted mt-1 text-xs">{t('MessageBrandingAppTitleHelp')}</p>
          </div>

          <div>
            <TextInput
              label={t('LabelBrandingLoginSubtitle')}
              value={subtitle}
              placeholder={t('PlaceholderBrandingLoginSubtitle')}
              onChange={(val) => {
                setSubtitle(val)
                previewDraft({ subtitle: val })
              }}
            />
            <p className="text-foreground-muted mt-1 text-xs">
              {t('MessageBrandingLoginSubtitleHelp')}{' '}
              <Link href="/settings/authentication" className="underline hover:text-white">
                {t('HeaderAuthentication')}
              </Link>
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-4">
          <div className="flex-1">
            <TextInput
              label={t('LabelBrandingLogoUrl')}
              value={logoUrl}
              placeholder={t('PlaceholderBrandingLogoUrl')}
              onChange={(val) => {
                setLogoUrl(val)
                setLogoFailed(false)
                previewDraft({ logoUrl: val })
              }}
            />
            {logoUrlError ? (
              <p className="text-error mt-1 text-xs">{logoUrlError}</p>
            ) : (
              <p className="text-foreground-muted mt-1 text-xs">{t('MessageBrandingLogoUrlHelp')}</p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                ref={iconInputRef}
                type="file"
                accept=".png,.webp,.jpg,.jpeg,.ico,image/png,image/webp,image/jpeg,image/x-icon"
                className="hidden"
                onChange={handleIconFileSelected}
              />
              <Btn size="small" loading={uploadingIcon} disabled={saving || removingIcon} onClick={() => iconInputRef.current?.click()}>
                {t('ButtonUploadIcon')}
              </Btn>
              {logoUrl ? (
                <Btn size="small" loading={removingIcon} disabled={saving || uploadingIcon} onClick={handleRemoveIcon}>
                  {t('ButtonRemoveIcon')}
                </Btn>
              ) : null}
            </div>
          </div>

          <div className="bg-primary border-border mt-6 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
            {previewLogoSrc && !logoFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewLogoSrc} alt="" className="h-9 w-9 object-contain" onError={() => setLogoFailed(true)} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={withBasePath('/images/icon.svg')} alt="" className="h-9 w-9 object-contain opacity-80" />
            )}
          </div>
        </div>
      </div>

      {/* Color Scheme Presets */}
      <div className="bg-primary/25 border-border rounded-xl border p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-foreground text-lg font-semibold">{t('HeaderBrandingColorScheme')}</h2>
            <p className="text-foreground-muted text-xs">{t('MessageBrandingColorSchemeDescription')}</p>
          </div>
          <Btn size="small" onClick={handleStartCustom}>
            {t('ButtonCustomizeColors')}
          </Btn>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {BRANDING_PRESETS.map((preset) => {
            const isSelected = colorScheme === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectScheme(preset.id)}
                className={`flex flex-col rounded-lg border p-3 text-start transition-all ${
                  isSelected ? 'border-accent bg-primary/60 ring-accent/40 ring-1' : 'border-border bg-primary/30 hover:bg-primary/50'
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-foreground text-sm font-semibold">{preset.name}</span>
                  {isSelected ? <span className="material-symbols text-accent text-base">check_circle</span> : null}
                </div>
                <p className="text-foreground-muted mb-2.5 text-xs">{preset.description}</p>
                <div className="mt-auto flex items-center gap-1.5">
                  {[preset.colors.primary, preset.colors.secondary, preset.colors.bg, preset.colors.accent].map((hex, i) => (
                    <span key={i} className="h-5 w-5 rounded border border-white/15" style={{ backgroundColor: hex }} title={hex} />
                  ))}
                </div>
              </button>
            )
          })}
        </div>

        {/* Custom Color Picker */}
        {colorScheme === 'custom' ? (
          <div className="border-border bg-bg/50 mt-5 rounded-lg border p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-foreground text-sm font-semibold">{t('HeaderBrandingCustomColors')}</h3>
              <span className="text-foreground-muted text-xs">
                {t('LabelBrandingAccentContrast', { 0: String(accentContrast) })}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {colorFields.map(({ key, label }) => (
                <div key={key} className="flex flex-col gap-1.5">
                  <label className="text-foreground-muted text-xs font-medium">{label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={HEX_COLOR_RE.test(customColors[key]) ? customColors[key] : '#373838'}
                      onChange={(e) => handleUpdateCustomColor(key, e.target.value)}
                      className="border-border h-9 w-10 shrink-0 cursor-pointer rounded border bg-transparent"
                    />
                    <TextInput value={customColors[key]} onChange={(val) => handleUpdateCustomColor(key, val)} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* User Personalization Permissions */}
      <div className="bg-primary/25 border-border rounded-xl border p-4 sm:p-5">
        <h2 className="text-foreground mb-3 text-lg font-semibold">{t('HeaderBrandingUserOverrides')}</h2>
        <div className="space-y-3">
          <div>
            <ToggleSwitch
              value={allowUserColorOverride}
              label={t('LabelBrandingAllowUserColors')}
              onChange={setAllowUserColorOverride}
            />
            <p className="text-foreground-muted ps-10 text-xs">{t('MessageBrandingAllowUserColorsHelp')}</p>
          </div>
          <div>
            <ToggleSwitch
              value={allowUserHomeShelves}
              label={t('LabelBrandingAllowUserHomeShelves')}
              onChange={setAllowUserHomeShelves}
            />
            <p className="text-foreground-muted ps-10 text-xs">{t('MessageBrandingAllowUserHomeShelvesHelp')}</p>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <Btn size="small" disabled={saving} onClick={handleRevert}>
            {t('ButtonRevert')}
          </Btn>
          <Btn size="small" disabled={saving} onClick={handleResetDefault}>
            {t('ButtonResetToDefault')}
          </Btn>
        </div>
        <Btn color="bg-success" loading={saving} disabled={saving || !!logoUrlError || !isCustomColorsValid} onClick={handleSave}>
          {t('ButtonSave')}
        </Btn>
      </div>
    </div>
  )
}
