'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { confirmMyDelivery, confirmMyOrder, readMyOrder, type MyOrder, type MyOrderDetail } from '@/features/orders/my-orders-api'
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

type Detail = { status: 'loading' | 'login' | 'missing' | 'error' } | { status: 'ready'; order: MyOrderDetail }
type RefundCheckState =
  | { status: 'verified'; refundStatus: string | null; workflow: Workflow | null }
  | { status: 'failed' }
type ReviewStatusState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; data: OrderReviewStatus }

export default function OrderDetailPage() {
  const { orderNumber } = useParams<{ orderNumber: string }>()
  const session = useWithdrawalSession()
  const authChecking = useAuthChecking()

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <p className="mb-2 text-xs text-neutral-500">마이페이지 / 주문 내역 / 주문 상세</p>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">주문 상세</h1>
      {session ? (
        <OrderDetail key={JSON.stringify([session.user.id, session.sessionVersion, orderNumber])} orderNumber={orderNumber} />
      ) : authChecking ? (
        <OrderDetailSkeleton />
      ) : <LoginLink />}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Link
          href={session ? "/mypage/orders" : "/"}
          className="inline-flex items-center justify-center rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-900 transition hover:bg-neutral-50"
        >
          {session ? "주문 화면" : "메인 화면"}으로 돌아가기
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

const BLOCKING_REFUND_STATUSES = new Set(['PENDING_APPROVAL', 'REQUESTED', 'AWAITING_RETURN', 'COMPLETED'])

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

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    const refundPath = '/api/payments/orders/' + encodeURIComponent(orderNumber) + '/refund/request'

    void Promise.all([
      readMyOrder(orderNumber, signal),
      apiRequest<{ data?: Workflow | null }>(refundPath, { signal })
        .then((res): RefundCheckState => ({
          status: 'verified',
          refundStatus: res.data?.status ?? null,
          workflow: res.data ?? null,
        }))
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

  function applySavedReview(savedReview: ReviewItem) {
    setReviewState((prev) => {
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
    })
  }

  function applyDeletedReview(reviewId: number) {
    setReviewState((prev) => {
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
    })
  }

  async function removeItemReview(review: ReviewItem) {
    if (!window.confirm(REVIEW_DELETE_CONFIRM_MESSAGE)) {
      return
    }
    setDeletingReviewId(review.reviewId)
    setReviewActionError('')
    try {
      await deleteReview(review.reviewId)
      applyDeletedReview(review.reviewId)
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
      setDetail({ status: 'ready', order: { ...order, deliveryStatus: 'DELIVERED', receiptConfirmed: true } })
    } catch (error) {
      setReceiptError(error instanceof Error ? error.message : '수령 확인을 저장하지 못했습니다.')
      setAttempt(value => value + 1)
    } finally {
      setConfirming(false)
    }
  }

  async function confirmPurchase(order: MyOrderDetail) {
    if (refundCheck.status !== 'verified') {
      return
    }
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
      setAttempt(value => value + 1)
    } finally {
      setOrderConfirming(false)
    }
  }

  switch (detail.status) {
    case 'loading': return <OrderDetailSkeleton />
    case 'login': return <LoginLink />
    case 'missing': return <p role="alert" className="text-sm">주문을 찾을 수 없습니다.</p>
    case 'error': return (
      <div className="space-y-2 text-sm">
        <p role="alert">주문 정보를 불러오지 못했습니다.</p>
        <button type="button" className="underline" onClick={() => {
          setDetail({ status: 'loading' })
          setAttempt((value) => value + 1)
        }}>다시 조회</button>
      </div>
    )
    case 'ready': {
      const { order } = detail
      const refundCheckFailed = refundCheck.status === 'failed'
      const hasBlockingRefund =
        refundCheck.status === 'verified' &&
        Boolean(refundCheck.refundStatus && BLOCKING_REFUND_STATUSES.has(refundCheck.refundStatus))
      const canPurchaseConfirm = refundCheck.status === 'verified' && !hasBlockingRefund
      const reviewByItemId =
        reviewState.status === 'ready'
          ? new Map(reviewState.data.items.map((item) => [item.orderItemId, item]))
          : new Map<number, OrderItemReviewStatus>()

      const workflowData = refundCheck.status === 'verified' ? refundCheck.workflow : null
      const useOptionsForRemaining = Boolean(workflowData?.availableType && Array.isArray(workflowData.options))
      const remainingQtyByItemId = useOptionsForRemaining
        ? new Map(workflowData!.options!.map((opt) => [opt.orderItemId, opt.quantity]))
        : null

      const refundedQtyByItemId = new Map<number, number>()
      if (!useOptionsForRemaining && workflowData) {
        const sources = workflowData.activeRequests?.length
          ? workflowData.activeRequests
          : workflowData.status && !['REJECTED', 'WITHDRAWN'].includes(workflowData.status)
            ? [{ type: workflowData.type, status: workflowData.status, selected: workflowData.selected }]
            : []
        for (const req of sources) {
          for (const sel of req.selected ?? []) {
            refundedQtyByItemId.set(
              sel.orderItemId,
              (refundedQtyByItemId.get(sel.orderItemId) ?? 0) + sel.quantity,
            )
          }
        }
      }

      function getRemainingQty(item: MyOrder['items'][number]) {
        if (remainingQtyByItemId) {
          return remainingQtyByItemId.get(item.orderItemId) ?? 0
        }
        const refunded = refundedQtyByItemId.get(item.orderItemId) ?? 0
        return Math.max(0, item.quantity - refunded)
      }

      function getItemRefundKind(itemId: number): 'CANCELLATION' | 'RETURN' {
        const activeMatch = workflowData?.activeRequests?.find((req) =>
          req.selected?.some((sel) => sel.orderItemId === itemId),
        )
        if (activeMatch?.type) return activeMatch.type
        if (workflowData?.selected?.some((sel) => sel.orderItemId === itemId)) {
          return workflowData.type ?? 'CANCELLATION'
        }
        return 'CANCELLATION'
      }

      const totalPurchasedQty = order.items.reduce((sum, item) => sum + getRemainingQty(item), 0)
      const totalCancelledQty = order.items.reduce((sum, item) => {
        const refunded = Math.max(0, item.quantity - getRemainingQty(item))
        return refunded > 0 && getItemRefundKind(item.orderItemId) === 'CANCELLATION' ? sum + refunded : sum
      }, 0)
      const totalReturnedQty = order.items.reduce((sum, item) => {
        const refunded = Math.max(0, item.quantity - getRemainingQty(item))
        return refunded > 0 && getItemRefundKind(item.orderItemId) === 'RETURN' ? sum + refunded : sum
      }, 0)

      function renderItemRefundMeta(item: MyOrder['items'][number]) {
        if (!workflowData) return null
        const remainingQty = getRemainingQty(item)
        const refundedQty = Math.max(0, item.quantity - remainingQty)
        if (refundedQty === 0) return null

        const kind = getItemRefundKind(item.orderItemId)
        const kindLabel = kind === 'RETURN' ? '반품' : '취소'
        const statusDone = workflowData?.status === 'COMPLETED'
        return (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded bg-red-50 px-2 py-0.5 font-medium text-red-700">
              {kindLabel} {statusDone ? '완료' : '내역'} {refundedQty}개
            </span>
            <span className="rounded bg-neutral-100 px-2 py-0.5 font-medium text-neutral-700">
              실제 구매 {remainingQty}개
            </span>
          </div>
        )
      }

      function renderItemReviewAction(item: MyOrder['items'][number]) {
        if (order.orderStatus !== 'CONFIRMED') return null
        if (reviewState.status === 'loading') {
          return <span className="text-xs text-zinc-400">리뷰 확인 중...</span>
        }
        const itemStatus = reviewByItemId.get(item.orderItemId)
        if (!itemStatus) return null

        if (itemStatus.status === 'WRITABLE') {
          return (
            <button
              type="button"
              onClick={() =>
                setEditorTarget({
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
        }
        if (itemStatus.status === 'WRITTEN' && itemStatus.review) {
          const review = itemStatus.review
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
                  onClick={() => setEditorTarget({ mode: 'edit', review })}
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
                onClick={() => removeItemReview(review)}
                className="rounded border border-red-200 px-2.5 py-1 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                삭제
              </button>
              <Link href="/mypage/reviews" className="text-zinc-600 underline underline-offset-4 hover:text-zinc-950">
                내 리뷰
              </Link>
            </div>
          )
        }
        if (itemStatus.status === 'DELETED') {
          return <span className="text-xs text-zinc-400">리뷰 삭제됨 (재작성 불가)</span>
        }
        if (itemStatus.status === 'NOT_ELIGIBLE_BUILD') {
          return <span className="text-xs text-zinc-400">커스텀 빌드 (리뷰 제외)</span>
        }
        if (itemStatus.status === 'BLOCKED_BY_REFUND') {
          return <span className="text-xs text-zinc-400">환불 이력 (리뷰 불가)</span>
        }
        return null
      }

      return (
        <div className="space-y-5 rounded-md border border-neutral-200 p-5">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt>주문번호</dt><dd className="break-all font-semibold">{order.orderNumber}</dd>
            <dt>주문일</dt><dd><time dateTime={order.orderedAt}>{order.orderedAt.slice(0, 10)}</time></dd>
            <dt>결제 금액</dt><dd>{order.paymentAmount === null ? '결제 정보 없음' : formatPrice(order.paymentAmount)}</dd>
            <dt>주문자</dt><dd>{order.ordererName || '—'}</dd>
            <dt>연락처</dt><dd>{order.ordererPhone || '—'}</dd>
            <dt>배송지</dt><dd className="min-w-0 break-words">
              {[order.postalCode && `(${order.postalCode})`, order.roadAddress, order.detailAddress].filter(Boolean).join(' ') || '—'}
            </dd>
            <dt>배송 상태</dt><dd><OrderStatus order={order} /></dd>
            {order.trackingCompany && <><dt>택배사</dt><dd>{order.trackingCompany}</dd></>}
            {order.trackingNumber && <><dt>운송장 번호</dt><dd className="break-all tabular-nums">{order.trackingNumber}</dd></>}
          </dl>
          {order.orderStatus === 'CONFIRMED' && (
            <p className="text-sm font-semibold text-zinc-900">구매 확정 완료</p>
          )}
          {!order.receiptConfirmed && ['SHIPPING','DELIVERED'].includes(order.deliveryStatus ?? '') && order.orderStatus === 'ORDERED' && (
            <div className="space-y-2"><p className="text-sm">상품을 받으셨다면 수령 확인 후 구매 확정 또는 반품/환불을 신청할 수 있습니다.</p>
            <button className="rounded-md border px-4 py-2 text-sm" disabled={confirming} onClick={() => confirmReceipt(order)}>수령 확인</button></div>
          )}
          {order.receiptConfirmed && order.deliveryStatus === 'DELIVERED' && order.orderStatus === 'ORDERED' && (
            <div className="space-y-2">
              {refundCheckFailed && (
                <div role="alert" className="space-y-1 text-sm text-red-700">
                  <p>환불 상태를 확인하지 못해 구매 확정을 진행할 수 없습니다.</p>
                  <button
                    type="button"
                    className="underline text-neutral-900"
                    onClick={() => {
                      setDetail({ status: 'loading' })
                      setAttempt((value) => value + 1)
                    }}
                  >
                    다시 조회
                  </button>
                </div>
              )}
              {canPurchaseConfirm && (
                <p className="text-sm text-neutral-600">상품에 이상이 없다면 구매 확정을 눌러 주세요. 구매 확정 후에는 반품/환불 신청이 제한됩니다.</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                {canPurchaseConfirm && (
                  <button
                    type="button"
                    className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    disabled={orderConfirming}
                    onClick={() => confirmPurchase(order)}
                  >
                    구매 확정
                  </button>
                )}
                <Link className="underline text-sm" href={`/checkout/refund/${encodeURIComponent(orderNumber)}`}>반품/환불 신청</Link>
              </div>
            </div>
          )}
          {receiptError && <p role="alert" className="text-sm">{receiptError}</p>}
          {confirmError && <p role="alert" className="text-sm text-red-700">{confirmError}</p>}
          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">주문 상품</h2>
                {workflowData && (
                  <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
                    실제 구매 {totalPurchasedQty}개
                    {totalCancelledQty > 0 ? ` · 취소 ${totalCancelledQty}개` : ''}
                    {totalReturnedQty > 0 ? ` · 반품 ${totalReturnedQty}개` : ''}
                  </span>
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
            {reviewActionError && <p role="alert" className="text-xs text-red-700">{reviewActionError}</p>}
            <div className="max-h-[322px] overflow-y-auto pr-1">
              <OrderItems
                items={order.items}
                renderItemAction={order.orderStatus === 'CONFIRMED' ? renderItemReviewAction : undefined}
                renderItemMeta={renderItemRefundMeta}
              />
            </div>
          </div>
          {editorTarget && (
            <ReviewEditorModal
              target={editorTarget}
              onClose={() => setEditorTarget(null)}
              onSaved={(savedReview) => {
                applySavedReview(savedReview)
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