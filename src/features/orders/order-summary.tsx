import type { ReactNode } from 'react'
import { BuildParts } from '@/features/orders/build-parts'
import { CustomBuildThumbnail } from '@/components/common/custom-build-thumbnail'
import { ProductImage } from '@/components/common/product-image'
import { formatPrice } from '@/lib/store-shared'
import type { MyOrder } from './my-orders-api'

type OrderItemEntry = MyOrder['items'][number]
type DeliveryStatusKey = NonNullable<MyOrder['deliveryStatus']>

const DELIVERY_STATUS_LABELS: Record<DeliveryStatusKey, string> = {
  PREPARING: '배송 준비중',
  SHIPPING: '배송 중',
  DELIVERED: '배송 완료',
  CANCELLED: '취소 완료',
  RETURNED: '반품 완료',
}

const THUMBNAIL_BASE_CLASS = 'size-20 shrink-0 rounded-sm'

// ============================================================================
// Domain Helpers (배송 상태 및 주문 품목 표시 규칙 캡슐화)
// ============================================================================

/**
 * 주문 및 배송 상태에 따른 화면 표시 텍스트와 스타일 규칙을 담당합니다.
 */
class DeliveryStatusPresenter {
  constructor(private readonly order: MyOrder) {}

  get isFailed(): boolean {
    return this.order.orderStatus === 'FAILED'
  }

  get deliveryLabel(): string {
    if (!this.order.deliveryStatus) {
      return '배송 정보 없음'
    }
    return DELIVERY_STATUS_LABELS[this.order.deliveryStatus]
  }
}

/**
 * 주문 상품 항목의 커스텀 빌드 여부와 썸네일 렌더링 속성을 해석합니다.
 */
class OrderItemModel {
  constructor(private readonly item: OrderItemEntry) {}

  get hasBuildParts(): boolean {
    return Boolean(this.item.parts?.length)
  }

  get thumbnailAlt(): string {
    return this.item.productName
  }

  get thumbnailUrl(): string | null {
    return this.item.thumbnailUrl
  }

  get parts(): OrderItemEntry['parts'] {
    return this.item.parts
  }

  get formattedPriceAndQty(): string {
    return `${formatPrice(this.item.unitPrice)} · ${this.item.quantity}개`
  }
}

// ============================================================================
// Exported Components
// ============================================================================

/** 주문의 결제 실패 또는 현재 배송 상태를 렌더링합니다. */
export function OrderStatus({ order }: { order: MyOrder }) {
  const presenter = new DeliveryStatusPresenter(order)

  if (presenter.isFailed) {
    return <p className="text-sm font-medium text-red-600">결제 실패</p>
  }

  return <p className="text-sm text-neutral-600">{presenter.deliveryLabel}</p>
}

// 목록과 상세에서 주문 당시 상품명·단가·수량을 같은 형식으로 표시합니다.
export function OrderItems({
  items,
  alignedWithOrderNumber = false,
  renderItemAction,
  renderItemMeta,
}: {
  items: MyOrder['items']
  alignedWithOrderNumber?: boolean
  renderItemAction?: (item: OrderItemEntry) => ReactNode
  renderItemMeta?: (item: OrderItemEntry) => ReactNode
}) {
  if (!items?.length) {
    return <p className="text-sm text-neutral-600">상품 정보 없음</p>
  }

  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <OrderItemRow
          key={item.orderItemId}
          item={item}
          alignedWithOrderNumber={alignedWithOrderNumber}
          renderItemAction={renderItemAction}
          renderItemMeta={renderItemMeta}
        />
      ))}
    </ul>
  )
}

// ============================================================================
// Internal Presentational Components
// ============================================================================

/** 커스텀 빌드 부품 유무에 따라 CustomBuildThumbnail 또는 ProductImage를 렌더링합니다. */
function OrderItemThumbnail({ model }: { model: OrderItemModel }) {
  if (model.hasBuildParts) {
    return (
      <CustomBuildThumbnail
        parts={model.parts}
        fallbackUrl={model.thumbnailUrl}
        alt={model.thumbnailAlt}
        className={`${THUMBNAIL_BASE_CLASS} border border-zinc-200`}
      />
    )
  }

  return (
    <ProductImage
      src={model.thumbnailUrl}
      alt={model.thumbnailAlt}
      className={`${THUMBNAIL_BASE_CLASS} object-cover`}
    />
  )
}

/** 주문 상품 목록의 개별 행을 렌더링합니다. */
function OrderItemRow({
  item,
  alignedWithOrderNumber,
  renderItemAction,
  renderItemMeta,
}: {
  item: OrderItemEntry
  alignedWithOrderNumber: boolean
  renderItemAction?: (item: OrderItemEntry) => ReactNode
  renderItemMeta?: (item: OrderItemEntry) => ReactNode
}) {
  const model = new OrderItemModel(item)
  const rowGapClass = alignedWithOrderNumber ? 'gap-8' : 'gap-3'

  return (
    <li className="flex flex-wrap items-center justify-between gap-3">
      <div className={`flex min-w-0 flex-1 items-center ${rowGapClass}`}>
        <OrderItemThumbnail model={model} />
        <div className="min-w-0 break-words">
          <p className="text-sm font-semibold">{item.productName}</p>
          <p className="mt-1 text-xs text-neutral-600">{model.formattedPriceAndQty}</p>
          {renderItemMeta?.(item)}
          <BuildParts parts={model.parts} />
        </div>
      </div>
      {renderItemAction && <div className="shrink-0">{renderItemAction(item)}</div>}
    </li>
  )
}