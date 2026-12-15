import type { ReactNode } from 'react'
import { BuildParts } from '@/features/orders/build-parts'
import { CustomBuildThumbnail } from '@/components/common/custom-build-thumbnail'
import { ProductImage } from '@/components/common/product-image'
import { formatPrice } from '@/lib/store-shared'
import type { MyOrder } from './my-orders-api'

const deliveryLabels: Record<NonNullable<MyOrder['deliveryStatus']>, string> = {
  PREPARING: '배송 준비중',
  SHIPPING: '배송 중',
  DELIVERED: '배송 완료',
  CANCELLED: '취소 완료',
  RETURNED: '반품 완료',
}

export function OrderStatus({ order }: { order: MyOrder }) {
  if (order.orderStatus === 'FAILED') {
    return <p className="text-sm font-medium text-red-600">결제 실패</p>
  }
  return <p className="text-sm text-neutral-600">{order.deliveryStatus ? deliveryLabels[order.deliveryStatus] : '배송 정보 없음'}</p>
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
  renderItemAction?: (item: MyOrder['items'][number]) => ReactNode
  renderItemMeta?: (item: MyOrder['items'][number]) => ReactNode
}) {
  if (!items?.length) return <p className="text-sm text-neutral-600">상품 정보 없음</p>

  const img_classname = "size-20 shrink-0 rounded-sm"
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.orderItemId} className="flex flex-wrap items-center justify-between gap-3">
          <div className={`flex min-w-0 flex-1 items-center ${alignedWithOrderNumber ? 'gap-8' : 'gap-3'}`}>
            {item.parts?.length ? (
              <CustomBuildThumbnail
                parts={item.parts}
                fallbackUrl={item.thumbnailUrl}
                alt={item.productName}
                className={`${img_classname} border border-zinc-200`}
              />
            ) : (
              <ProductImage src={item.thumbnailUrl} alt={item.productName} className={`${img_classname} object-cover`} />
            )}
            <div className="min-w-0 break-words">
              <p className="text-sm font-semibold">{item.productName}</p>
              <p className="mt-1 text-xs text-neutral-600">{formatPrice(item.unitPrice)} · {item.quantity}개</p>
              {renderItemMeta?.(item)}
              <BuildParts parts={item.parts} />
            </div>
          </div>
          {renderItemAction && <div className="shrink-0">{renderItemAction(item)}</div>}
        </li>
      ))}
    </ul>
  )
}
