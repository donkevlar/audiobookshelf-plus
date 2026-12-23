'use client'

import ChangelogModal from '@/components/modals/ChangelogModal'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { useVersionData } from '@/hooks/useVersionData'
import { mergeClasses } from '@/lib/merge-classes'
import { useState } from 'react'

interface VersionFooterProps {
  serverVersion: string
  installSource: string
  variant?: 'compact' | 'row'
}

export default function VersionFooter({ serverVersion, installSource, variant = 'compact' }: VersionFooterProps) {
  const t = useTypeSafeTranslations()
  const [showChangelogModal, setShowChangelogModal] = useState(false)
  const versionData = useVersionData(serverVersion)

  const hasUpdate = !!versionData?.hasUpdate
  const githubTagUrl = versionData?.githubTagUrl
  const plusIdx = serverVersion.indexOf('+')
  const baseVer = plusIdx >= 0 ? serverVersion.slice(0, plusIdx) : serverVersion
  const forkMeta = plusIdx >= 0 ? serverVersion.slice(plusIdx) : null

  if (variant === 'row') {
    return (
      <>
        <div className="w-full">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <button
              type="button"
              className="text-foreground-muted hover:text-foreground text-start font-mono text-xs break-all underline"
              onClick={() => setShowChangelogModal(true)}
            >
              v{serverVersion}
            </button>
            <p className="text-xxs text-foreground-subdued text-center italic">{installSource} react</p> {/* i18n-ignore */}
          </div>
          {hasUpdate && githubTagUrl ? (
            <a href={githubTagUrl} target="_blank" rel="noopener noreferrer" className="text-warning link-underline text-xs break-words">
              {t('LabelLatestVersionWithValue', { 0: versionData.latestVersion })}
            </a>
          ) : null}
        </div>

        <ChangelogModal isOpen={showChangelogModal} versionData={versionData} onClose={() => setShowChangelogModal(false)} />
      </>
    )
  }

  return (
    <>
      <button
        type="button"
        className={mergeClasses(
          'text-foreground-muted hover:text-foreground mb-1 w-full px-1 text-center font-mono text-xs leading-tight break-words underline'
        )}
        onClick={() => setShowChangelogModal(true)}
      >
        <span className="block">v{baseVer}</span>
        {forkMeta ? <span className="block text-[10px] leading-tight">{forkMeta}</span> : null}
      </button>
      {hasUpdate && githubTagUrl ? (
        <a href={githubTagUrl} target="_blank" rel="noopener noreferrer" className="text-warning link-underline text-xxs block text-center leading-3">
          {t('ButtonUpdate')}
        </a>
      ) : (
        <p className="text-xxs text-foreground-subdued text-center leading-3 italic">{installSource} react</p> /* i18n-ignore */
      )}

      <ChangelogModal isOpen={showChangelogModal} versionData={versionData} onClose={() => setShowChangelogModal(false)} />
    </>
  )
}
