import type { ProductType } from './interface/Product'

export type StockTrackableCartItem = {
  productId: number | string
  quantity: number
  stockQuantity: number
  totalStockQuantity?: number
  manualBuildId?: number
  autoBuildId?: number
  buildType?: string
  partProductIds?: number[]
  partDetails?: ProductType['partDetails']
}

function toNumericProductId(value: number | string): number {
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) && num > 0 ? num : 0
}

/**
 * 장바구니 항목이 수동/자동 커스텀 키보드 빌드인지 판별합니다.
 */
export function isBuildCartItem(
  item: Pick<StockTrackableCartItem, 'manualBuildId' | 'autoBuildId' | 'buildType'>,
): boolean {
  return Boolean(
    item.manualBuildId ||
    item.autoBuildId ||
    item.buildType === 'MANUAL' ||
    item.buildType === 'AUTO',
  )
}

/**
 * 장바구니 항목이 소모하는 실물 상품(단품 1개 또는 빌드 부품 N개)의 productId 목록을 반환합니다.
 */
export function getCartItemProductIds(item: StockTrackableCartItem): number[] {
  if (isBuildCartItem(item)) {
    if (item.partDetails && item.partDetails.length > 0) {
      return Array.from(
        new Set(item.partDetails.map((part) => part.productId).filter((id) => id > 0)),
      )
    }
    if (item.partProductIds && item.partProductIds.length > 0) {
      return Array.from(new Set(item.partProductIds.filter((id) => id > 0)))
    }
    return []
  }
  const pid = toNumericProductId(item.productId)
  return pid > 0 ? [pid] : []
}

/**
 * 장바구니 목록에서 각 실물 상품(productId)이 현재 총 몇 개 점유되어 있는지 집계합니다.
 */
export function computeUsedQuantityMap(list: StockTrackableCartItem[]): Map<number, number> {
  const used = new Map<number, number>()
  for (const item of list) {
    const qty = Math.max(0, item.quantity)
    if (qty === 0) continue
    for (const pid of getCartItemProductIds(item)) {
      used.set(pid, (used.get(pid) ?? 0) + qty)
    }
  }
  return used
}

/**
 * 서버가 내려준 원재고(totalStockQuantity, partDetails.stockQuantity)를 우선 사용해 productId별 원재고 맵을 생성합니다.
 */
export function collectRawStockMap(list: StockTrackableCartItem[]): Map<number, number> {
  const usedByProduct = computeUsedQuantityMap(list)
  const rawStockMap = new Map<number, number>()

  for (const item of list) {
    if (isBuildCartItem(item)) {
      for (const part of item.partDetails ?? []) {
        if (part.productId > 0 && typeof part.stockQuantity === 'number') {
          rawStockMap.set(part.productId, part.stockQuantity)
        }
      }
      continue
    }

    const pid = toNumericProductId(item.productId)
    if (pid > 0) {
      if (typeof item.totalStockQuantity === 'number') {
        rawStockMap.set(pid, item.totalStockQuantity)
      } else {
        const othersUsed = Math.max(0, (usedByProduct.get(pid) ?? 0) - item.quantity)
        rawStockMap.set(pid, item.stockQuantity + othersUsed)
      }
    }
  }

  return rawStockMap
}

/**
 * 장바구니 내 다른 행들이 사용 중인 수량을 제외하고, targetItem이 담을 수 있는 최대 수량을 계산합니다.
 */
export function computeAvailableForCartItem(
  list: StockTrackableCartItem[],
  targetItem: StockTrackableCartItem,
  rawStockMap: Map<number, number>,
  usedByProduct: Map<number, number> = computeUsedQuantityMap(list),
): number {
  const targetPids = getCartItemProductIds(targetItem)
  if (targetPids.length === 0) {
    return targetItem.stockQuantity
  }

  let minAvailable = Number.POSITIVE_INFINITY
  for (const pid of targetPids) {
    const rawStock = rawStockMap.get(pid)
    if (typeof rawStock !== 'number') continue
    const totalUsed = usedByProduct.get(pid) ?? 0
    const usedByOthers = Math.max(0, totalUsed - targetItem.quantity)
    minAvailable = Math.min(minAvailable, Math.max(0, rawStock - usedByOthers))
  }

  return Number.isFinite(minAvailable) ? minAvailable : targetItem.stockQuantity
}

/**
 * 장바구니 어느 한 항목의 수량이 바뀔 때 모든 행의 가용 재고(stockQuantity)를 즉시 재계산합니다.
 */
export function recomputeCartStocks(
  list: ProductType[],
  rawStockMap: Map<number, number>,
): ProductType[] {
  const usedByProduct = computeUsedQuantityMap(list)
  return list.map((item) => ({
    ...item,
    stockQuantity: computeAvailableForCartItem(list, item, rawStockMap, usedByProduct),
  }))
}

/**
 * 일반 상품·커스텀 키캡·커스텀 빌드에 대해 현재 장바구니 점유 수량을 뺀 추가 가능 수량을 반환합니다.
 */
export function getRemainingStockForProduct(
  list: StockTrackableCartItem[],
  productId: number,
  productTotalStock: number,
  rawStockMap?: Map<number, number>,
): number {
  const usedByProduct = computeUsedQuantityMap(list)
  const rawFromMap = rawStockMap?.get(productId)
  const effectiveTotalStock =
    typeof rawFromMap === 'number' ? Math.min(rawFromMap, productTotalStock) : productTotalStock
  const alreadyUsed = usedByProduct.get(productId) ?? 0
  return Math.max(0, effectiveTotalStock - alreadyUsed)
}
