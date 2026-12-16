import type { Workflow } from '@/features/payments/refund-workflow'

export interface OrderItemLike {
  orderItemId: number
  quantity: number
}

export type OrderStatusLike = 'PENDING' | 'ORDERED' | 'CONFIRMED' | 'CANCELLED' | 'FAILED' | string
export type DeliveryStatusLike = 'PREPARING' | 'SHIPPING' | 'DELIVERED' | 'CANCELLED' | 'RETURNED' | string

export type RefundKind = 'CANCELLATION' | 'RETURN'

export interface ItemRefundSummary {
  remainingQty: number
  refundedQty: number
  kind: RefundKind
  isCompleted: boolean
}

export interface OrderQuantityTotals {
  purchasedQty: number
  cancelledQty: number
  returnedQty: number
}

const EXCLUDED_REFUND_STATUSES = new Set(['REJECTED', 'WITHDRAWN'])

/**
 * 주문의 환불 워크플로우 데이터를 바탕으로 품목별 잔여 수량, 취소/반품 유형,
 * 완료 여부 및 주문 전체 수량 통계를 계산하는 공통 도메인 모델입니다.
 */
export class OrderRefundAnalyzer {
  private readonly workflow: Workflow | null
  private readonly isFullyRefunded: boolean
  private readonly defaultRefundKind: RefundKind
  private readonly remainingQtyByItemId: Map<number, number> | null
  private readonly refundedQtyByItemId = new Map<number, number>()

  constructor(
    workflow: Workflow | null | undefined,
    isFullyRefunded = false,
    defaultRefundKind: RefundKind = 'CANCELLATION',
  ) {
    this.workflow = workflow ?? null
    this.isFullyRefunded = isFullyRefunded
    this.defaultRefundKind = defaultRefundKind

    const hasAvailableOptions = Boolean(this.workflow?.options && this.workflow.options.length > 0)
    const isAllRemainingRequested =
      Array.isArray(this.workflow?.options) &&
      this.workflow.options.length === 0 &&
      Boolean(this.workflow.activeRequests && this.workflow.activeRequests.length > 0)

    if (hasAvailableOptions) {
      this.remainingQtyByItemId = new Map(
        this.workflow!.options!.map((opt) => [opt.orderItemId, opt.quantity]),
      )
    } else if (isAllRemainingRequested) {
      this.remainingQtyByItemId = new Map()
    } else {
      this.remainingQtyByItemId = null
      this.indexRefundedQuantities()
    }
  }

  /** 배송 상태와 워크플로우 맥락을 바탕으로 OrderRefundAnalyzer 인스턴스를 생성합니다. */
  static fromOrder(
    orderStatus: OrderStatusLike,
    deliveryStatus: DeliveryStatusLike | null | undefined,
    workflow: Workflow | null | undefined,
  ): OrderRefundAnalyzer {
    const isFullyRefunded = orderStatus === 'CANCELLED' || deliveryStatus === 'RETURNED'
    const isReturnContext =
      deliveryStatus === 'RETURNED' ||
      (deliveryStatus === 'DELIVERED' &&
        (workflow?.type === 'RETURN' ||
          workflow?.activeRequests?.some((r) => r.type === 'RETURN')))

    return new OrderRefundAnalyzer(
      workflow,
      isFullyRefunded,
      isReturnContext ? 'RETURN' : 'CANCELLATION',
    )
  }

  /** 활성·완료된 환불 요청에서 품목별 차감 수량을 집계합니다. */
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

  get hasWorkflowData(): boolean {
    return this.workflow !== null
  }

  /** 특정 주문 상품의 실제 잔여 구매 수량을 반환합니다. */
  getRemainingQty(item: OrderItemLike): number {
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
  summarizeItem(item: OrderItemLike): ItemRefundSummary | null {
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
  summarizeOrderTotals(items: OrderItemLike[]): OrderQuantityTotals {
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
