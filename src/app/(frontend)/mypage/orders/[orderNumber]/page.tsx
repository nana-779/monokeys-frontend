'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  confirmMyDelivery,
  confirmMyOrder,
  readMyOrder,
  type MyOrder,
  type MyOrderDetail,
} from '@/features/orders/my-orders-api'
import { OrderItems, OrderStatus } from '@/features/orders/order-summary'
import { OrderDetailSkeleton } from '@/features/orders/order-skeletons'
import { deleteReview, getOrderReviewStatuses } from '@/features/reviews/api'
import { REVIEW_DELETE_CONFIRM_MESSAGE } from '@/features/reviews/review-content'
import { ReviewEditorModal, type ReviewEditorTarget } from '@/features/reviews/review-editor-modal'
import { StarRatingDisplay } from '@/features/reviews/review-stars'
import type { OrderItemReviewStatus, OrderReviewStatus, ReviewItem } from '@/features/reviews/types'
import { useAuthChecking, useWithdrawalSession } from '@/features/user/withdrawal-session'
import { apiRequest, ApiRequestError } from '@/lib/api-client'
import { formatPrice } from '@/lib/store-shared'
import { REQUIRE_LOGIN_EVENT, type RequireLoginDetail } from '@/features/auth/login-prompt'
import type { Workflow } from '@/features/payments/refund-workflow'

// ============================================================================
// Types & Constants
// ============================================================================

type Detail =
  | { status: 'loading' | 'login' | 'missing' | 'error' }
  | { status: 'ready'; order: MyOrderDetail }

type RefundCheckState =
  | { status: 'verified'; refundStatus: string | null; workflow: Workflow | null }
  | { status: 'failed' }

type ReviewStatusState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; data: OrderReviewStatus }

type OrderItemEntry = MyOrder['items'][number]
type RefundKind = 'CANCELLATION' | 'RETURN'

interface ItemRefundSummary {
  remainingQty: number
  refundedQty: number
  kind: RefundKind
  isCompleted: boolean
}

interface OrderQuantityTotals {
  purchasedQty: number
  cancelledQty: number
  returnedQty: number
}

// 진행 중인 환불 요청만 구매 확정을 막고, 완료(COMPLETED)된 부분 환불은 남은 수량 기준으로 판단합니다.
const BLOCKING_REFUND_STATUSES = new Set([
  'PENDING_APPROVAL',
  'REQUESTED',
  'AWAITING_RETURN',
])

const EXCLUDED_REFUND_STATUSES = new Set(['REJECTED', 'WITHDRAWN'])
const RECEIPT_CONFIRMABLE_DELIVERY_STATUSES = new Set(['SHIPPING', 'DELIVERED'])

// ============================================================================
// Domain Models (비즈니스 규칙 및 상태 계산 캡슐화)
// ============================================================================

/**
 * 주문의 환불 워크플로우 데이터를 바탕으로 품목별 잔여 수량, 취소/반품 이력,
 * 주문 전체 수량 통계를 계산하는 도메인 모델입니다.
 */
class OrderRefundAnalyzer {
  private readonly workflow: Workflow | null
  private readonly remainingQtyByItemId: Map<number, number> | null
  private readonly refundedQtyByItemId = new Map<number, number>()

  private readonly isFullyRefunded: boolean
  private readonly defaultRefundKind: RefundKind

  constructor(
    workflow: Workflow | null,
    isFullyRefunded = false,
    defaultRefundKind: RefundKind = 'CANCELLATION',
  ) {
    this.workflow = workflow
    this.isFullyRefunded = isFullyRefunded
    this.defaultRefundKind = defaultRefundKind

    const hasAvailableOptions = Boolean(workflow?.options && workflow.options.length > 0)
    const isAllRemainingRequested =
      Array.isArray(workflow?.options) &&
      workflow.options.length === 0 &&
      Boolean(workflow.activeRequests && workflow.activeRequests.length > 0)

    if (hasAvailableOptions) {
      this.remainingQtyByItemId = new Map(
        workflow!.options!.map((opt) => [opt.orderItemId, opt.quantity]),
      )
    } else if (isAllRemainingRequested) {
      this.remainingQtyByItemId = new Map()
    } else {
      this.remainingQtyByItemId = null
      this.indexRefundedQuantities()
    }
  }

  /** 활성화되었거나 처리 중인 환불 요청에서 품목별 차감 수량을 집계합니다. */
  private indexRefundedQuantities(): void {
    if (!this.workflow) return

    const sources = this.resolveRefundSources(this.workflow)
    for (const request of sources) {
      for (const selected of request.selected ?? []) {
        const current = this.refundedQtyByItemId.get(selected.orderItemId) ?? 0
        this.refundedQtyByItemId.set(selected.orderItemId, current + selected.quantity)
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

  /** 워크플로우 응답이 유효하여 수량 요약을 노출할 수 있는지 여부 */
  get hasWorkflowData(): boolean {
    return this.workflow !== null
  }

  /** 특정 주문 상품의 실제 잔여 구매 수량을 반환합니다. */
  getRemainingQty(item: OrderItemEntry): number {
    if (this.isFullyRefunded) return 0
    if (this.remainingQtyByItemId) {
      return this.remainingQtyByItemId.get(item.orderItemId) ?? 0
    }
    const refunded = this.refundedQtyByItemId.get(item.orderItemId) ?? 0
    return Math.max(0, item.quantity - refunded)
  }

  /**
   * 특정 주문 상품에 적용된 환불 유형(취소 또는 반품)을 판별합니다.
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

  /** 개별 품목의 환불 배지 표시에 필요한 요약 정보를 생성합니다. */
  summarizeItem(item: OrderItemEntry): ItemRefundSummary | null {
    if (!this.workflow) return null

    const remainingQty = this.getRemainingQty(item)
    const refundedQty = Math.max(0, item.quantity - remainingQty)
    if (refundedQty === 0) return null

    const isActiveForItem =
      this.workflow.activeRequests?.some((req) =>
        req.selected?.some((sel) => sel.orderItemId === item.orderItemId),
      ) ?? false

    return {
      remainingQty,
      refundedQty,
      kind: this.getItemRefundKind(item.orderItemId),
      isCompleted: !isActiveForItem,
    }
  }

  /** 주문 전체의 실제 구매 수량, 취소 수량, 반품 수량 합계를 계산합니다. */
  summarizeOrderTotals(items: MyOrder['items']): OrderQuantityTotals {
    return items.reduce<OrderQuantityTotals>(
      (acc, item) => {
        const remaining = this.getRemainingQty(item)
        const refunded = Math.max(0, item.quantity - remaining)

        acc.purchasedQty += remaining
        if (refunded > 0) {
          if (this.getItemRefundKind(item.orderItemId) === 'CANCELLATION') {
            acc.cancelledQty += refunded
          } else {
            acc.returnedQty += refunded
          }
        }
        return acc
      },
      { purchasedQty: 0, cancelledQty: 0, returnedQty: 0 },
    )
  }
}

/**
 * 주문 상태, 배송 상태, 환불 검증 상태 및 남은 구매 수량을 조합해
 * 사용자가 수행할 수 있는 액션(수령 확인, 구매 확정 등) 정책을 결정합니다.
 */
class OrderActionPolicy {
  constructor(
    private readonly order: MyOrderDetail,
    private readonly refundCheck: RefundCheckState,
    private readonly remainingPurchasedQty: number,
  ) {}

  get isConfirmed(): boolean {
    return this.order.orderStatus === 'CONFIRMED'
  }

  get isRefundCheckFailed(): boolean {
    return this.refundCheck.status === 'failed'
  }

  /** 진행 중인 환불 건이 있어 구매 확정이 제한되는지 여부 */
  get hasBlockingRefund(): boolean {
    return (
      this.refundCheck.status === 'verified' &&
      Boolean(
        this.refundCheck.refundStatus &&
          BLOCKING_REFUND_STATUSES.has(this.refundCheck.refundStatus),
      )
    )
  }

  /** 수령 확인 버튼을 노출할 수 있는 상태인지 여부 */
  get canConfirmReceipt(): boolean {
    return (
      !this.order.receiptConfirmed &&
      RECEIPT_CONFIRMABLE_DELIVERY_STATUSES.has(this.order.deliveryStatus ?? '') &&
      this.order.orderStatus === 'ORDERED'
    )
  }

  /** 수령 확인 및 배송 완료 상태의 주문인지 여부 */
  get isDeliveredAndOrdered(): boolean {
    return (
      this.order.receiptConfirmed &&
      this.order.deliveryStatus === 'DELIVERED' &&
      this.order.orderStatus === 'ORDERED'
    )
  }

  /** 배송 완료 + 수령 확인 + 남은 구매 수량 1개 이상 + 환불 검증 통과 시 구매 확정 가능 */
  get canPurchaseConfirm(): boolean {
    return (
      this.isDeliveredAndOrdered &&
      this.remainingPurchasedQty > 0 &&
      this.refundCheck.status === 'verified' &&
      !this.hasBlockingRefund
    )
  }
}

/**
 * 주문 내 품목별 리뷰 상태를 조회하고 불변 업데이트(작성/수정/삭제)를 수행하는 컬렉션입니다.
 */
class ReviewStatusCollection {
  private readonly statusMap: Map<number, OrderItemReviewStatus>

  constructor(reviewState: ReviewStatusState) {
    this.statusMap =
      reviewState.status === 'ready'
        ? new Map(reviewState.data.items.map((item) => [item.orderItemId, item]))
        : new Map()
  }

  findByOrderItemId(orderItemId: number): OrderItemReviewStatus | undefined {
    return this.statusMap.get(orderItemId)
  }

  /** 리뷰 저장 성공 시 해당 품목 상태를 WRITTEN으로 갱신합니다. */
  static withSavedReview(prev: ReviewStatusState, savedReview: ReviewItem): ReviewStatusState {
    if (prev.status !== 'ready') return prev
    return {
      status: 'ready',
      data: {
        ...prev.data,
        items: prev.data.items.map((item) =>
          item.orderItemId === savedReview.orderItemId
            ? { ...item, status: 'WRITTEN', writable: false, review: savedReview }
            : item,
        ),
      },
    }
  }

  /** 리뷰 삭제 성공 시 해당 품목 상태를 DELETED로 갱신합니다. */
  static withDeletedReview(prev: ReviewStatusState, reviewId: number): ReviewStatusState {
    if (prev.status !== 'ready') return prev
    return {
      status: 'ready',
      data: {
        ...prev.data,
        items: prev.data.items.map((item) =>
          item.review?.reviewId === reviewId
            ? { ...item, status: 'DELETED', writable: false, review: null }
            : item,
        ),
      },
    }
  }
}

// ============================================================================
// Page & Container Components
// ============================================================================

export default function OrderDetailPage() {
  const { orderNumber } = useParams<{ orderNumber: string }>()
  const session = useWithdrawalSession()
  const authChecking = useAuthChecking()

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <p className="mb-2 text-xs text-neutral-500">마이페이지 / 주문 내역 / 주문 상세</p>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">주문 상세</h1>
      {session ? (
        <OrderDetail
          key={JSON.stringify([session.user.id, session.sessionVersion, orderNumber])}
          orderNumber={orderNumber}
        />
      ) : authChecking ? (
        <OrderDetailSkeleton />
      ) : (
        <LoginLink />
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Link
          href={session ? '/mypage/orders' : '/'}
          className="inline-flex items-center justify-center rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-900 transition hover:bg-neutral-50"
        >
          {session ? '주문 화면' : '메인 화면'}으로 돌아가기
        </Link>
      </div>
    </section>
  )
}

function LoginLink() {
  function handleOpenLogin() {
    window.dispatchEvent(
      new CustomEvent<RequireLoginDetail>(REQUIRE_LOGIN_EVENT, {
        detail: { message: '주문 상세 내역을 확인하려면 로그인이 필요합니다.' },
      }),
    )
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-neutral-600">
        주문 상세 내역을 보려면 <strong className="font-semibold text-neutral-900">로그인</strong>이 필요합니다.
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

// 상세 URL로 직접 들어와도 본인 주문 API에서 데이터를 다시 확인합니다.
function OrderDetail({ orderNumber }: { orderNumber: string }) {
  const [detail, setDetail] = useState<Detail>({ status: 'loading' })
  const [refundCheck, setRefundCheck] = useState<RefundCheckState>({ status: 'failed' })
  const [reviewState, setReviewState] = useState<ReviewStatusState>({ status: 'idle' })
  const [confirming, setConfirming] = useState(false)
  const [orderConfirming, setOrderConfirming] = useState(false)
  const [receiptError, setReceiptError] = useState('')
  const [confirmError, setConfirmError] = useState('')
  const [reviewActionError, setReviewActionError] = useState('')
  const [editorTarget, setEditorTarget] = useState<ReviewEditorTarget | null>(null)
  const [deletingReviewId, setDeletingReviewId] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [reviewAttempt, setReviewAttempt] = useState(0)

  const confirmedOrder = detail.status === 'ready' && detail.order.orderStatus === 'CONFIRMED'

  // 주문 상세 정보 및 환불 워크플로우 상태 병렬 조회
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    const refundPath = '/api/payments/orders/' + encodeURIComponent(orderNumber) + '/refund/request'

    void Promise.all([
      readMyOrder(orderNumber, signal),
      apiRequest<{ data?: Workflow | null }>(refundPath, { signal })
        .then(
          (res): RefundCheckState => ({
            status: 'verified',
            refundStatus: res.data?.status ?? null,
            workflow: res.data ?? null,
          }),
        )
        .catch((): RefundCheckState => ({ status: 'failed' })),
    ])
      .then(([order, latestRefundCheck]) => {
        if (controller.signal.aborted) return
        setRefundCheck(latestRefundCheck)
        setDetail({ status: 'ready', order })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const status = error instanceof ApiRequestError ? error.status : undefined
        setDetail({ status: status === 401 ? 'login' : status === 404 ? 'missing' : 'error' })
      })

    return () => controller.abort()
  }, [orderNumber, attempt])

  // 구매 확정 주문의 품목별 리뷰 작성 가능 여부 조회
  useEffect(() => {
    if (!confirmedOrder) {
      setReviewState({ status: 'idle' })
      return
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    setReviewState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }))

    void getOrderReviewStatuses(orderNumber, signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setReviewState({ status: 'ready', data })
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setReviewState((prev) => (prev.status === 'ready' ? prev : { status: 'error' }))
      })

    return () => controller.abort()
  }, [confirmedOrder, orderNumber, reviewAttempt])

  // 나의 리뷰 등에서 작성·수정·삭제한 뒤 뒤로가기로 복귀해도 최신 리뷰 상태를 다시 동기화합니다.
  useEffect(() => {
    if (!confirmedOrder) return
    const syncReviewStatuses = () => setReviewAttempt((v) => v + 1)
    window.addEventListener('focus', syncReviewStatuses)
    window.addEventListener('pageshow', syncReviewStatuses)
    return () => {
      window.removeEventListener('focus', syncReviewStatuses)
      window.removeEventListener('pageshow', syncReviewStatuses)
    }
  }, [confirmedOrder])

  function reloadDetail() {
    setDetail({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  async function removeItemReview(review: ReviewItem) {
    if (!window.confirm(REVIEW_DELETE_CONFIRM_MESSAGE)) return

    setDeletingReviewId(review.reviewId)
    setReviewActionError('')
    try {
      await deleteReview(review.reviewId)
      setReviewState((prev) => ReviewStatusCollection.withDeletedReview(prev, review.reviewId))
      setReviewAttempt((v) => v + 1)
    } catch (error) {
      setReviewActionError(error instanceof Error ? error.message : '리뷰를 삭제하지 못했습니다.')
    } finally {
      setDeletingReviewId(null)
    }
  }

  async function confirmReceipt(order: MyOrderDetail) {
    setConfirming(true)
    setReceiptError('')
    try {
      await confirmMyDelivery(orderNumber)
      setDetail({
        status: 'ready',
        order: { ...order, deliveryStatus: 'DELIVERED', receiptConfirmed: true },
      })
    } catch (error) {
      setReceiptError(error instanceof Error ? error.message : '수령 확인을 저장하지 못했습니다.')
      setAttempt((value) => value + 1)
    } finally {
      setConfirming(false)
    }
  }

  async function confirmPurchase(order: MyOrderDetail) {
    if (refundCheck.status !== 'verified') return
    if (!window.confirm('구매를 확정하면 반품/환불 신청이 제한됩니다. 구매를 확정하시겠습니까?')) {
      return
    }

    setOrderConfirming(true)
    setConfirmError('')
    try {
      await confirmMyOrder(orderNumber)
      setDetail({ status: 'ready', order: { ...order, orderStatus: 'CONFIRMED' } })
    } catch (error) {
      setConfirmError(error instanceof Error ? error.message : '구매 확정을 저장하지 못했습니다.')
      setAttempt((value) => value + 1)
    } finally {
      setOrderConfirming(false)
    }
  }

  switch (detail.status) {
    case 'loading':
      return <OrderDetailSkeleton />
    case 'login':
      return <LoginLink />
    case 'missing':
      return (
        <p role="alert" className="text-sm">
          주문을 찾을 수 없습니다.
        </p>
      )
    case 'error':
      return (
        <div className="space-y-2 text-sm">
          <p role="alert">주문 정보를 불러오지 못했습니다.</p>
          <button type="button" className="underline" onClick={reloadDetail}>
            다시 조회
          </button>
        </div>
      )
    case 'ready': {
      const { order } = detail
      const workflow = refundCheck.status === 'verified' ? refundCheck.workflow : null
      const isReturnContext =
        order.deliveryStatus === 'RETURNED' ||
        (order.deliveryStatus === 'DELIVERED' &&
          (workflow?.type === 'RETURN' || workflow?.activeRequests?.some((r) => r.type === 'RETURN')))
      const refundAnalyzer = new OrderRefundAnalyzer(
        workflow,
        order.orderStatus === 'CANCELLED' || order.deliveryStatus === 'RETURNED',
        isReturnContext ? 'RETURN' : 'CANCELLATION',
      )
      const quantityTotals = refundAnalyzer.summarizeOrderTotals(order.items)
      const actionPolicy = new OrderActionPolicy(order, refundCheck, quantityTotals.purchasedQty)
      const reviewCollection = new ReviewStatusCollection(reviewState)

      return (
        <div className="space-y-5 rounded-md border border-neutral-200 p-5">
          <OrderMetadataList order={order} />

          <OrderActionControls
            order={order}
            orderNumber={orderNumber}
            policy={actionPolicy}
            confirming={confirming}
            orderConfirming={orderConfirming}
            onConfirmReceipt={() => confirmReceipt(order)}
            onConfirmPurchase={() => confirmPurchase(order)}
            onRetryRefundCheck={reloadDetail}
          />

          {receiptError && (
            <p role="alert" className="text-sm">
              {receiptError}
            </p>
          )}
          {confirmError && (
            <p role="alert" className="text-sm text-red-700">
              {confirmError}
            </p>
          )}

          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">주문 상품</h2>
                {refundAnalyzer.hasWorkflowData && (
                  <OrderQuantitySummaryBadge totals={quantityTotals} />
                )}
              </div>
              {reviewState.status === 'error' && (
                <div className="flex items-center gap-2 text-xs text-red-700">
                  <span>리뷰 작성 상태를 확인하지 못했습니다.</span>
                  <button
                    type="button"
                    onClick={() => setReviewAttempt((v) => v + 1)}
                    className="font-semibold text-zinc-900 underline"
                  >
                    다시 조회
                  </button>
                </div>
              )}
            </div>

            {reviewActionError && (
              <p role="alert" className="text-xs text-red-700">
                {reviewActionError}
              </p>
            )}

            <div className="max-h-[322px] overflow-y-auto pr-1">
              {refundCheck.status === 'failed' && order.orderStatus !== 'FAILED' ? (
                <div className="flex items-center gap-3 py-4 text-xs text-zinc-500">
                  <span>상품 상태를 불러오지 못했습니다.</span>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="rounded border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    다시 불러오기
                  </button>
                </div>
              ) : (
                <OrderItems
                items={order.items}
                renderItemAction={
                  actionPolicy.isConfirmed
                    ? (item) => (
                        <ItemReviewControl
                          item={item}
                          isLoading={reviewState.status === 'loading'}
                          itemStatus={reviewCollection.findByOrderItemId(item.orderItemId)}
                          deletingReviewId={deletingReviewId}
                          onOpenEditor={setEditorTarget}
                          onDeleteReview={removeItemReview}
                        />
                      )
                    : undefined
                }
                renderItemMeta={(item) => (
                  <ItemRefundBadge summary={refundAnalyzer.summarizeItem(item)} />
                )}
              />
              )}
            </div>
          </div>

          {editorTarget && (
            <ReviewEditorModal
              target={editorTarget}
              onClose={() => setEditorTarget(null)}
              onSaved={(savedReview) => {
                setReviewState((prev) =>
                  ReviewStatusCollection.withSavedReview(prev, savedReview),
                )
                setEditorTarget(null)
                setReviewAttempt((v) => v + 1)
              }}
            />
          )}
        </div>
      )
    }
  }
}

// ============================================================================
// Presentational Sub-components (렌더링 책임 분리)
// ============================================================================

/** 주문 번호, 주문일, 결제 금액, 배송지 및 운송장 정보를 렌더링합니다. */
function OrderMetadataList({ order }: { order: MyOrderDetail }) {
  const formattedAddress =
    [order.postalCode && `(${order.postalCode})`, order.roadAddress, order.detailAddress]
      .filter(Boolean)
      .join(' ') || '—'

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt>주문번호</dt>
      <dd className="break-all font-semibold">{order.orderNumber}</dd>
      <dt>주문일</dt>
      <dd>
        <time dateTime={order.orderedAt}>{order.orderedAt.slice(0, 10)}</time>
      </dd>
      <dt>결제 금액</dt>
      <dd>{order.paymentAmount === null ? '결제 정보 없음' : formatPrice(order.paymentAmount)}</dd>
      <dt>주문자</dt>
      <dd>{order.ordererName || '—'}</dd>
      <dt>연락처</dt>
      <dd>{order.ordererPhone || '—'}</dd>
      <dt>배송지</dt>
      <dd className="min-w-0 break-words">{formattedAddress}</dd>
      <dt>배송 상태</dt>
      <dd>
        <OrderStatus order={order} />
      </dd>
      {order.trackingCompany && (
        <>
          <dt>택배사</dt>
          <dd>{order.trackingCompany}</dd>
        </>
      )}
      {order.trackingNumber && (
        <>
          <dt>운송장 번호</dt>
          <dd className="break-all tabular-nums">{order.trackingNumber}</dd>
        </>
      )}
    </dl>
  )
}

/** 주문 상태에 따른 수령 확인, 구매 확정 및 반품/환불 신청 액션을 렌더링합니다. */
function OrderActionControls({
  orderNumber,
  policy,
  confirming,
  orderConfirming,
  onConfirmReceipt,
  onConfirmPurchase,
  onRetryRefundCheck,
}: {
  order: MyOrderDetail
  orderNumber: string
  policy: OrderActionPolicy
  confirming: boolean
  orderConfirming: boolean
  onConfirmReceipt: () => void
  onConfirmPurchase: () => void
  onRetryRefundCheck: () => void
}) {
  return (
    <>
      {policy.isConfirmed && <p className="text-sm font-semibold text-zinc-900">구매 확정 완료</p>}

      {policy.canConfirmReceipt && (
        <div className="space-y-2">
          <p className="text-sm">
            상품을 받으셨다면 수령 확인 후 구매 확정 또는 반품/환불을 신청할 수 있습니다.
          </p>
          <button
            className="rounded-md border px-4 py-2 text-sm"
            disabled={confirming}
            onClick={onConfirmReceipt}
          >
            수령 확인
          </button>
        </div>
      )}

      {policy.isDeliveredAndOrdered && (
        <div className="space-y-2">
          {policy.isRefundCheckFailed && (
            <div role="alert" className="space-y-1 text-sm text-red-700">
              <p>환불 상태를 확인하지 못해 구매 확정을 진행할 수 없습니다.</p>
              <button
                type="button"
                className="text-neutral-900 underline"
                onClick={onRetryRefundCheck}
              >
                다시 조회
              </button>
            </div>
          )}
          {policy.canPurchaseConfirm && (
            <p className="text-sm text-neutral-600">
              상품에 이상이 없다면 구매 확정을 눌러 주세요. 구매 확정 후에는 반품/환불 신청이 제한됩니다.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {policy.canPurchaseConfirm && (
              <button
                type="button"
                className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={orderConfirming}
                onClick={onConfirmPurchase}
              >
                구매 확정
              </button>
            )}
            <Link
              className="text-sm underline"
              href={`/checkout/refund/${encodeURIComponent(orderNumber)}`}
            >
              반품/환불 신청
            </Link>
          </div>
        </div>
      )}
    </>
  )
}

/** 주문 전체의 실제 구매·취소·반품 수량 요약 배지를 렌더링합니다. */
function OrderQuantitySummaryBadge({ totals }: { totals: OrderQuantityTotals }) {
  return (
    <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
      실제 구매 {totals.purchasedQty}개
      {totals.cancelledQty > 0 ? ` · 취소 ${totals.cancelledQty}개` : ''}
      {totals.returnedQty > 0 ? ` · 반품 ${totals.returnedQty}개` : ''}
    </span>
  )
}

/** 개별 주문 상품의 취소/반품 수량 및 실제 구매 수량 메타 배지를 렌더링합니다. */
function ItemRefundBadge({ summary }: { summary: ItemRefundSummary | null }) {
  if (!summary) return null

  const kindLabel = summary.kind === 'RETURN' ? '반품' : '취소'
  const statusLabel = summary.isCompleted ? '완료' : '진행중'

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="rounded bg-red-50 px-2 py-0.5 font-medium text-red-700">
        {kindLabel} {statusLabel} {summary.refundedQty}개
      </span>
      <span className="rounded bg-neutral-100 px-2 py-0.5 font-medium text-neutral-700">
        실제 구매 {summary.remainingQty}개
      </span>
    </div>
  )
}

/** 구매 확정된 개별 상품의 리뷰 작성·수정·삭제 컨트롤을 렌더링합니다. */
function ItemReviewControl({
  item,
  isLoading,
  itemStatus,
  deletingReviewId,
  onOpenEditor,
  onDeleteReview,
}: {
  item: OrderItemEntry
  isLoading: boolean
  itemStatus: OrderItemReviewStatus | undefined
  deletingReviewId: number | null
  onOpenEditor: (target: ReviewEditorTarget) => void
  onDeleteReview: (review: ReviewItem) => void
}) {
  if (isLoading) {
    return <span className="text-xs text-zinc-400">리뷰 확인 중...</span>
  }
  if (!itemStatus) return null

  switch (itemStatus.status) {
    case 'WRITABLE':
      return (
        <button
          type="button"
          onClick={() =>
            onOpenEditor({
              mode: 'create',
              orderItemId: item.orderItemId,
              productName: item.productName,
              thumbnailUrl: itemStatus.thumbnailUrl ?? item.thumbnailUrl,
              customKeycap: itemStatus.customKeycap,
            })
          }
          className="h-8 rounded-md bg-zinc-950 px-3 text-xs font-semibold text-white transition hover:bg-zinc-800"
        >
          리뷰 작성
        </button>
      )

    case 'WRITTEN': {
      if (!itemStatus.review) return null
      const { review } = itemStatus

      return (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
            리뷰 작성 완료
          </span>
          <StarRatingDisplay rating={review.rating} size="sm" />
          {review.edited && <span className="text-zinc-400">(수정됨)</span>}
          {review.canEdit ? (
            <button
              type="button"
              onClick={() => onOpenEditor({ mode: 'edit', review })}
              className="rounded border border-zinc-300 px-2.5 py-1 font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              수정
            </button>
          ) : (
            <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500">
              {review.edited ? '수정 완료 (1/1회)' : '수정 기한 만료'}
            </span>
          )}
          <button
            type="button"
            disabled={deletingReviewId === review.reviewId}
            onClick={() => onDeleteReview(review)}
            className="rounded border border-red-200 px-2.5 py-1 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            삭제
          </button>
          <Link
            href="/mypage/reviews"
            className="text-zinc-600 underline underline-offset-4 hover:text-zinc-950"
          >
            내 리뷰
          </Link>
        </div>
      )
    }

    case 'DELETED':
      return <span className="text-xs text-zinc-400">리뷰 삭제됨 (재작성 불가)</span>
    case 'NOT_ELIGIBLE_BUILD':
      return <span className="text-xs text-zinc-400">커스텀 빌드 (리뷰 제외)</span>
    case 'BLOCKED_BY_REFUND':
      return <span className="text-xs text-zinc-400">환불 됨 (리뷰 불가)</span>
    default:
      return null
  }
}