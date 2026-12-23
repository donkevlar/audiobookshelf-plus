import { getServerStatus } from '@/lib/api'
import { getBasePath, withBasePath } from '@/lib/basePath'
import { DEFAULT_BRANDING, resolveBrandingLogoUrl } from '@/lib/branding'
import { staticPageMetadata } from '@/lib/pageMetadata'
import type { Metadata } from 'next'
import '../../assets/globals.css'

export async function generateMetadata(): Promise<Metadata> {
  return staticPageMetadata('TitleLogin')
}

export default async function BlankLayout({
  children
}: Readonly<{
  children: React.ReactNode
}>) {
  let brandTitle = DEFAULT_BRANDING.title
  let logoSrc = withBasePath('/images/icon.svg')
  try {
    const status = await getServerStatus()
    if (status?.branding?.title) {
      brandTitle = status.branding.title
    }
    const customLogo = resolveBrandingLogoUrl(status?.branding?.logoUrl, getBasePath())
    if (customLogo) {
      logoSrc = customLogo
    }
  } catch {
    // Fall back to default branding when status is unavailable
  }

  return (
    <div className="page-bg-gradient bleed-mx safe-px h-full">
      <div className="safe-px-2 md:safe-px-6 absolute inset-s-0 top-0 flex h-16 w-full items-center justify-start">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="" width={40} height={40} className="me-2 h-8 w-8 min-w-8 object-contain sm:me-4 sm:h-10 sm:w-10 sm:min-w-10" />
        <p className="hidden text-xl lg:block">{brandTitle}</p>
      </div>
      <div className="h-dvh w-full overflow-x-hidden overflow-y-auto py-16">{children}</div>
    </div>
  )
}
