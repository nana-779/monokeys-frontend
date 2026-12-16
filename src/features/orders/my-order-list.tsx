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

// ============================================================================
// Types & Constants
// ============================================================================

type OrderListState =
  | { status: 'loading' }
  | { status: 'error'; loginRequired: boolean }
  | { status: 'ready'; orders: MyOrder[]; reviewSummaries: OrderReviewSummary[] }

type OrderItemEntry = MyOrder['items'][number]
type RefundKind = 'CANCELLATION' | 'RETURN'

interface ItemRefundMetaInfo {
  refundedQty: number
  remainingQty: number
  kindLabel: '반품' | '취소'
  statusLabel: '진행중' | '완료'
}

const PERIOD_OPTIONS = [
  { months: 3, label: '최근 3개월' },
  { months: 6, label: '최근 6개월' },
  { months: 0, label: '전체' },
] as const

const EXCLUDED_REFUND_STATUSES = new Set(['REJECTED', 'WITHDRAWN'])
const SHIPPING_OR_DELIVERED_STATUSES = new Set(['SHIPPING', 'DELIVERED'])

// ============================================================================
// Domain Models (기간 필터, 다건 환불 요약, 리뷰 상태 규칙 캡슐화)
// ============================================================================

/**
 * 한국 시간대(Asia/Seoul) 기준으로 주문 조회 시작일 계산 및 기간 필터링을 담당합니다.
 */
class OrderDateRange {
  private static readonly calendar = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    dateStyle: 'short',
  })

  constructor(private readonly months: number) {}

  /** 조회 기준 시작일(YYYY-MM-DD)을 반환합니다. 전체 조회(0개월)면 빈 문자열을 반환합니다. */
  get cutoffDate(): string {
    if (this.months === 0) return ''
    const [year, month, day] = OrderDateRange.calendar.format().split('-').map(Number)
    const targetMonth = month - 1 - this.months
    const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate()
    return new Date(Date.UTC(year, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10)
  }

  /** 주어진 주문 목록에서 조회 기간 내에 해당하는 주문만 필터링합니다. */
  filterOrders(orders: MyOrder[]): MyOrder[] {
    const cutoff = this.cutoffDate
    return orders.filter((order) => order.orderedAt.slice(0, 10) >= cutoff)
  }
}

/**
 * 다건 주문 항목의 잔여 수량, 취소/반품 유형, 정렬 우선순위 및 펼침 메타 정보를 계산합니다.
 */
class OrderSummaryItemResolver {
  private readonly remainingByItemId: Map<number, number> | null
  private readonly refundedByItemId = new Map<number, number>()

  constructor(
    private readonly items: MyOrder['items'],
    private readonly workflow: Workflow | null | undefined,
    private readonly isFullyRefunded = false,
    private readonly defaultRefundKind: RefundKind = 'CANCELLATION',
  ) {
    const hasAvailableOptions = Boolean(workflow?.options && workflow.options.length > 0)
    const isAllRemainingRequested =
      Array.isArray(workflow?.options) &&
      workflow.options.length === 0 &&
      Boolean(workflow.activeRequests && workflow.activeRequests.length > 0)

    if (hasAvailableOptions) {
      this.remainingByItemId = new Map(
        workflow!.options!.map((opt) => [opt.orderItemId, opt.quantity]),
      )
    } else if (isAllRemainingRequested) {
      this.remainingByItemId = new Map()
    } else {
      this.remainingByItemId = null
      this.indexRefundedQuantities()
    }
  }

  /** 활성 또는 처리 중인 환불 요청에서 품목별 차감 수량을 집계합니다. */
  private indexRefundedQuantities(): void {
    if (!this.workflow) return

    const sources = this.resolveRefundSources(this.workflow)
    for (const request of sources) {
      for (const selected of request.selected ?? []) {
        const current = this.refundedByItemId.get(selected.orderItemId) ?? 0
        this.refundedByItemId.set(selected.orderItemId, current + selected.quantity)
      }
    }
  }

  private resolveRefundSources(workflow: Workflow) {
    const combined = [
      ...(workflow.activeRequests ?? []),
      ...(workflow.completedRequests ?? []),
    ]
    if (combined.length > 0) {
      const seenIds = new Set<number | null>()
      return combined.filter((req) => {
        if (req.id != null && seenIds.has(req.id)) return false
        seenIds.add(req.id)
        return true
      })
    }
    if (workflow.status && !EXCLUDED_REFUND_STATUSES.has(workflow.status)) {
      return [{ type: workflow.type, status: workflow.status, selected: workflow.selected }]
    }
    return []
  }

  /** 특정 품목의 실제 남은 수량을 반환합니다. 워크플로우 미조회 시 원 주문 수량을 반환합니다. */
  getRemainingQty(item: OrderItemEntry): number {
    if (this.isFullyRefunded) return 0
    if (!this.workflow) return item.quantity
    if (this.remainingByItemId) {
      return this.remainingByItemId.get(item.orderItemId) ?? 0
    }
    return Math.max(0, item.quantity - (this.refundedByItemId.get(item.orderItemId) ?? 0))
  }

  /**
   * 특정 품목에 연결된 환불 유형(취소/반품)을 반환합니다.
   * 활성 요청 -> 완료된 요청 -> 최신 선택 항목 -> 주문 배송 맥락 순으로 판별합니다.
   */
  getItemRefundKind(itemId: number): RefundKind {
    const activeType = this.findMatchingRequestType(this.workflow?.activeRequests, itemId)
    if (activeType) return activeType

    const completedType = this.findMatchingRequestType(this.workflow?.completedRequests, itemId)
    if (completedType) return completedType

    if (this.workflow?.selected?.some((sel) => sel.orderItemId === itemId)) {
      return this.workflow.type ?? 'CANCELLATION'
    }
    return this.defaultRefundKind
  }

  /** 요청 목록에서 특정 품목이 포함된 요청의 환불 유형을 찾습니다. */
  private findMatchingRequestType(
    requests: Workflow['activeRequests'] | Workflow['completedRequests'],
    itemId: number,
  ): RefundKind | null {
    const matched = requests?.find((req) =>
      req.selected?.some((sel) => sel.orderItemId === itemId),
    )
    return matched?.type ?? null
  }

  /** 정상 잔여 품목(0) -> 취소 품목(1) -> 반품 품목(2) 순으로 정렬 우선순위를 반환합니다. */
  private getSortPriority(item: OrderItemEntry): number {
    const refundedQty = Math.max(0, item.quantity - this.getRemainingQty(item))
    if (refundedQty === 0) return 0
    return this.getItemRefundKind(item.orderItemId) === 'RETURN' ? 2 : 1
  }

  /** 접힌 상태에서 대표로 보여줄 상품(잔여 수량이 있는 첫 상품 우선)을 선택합니다. */
  get primaryItem(): OrderItemEntry {
    return this.items.find((item) => this.getRemainingQty(item) > 0) ?? this.items[0]
  }

  /** 워크플로우 정보가 있으면 정렬된 목록을, 없으면 원본 순서를 반환합니다. */
  get sortedItems(): MyOrder['items'] {
    if (!this.workflow) return this.items
    return [...this.items].sort((a, b) => this.getSortPriority(a) - this.getSortPriority(b))
  }

  /** 펼침 상태에 따라 실제로 렌더링할 상품 목록을 반환합니다. */
  getDisplayedItems(expanded: boolean, extraCount: number): MyOrder['items'] {
    if (expanded || extraCount === 0) {
      return this.sortedItems
    }
    return [this.primaryItem]
  }

  /** 펼쳐진 상태에서 취소/반품 이력이 있는 품목의 배지 정보를 생성합니다. */
  buildItemMetaInfo(item: OrderItemEntry): ItemRefundMetaInfo | null {
    if (!this.workflow) return null

    const remainingQty = this.getRemainingQty(item)
    const refundedQty = Math.max(0, item.quantity - remainingQty)
    if (refundedQty === 0) return null

    const kind = this.getItemRefundKind(item.orderItemId)
    const isActiveForItem =
      this.workflow.activeRequests?.some((req) =>
        req.selected?.some((sel) => sel.orderItemId === item.orderItemId),
      ) ?? false

    return {
      refundedQty,
      remainingQty,
      kindLabel: kind === 'RETURN' ? '반품' : '취소',
      statusLabel: isActiveForItem ? '진행중' : '완료',
    }
  }
}

/**
 * 구매 확정 주문의 리뷰 요약(작성 가능/완료/삭제/제외/차단) 표시 규칙을 캡슐화합니다.
 */
class ReviewSummaryPresenter {
  constructor(private readonly summary?: OrderReviewSummary) {}

  get hasSummary(): boolean {
    return Boolean(this.summary)
  }

  get writableCount(): number {
    return this.summary?.writableCount ?? 0
  }

  get writtenCount(): number {
    return this.summary?.writtenCount ?? 0
  }

  get reviewButtonLabel(): string {
    return this.writableCount > 1 ? `리뷰 작성 (${this.writableCount})` : '리뷰 작성'
  }

  get isAllWrittenOrHasWritten(): boolean {
    return this.summary?.status === 'ALL_WRITTEN' || this.writtenCount > 0
  }

  get status(): OrderReviewSummary['status'] | undefined {
    return this.summary?.status
  }
}

// ============================================================================
// Exported & Sub-components
// ============================================================================

/**
 * 주문 목록 행의 상품 요약 셀입니다.
 * 2개 이상 상품 주문 시 대표 상품과 '외 N개 상품' 토글을 제공하고 펼침 시 환불 배지를 표시합니다.
 */
function OrderItemsSummaryCell({
  orderNumber,
  orderStatus,
  deliveryStatus,
  sharedWorkflow,
  hasSharedWorkflowSource,
  items,
  alignedWithOrderNumber,
}: {
  orderNumber: string
  orderStatus: MyOrder['orderStatus']
  deliveryStatus?: MyOrder['deliveryStatus']
  sharedWorkflow?: Workflow | null
  hasSharedWorkflowSource?: boolean
  items: MyOrder['items']
  alignedWithOrderNumber?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [fetchedWorkflow, setFetchedWorkflow] = useState<Workflow | null | undefined>(undefined)
  const workflow = hasSharedWorkflowSource ? sharedWorkflow : fetchedWorkflow

  // 다건 주문이면서 별도 RefundWorkflow가 없는 확정 주문만 환불 상태를 직접 조회합니다. (FAILED 및 중복 호출 제외)
  useEffect(() => {
    if (
      items.length <= 1 ||
      orderStatus === 'FAILED' ||
      hasSharedWorkflowSource ||
      fetchedWorkflow !== undefined
    ) {
      return
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    const path = '/api/payments/orders/' + encodeURIComponent(orderNumber) + '/refund/request'

    void apiRequest<{ data?: Workflow | null }>(path, { signal })
      .then((res) => {
        if (!controller.signal.aborted) setFetchedWorkflow(res.data ?? null)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFetchedWorkflow(null)
      })

    return () => controller.abort()
  }, [orderNumber, orderStatus, hasSharedWorkflowSource, fetchedWorkflow, items.length])

  if (!items.length) return null

  if (items.length > 1 && workflow === undefined && orderStatus !== 'FAILED') {
    return (
      <div className={alignedWithOrderNumber ? 'flex items-center gap-4 sm:pl-[6rem]' : 'flex items-center gap-4'}>
        <div className="size-20 shrink-0 animate-pulse rounded bg-neutral-100" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-48 animate-pulse rounded bg-neutral-100" />
          <div className="h-3.5 w-24 animate-pulse rounded bg-neutral-100" />
        </div>
      </div>
    )
  }

  if (items.length > 1 && workflow === null && orderStatus !== 'FAILED') {
    return (
      <div
        className={
          alignedWithOrderNumber
            ? 'flex items-center gap-3 text-xs text-zinc-500 sm:pl-[6rem]'
            : 'flex items-center gap-3 text-xs text-zinc-500'
        }
      >
        <span>상품 상태를 불러오지 못했습니다.</span>
        <button
          type="button"
          onClick={() => {
            if (hasSharedWorkflowSource) {
              window.location.reload()
            } else {
              setFetchedWorkflow(undefined)
            }
          }}
          className="rounded border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
        >
          다시 불러오기
        </button>
      </div>
    )
  }

  const extraCount = items.length - 1
  const isReturnContext =
    deliveryStatus === 'RETURNED' ||
    (deliveryStatus === 'DELIVERED' &&
      (workflow?.type === 'RETURN' || workflow?.activeRequests?.some((r) => r.type === 'RETURN')))
  const resolver = new OrderSummaryItemResolver(
    items,
    workflow,
    orderStatus === 'CANCELLED' || deliveryStatus === 'RETURNED',
    isReturnContext ? 'RETURN' : 'CANCELLATION',
  )
  const displayedItems = resolver.getDisplayedItems(expanded, extraCount)

  function renderItemRefundMeta(item: OrderItemEntry) {
    if (!expanded) return null
    const meta = resolver.buildItemMetaInfo(item)
    if (!meta) return null

    return (
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded bg-red-50 px-2 py-0.5 font-medium text-red-700">
          {meta.kindLabel} {meta.statusLabel} {meta.refundedQty}개
        </span>
        <span className="rounded bg-neutral-100 px-2 py-0.5 font-medium text-neutral-700">
          실제 구매 {meta.remainingQty}개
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
        <div
          className={
            alignedWithOrderNumber
              ? 'flex flex-wrap items-center gap-2 sm:pl-[6rem]'
              : 'flex flex-wrap items-center gap-2'
          }
        >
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

/** 마이페이지 내 주문 목록 전체를 조회·필터링하고 각 주문 행을 렌더링합니다. */
export function MyOrderList() {
  const [state, setState] = useState<OrderListState>({ status: 'loading' })
  const [workflowsByOrder, setWorkflowsByOrder] = useState<Record<string, Workflow | null>>({})
  const [attempt, setAttempt] = useState(0)
  const [months, setMonths] = useState(3)

  const dateRange = new OrderDateRange(months)
  const visibleOrders = state.status === 'ready' ? dateRange.filterOrders(state.orders) : []
  const reviewSummaryByOrder =
    state.status === 'ready'
      ? new Map(state.reviewSummaries.map((summary) => [summary.orderNumber, summary]))
      : new Map<string, OrderReviewSummary>()

  // 주문 목록 및 리뷰 요약을 병렬 조회합니다.
  useEffect(() => {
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
            : {
                status: 'error',
                loginRequired: error instanceof ApiRequestError && error.status === 401,
              },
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
        {PERIOD_OPTIONS.map((period) => (
          <button
            key={period.months}
            type="button"
            aria-pressed={months === period.months}
            onClick={() => {
              if (months === period.months) return
              setMonths(period.months)
            }}
            className="min-w-20 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-semibold aria-pressed:border-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white"
          >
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
            <Link href="/?login=1" className="underline">
              스토어에서 로그인
            </Link>
          ) : (
            <button type="button" onClick={retry} className="underline">
              다시 조회
            </button>
          )}
        </div>
      )}

      {state.status === 'ready' &&
        (visibleOrders.length === 0 ? (
          <p role="status" className="border-y border-neutral-200 py-6 text-sm text-zinc-600">
            선택한 기간에 주문 내역이 없습니다.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-300 border-y border-neutral-300">
            {visibleOrders.map((order) => {
              const isShippingOrDelivered = SHIPPING_OR_DELIVERED_STATUSES.has(
                order.deliveryStatus ?? '',
              )
              const canShowRefundWorkflow =
                order.orderStatus !== 'CANCELLED' &&
                (order.paymentStatus === 'PAID' || order.paymentStatus === 'CANCELLED')

              return (
                <li key={order.orderNumber} className="space-y-3 px-2 py-4">
                  <h2 className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-baseline gap-3 text-sm">
                    <time
                      className="border-r border-neutral-300 text-xs font-semibold tabular-nums"
                      dateTime={order.orderedAt}
                    >
                      {order.orderedAt.slice(0, 10).replaceAll('-', '.')}
                    </time>
                    <span className="break-all">{order.orderNumber}</span>
                  </h2>
                  <div className="grid grid-cols-2 items-center gap-x-3 gap-y-3 sm:grid-cols-[1fr_1fr_6rem_7rem] lg:grid-cols-[minmax(0,1fr)_6rem_5rem_6rem_7rem]">
                    <div className="col-span-full min-w-0 lg:col-span-1">
                      <OrderItemsSummaryCell
                        orderNumber={order.orderNumber}
                        orderStatus={order.orderStatus}
                        deliveryStatus={order.deliveryStatus}
                        sharedWorkflow={workflowsByOrder[order.orderNumber]}
                        hasSharedWorkflowSource={order.orderStatus !== 'CONFIRMED' && canShowRefundWorkflow}
                        items={order.items}
                        alignedWithOrderNumber
                      />
                    </div>
                    <div className="text-center text-xs text-neutral-600">
                      <p>총 결제금액</p>
                      <p className="font-semibold tabular-nums">
                        {order.paymentAmount === null ? '—' : formatPrice(order.paymentAmount)}
                      </p>
                    </div>
                    <div className="text-center">
                      <OrderStatus order={order} />
                    </div>
                    <Link
                      href={`/mypage/orders/${encodeURIComponent(order.orderNumber)}`}
                      prefetch={false}
                      className="inline-flex h-9 w-24 max-w-full items-center justify-center justify-self-center whitespace-nowrap rounded-md border border-neutral-300 px-2 text-xs font-semibold"
                    >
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
                      ) : canShowRefundWorkflow ? (
                        <RefundWorkflow
                          orderNumber={order.orderNumber}
                          shipping={isShippingOrDelivered}
                          compact
                          onWorkflowLoaded={(wf) =>
                            setWorkflowsByOrder((prev) =>
                              prev[order.orderNumber] === wf ? prev : { ...prev, [order.orderNumber]: wf },
                            )
                          }
                        />
                      ) : (
                        '—'
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        ))}
    </section>
  )
}

/** 구매 확정된 주문의 리뷰 작성·완료·제한 상태 배지를 렌더링합니다. */
function ConfirmedOrderReviewBadge({
  orderNumber,
  summary,
}: {
  orderNumber: string
  summary?: OrderReviewSummary
}) {
  const presenter = new ReviewSummaryPresenter(summary)
  if (!presenter.hasSummary) return null

  if (presenter.writableCount > 0) {
    return (
      <div className="mt-1 flex flex-col items-center gap-1">
        <Link
          href={`/mypage/orders/${encodeURIComponent(orderNumber)}`}
          prefetch={false}
          className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded bg-zinc-950 px-2.5 text-[11px] font-semibold text-white transition hover:bg-zinc-800"
        >
          {presenter.reviewButtonLabel}
        </Link>
        {presenter.writtenCount > 0 && (
          <span className="text-[11px] text-zinc-500">작성 완료 {presenter.writtenCount}건</span>
        )}
      </div>
    )
  }

  if (presenter.isAllWrittenOrHasWritten) {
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

  if (presenter.status === 'DELETED') {
    return (
      <div className="mt-0.5 flex flex-col items-center leading-tight">
        <span className="text-[11px] font-medium text-zinc-500">리뷰 삭제됨</span>
        <span className="text-[10px] text-zinc-400">재작성 불가</span>
      </div>
    )
  }

  if (presenter.status === 'NOT_ELIGIBLE_BUILD') {
    return (
      <div className="mt-0.5 flex flex-col items-center leading-tight">
        <span className="text-[11px] text-zinc-400">커스텀 빌드</span>
        <span className="text-[10px] text-zinc-400">리뷰 제외</span>
      </div>
    )
  }

  if (presenter.status === 'BLOCKED_BY_REFUND') {
    return (
      <div className="mt-0.5 flex flex-col items-center leading-tight">
        <span className="text-[11px] text-zinc-400">환불 처리 이력</span>
        <span className="text-[10px] text-zinc-400">리뷰 불가</span>
      </div>
    )
  }

  return null
}