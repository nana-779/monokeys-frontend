'use client'

import Link from 'next/link'
import { useAuthChecking, useWithdrawalSession } from '@/features/user/withdrawal-session'
import { WishlistSection } from '@/features/wishlist/wishlist-section'

export default function MyWishlistPage() {
  const session = useWithdrawalSession()
  const authChecking = useAuthChecking()

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <p className="mb-2 text-xs text-neutral-500">마이페이지 / 위시리스트</p>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">위시리스트</h1>
      {session ? (
        // 회원 세션이 바뀌면 이전 계정의 페이지 번호와 목록 상태를 함께 초기화한다.
        <WishlistSection key={JSON.stringify([session.user.id, session.sessionVersion])} />
      ) : authChecking ? (
        <p role="status" className="text-sm text-zinc-600">위시리스트를 불러오는 중입니다.</p>
      ) : (
        <p className="text-sm">
          위시리스트를 보려면 <Link href="/?login=1" className="underline">로그인</Link>해 주세요.
        </p>
      )}
      <Link href="/mypage" className="mt-6 inline-block rounded-md border border-neutral-200 px-4 py-2 text-sm">
        마이페이지로 돌아가기
      </Link>
    </section>
  )
}
