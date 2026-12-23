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
import type { LibraryItem } from '@/types/api'
import { useCallback, useEffect, useMemo, useState } from 'react'

interface Epub3LinkModalProps {
  isOpen: boolean
  libraryItem: LibraryItem
  onClose: () => void
  onUpdated?: () => void
}

export default function Epub3LinkModal({ isOpen, libraryItem, onClose, onUpdated }: Epub3LinkModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [files, setFiles] = useState<Epub3LibraryFileEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [search, setSearch] = useState('')
  const [hideInvalid, setHideInvalid] = useState(true)

  const loadFiles = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getLibraryEpub3FilesAction(libraryItem.libraryId)
      setFiles(res?.files ?? [])
    } catch (err) {
      console.error('[Epub3LinkModal] Failed to load EPUB3 files:', err)
      showToast(t('ToastFailedToLoadData'), { type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [libraryItem.libraryId, showToast, t])

  useEffect(() => {
    if (isOpen) {
      void loadFiles()
    }
  }, [isOpen, loadFiles])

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
        file.authors?.some((a) => a.toLowerCase().includes(q))
      )
    })
  }, [files, hideInvalid, search])

  const handleLink = useCallback(
    async (file: Epub3LibraryFileEntry) => {
      setProcessing(true)
      try {
        await linkItemEpub3Action(libraryItem.id, { filePath: file.path })
        showToast(t('ToastEpub3Linked'), { type: 'success' })
        onUpdated?.()
        onClose()
      } catch (err) {
        console.error('[Epub3LinkModal] Link failed:', err)
        showToast(t('ToastEpub3LinkFailed'), { type: 'error' })
      } finally {
        setProcessing(false)
      }
    },
    [libraryItem.id, onClose, onUpdated, showToast, t]
  )

  const handleUnlink = useCallback(async () => {
    setProcessing(true)
    try {
      await unlinkItemEpub3Action(libraryItem.id)
      showToast(t('ToastEpub3Unlinked'), { type: 'success' })
      onUpdated?.()
      onClose()
    } catch (err) {
      console.error('[Epub3LinkModal] Unlink failed:', err)
      showToast(t('ToastEpub3UnlinkFailed'), { type: 'error' })
    } finally {
      setProcessing(false)
    }
  }, [libraryItem.id, onClose, onUpdated, showToast, t])

  const handleRescan = useCallback(async () => {
    setProcessing(true)
    try {
      await scanLibraryEpub3Action(libraryItem.libraryId)
      await loadFiles()
      showToast(t('ToastEpub3ScanComplete'), { type: 'success' })
    } catch (err) {
      console.error('[Epub3LinkModal] Scan failed:', err)
      showToast(t('ToastEpub3ScanFailed'), { type: 'error' })
    } finally {
      setProcessing(false)
    }
  }, [libraryItem.libraryId, loadFiles, showToast, t])

  const linkedPath = libraryItem.epub3File?.metadata?.path || libraryItem.epub3File?.path || null
  const linkedFilename = libraryItem.epub3File?.metadata?.filename || libraryItem.epub3File?.filename || linkedPath

  return (
    <Modal isOpen={isOpen} processing={processing} onClose={onClose}>
      <div className="flex max-h-[80vh] flex-col p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-foreground text-lg font-semibold">{t('HeaderEpub3LinkModal')}</h2>
            <p className="text-foreground-muted text-xs">{libraryItem.media.metadata.title}</p>
          </div>
          <Btn size="small" disabled={loading || processing} onClick={handleRescan}>
            {t('ButtonScanEpub3')}
          </Btn>
        </div>

        {linkedPath && (
          <div className="border-border bg-primary/40 mb-4 flex items-center justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0">
              <p className="text-foreground-muted text-xs">{t('LabelEpub3CurrentlyLinked')}</p>
              <p className="text-foreground truncate text-sm font-medium">{linkedFilename}</p>
            </div>
            <Btn size="small" color="bg-error" onClick={handleUnlink}>
              {t('ButtonUnlink')}
            </Btn>
          </div>
        )}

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
              const isLinkedHere = file.linkedLibraryItemId === libraryItem.id
              const isInvalid = file.isValidEpub3 === false
              return (
                <div key={file.path} className="border-border bg-primary/25 flex items-center justify-between gap-3 rounded-lg border p-2.5">
                  <div className="min-w-0">
                    <p className="text-foreground truncate text-sm font-medium">{file.title || file.filename}</p>
                    <p className="text-foreground-muted truncate text-xs">{file.relPath || file.path}</p>
                    {file.linkedLibraryItemTitle && !isLinkedHere && (
                      <p className="text-warning text-xs">{t('LabelLinkedToBook', { 0: file.linkedLibraryItemTitle })}</p>
                    )}
                    {isInvalid && file.validationError && <p className="text-error text-xs">{file.validationError}</p>}
                  </div>
                  <Btn
                    size="small"
                    color={isLinkedHere ? 'bg-primary' : 'bg-success'}
                    disabled={isLinkedHere || isInvalid}
                    onClick={() => void handleLink(file)}
                  >
                    {isLinkedHere ? t('LabelLinked') : t('ButtonLink')}
                  </Btn>
                </div>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}
