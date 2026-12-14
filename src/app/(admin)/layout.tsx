import type { Metadata } from 'next'
import './admin.css'

export const metadata: Metadata = {
  title: 'MONO / KEYS 관리자 | 상품 · 주문 관리',
  description:
    'MONO / KEYS 스토어프론트 상품 등록과 재고·주문·취소·반품 내역을 통합 관리하는 관리자 대시보드입니다.',
}

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-[#fafafa] text-zinc-900 antialiased">{children}</body>
    </html>
  )
}
