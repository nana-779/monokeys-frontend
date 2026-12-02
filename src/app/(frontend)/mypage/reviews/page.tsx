'use client'

import Link from 'next/link'
import { MyReviewsView } from '@/features/reviews/my-reviews-view'
import { useAuthChecking, useWithdrawalSession } from '@/features/user/withdrawal-session'

export default function MyReviewsPage() {
  const session = useWithdrawalSession()
  const authChecking = useAuthChecking()

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <p className="mb-2 text-xs text-neutral-500">마이페이지 / 나의 리뷰</p>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">나의 리뷰</h1>
      {session ? (
        <MyReviewsView key={JSON.stringify([session.user.id, session.sessionVersion])} />
      ) : authChecking ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-xl bg-zinc-100" />
          <div className="h-24 animate-pulse rounded-xl bg-zinc-100" />
        </div>
      ) : (
        <p className="text-sm">
          나의 리뷰를 확인하려면{' '}
          <Link href="/?login=1" className="underline">
            로그인
          </Link>
          해 주세요.
        </p>
      )}
      <Link
        href="/mypage"
        className="mt-6 inline-block rounded-md border border-neutral-200 px-4 py-2 text-sm"
      >
        마이페이지로 돌아가기
      </Link>
    </section>
  )
}
