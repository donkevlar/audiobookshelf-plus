'use client'

import {
  getLibraryEpub3FilesAction,
  scanLibraryEpub3Action,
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

export default function Epub3SyncModal({ isOpen, library, onClose }: Epub3SyncModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [files, setFiles] = useState<Epub3LibraryFileEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [search, setSearch] = useState('')
  const [hideInvalid, setHideInvalid] = useState(true)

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
      void loadFiles()
    }
  }, [isOpen, library, loadFiles])

  const handleScan = useCallback(async () => {
    if (!library) return
    setScanning(true)
    try {
      await scanLibraryEpub3Action(library.id)
      await loadFiles()
      showToast(t('ToastEpub3ScanComplete'), { type: 'success' })
    } catch (err) {
      console.error('[Epub3SyncModal] Scan failed:', err)
      showToast(t('ToastEpub3ScanFailed'), { type: 'error' })
    } finally {
      setScanning(false)
    }
  }, [library, loadFiles, showToast, t])

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase()
    return files.filter((file) => {
      const isInvalid = file.isValidEpub3 === false
      if (hideInvalid && isInvalid) return false
      if (!q) return true
      return (
        file.filename?.toLowerCase().includes(q) ||
        file.relPath?.toLowerCase().includes(q) ||
        file.title?.toLowerCase().includes(q) ||
        file.authors?.some((a) => a.toLowerCase().includes(q)) ||
        file.linkedLibraryItemTitle?.toLowerCase().includes(q)
      )
    })
  }, [files, hideInvalid, search])

  const linkedCount = useMemo(() => files.filter((f) => !!f.linkedLibraryItemId).length, [files])
  const unlinkedCount = useMemo(() => files.filter((f) => !f.linkedLibraryItemId && f.isValidEpub3 !== false).length, [files])

  return (
    <Modal isOpen={isOpen} processing={scanning} onClose={onClose}>
      <div className="flex max-h-[80vh] flex-col p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-foreground text-lg font-semibold">{t('HeaderEpub3SyncModal')}</h2>
            <p className="text-foreground-muted text-xs">
              {library?.name} — {t('LabelEpub3SyncSummary', { 0: String(linkedCount), 1: String(unlinkedCount) })}
            </p>
          </div>
          <Btn size="small" color="bg-success" loading={scanning} disabled={loading} onClick={handleScan}>
            {t('ButtonScanEpub3')}
          </Btn>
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
                <div key={file.path} className="border-border bg-primary/25 flex items-center justify-between gap-3 rounded-lg border p-2.5">
                  <div className="min-w-0">
                    <p className="text-foreground truncate text-sm font-medium">{file.title || file.filename}</p>
                    <p className="text-foreground-muted truncate text-xs">{file.relPath || file.path}</p>
                    {isInvalid && file.validationError && <p className="text-error text-xs">{file.validationError}</p>}
                  </div>
                  <div className="shrink-0 text-end">
                    {file.linkedLibraryItemTitle ? (
                      <span className="bg-success/20 text-success inline-block max-w-48 truncate rounded px-2 py-0.5 text-xs">
                        {file.linkedLibraryItemTitle}
                      </span>
                    ) : isInvalid ? (
                      <span className="bg-error/20 text-error inline-block rounded px-2 py-0.5 text-xs">{t('LabelInvalid')}</span>
                    ) : (
                      <span className="bg-warning/20 text-warning inline-block rounded px-2 py-0.5 text-xs">{t('LabelUnlinked')}</span>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}
