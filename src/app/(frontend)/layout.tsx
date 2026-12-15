import React from 'react'
import type { Metadata } from 'next'
import Script from 'next/script'
import { BodyCustomCode, renderHeadCustomCode } from '@/lib/make-custom-code'
import { makeSiteSettings, sanitizeHtmlAttribute } from '@/lib/make-site-settings'
import './styles.css'
import { StoreShell } from '@/components/store-shell'
import { CartProvider } from '@/features/cart/cart-provider'
import { Inter } from 'next/font/google'
import { ProductCartProvider } from '@/features/cart/components/Provider'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

const s3ImageOrigin = 'https://monokeys-uploads-2026.s3.ap-northeast-2.amazonaws.com'
const apiOrigin = (() => {
  const raw =
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    (process.env.NODE_ENV === 'production' ? 'https://api.monokeys.xyz' : '')
  if (!raw) return null
  try {
    return new URL(raw).origin
  } catch {
    return null
  }
})()

const defaultTitle = 'MONO / KEYS'
const title = makeSiteSettings.title ?? defaultTitle
const description =
  makeSiteSettings.description ??
  '기판, 스위치, 키캡과 액세서리로 완성하는 나만의 키보드'
const favicon = makeSiteSettings.icons?.icon
const socialImage = makeSiteSettings.openGraph?.image
const googleAnalyticsId = sanitizeHtmlAttribute(makeSiteSettings.analytics?.googleAnalyticsId)

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title,
  description,
  robots: makeSiteSettings.robots?.index === false ? { follow: false, index: false } : undefined,
  icons: favicon ? { icon: favicon } : undefined,
  openGraph: {
    title,
    description,
    images: socialImage ? [socialImage] : undefined,
  },
  twitter: socialImage
    ? {
        card: 'summary_large_image',
        images: [socialImage],
      }
    : undefined,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const language = sanitizeHtmlAttribute(makeSiteSettings.language) || 'en'
  const addBypassLinks = makeSiteSettings.accessibility?.addBypassLinks === true
  const customScripts = makeSiteSettings.customScripts

  return (
    <html data-scroll-behavior="smooth" lang={language}>
      <head>
        <link rel="dns-prefetch" href={s3ImageOrigin} />
        <link rel="preconnect" href={s3ImageOrigin} />
        {apiOrigin && (
          <>
            <link rel="dns-prefetch" href={apiOrigin} />
            <link crossOrigin="use-credentials" rel="preconnect" href={apiOrigin} />
          </>
        )}
        {renderHeadCustomCode(customScripts?.headStart, 'head-start')}
        {renderHeadCustomCode(customScripts?.headEnd, 'head-end')}
      </head>
      <body className={`${inter.variable} min-h-screen bg-white text-zinc-950 antialiased`}>
        <BodyCustomCode html={customScripts?.bodyStart} />
        {addBypassLinks && (
          <a className="figma-bypass-link" href="#root">
            Skip to content
          </a>
        )}
        <div id="root" tabIndex={-1}>
          <ProductCartProvider>
            <CartProvider>
              <StoreShell>{children}</StoreShell>
            </CartProvider>
          </ProductCartProvider>
        </div>
        {googleAnalyticsId && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}`}
              strategy="afterInteractive"
            />
            <Script id="figma-google-analytics" strategy="afterInteractive">
              {`
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', ${JSON.stringify(googleAnalyticsId)});
`}
            </Script>
          </>
        )}
        <BodyCustomCode html={customScripts?.bodyEnd} />
      </body>
    </html>
  )
}
