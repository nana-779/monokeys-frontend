'use client'

import { Suspense, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  APPROVAL_PENDING_ORDER_KEY,
  PAYMENT_HANDOFF_ORDER_KEY,
  failPaymentApi,
} from '../api'
import {
  notifyVerifiedFailureOnce,
  readVerifiedFailureNotification,
  resolveCheckoutFailureDisplay,
} from './failure-display'

// CheckoutForm과 동일한 키를 사용해야 하므로 ../api로 옮겨 함께 import하는 것을 권장합니다.
const PENDING_ORDER_KEY = 'monokeys.checkout.pending-order'

function clearMatchedCheckoutKeys(storage: Storage | null, orderId: string, settledFailure: boolean) {
  if (!storage || !orderId) return
  try {
    if (storage.getItem(PAYMENT_HANDOFF_ORDER_KEY) === orderId) {
      storage.removeItem(PAYMENT_HANDOFF_ORDER_KEY)
    }

    if (!settledFailure) return

    const pendingOrder = storage.getItem(PENDING_ORDER_KEY)
    if (pendingOrder && (pendingOrder === orderId || pendingOrder.startsWith(`${orderId}:`))) {
      storage.removeItem(PENDING_ORDER_KEY)
    }

    if (storage.getItem(APPROVAL_PENDING_ORDER_KEY) === orderId) {
      storage.removeItem(APPROVAL_PENDING_ORDER_KEY)
    }
  } catch {
    // 저장소를 사용할 수 없는 환경 무시
  }
}

function CheckoutFailContent() {
  const searchParams = useSearchParams()
  const inFlightRef = useRef(false)
  const settledRef = useRef(false)

  const orderId = searchParams.get('orderId') || ''
  const { pending, code, message } = resolveCheckoutFailureDisplay(searchParams)

  useEffect(() => {
    let storage: Storage | null = null
    try {
      storage = window.sessionStorage
    } catch {
      storage = null
    }

    // 실패 페이지 진입 시 해당 주문의 핸드오프 키는 먼저 정리합니다.
    clearMatchedCheckoutKeys(storage, orderId, false)

    if (inFlightRef.current || settledRef.current) {
      if (settledRef.current && !pending) {
        clearMatchedCheckoutKeys(storage, orderId, true)
      }
      return
    }

    if (!readVerifiedFailureNotification(searchParams, storage)) {
      if (!pending) {
        clearMatchedCheckoutKeys(storage, orderId, true)
      }
      return
    }

    inFlightRef.current = true
    void notifyVerifiedFailureOnce(searchParams, storage, failPaymentApi)
      .then((settled) => {
        if (settled) {
          settledRef.current = true
          clearMatchedCheckoutKeys(storage, orderId, !pending)
        }
      })
      .finally(() => {
        inFlightRef.current = false
      })
  }, [orderId, pending, searchParams])

  if (pending) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="mb-4 text-2xl font-semibold">결제 결과 확인이 필요합니다</h1>
        <p className="mb-6 text-sm text-zinc-600">다시 결제하기 전에 주문 내역에서 기존 결제 상태를 확인해 주세요.</p>
        <Link href="/mypage/orders" className="rounded-md bg-zinc-900 px-6 py-3 text-sm font-semibold text-white">
          주문 내역
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-white p-12 text-center shadow-sm">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-red-600">
        <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </div>
      <p className="mb-2 text-xs font-semibold tracking-[0.2em] text-red-600">PAYMENT FAILED</p>
      <h1 className="mb-4 text-3xl font-bold tracking-tight">결제에 실패했습니다</h1>
      <p className="mb-2 text-sm font-medium text-zinc-700">{message}</p>
      <p className="mb-8 text-xs text-zinc-400">에러 코드: {code}</p>

      <div className="flex justify-center gap-4">
        <Link
          href="/checkout"
          className="rounded-md bg-zinc-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-zinc-800"
        >
          다시 결제하기
        </Link>
        <Link
          href="/"
          className="rounded-md border border-zinc-300 px-6 py-3 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50"
        >
          홈으로
        </Link>
      </div>
    </div>
  )
}

export default function CheckoutFailPage() {
  return (
    <section className="mx-auto w-[min(80%,1200px)] py-20 max-lg:w-[92%]">
      <Suspense
        fallback={
          <div className="py-20 text-center text-sm text-zinc-500">
            결제 실패 정보를 확인하는 중입니다...
          </div>
        }
      >
        <CheckoutFailContent />
      </Suspense>
    </section>
  )
}