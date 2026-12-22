'use client'

import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'

export interface ForkChangelogEntry {
  version: string
  date: string
  highlights: string[]
}

export const FORK_CHANGELOG: ForkChangelogEntry[] = [
  {
    version: '3.0.0+absplus.1',
    date: '2026-12-22',
    highlights: [
      'Ported Audiobookshelf Plus onto upstream v3.0.0 and the new Next.js/React web client.',
      'EPUB3 Read-Along reader with SMIL spoken-text highlighting, embedded audio streaming, sync offset controls, and Read-Along cover badges.',
      'Branding & Per-User Color Themes (12 presets, custom hex palettes, custom icon uploader).',
      'Library Home Customizer with built-in, collection, all-collections, and dynamic filter shelves.',
      'Multi-Profile Switching, Parental Controls, Kid Profiles, and Profile Switch PINs.',
      'Audible, Personal, and Server Ratings with Audible Reviews modal and library rating sync.',
      'Smart Collections Builder with live preview, Kid-Friendly preset, and auto-sync.',
      'Rich Discord & Webhook notification delivery options.'
    ]
  }
]

interface ForkChangelogModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function ForkChangelogModal({ isOpen, onClose }: ForkChangelogModalProps) {
  const t = useTypeSafeTranslations()

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="flex max-h-[80vh] flex-col p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-foreground text-lg font-semibold">{t('HeaderForkChangelog')}</h2>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto pe-1">
          {FORK_CHANGELOG.map((entry) => (
            <div key={entry.version} className="border-border bg-primary/25 rounded-lg border p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-accent font-mono text-sm font-semibold">v{entry.version}</span>
                <span className="text-foreground-muted text-xs">{entry.date}</span>
              </div>
              <ul className="text-foreground-muted list-disc space-y-1 ps-5 text-sm">
                {entry.highlights.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-4 flex justify-end">
          <Btn size="small" onClick={onClose}>
            {t('ButtonClose')}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
