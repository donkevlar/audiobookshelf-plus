'use client'

import {
  updateLibraryHomeShelvesAction,
  updateUserBrandingAction,
  updateUserHomeShelvesAction
} from '@/app/actions/homeShelvesActions'
import { fetchCollectionsAction } from '@/app/actions/libraryActions'
import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import TextInput from '@/components/ui/TextInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { getBasePath } from '@/lib/basePath'
import { applyBranding, BRANDING_PRESETS, getPresetById, HEX_COLOR_RE } from '@/lib/branding'
import type { BrandingCustomColors, Collection, HomeShelfConfig, HomeShelfFilterOperator, HomeShelfFilterRule, Library } from '@/types/api'
import { useCallback, useEffect, useMemo, useState } from 'react'

interface HomeCustomizerModalProps {
  isOpen: boolean
  library: Library
  onClose: () => void
  onSaved?: () => void
}

const DEFAULT_BOOK_SHELVES: HomeShelfConfig[] = [
  { id: 'continue-listening', kind: 'builtin', enabled: true },
  { id: 'continue-reading', kind: 'builtin', enabled: true },
  { id: 'continue-series', kind: 'builtin', enabled: true },
  { id: 'read-along-books', kind: 'builtin', enabled: true },
  { id: 'recently-added', kind: 'builtin', enabled: true },
  { id: 'recent-series', kind: 'builtin', enabled: true },
  { id: 'discover', kind: 'builtin', enabled: true },
  { id: 'listen-again', kind: 'builtin', enabled: true },
  { id: 'read-again', kind: 'builtin', enabled: true },
  { id: 'newest-authors', kind: 'builtin', enabled: true }
]

const DEFAULT_PODCAST_SHELVES: HomeShelfConfig[] = [
  { id: 'continue-listening', kind: 'builtin', enabled: true },
  { id: 'newest-episodes', kind: 'builtin', enabled: true },
  { id: 'recently-added', kind: 'builtin', enabled: true },
  { id: 'listen-again', kind: 'builtin', enabled: true }
]

const BOOK_RULE_FIELDS = ['genre', 'tag', 'author', 'narrator', 'series', 'title', 'publisher', 'language']
const PODCAST_RULE_FIELDS = ['genre', 'tag', 'author', 'title', 'language']
const FILTER_OPERATORS: HomeShelfFilterOperator[] = ['contains', 'not_contains', 'equals', 'not_equals']

export default function HomeCustomizerModal({ isOpen, library, onClose, onSaved }: HomeCustomizerModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { user, userIsAdminOrUp, serverSettings, serverBranding, effectiveBranding, mergeUser } = useUser()

  const isPodcast = library.mediaType === 'podcast'
  const ruleFields = isPodcast ? PODCAST_RULE_FIELDS : BOOK_RULE_FIELDS
  const canPersonalizeShelves = serverSettings?.allowUserHomeShelves !== false && library.settings?.allowUserHomeShelves !== false
  const canEditShelves = canPersonalizeShelves || userIsAdminOrUp
  const canOverrideColors = serverBranding.allowUserColorOverride !== false || userIsAdminOrUp

  const [activeTab, setActiveTab] = useState<'shelves' | 'theme'>(() => (canEditShelves ? 'shelves' : 'theme'))
  const [scope, setScope] = useState<'personal' | 'library'>(() => (canPersonalizeShelves ? 'personal' : 'library'))
  const [shelves, setShelves] = useState<HomeShelfConfig[]>([])
  const [collections, setCollections] = useState<Collection[]>([])
  const [saving, setSaving] = useState(false)

  // My Theme state
  const [userScheme, setUserScheme] = useState<string>(user.brandingColorScheme || '')
  const [userCustomColors, setUserCustomColors] = useState<BrandingCustomColors>(() => {
    const base = getPresetById(effectiveBranding.colorScheme).colors
    return {
      bg: user.brandingCustomColors?.bg || base.bg,
      primary: user.brandingCustomColors?.primary || base.primary,
      secondary: user.brandingCustomColors?.secondary || base.secondary,
      accent: user.brandingCustomColors?.accent || base.accent
    }
  })

  const loadShelvesForScope = useCallback(
    (targetScope: 'personal' | 'library') => {
      const userOverride = user.homeShelvesByLibrary?.[library.id]
      const libraryDefault = library.settings?.homeShelves
      const source = targetScope === 'personal' ? (userOverride ?? libraryDefault) : libraryDefault
      if (Array.isArray(source) && source.length > 0) {
        setShelves(
          source.map((s) => ({
            ...s,
            enabled: s.enabled !== false,
            filter: s.filter ? { ...s.filter, rules: s.filter.rules ? s.filter.rules.map((r) => ({ ...r })) : [] } : undefined
          }))
        )
      } else {
        const defaults = isPodcast ? DEFAULT_PODCAST_SHELVES : DEFAULT_BOOK_SHELVES
        setShelves(defaults.map((s) => ({ ...s })))
      }
    },
    [isPodcast, library.id, library.settings?.homeShelves, user.homeShelvesByLibrary]
  )

  useEffect(() => {
    if (!isOpen) return
    if (!canEditShelves && canOverrideColors) {
      setActiveTab('theme')
    }
    const initialScope = canPersonalizeShelves ? 'personal' : 'library'
    setScope(initialScope)
    loadShelvesForScope(initialScope)
    setUserScheme(user.brandingColorScheme || '')
    const base = getPresetById(effectiveBranding.colorScheme).colors
    setUserCustomColors({
      bg: user.brandingCustomColors?.bg || base.bg,
      primary: user.brandingCustomColors?.primary || base.primary,
      secondary: user.brandingCustomColors?.secondary || base.secondary,
      accent: user.brandingCustomColors?.accent || base.accent
    })

    if (!isPodcast) {
      void fetchCollectionsAction(library.id, 'limit=100')
        .then((res) => setCollections(res?.results ?? []))
        .catch(() => setCollections([]))
    }
  }, [canPersonalizeShelves, effectiveBranding.colorScheme, isOpen, isPodcast, library.id, loadShelvesForScope, user.brandingColorScheme, user.brandingCustomColors])

  // Revert any unsaved theme preview when closing/unmounting
  const handleClose = useCallback(() => {
    applyBranding(effectiveBranding, getBasePath(), { persist: false })
    onClose()
  }, [effectiveBranding, onClose])

  const handleScopeChange = (nextScope: 'personal' | 'library') => {
    setScope(nextScope)
    loadShelvesForScope(nextScope)
  }

  const moveShelf = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= shelves.length) return
    setShelves((prev) => {
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  const updateShelf = (index: number, updater: (shelf: HomeShelfConfig) => HomeShelfConfig) => {
    setShelves((prev) => prev.map((s, i) => (i === index ? updater(s) : s)))
  }

  const removeShelf = (index: number) => {
    setShelves((prev) => prev.filter((_, i) => i !== index))
  }

  const addCollectionShelf = () => {
    const firstCol = collections[0]
    setShelves((prev) => [
      ...prev,
      {
        id: `collection-${Date.now()}`,
        kind: 'collection',
        label: firstCol?.name || t('LabelCollection'),
        collectionId: firstCol?.id || '',
        enabled: true
      }
    ])
  }

  const addAllCollectionsShelf = () => {
    setShelves((prev) => [
      ...prev,
      {
        id: `collections-${Date.now()}`,
        kind: 'collections',
        label: t('LabelCollections'),
        enabled: true
      }
    ])
  }

  const addFilterShelf = () => {
    setShelves((prev) => [
      ...prev,
      {
        id: `filter-${Date.now()}`,
        kind: 'filter',
        label: t('LabelCustomFilterShelf'),
        sortBy: 'addedAt',
        sortDesc: true,
        filter: {
          rulesMatch: 'all',
          rules: [{ field: 'genre', operator: 'contains', value: '' }]
        },
        enabled: true
      }
    ])
  }

  const handleSaveShelves = async () => {
    setSaving(true)
    try {
      const sanitized: HomeShelfConfig[] = shelves.map((s) => {
        if (s.kind === 'builtin') {
          return {
            id: s.id,
            kind: 'builtin',
            enabled: s.enabled !== false,
            label: s.label?.trim() || null,
            limit: s.limit ?? null
          }
        }
        if (s.kind === 'collection') {
          return {
            id: s.id,
            kind: 'collection',
            enabled: s.enabled !== false,
            label: s.label?.trim() || t('LabelCollection'),
            collectionId: s.collectionId || null,
            limit: s.limit ?? null
          }
        }
        if (s.kind === 'collections') {
          return {
            id: s.id,
            kind: 'collections',
            enabled: s.enabled !== false,
            label: s.label?.trim() || t('LabelCollections'),
            limit: s.limit ?? null
          }
        }
        return {
          id: s.id,
          kind: 'filter',
          enabled: s.enabled !== false,
          label: s.label?.trim() || t('LabelCustomShelf'),
          sortBy: s.sortBy || 'addedAt',
          sortDesc: s.sortDesc !== false,
          limit: s.limit ?? null,
          filter: {
            ...(s.filter || {}),
            rulesMatch: s.filter?.rulesMatch === 'any' ? 'any' : 'all',
            rules: (s.filter?.rules || []).filter((r) => r.value.trim() !== '')
          }
        }
      })

      if (scope === 'library' && userIsAdminOrUp) {
        await updateLibraryHomeShelvesAction(library.id, sanitized)
      } else {
        const res = await updateUserHomeShelvesAction(library.id, sanitized)
        if (res?.user) {
          mergeUser(res.user)
        } else if (res?.homeShelvesByLibrary) {
          mergeUser({ homeShelvesByLibrary: res.homeShelvesByLibrary })
        }
      }
      showToast(t('ToastHomeShelvesSaved'), { type: 'success' })
      onSaved?.()
      onClose()
    } catch (err) {
      console.error('[HomeCustomizerModal] Save shelves failed:', err)
      showToast(t('ToastHomeShelvesSaveFailed'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleResetShelves = async () => {
    setSaving(true)
    try {
      if (scope === 'library' && userIsAdminOrUp) {
        await updateLibraryHomeShelvesAction(library.id, null)
      } else {
        const res = await updateUserHomeShelvesAction(library.id, null)
        if (res?.user) mergeUser(res.user)
      }
      showToast(t('ToastHomeShelvesReset'), { type: 'success' })
      onSaved?.()
      onClose()
    } catch (err) {
      console.error('[HomeCustomizerModal] Reset shelves failed:', err)
      showToast(t('ToastHomeShelvesSaveFailed'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleSaveTheme = async () => {
    setSaving(true)
    try {
      const scheme = userScheme || null
      const custom = scheme === 'custom' ? userCustomColors : null
      const res = await updateUserBrandingAction({
        colorScheme: scheme,
        customColors: custom
      })
      if (res?.user) {
        mergeUser(res.user)
      } else {
        mergeUser({ brandingColorScheme: scheme, brandingCustomColors: custom })
      }
      showToast(t('ToastPersonalThemeSaved'), { type: 'success' })
      onClose()
    } catch (err) {
      console.error('[HomeCustomizerModal] Save personal theme failed:', err)
      showToast(t('ToastPersonalThemeSaveFailed'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const isCustomThemeValid = useMemo(() => {
    if (userScheme !== 'custom') return true
    return (
      HEX_COLOR_RE.test(userCustomColors.bg) &&
      HEX_COLOR_RE.test(userCustomColors.primary) &&
      HEX_COLOR_RE.test(userCustomColors.secondary) &&
      HEX_COLOR_RE.test(userCustomColors.accent)
    )
  }, [userCustomColors, userScheme])

  const colorFields: Array<{ key: keyof BrandingCustomColors; label: string }> = [
    { key: 'bg', label: t('LabelBrandingColorBg') },
    { key: 'primary', label: t('LabelBrandingColorPrimary') },
    { key: 'secondary', label: t('LabelBrandingColorSecondary') },
    { key: 'accent', label: t('LabelBrandingColorAccent') }
  ]

  return (
    <Modal isOpen={isOpen} processing={saving} onClose={handleClose}>
      <div className="flex max-h-[82vh] flex-col p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-foreground text-lg font-semibold">{t('HeaderCustomizeHome')}</h2>
          {canEditShelves && canOverrideColors && (
            <div className="flex gap-1">
              <Btn size="small" color={activeTab === 'shelves' ? 'bg-info' : 'bg-primary'} onClick={() => setActiveTab('shelves')}>
                {t('TabHomeShelves')}
              </Btn>
              <Btn size="small" color={activeTab === 'theme' ? 'bg-info' : 'bg-primary'} onClick={() => setActiveTab('theme')}>
                {t('TabMyTheme')}
              </Btn>
            </div>
          )}
        </div>

        {activeTab === 'shelves' ? (
          <>
            {userIsAdminOrUp && canPersonalizeShelves && (
              <div className="mb-3 flex items-center gap-2 text-xs">
                <Btn size="small" color={scope === 'personal' ? 'bg-accent text-primary' : 'bg-primary'} onClick={() => handleScopeChange('personal')}>
                  {t('LabelPersonalLayout')}
                </Btn>
                <Btn size="small" color={scope === 'library' ? 'bg-accent text-primary' : 'bg-primary'} onClick={() => handleScopeChange('library')}>
                  {t('LabelLibraryDefaultLayout')}
                </Btn>
              </div>
            )}

            <div className="border-border flex-1 space-y-2 overflow-y-auto rounded-lg border p-2.5">
              {shelves.map((shelf, idx) => (
                <div key={shelf.id} className="border-border bg-primary/30 rounded-lg border p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-col">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveShelf(idx, -1)}
                        className="material-symbols text-base opacity-75 hover:opacity-100 disabled:opacity-20"
                        aria-label={t('ButtonMoveUp')}
                      >
                        keyboard_arrow_up
                      </button>
                      <button
                        type="button"
                        disabled={idx === shelves.length - 1}
                        onClick={() => moveShelf(idx, 1)}
                        className="material-symbols text-base opacity-75 hover:opacity-100 disabled:opacity-20"
                        aria-label={t('ButtonMoveDown')}
                      >
                        keyboard_arrow_down
                      </button>
                    </div>

                    <ToggleSwitch
                      value={shelf.enabled !== false}
                      size="small"
                      onChange={(val) => updateShelf(idx, (s) => ({ ...s, enabled: val }))}
                    />

                    {shelf.kind === 'builtin' ? (
                      <span className="text-foreground flex-1 text-sm font-medium">{shelf.label || shelf.id}</span>
                    ) : (
                      <div className="min-w-36 flex-1">
                        <TextInput
                          value={shelf.label || ''}
                          placeholder={t('PlaceholderShelfLabel')}
                          onChange={(val) => updateShelf(idx, (s) => ({ ...s, label: val }))}
                        />
                      </div>
                    )}

                    <span className="bg-bg border-border text-foreground-muted rounded border px-1.5 py-0.5 text-xs">{shelf.kind}</span>

                    {shelf.kind !== 'builtin' && (
                      <button
                        type="button"
                        onClick={() => removeShelf(idx)}
                        className="material-symbols text-error text-lg hover:opacity-80"
                        aria-label={t('ButtonRemove')}
                      >
                        delete
                      </button>
                    )}
                  </div>

                  {shelf.kind === 'collection' && (
                    <div className="mt-2 ps-8">
                      <select
                        value={shelf.collectionId || ''}
                        onChange={(e) => {
                          const col = collections.find((c) => c.id === e.target.value)
                          updateShelf(idx, (s) => ({ ...s, collectionId: e.target.value, label: s.label || col?.name || '' }))
                        }}
                        className="border-border bg-bg text-foreground w-full rounded border px-2 py-1 text-xs"
                      >
                        {collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {shelf.kind === 'filter' && (
                    <div className="mt-2 space-y-2 ps-8">
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="text-foreground-muted">{t('LabelMatchMode')}</span>
                          <select
                            value={shelf.filter?.rulesMatch || 'all'}
                            onChange={(e) =>
                              updateShelf(idx, (s) => ({
                                ...s,
                                filter: { ...(s.filter || {}), rulesMatch: e.target.value as 'all' | 'any' }
                              }))
                            }
                            className="border-border bg-bg text-foreground rounded border px-2 py-0.5 text-xs"
                          >
                            <option value="all">{'AND'}</option>
                            <option value="any">{'OR'}</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-foreground-muted">{t('LabelSort')}</span>
                          <select
                            value={shelf.sortBy || 'addedAt'}
                            onChange={(e) => updateShelf(idx, (s) => ({ ...s, sortBy: e.target.value }))}
                            className="border-border bg-bg text-foreground rounded border px-2 py-0.5 text-xs"
                          >
                            <option value="addedAt">{t('LabelAddedAt')}</option>
                            <option value="title">{t('LabelTitle')}</option>
                            <option value="author">{t('LabelAuthor')}</option>
                            {!isPodcast && <option value="publishedYear">{t('LabelPublishYear')}</option>}
                            {!isPodcast && <option value="duration">{t('LabelDuration')}</option>}
                            {!isPodcast && <option value="audibleRating">{t('LabelAudibleRating')}</option>}
                            {!isPodcast && <option value="serverRating">{t('LabelServerRating')}</option>}
                            <option value="random">{t('LabelRandomly')}</option>
                          </select>
                        </div>
                        {!isPodcast && (
                          <ToggleSwitch
                            value={shelf.filter?.hasEpub3 === true}
                            size="small"
                            label={t('LabelReadAlongOnly')}
                            onChange={(val) =>
                              updateShelf(idx, (s) => ({
                                ...s,
                                filter: { ...(s.filter || {}), hasEpub3: val ? true : undefined }
                              }))
                            }
                          />
                        )}
                      </div>
                      {(shelf.filter?.rules || []).map((rule: HomeShelfFilterRule, rIdx: number) => (
                        <div key={rIdx} className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={rule.field}
                            onChange={(e) =>
                              updateShelf(idx, (s) => ({
                                ...s,
                                filter: {
                                  ...(s.filter || {}),
                                  rules: (s.filter?.rules || []).map((r, i) => (i === rIdx ? { ...r, field: e.target.value } : r))
                                }
                              }))
                            }
                            className="border-border bg-bg text-foreground rounded border px-2 py-1 text-xs"
                          >
                            {ruleFields.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                          <select
                            value={rule.operator}
                            onChange={(e) =>
                              updateShelf(idx, (s) => ({
                                ...s,
                                filter: {
                                  ...(s.filter || {}),
                                  rules: (s.filter?.rules || []).map((r, i) =>
                                    i === rIdx ? { ...r, operator: e.target.value as HomeShelfFilterOperator } : r
                                  )
                                }
                              }))
                            }
                            className="border-border bg-bg text-foreground rounded border px-2 py-1 text-xs"
                          >
                            {FILTER_OPERATORS.map((op) => (
                              <option key={op} value={op}>
                                {op}
                              </option>
                            ))}
                          </select>
                          <div className="min-w-32 flex-1">
                            <TextInput
                              value={rule.value}
                              placeholder={t('PlaceholderFilterValue')}
                              onChange={(val) =>
                                updateShelf(idx, (s) => ({
                                  ...s,
                                  filter: {
                                    ...(s.filter || {}),
                                    rules: (s.filter?.rules || []).map((r, i) => (i === rIdx ? { ...r, value: val } : r))
                                  }
                                }))
                              }
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateShelf(idx, (s) => ({
                                ...s,
                                filter: {
                                  ...(s.filter || {}),
                                  rules: (s.filter?.rules || []).filter((_, i) => i !== rIdx)
                                }
                              }))
                            }
                            className="material-symbols text-error text-base"
                            aria-label={t('ButtonRemove')}
                          >
                            close
                          </button>
                        </div>
                      ))}
                      <Btn
                        size="small"
                        onClick={() =>
                          updateShelf(idx, (s) => ({
                            ...s,
                            filter: {
                              ...(s.filter || {}),
                              rules: [...(s.filter?.rules || []), { field: 'genre', operator: 'contains', value: '' }]
                            }
                          }))
                        }
                      >
                        {t('ButtonAddRule')}
                      </Btn>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {!isPodcast && collections.length > 0 && (
                <Btn size="small" onClick={addCollectionShelf}>
                  {t('ButtonAddCollectionShelf')}
                </Btn>
              )}
              {!isPodcast && (
                <Btn size="small" onClick={addAllCollectionsShelf}>
                  {t('ButtonAddAllCollectionsShelf')}
                </Btn>
              )}
              <Btn size="small" onClick={addFilterShelf}>
                {t('ButtonAddFilterShelf')}
              </Btn>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <Btn size="small" onClick={() => void handleResetShelves()}>
                {t('ButtonResetToDefault')}
              </Btn>
              <Btn color="bg-success" loading={saving} onClick={() => void handleSaveShelves()}>
                {t('ButtonSave')}
              </Btn>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col overflow-y-auto">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-foreground-muted text-xs">{t('MessageMyThemeDescription')}</p>
              <div className="flex gap-1.5">
                <Btn
                  size="small"
                  onClick={() => {
                    setUserScheme('custom')
                    applyBranding({ ...serverBranding, colorScheme: 'custom', customColors: userCustomColors }, getBasePath(), { persist: false })
                  }}
                >
                  {t('ButtonCustomizeColors')}
                </Btn>
                <Btn
                  size="small"
                  onClick={() => {
                    setUserScheme('')
                    applyBranding(serverBranding, getBasePath(), { persist: false })
                  }}
                >
                  {t('ButtonUseServerTheme')}
                </Btn>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BRANDING_PRESETS.map((preset) => {
                const selected = userScheme === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setUserScheme(preset.id)
                      applyBranding({ ...serverBranding, colorScheme: preset.id, customColors: null }, getBasePath(), { persist: false })
                    }}
                    className={`flex items-center justify-between rounded-lg border p-2.5 text-start ${
                      selected ? 'border-accent bg-primary/60' : 'border-border bg-primary/25 hover:bg-primary/45'
                    }`}
                  >
                    <span className="text-foreground text-xs font-semibold">{preset.name}</span>
                    <div className="flex gap-1">
                      {[preset.colors.primary, preset.colors.bg, preset.colors.accent].map((hex, i) => (
                        <span key={i} className="h-4 w-4 rounded border border-white/15" style={{ backgroundColor: hex }} />
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>

            {userScheme === 'custom' && (
              <div className="border-border bg-bg/50 mt-4 grid grid-cols-2 gap-2 rounded-lg border p-3">
                {colorFields.map(({ key, label }) => (
                  <div key={key} className="flex flex-col gap-1">
                    <label className="text-foreground-muted text-xs">{label}</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={HEX_COLOR_RE.test(userCustomColors[key]) ? userCustomColors[key] : '#373838'}
                        onChange={(e) => {
                          const next = { ...userCustomColors, [key]: e.target.value }
                          setUserCustomColors(next)
                          applyBranding({ ...serverBranding, colorScheme: 'custom', customColors: next }, getBasePath(), { persist: false })
                        }}
                        className="border-border h-8 w-9 shrink-0 cursor-pointer rounded border bg-transparent"
                      />
                      <TextInput
                        value={userCustomColors[key]}
                        onChange={(val) => {
                          const next = { ...userCustomColors, [key]: val.trim() }
                          setUserCustomColors(next)
                          if (HEX_COLOR_RE.test(next.bg) && HEX_COLOR_RE.test(next.primary) && HEX_COLOR_RE.test(next.secondary) && HEX_COLOR_RE.test(next.accent)) {
                            applyBranding({ ...serverBranding, colorScheme: 'custom', customColors: next }, getBasePath(), { persist: false })
                          }
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <Btn color="bg-success" disabled={!isCustomThemeValid} loading={saving} onClick={() => void handleSaveTheme()}>
                {t('ButtonSave')}
              </Btn>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
