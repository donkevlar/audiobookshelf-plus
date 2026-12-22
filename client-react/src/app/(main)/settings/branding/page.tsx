import { getCurrentUser, getData } from '@/lib/api'
import { getTypeSafeTranslations } from '@/lib/getTypeSafeTranslations'
import { staticPageMetadata } from '@/lib/pageMetadata'
import type { Metadata } from 'next'
import SettingsContent from '../SettingsContent'
import SettingsFooter from '../SettingsFooter'
import BrandingClient from './BrandingClient'

export async function generateMetadata(): Promise<Metadata> {
  return staticPageMetadata('TitleSettingsBranding')
}

export default async function BrandingSettingsPage() {
  const t = await getTypeSafeTranslations()
  const [currentUser] = await getData(getCurrentUser())

  if (!currentUser?.serverSettings) {
    return <div>{t('MessageFailedToLoadData')}</div>
  }

  return (
    <>
      <SettingsContent title={t('HeaderBranding')}>
        <BrandingClient />
      </SettingsContent>
      <SettingsFooter />
    </>
  )
}
