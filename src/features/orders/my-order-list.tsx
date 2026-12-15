'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { apiRequest, ApiRequestError } from '@/lib/api-client'
import { formatPrice } from '@/lib/store-shared'
import { RefundWorkflow, type Workflow } from '@/features/payments/refund-workflow'
import { getMyOrderReviewSummaries } from '@/features/reviews/api'
import type { OrderReviewSummary } from '@/features/reviews/types'
import { readMyOrders, type MyOrder } from './my-orders-api'
import { MyOrderListSkeleton } from './order-skeletons'
import { OrderItems, OrderStatus } from './order-summary'

const periods = [{ months: 3, label: '최근 3개월' }, { months: 6, label: '최근 6개월' }, { months: 0, label: '전체' }]
const orderCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' })

// 한국 날짜 기준으로 달을 빼고, 대상 월에 같은 날짜가 없으면 해당 월의 마지막 날을 사용합니다.
function firstOrderDate(months: number) {
  if (months === 0) return ''
  const [year, month, day] = orderCalendar.format().split('-').map(Number)
  const targetMonth = month - 1 - months
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

type OrderListState =
  | { status: 'loading' }
  | { status: 'error'; loginRequired: boolean }
  | { status: 'ready'; orders: MyOrder[]; reviewSummaries: OrderReviewSummary[] }

function OrderItemsSummaryCell({
  orderNumber,
  items,
  alignedWithOrderNumber,
}: {
  orderNumber: string
  items: MyOrder['items']
  alignedWithOrderNumber?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [workflow, setWorkflow] = useState<Workflow | null | undefined>(undefined)

  useEffect(() => {
    if (items.length <= 1 || workflow !== undefined) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    const path = '/api/payments/orders/' + encodeURIComponent(orderNumber) + '/refund/request'

    void apiRequest<{ data?: Workflow | null }>(path, { signal })
      .then((res) => {
        if (!controller.signal.aborted) setWorkflow(res.data ?? null)
      })
      .catch(() => {
        if (!controller.signal.aborted) setWorkflow(null)
      })

    return () => controller.abort()
  }, [expanded, orderNumber, workflow])

  if (!items.length) return null

  const extraCount = items.length - 1
  const useOptions = Boolean(workflow?.availableType && Array.isArray(workflow.options))
  const remainingByItemId = useOptions
    ? new Map(workflow!.options!.map((opt) => [opt.orderItemId, opt.quantity]))
    : null
  const refundedByItemId = new Map<number, number>()
  if (!useOptions && workflow) {
    const sources = workflow.activeRequests?.length
      ? workflow.activeRequests
      : workflow.status && !['REJECTED', 'WITHDRAWN'].includes(workflow.status)
        ? [{ type: workflow.type, status: workflow.status, selected: workflow.selected }]
        : []
    for (const req of sources) {
      for (const sel of req.selected ?? []) {
        refundedByItemId.set(sel.orderItemId, (refundedByItemId.get(sel.orderItemId) ?? 0) + sel.quantity)
      }
    }
  }

  function getRemainingQty(item: MyOrder['items'][number]) {
    if (!workflow) return item.quantity
    return remainingByItemId
      ? (remainingByItemId.get(item.orderItemId) ?? 0)
      : Math.max(0, item.quantity - (refundedByItemId.get(item.orderItemId) ?? 0))
  }

  function getItemRefundKind(itemId: number): 'CANCELLATION' | 'RETURN' {
    const activeMatch = workflow?.activeRequests?.find((req) =>
      req.selected?.some((sel) => sel.orderItemId === itemId),
    )
    if (activeMatch?.type) return activeMatch.type
    if (workflow?.selected?.some((sel) => sel.orderItemId === itemId)) {
      return workflow.type ?? 'CANCELLATION'
    }
    return 'CANCELLATION'
  }

  function getSortPriority(item: MyOrder['items'][number]) {
    const refundedQty = Math.max(0, item.quantity - getRemainingQty(item))
    if (refundedQty === 0) return 0
    return getItemRefundKind(item.orderItemId) === 'RETURN' ? 2 : 1
  }

  const primaryItem = items.find((item) => getRemainingQty(item) > 0) ?? items[0]
  const sortedItems = workflow
    ? [...items].sort((a, b) => getSortPriority(a) - getSortPriority(b))
    : items
  const displayedItems = expanded || extraCount === 0 ? sortedItems : [primaryItem]

  function renderItemRefundMeta(item: MyOrder['items'][number]) {
    if (!expanded || !workflow) return null
    const remainingQty = getRemainingQty(item)
    const refundedQty = Math.max(0, item.quantity - remainingQty)
    if (refundedQty === 0) return null

    const kind = getItemRefundKind(item.orderItemId)
    const kindLabel = kind === 'RETURN' ? '반품' : '취소'
    const isActiveForItem =
      workflow.activeRequests?.some((req) =>
        req.selected?.some((sel) => sel.orderItemId === item.orderItemId),
      ) ?? false
    const statusLabel = isActiveForItem ? '진행중' : '완료'

    return (
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded bg-red-50 px-2 py-0.5 font-medium text-red-700">
          {kindLabel} {statusLabel} {refundedQty}개
        </span>
        <span className="rounded bg-neutral-100 px-2 py-0.5 font-medium text-neutral-700">
          실제 구매 {remainingQty}개
        </span>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      <OrderItems
        items={displayedItems}
        alignedWithOrderNumber={alignedWithOrderNumber}
        renderItemMeta={expanded ? renderItemRefundMeta : undefined}
      />
      {extraCount > 0 && (
        <div className={alignedWithOrderNumber ? 'flex flex-wrap items-center gap-2 sm:pl-[6rem]' : 'flex flex-wrap items-center gap-2'}>
          {!expanded && (
            <span className="text-xs text-neutral-600">
              외 <strong className="font-semibold text-neutral-800">{extraCount}개 상품</strong>
            </span>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-xs font-medium text-neutral-500 underline underline-offset-4 transition hover:text-neutral-900"
          >
            {expanded ? '접기' : `다른 상품 ${extraCount}개 보기`}
          </button>
        </div>
      )}
    </div>
  )
}

export function MyOrderList() {
  const [state, setState] = useState<OrderListState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [months, setMonths] = useState(3)
  const cutoff = firstOrderDate(months)
  const visibleOrders = state.status === 'ready' ? state.orders.filter((order) => order.orderedAt.slice(0, 10) >= cutoff) : []
  const reviewSummaryByOrder =
    state.status === 'ready'
      ? new Map(state.reviewSummaries.map((summary) => [summary.orderNumber, summary]))
      : new Map<string, OrderReviewSummary>()

  useEffect(() => {
    // 화면을 떠나거나 계정이 바뀌면 요청을 중단해 늦게 도착한 응답을 무시합니다.
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    void Promise.all([
      readMyOrders(signal),
      getMyOrderReviewSummaries(signal).catch(() => [] as OrderReviewSummary[]),
    ])
      .then(([orders, reviewSummaries]) => {
        if (controller.signal.aborted) return
        setState({ status: 'ready', orders, reviewSummaries })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState((prev) =>
          prev.status === 'ready'
            ? prev
            : { status: 'error', loginRequired: error instanceof ApiRequestError && error.status === 401 },
        )
      })
    return () => controller.abort()
  }, [attempt])

  // 주문 상세나 나의 리뷰에서 리뷰 상태를 바꾼 뒤 복귀해도 최신 리뷰 요약을 다시 반영합니다.
  useEffect(() => {
    const syncSummaries = () => setAttempt((value) => value + 1)
    window.addEventListener('focus', syncSummaries)
    window.addEventListener('pageshow', syncSummaries)
    return () => {
      window.removeEventListener('focus', syncSummaries)
      window.removeEventListener('pageshow', syncSummaries)
    }
  }, [])

  function retry() {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  return (
    <section aria-label="내 주문 목록" className="space-y-3">
      <div role="group" aria-label="주문 조회 기간" className="mb-5 flex flex-wrap gap-2">
        {periods.map((period) => (
          <button key={period.months} type="button" aria-pressed={months === period.months}
            onClick={() => {
              if (months === period.months) return
              setMonths(period.months)
            }}
            className="min-w-20 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-semibold aria-pressed:border-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white">
            {period.label}
          </button>
        ))}
      </div>
      {state.status === 'loading' && <MyOrderListSkeleton />}
      {state.status === 'error' && (
        <div className="space-y-2 text-sm">
          <p role="alert" className="text-red-700">
            {state.loginRequired ? '다시 로그인해 주세요.' : '주문 목록을 불러오지 못했습니다.'}
          </p>
          {state.loginRequired ? (
            <Link href="/?login=1" className="underline">스토어에서 로그인</Link>
          ) : (
            <button type="button" onClick={retry} className="underline">다시 조회</button>
          )}
        </div>
      )}
      {state.status === 'ready' && (
        visibleOrders.length === 0 ? (
          <p role="status" className="border-y border-neutral-200 py-6 text-sm text-zinc-600">선택한 기간에 주문 내역이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-neutral-300 border-y border-neutral-300">
            {visibleOrders.map((order) => {
              return (
                <li key={order.orderNumber} className="space-y-3 px-2 py-4">
                  <h2 className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-baseline gap-3 text-sm">
                    <time className="border-r border-neutral-300 text-xs font-semibold tabular-nums" dateTime={order.orderedAt}>{order.orderedAt.slice(0, 10).replaceAll('-', '.')}</time>
                    <span className="break-all">{order.orderNumber}</span>
                  </h2>
                  <div className="grid grid-cols-2 items-center gap-x-3 gap-y-3 sm:grid-cols-[1fr_1fr_6rem_7rem] lg:grid-cols-[minmax(0,1fr)_6rem_5rem_6rem_7rem]">
                    <div className="col-span-full min-w-0 lg:col-span-1">
                      <OrderItemsSummaryCell orderNumber={order.orderNumber} items={order.items} alignedWithOrderNumber />
                    </div>
                    <div className="text-center text-xs text-neutral-600">
                      <p>총 결제금액</p>
                      <p className="font-semibold tabular-nums">{order.paymentAmount === null ? '—' : formatPrice(order.paymentAmount)}</p>
                    </div>
                    <div className="text-center"><OrderStatus order={order} /></div>
                    <Link href={`/mypage/orders/${encodeURIComponent(order.orderNumber)}`} prefetch={false}
                      className="inline-flex h-9 w-24 max-w-full justify-self-center items-center justify-center whitespace-nowrap rounded-md border border-neutral-300 px-2 text-xs font-semibold">
                      주문 상세
                    </Link>
                    <div className="grid justify-items-center gap-1 text-center text-xs">
                      {order.orderStatus === 'CONFIRMED' ? (
                        <>
                          <span className="font-semibold text-zinc-900">구매 확정 완료</span>
                          <ConfirmedOrderReviewBadge
                            orderNumber={order.orderNumber}
                            summary={reviewSummaryByOrder.get(order.orderNumber)}
                          />
                        </>
                      ) : order.paymentStatus === 'PAID' || order.paymentStatus === 'CANCELLED' ? (
                        <RefundWorkflow orderNumber={order.orderNumber} shipping={order.deliveryStatus === 'SHIPPING' || order.deliveryStatus === 'DELIVERED'} compact />
                      ) : '—'}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )
      )}
    </section>
  )
}

function ConfirmedOrderReviewBadge({
  orderNumber,
  summary,
}: {
  orderNumber: string
  summary?: OrderReviewSummary
}) {
  if (!summary) return null

  if (summary.writableCount > 0) {
    return (
      <div className="mt-1 flex flex-col items-center gap-1">
        <Link
          href={`/mypage/orders/${encodeURIComponent(orderNumber)}`}
          prefetch={false}
          className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded bg-zinc-950 px-2.5 text-[11px] font-semibold text-white transition hover:bg-zinc-800"
        >
          {summary.writableCount > 1 ? `리뷰 작성 (${summary.writableCount})` : '리뷰 작성'}
        </Link>
        {summary.writtenCount > 0 && (
          <span className="text-[11px] text-zinc-500">작성 완료 {summary.writtenCount}건</span>
        )}
      </div>
    )
  }

  if (summary.status === 'ALL_WRITTEN' || summary.writtenCount > 0) {
    return (
      <div className="mt-1 flex flex-col items-center gap-1">
        <span className="inline-flex whitespace-nowrap rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
          리뷰 작성 완료
        </span>
        <Link
          href="/mypage/reviews"
          className="text-[11px] text-zinc-500 underline underline-offset-4 hover:text-zinc-900"
        >
          내 리뷰
        </Link>
      </div>
    )
  }

  if (summary.status === 'DELETED') {
    return (
      <div className="mt-0.5 flex flex-col items-center leading-tight">
        <span className="text-[11px] font-medium text-zinc-500">리뷰 삭제됨</span>
        <span className="text-[10px] text-zinc-400">재작성 불가</span>
      </div>
    )
  }

  if (summary.status === 'NOT_ELIGIBLE_BUILD') {
    return (
      <div className="mt-0.5 flex flex-col items-center leading-tight">
        <span className="text-[11px] text-zinc-400">커스텀 빌드</span>
        <span className="text-[10px] text-zinc-400">리뷰 제외</span>
      </div>
    )
  }

  if (summary.status === 'BLOCKED_BY_REFUND') {
    return (
      <div className="mt-0.5 flex flex-col items-center leading-tight">
        <span className="text-[11px] text-zinc-400">환불 처리 이력</span>
        <span className="text-[10px] text-zinc-400">리뷰 불가</span>
      </div>
    )
  }

  return null
}