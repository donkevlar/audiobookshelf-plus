'use client'

import {
  getLibraryEpub3FilesAction,
  linkItemEpub3Action,
  scanLibraryEpub3Action,
  unlinkItemEpub3Action,
  type Epub3LibraryFileEntry
} from '@/app/actions/epub3Actions'
import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import TextInput from '@/components/ui/TextInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { Library } from '@/types/api'
import { useCallback, useEffect, useMemo, useState } from 'react'

interface Epub3SyncModalProps {
  isOpen: boolean
  library: Library | null
  onClose: () => void
}

type StatusFilter = 'all' | 'linked' | 'unlinked' | 'standalone'

export default function Epub3SyncModal({ isOpen, library, onClose }: Epub3SyncModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [files, setFiles] = useState<Epub3LibraryFileEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [search, setSearch] = useState('')
  const [hideInvalid, setHideInvalid] = useState(true)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  const loadFiles = useCallback(async () => {
    if (!library) return
    setLoading(true)
    try {
      const res = await getLibraryEpub3FilesAction(library.id)
      setFiles(res?.files ?? [])
    } catch (err) {
      console.error('[Epub3SyncModal] Failed to load EPUB3 files:', err)
      showToast(t('ToastFailedToLoadData'), { type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [library, showToast, t])

  useEffect(() => {
    if (isOpen && library) {
      setStatusFilter('all')
      void loadFiles()
    }
  }, [isOpen, library, loadFiles])

  const handleScan = useCallback(async () => {
    if (!library) return
    setProcessing(true)
    try {
      await scanLibraryEpub3Action(library.id)
      await loadFiles()
      showToast(t('ToastEpub3ScanComplete'), { type: 'success' })
    } catch (err) {
      console.error('[Epub3SyncModal] Scan failed:', err)
      showToast(t('ToastEpub3ScanFailed'), { type: 'error' })
    } finally {
      setProcessing(false)
    }
  }, [library, loadFiles, showToast, t])

  const handleQuickLink = useCallback(
    async (file: Epub3LibraryFileEntry, libraryItemId: string) => {
      setProcessing(true)
      try {
        await linkItemEpub3Action(libraryItemId, { filePath: file.path })
        await loadFiles()
        showToast(t('ToastEpub3Linked'), { type: 'success' })
      } catch (err) {
        console.error('[Epub3SyncModal] Quick link failed:', err)
        showToast(t('ToastEpub3LinkFailed'), { type: 'error' })
      } finally {
        setProcessing(false)
      }
    },
    [loadFiles, showToast, t]
  )

  const handleUnlink = useCallback(
    async (libraryItemId: string) => {
      setProcessing(true)
      try {
        await unlinkItemEpub3Action(libraryItemId)
        await loadFiles()
        showToast(t('ToastEpub3Unlinked'), { type: 'success' })
      } catch (err) {
        console.error('[Epub3SyncModal] Unlink failed:', err)
        showToast(t('ToastEpub3UnlinkFailed'), { type: 'error' })
      } finally {
        setProcessing(false)
      }
    },
    [loadFiles, showToast, t]
  )

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase()
    return files.filter((file) => {
      const isInvalid = file.isValidEpub3 === false
      if (hideInvalid && isInvalid) return false
      if (statusFilter === 'linked' && (!file.linkedLibraryItemId || file.isStandalone)) return false
      if (statusFilter === 'unlinked' && (!!file.linkedLibraryItemId || isInvalid)) return false
      if (statusFilter === 'standalone' && !file.isStandalone) return false
      if (!q) return true
      return (
        file.filename?.toLowerCase().includes(q) ||
        file.relPath?.toLowerCase().includes(q) ||
        file.title?.toLowerCase().includes(q) ||
        file.authors?.some((a) => a.toLowerCase().includes(q)) ||
        file.linkedLibraryItemTitle?.toLowerCase().includes(q)
      )
    })
  }, [files, hideInvalid, search, statusFilter])

  const linkedCount = useMemo(() => files.filter((f) => !!f.linkedLibraryItemId && !f.isStandalone).length, [files])
  const standaloneCount = useMemo(() => files.filter((f) => !!f.isStandalone).length, [files])
  const unlinkedCount = useMemo(() => files.filter((f) => !f.linkedLibraryItemId && f.isValidEpub3 !== false).length, [files])

  return (
    <Modal isOpen={isOpen} processing={processing} onClose={onClose}>
      <div className="flex max-h-[82vh] flex-col p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-foreground text-lg font-semibold">{t('HeaderEpub3SyncModal')}</h2>
            <p className="text-foreground-muted text-xs">
              {library?.name} — {t('LabelEpub3SyncSummary', { 0: String(linkedCount), 1: String(unlinkedCount) })}
              {standaloneCount > 0 ? ` · ${standaloneCount} ${t('LabelStandalone')}` : ''}
            </p>
          </div>
          <Btn size="small" color="bg-success" loading={processing} disabled={loading} onClick={handleScan}>
            {t('ButtonScanEpub3')}
          </Btn>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {(
              [
                { key: 'all', label: t('LabelAll') },
                { key: 'linked', label: `${t('LabelLinked')} (${linkedCount})` },
                { key: 'unlinked', label: `${t('LabelUnlinked')} (${unlinkedCount})` },
                ...(standaloneCount > 0 ? [{ key: 'standalone' as const, label: `${t('LabelStandalone')} (${standaloneCount})` }] : [])
              ] as Array<{ key: StatusFilter; label: string }>
            ).map((tab) => (
              <Btn
                key={tab.key}
                size="small"
                color={statusFilter === tab.key ? 'bg-info' : 'bg-primary'}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label}
              </Btn>
            ))}
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="min-w-48 flex-1">
            <TextInput value={search} placeholder={t('PlaceholderSearchEpub3Files')} onChange={setSearch} />
          </div>
          <ToggleSwitch value={hideInvalid} size="small" label={t('LabelHideInvalidEpub3')} onChange={setHideInvalid} />
        </div>

        <div className="border-border flex-1 space-y-2 overflow-y-auto rounded-lg border p-2">
          {loading ? (
            <p className="text-foreground-muted py-6 text-center text-sm">{t('MessageLoading')}</p>
          ) : filteredFiles.length === 0 ? (
            <p className="text-foreground-muted py-6 text-center text-sm">{t('MessageNoEpub3FilesFound')}</p>
          ) : (
            filteredFiles.map((file) => {
              const isInvalid = file.isValidEpub3 === false
              return (
                <div key={file.path} className="border-border bg-primary/25 rounded-lg border p-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-foreground truncate text-sm font-medium">{file.title || file.filename}</p>
                      <p className="text-foreground-muted truncate text-xs">{file.relPath || file.path}</p>
                      {isInvalid && file.validationError && <p className="text-error text-xs">{file.validationError}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-end">
                      {file.isStandalone ? (
                        <span className="bg-info/20 text-info inline-block rounded px-2 py-0.5 text-xs">{t('LabelStandalone')}</span>
                      ) : file.linkedLibraryItemId && file.linkedLibraryItemTitle ? (
                        <>
                          <span className="bg-success/20 text-success inline-block max-w-44 truncate rounded px-2 py-0.5 text-xs">
                            {file.linkedLibraryItemTitle}
                          </span>
                          <Btn size="small" color="bg-error" disabled={processing} onClick={() => void handleUnlink(file.linkedLibraryItemId!)}>
                            {t('ButtonUnlink')}
                          </Btn>
                        </>
                      ) : isInvalid ? (
                        <span className="bg-error/20 text-error inline-block rounded px-2 py-0.5 text-xs">{t('LabelInvalid')}</span>
                      ) : (
                        <span className="bg-warning/20 text-warning inline-block rounded px-2 py-0.5 text-xs">{t('LabelUnlinked')}</span>
                      )}
                    </div>
                  </div>
                  {!file.linkedLibraryItemId && !isInvalid && file.suggestedMatches && file.suggestedMatches.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
                      <span className="text-foreground-muted text-[11px]">{t('LabelSuggestedMatches')}:</span>
                      {file.suggestedMatches.slice(0, 3).map((match) => (
                        <button
                          key={match.libraryItemId}
                          type="button"
                          disabled={processing}
                          onClick={() => void handleQuickLink(file, match.libraryItemId)}
                          className="bg-bg hover:bg-success/30 border-border text-foreground max-w-56 cursor-pointer truncate rounded border px-2 py-0.5 text-[11px] transition-colors"
                        >
                          + {match.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}
