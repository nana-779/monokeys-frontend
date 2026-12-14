'use client'

import Link from 'next/link'
import { REQUIRE_LOGIN_EVENT, type RequireLoginDetail } from '@/features/auth/login-prompt'
import { MyOrderList } from '@/features/orders/my-order-list'
import { MyOrderListSkeleton } from '@/features/orders/order-skeletons'
import { useAuthChecking, useWithdrawalSession } from '@/features/user/withdrawal-session'

function LoginPrompt() {
  function handleOpenLogin() {
    window.dispatchEvent(
      new CustomEvent<RequireLoginDetail>(REQUIRE_LOGIN_EVENT, {
        detail: { message: '주문 내역을 확인하려면 로그인이 필요합니다.' },
      }),
    )
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-neutral-600">
        주문 내역을 보려면 <strong className="font-semibold text-neutral-900">로그인</strong>이 필요합니다.
      </p>
      <button
        type="button"
        onClick={handleOpenLogin}
        className="inline-flex items-center justify-center rounded-md bg-neutral-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-neutral-800"
      >
        로그인하기
      </button>
    </div>
  )
}

// 로그인 세션별로 주문 목록을 분리해 계정이 바뀌면 이전 회원의 화면 상태를 비웁니다.
export default function MyOrdersPage() {
  const session = useWithdrawalSession()
  const authChecking = useAuthChecking()

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <p className="mb-2 text-xs text-neutral-500">마이페이지 / 주문 내역</p>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">주문 내역</h1>
      {session ? (
        <MyOrderList key={JSON.stringify([session.user.id, session.sessionVersion])} />
      ) : authChecking ? (
        <MyOrderListSkeleton />
      ) : (
        <LoginPrompt />
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Link
          href={session ? "/mypage" : "/"}
          className="inline-flex items-center justify-center rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-900 transition hover:bg-neutral-50"
        >
          {session ? "마이페이지" : "메인 화면으"}로 돌아가기
        </Link>
      </div>
    </section>
  )
}