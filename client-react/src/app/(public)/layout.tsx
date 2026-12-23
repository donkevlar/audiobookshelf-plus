import { staticPageMetadata } from '@/lib/pageMetadata'
import type { Metadata } from 'next'
import '../../assets/globals.css'

export async function generateMetadata(): Promise<Metadata> {
  return staticPageMetadata('TitleAudiobookshelf')
}

export default function PublicLayout({
  children
}: Readonly<{
  children: React.ReactNode
}>) {
  return <>{children}</>
}
