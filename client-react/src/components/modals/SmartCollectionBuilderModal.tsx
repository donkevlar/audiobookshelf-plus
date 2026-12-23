'use client'

import {
  previewSmartCollectionAction,
  removeSmartCollectionConfigAction,
  saveSmartCollectionAction,
  syncSmartCollectionAction,
  type SmartCollectionPreviewMatch
} from '@/app/actions/smartCollectionsActions'
import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import TextInput from '@/components/ui/TextInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { Collection, SmartCollectionConfig } from '@/types/api'
import { useCallback, useEffect, useState } from 'react'

interface SmartCollectionBuilderModalProps {
  isOpen: boolean
  libraryId: string
  collection?: Collection | null
  onClose: () => void
  onSaved?: () => void
}

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export default function SmartCollectionBuilderModal({
  isOpen,
  libraryId,
  collection,
  onClose,
  onSaved
}: SmartCollectionBuilderModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [preset, setPreset] = useState<'kids' | 'custom'>('custom')
  const [matchMode, setMatchMode] = useState<'all' | 'any'>('all')
  const [syncMode, setSyncMode] = useState<'replace' | 'add_only'>('replace')
  const [autoSyncOnScan, setAutoSyncOnScan] = useState(true)
  const [excludeExplicit, setExcludeExplicit] = useState(false)
  const [kidIncludeYoungAdult, setKidIncludeYoungAdult] = useState(false)
  const [genresText, setGenresText] = useState('')
  const [excludeGenresText, setExcludeGenresText] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [excludeTagsText, setExcludeTagsText] = useState('')
  const [authorsText, setAuthorsText] = useState('')
  const [previewMatches, setPreviewMatches] = useState<SmartCollectionPreviewMatch[]>([])
  const [previewTotal, setPreviewTotal] = useState<number | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setName(collection?.name || '')
    setDescription(collection?.description || '')
    const cfg = collection?.smartConfig
    setPreset(cfg?.preset === 'kids' ? 'kids' : 'custom')
    setMatchMode(cfg?.matchMode === 'any' ? 'any' : 'all')
    setSyncMode(cfg?.syncMode === 'add_only' ? 'add_only' : 'replace')
    setAutoSyncOnScan(cfg?.autoSyncOnScan !== false)
    setExcludeExplicit(!!cfg?.excludeExplicit)
    setKidIncludeYoungAdult(!!cfg?.kidIncludeYoungAdult)
    setGenresText((cfg?.genres || []).join(', '))
    setExcludeGenresText((cfg?.excludeGenres || []).join(', '))
    setTagsText((cfg?.tags || []).join(', '))
    setExcludeTagsText((cfg?.excludeTags || []).join(', '))
    setAuthorsText((cfg?.authors || []).join(', '))
    setPreviewMatches([])
    setPreviewTotal(null)
  }, [collection, isOpen])

  const buildConfig = useCallback(
    (): SmartCollectionConfig => ({
      enabled: true,
      preset,
      autoSyncOnScan,
      syncMode,
      matchMode,
      sortBy: 'title',
      sortDesc: false,
      genres: splitCsv(genresText),
      excludeGenres: splitCsv(excludeGenresText),
      tags: splitCsv(tagsText),
      excludeTags: splitCsv(excludeTagsText),
      authors: splitCsv(authorsText),
      excludeExplicit: preset === 'kids' ? true : excludeExplicit,
      kidIncludeYoungAdult: preset === 'kids' ? kidIncludeYoungAdult : false
    }),
    [authorsText, autoSyncOnScan, excludeExplicit, excludeGenresText, excludeTagsText, genresText, kidIncludeYoungAdult, matchMode, preset, syncMode, tagsText]
  )

  const handleApplyKidPreset = () => {
    if (!name.trim()) setName(t('LabelKidFriendlyPreset'))
    setPreset('kids')
    setExcludeExplicit(true)
    setMatchMode('all')
  }

  const handlePreview = async () => {
    setPreviewing(true)
    try {
      const res = await previewSmartCollectionAction(libraryId, buildConfig())
      const matches = res?.matches ?? []
      setPreviewMatches(matches)
      setPreviewTotal(matches.length)
    } catch (err) {
      console.error('[SmartCollectionBuilderModal] Preview failed:', err)
      showToast(t('ToastFailedToLoadData'), { type: 'error' })
    } finally {
      setPreviewing(false)
    }
  }

  const handleSave = async () => {
    if (!name.trim()) return
    setSaving(true)
    try {
      await saveSmartCollectionAction(libraryId, {
        collectionId: collection?.id,
        name: name.trim(),
        description: description.trim() || undefined,
        smartConfig: buildConfig()
      })
      showToast(t('ToastSmartCollectionSaved'), { type: 'success' })
      onSaved?.()
      onClose()
    } catch (err) {
      console.error('[SmartCollectionBuilderModal] Save failed:', err)
      showToast(t('ToastSmartCollectionSaveFailed'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleSyncNow = async () => {
    if (!collection?.id) return
    setSaving(true)
    try {
      await syncSmartCollectionAction(collection.id)
      showToast(t('ToastSmartCollectionSynced'), { type: 'success' })
      onSaved?.()
    } catch (err) {
      console.error('[SmartCollectionBuilderModal] Sync failed:', err)
      showToast(t('ToastFailedToUpdate'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleRemoveSmart = async () => {
    if (!collection?.id) return
    setSaving(true)
    try {
      await removeSmartCollectionConfigAction(collection.id)
      showToast(t('ToastSmartCollectionRemoved'), { type: 'success' })
      onSaved?.()
      onClose()
    } catch (err) {
      console.error('[SmartCollectionBuilderModal] Remove smart config failed:', err)
      showToast(t('ToastFailedToUpdate'), { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal isOpen={isOpen} processing={saving} onClose={onClose}>
      <div className="flex max-h-[84vh] flex-col p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-foreground text-lg font-semibold">{t('HeaderSmartCollectionBuilder')}</h2>
          <div className="flex gap-1.5">
            <Btn size="small" color={preset === 'kids' ? 'bg-accent text-primary' : 'bg-primary'} onClick={handleApplyKidPreset}>
              {t('ButtonKidFriendlyPreset')}
            </Btn>
            {preset === 'kids' && (
              <Btn size="small" onClick={() => setPreset('custom')}>
                {t('LabelCustomShelf')}
              </Btn>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pe-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextInput label={t('LabelName')} value={name} onChange={setName} />
            <TextInput label={t('LabelDescription')} value={description} onChange={setDescription} />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-foreground-muted">{t('LabelMatchMode')}</span>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as 'all' | 'any')}
                className="border-border bg-bg text-foreground rounded border px-2 py-1 text-xs"
              >
                <option value="all">{'AND'}</option>
                <option value="any">{'OR'}</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-foreground-muted">{t('LabelSyncMode')}</span>
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value as 'replace' | 'add_only')}
                className="border-border bg-bg text-foreground rounded border px-2 py-1 text-xs"
              >
                <option value="replace">{t('LabelSyncModeReplace')}</option>
                <option value="add_only">{t('LabelSyncModeAddOnly')}</option>
              </select>
            </div>
            <ToggleSwitch value={autoSyncOnScan} size="small" label={t('LabelSmartAutoSync')} onChange={setAutoSyncOnScan} />
            <ToggleSwitch
              value={preset === 'kids' ? true : excludeExplicit}
              disabled={preset === 'kids'}
              size="small"
              label={t('LabelExcludeExplicit')}
              onChange={setExcludeExplicit}
            />
            {preset === 'kids' && (
              <ToggleSwitch
                value={kidIncludeYoungAdult}
                size="small"
                label={t('LabelIncludeYoungAdult')}
                onChange={setKidIncludeYoungAdult}
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextInput label={t('LabelGenres')} placeholder={t('PlaceholderCommaSeparated')} value={genresText} onChange={setGenresText} />
            <TextInput label={t('LabelBlockedGenres')} placeholder={t('PlaceholderCommaSeparated')} value={excludeGenresText} onChange={setExcludeGenresText} />
            <TextInput label={t('LabelTags')} placeholder={t('PlaceholderCommaSeparated')} value={tagsText} onChange={setTagsText} />
            <TextInput label={t('LabelBlockedTags')} placeholder={t('PlaceholderCommaSeparated')} value={excludeTagsText} onChange={setExcludeTagsText} />
            <TextInput label={t('LabelAuthors')} placeholder={t('PlaceholderCommaSeparated')} value={authorsText} onChange={setAuthorsText} />
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Btn size="small" color="bg-info" loading={previewing} onClick={() => void handlePreview()}>
              {t('ButtonPreviewMatches')}
            </Btn>
          </div>

          {previewTotal !== null && (
            <div className="border-border bg-primary/25 rounded-lg border p-3">
              <p className="text-foreground mb-2 text-xs font-semibold">{t('LabelSmartPreviewCount', { 0: String(previewTotal) })}</p>
              <div className="max-h-40 space-y-1 overflow-y-auto text-xs">
                {previewMatches.slice(0, 25).map((m) => (
                  <p key={m.libraryItemId} className="text-foreground-muted truncate">
                    {m.title}
                    {m.authorName ? ` — ${m.authorName}` : ''}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            {collection?.smartConfig && (
              <>
                <Btn size="small" onClick={() => void handleSyncNow()}>
                  {t('ButtonSyncNow')}
                </Btn>
                <Btn size="small" color="bg-error" onClick={() => void handleRemoveSmart()}>
                  {t('ButtonDisableSmart')}
                </Btn>
              </>
            )}
          </div>
          <Btn color="bg-success" disabled={!name.trim()} loading={saving} onClick={() => void handleSave()}>
            {t('ButtonSave')}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
