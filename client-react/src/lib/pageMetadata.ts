import { getServerStatus } from '@/lib/api'
import { formatBrandedPageTitle } from '@/lib/branding'
import { getTypeSafeTranslations } from '@/lib/getTypeSafeTranslations'
import type { TranslationKey } from '@/types/translations'
import type { Metadata } from 'next'

async function getServerBrandingTitle(): Promise<string | null> {
  try {
    const status = await getServerStatus()
    return status?.branding?.title ?? null
  } catch {
    return null
  }
}

export async function staticPageMetadata(key: TranslationKey): Promise<Metadata> {
  const [t, brandingTitle] = await Promise.all([getTypeSafeTranslations(), getServerBrandingTitle()])

  return {
    title: formatBrandedPageTitle(t(key), brandingTitle)
  }
}

export async function namedPageMetadata(name: string | undefined | null, namedKey: TranslationKey = 'TitleAudiobookshelfNamed'): Promise<Metadata> {
  const [t, brandingTitle] = await Promise.all([getTypeSafeTranslations(), getServerBrandingTitle()])
  const rawTitle = name ? t(namedKey, { 0: name }) : t('TitleAudiobookshelf')

  return {
    title: formatBrandedPageTitle(rawTitle, brandingTitle)
  }
}
