'use client'

import Modal from '@/components/modals/Modal'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import RangeInput from '@/components/ui/RangeInput'
import TextInput from '@/components/ui/TextInput'
import ToggleButtonGroup from '@/components/ui/ToggleButtonGroup'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { EreaderFont, EreaderSettings, EreaderSpread, EreaderTheme, ReadAlongHighlightColor } from '@/lib/ereader/ereaderSettings'
import { supportsReflowableSettings } from '@/lib/ereader/ereaderSettings'
import type { ReactNode } from 'react'

interface EreaderSettingsModalProps {
  isOpen: boolean
  ebookFormat: string
  readAlong?: boolean
  settings: EreaderSettings
  onChange: (patch: Partial<EreaderSettings>) => void
  onClose: () => void
}

const HIGHLIGHT_COLOR_SWATCHES: Array<{ value: ReadAlongHighlightColor; hex: string | null }> = [
  { value: 'yellow', hex: '#facc15' },
  { value: 'blue', hex: '#38bdf8' },
  { value: 'green', hex: '#4ade80' },
  { value: 'orange', hex: '#fb923c' },
  { value: 'underline', hex: null }
]

export default function EreaderSettingsModal({ isOpen, ebookFormat, readAlong = false, settings, onChange, onClose }: EreaderSettingsModalProps) {
  const t = useTypeSafeTranslations()
  const showReflowableSettings = supportsReflowableSettings(ebookFormat)

  const themeItems = [
    { text: t('LabelThemeDark'), value: 'dark' },
    { text: t('LabelThemeSepia'), value: 'sepia' },
    { text: t('LabelThemeLight'), value: 'light' }
  ]

  const fontItems = [
    { text: t('LabelFontSans'), value: 'sans-serif' },
    { text: t('LabelFontSerif'), value: 'serif' }
  ]

  const spreadItems = [
    { text: t('LabelLayoutSinglePage'), value: 'none' },
    { text: t('LabelLayoutSplitPage'), value: 'auto' }
  ]

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-90"
      outerContent={<ModalOuterContent>{t('HeaderEreaderSettings')}</ModalOuterContent>}
      className="w-[500px]"
    >
      <div className="relative max-h-[80vh] w-full overflow-x-hidden overflow-y-auto p-4 md:p-8">
        <SettingRow label={t('LabelTheme')}>
          <ToggleButtonGroup items={themeItems} value={settings.theme} onChange={(value) => onChange({ theme: value as EreaderTheme })} />
        </SettingRow>

        {showReflowableSettings && (
          <>
            <SettingRow label={t('LabelFontFamily')}>
              <ToggleButtonGroup items={fontItems} value={settings.font} onChange={(value) => onChange({ font: value as EreaderFont })} />
            </SettingRow>

            <SettingRow label={t('LabelFontScale')}>
              <RangeInput value={settings.fontScale} min={5} max={300} step={5} borderless onChange={(value) => onChange({ fontScale: value })} />
            </SettingRow>

            <SettingRow label={t('LabelLineSpacing')}>
              <RangeInput value={settings.lineSpacing} min={100} max={300} step={5} borderless onChange={(value) => onChange({ lineSpacing: value })} />
            </SettingRow>

            <SettingRow label={t('LabelFontBoldness')}>
              <RangeInput value={settings.textStroke} min={0} max={300} step={5} borderless onChange={(value) => onChange({ textStroke: value })} />
            </SettingRow>

            <SettingRow label={t('LabelLayout')} className={readAlong ? 'mb-4' : 'mb-0'}>
              <ToggleButtonGroup items={spreadItems} value={settings.spread} onChange={(value) => onChange({ spread: value as EreaderSpread })} />
            </SettingRow>

            {readAlong && (
              <div className="border-border mt-4 border-t pt-4">
                <SettingRow label={t('ButtonReadAlongHighlight')}>
                  <ToggleSwitch
                    value={settings.readAlongHighlight !== false}
                    onChange={(val) => onChange({ readAlongHighlight: val })}
                  />
                </SettingRow>

                <SettingRow label={t('LabelEpub3HighlightColor')}>
                  <div className="flex flex-wrap items-center gap-2">
                    {HIGHLIGHT_COLOR_SWATCHES.map((swatch) => {
                      const active = (settings.readAlongHighlightColor || 'yellow') === swatch.value
                      return (
                        <button
                          key={swatch.value}
                          type="button"
                          onClick={() => onChange({ readAlongHighlightColor: swatch.value })}
                          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-all ${
                            active
                              ? 'border-accent bg-primary/80 text-foreground ring-accent/40 font-semibold ring-1'
                              : 'border-border bg-primary/30 text-foreground-muted hover:bg-primary/60'
                          }`}
                        >
                          {swatch.hex ? (
                            <span className="h-3.5 w-3.5 rounded-full border border-white/30" style={{ backgroundColor: swatch.hex }} />
                          ) : (
                            <span className="material-symbols text-sm">format_underlined</span>
                          )}
                          <span className="capitalize">{swatch.value}</span>
                        </button>
                      )
                    })}
                  </div>
                </SettingRow>

                <SettingRow label={t('LabelReadAlongChapterTrack')}>
                  <ToggleSwitch
                    value={settings.readAlongChapterTrack !== false}
                    onChange={(val) => onChange({ readAlongChapterTrack: val })}
                  />
                </SettingRow>

                <SettingRow label={t('LabelReadAlongSpeedPresets')} className="mb-0">
                  <div>
                    <TextInput
                      value={settings.readAlongSpeedPresets || ''}
                      placeholder="0.75, 1, 1.1, 1.25, 1.5, 1.75, 2"
                      onChange={(val) => onChange({ readAlongSpeedPresets: val })}
                    />
                    <p className="text-foreground-muted mt-1 text-xs">{t('MessageReadAlongSpeedPresetsHelp')}</p>
                  </div>
                </SettingRow>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

function SettingRow({ label, children, className = 'mb-4' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-center ${className}`}>
      <div className="w-32 shrink-0">
        <p className="text-base">{label}</p>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
