import test from 'node:test'
import assert from 'node:assert/strict'
import {
  collectRawStockMap,
  computeAvailableForCartItem,
  getRemainingStockForProduct,
  recomputeCartStocks,
} from './cart-stock'
import type { ProductType } from './interface/Product'

function makeStandalone(
  id: number,
  productId: number,
  quantity: number,
  totalStock: number,
): ProductType {
  return {
    cartItemId: id,
    productId,
    name: `상품-${productId}`,
    price: 89000,
    stockQuantity: totalStock,
    totalStockQuantity: totalStock,
    quantity,
    thumbnailUrl: '',
    partType: '',
    additionalPrice: 0,
    customBuildId: 0,
    buildName: '',
    includeAssembly: false,
  }
}

function makeBuild(
  id: number,
  buildId: number,
  quantity: number,
  sharedProductId: number,
  sharedStock: number,
): ProductType {
  return {
    cartItemId: id,
    productId: 0,
    manualBuildId: buildId,
    buildType: 'MANUAL',
    name: '나만의 수동 커스텀 키보드',
    price: 249000,
    stockQuantity: sharedStock,
    totalStockQuantity: sharedStock,
    quantity,
    thumbnailUrl: '',
    partType: 'CUSTOM',
    additionalPrice: 0,
    customBuildId: buildId,
    buildName: '나만의 수동 커스텀 키보드',
    includeAssembly: true,
    partProductIds: [9, sharedProductId, 21, 30],
    partDetails: [
      { productId: 9, partType: 'KEYCAP', name: '키캡', unitPrice: 40000, stockQuantity: 25 },
      {
        productId: sharedProductId,
        partType: 'HOUSING',
        name: '로즈우드 하우징',
        unitPrice: 89000,
        stockQuantity: sharedStock,
      },
      { productId: 21, partType: 'SWITCH', name: '스위치', unitPrice: 50000, stockQuantity: 23 },
      { productId: 30, partType: 'PCB', name: '기판', unitPrice: 50000, stockQuantity: 14 },
    ],
  }
}

test('공유 재고 11개일 때 단품이 7개가 되면 빌드의 최대 가능 수량도 즉시 4개로 줄어들어 7+5 선택을 차단한다', () => {
  const initial: ProductType[] = [makeStandalone(30, 14, 6, 11), makeBuild(31, 6, 4, 14, 11)]

  const rawMap = collectRawStockMap(initial)
  const syncedInitial = recomputeCartStocks(initial, rawMap)
  assert.equal(syncedInitial[0].stockQuantity, 7)
  assert.equal(syncedInitial[1].stockQuantity, 5)

  const afterIncrement = recomputeCartStocks(
    syncedInitial.map((item) => (item.cartItemId === 30 ? { ...item, quantity: 7 } : item)),
    rawMap,
  )

  assert.equal(afterIncrement[0].quantity, 7)
  assert.equal(afterIncrement[0].stockQuantity, 7)
  assert.equal(afterIncrement[1].quantity, 4)
  assert.equal(afterIncrement[1].stockQuantity, 4)
  assert.equal(computeAvailableForCartItem(afterIncrement, afterIncrement[1], rawMap), 4)
  assert.equal(getRemainingStockForProduct(afterIncrement, 14, 11, rawMap), 0)
})

test('서로 다른 디자인의 커스텀 키캡 여러 행이 같은 상품 재고를 공유해도 합산 잔여 재고를 넘지 않는다', () => {
  const items: ProductType[] = [
    { ...makeStandalone(1, 901, 6, 10), customDesignData: '{"keyType":"R1","customText":"A"}' },
    { ...makeStandalone(2, 901, 4, 10), customDesignData: '{"keyType":"R1","customText":"B"}' },
  ]

  const rawMap = collectRawStockMap(items)
  const recomputed = recomputeCartStocks(items, rawMap)

  assert.equal(recomputed[0].stockQuantity, 6)
  assert.equal(recomputed[1].stockQuantity, 4)
  assert.equal(getRemainingStockForProduct(recomputed, 901, 10, rawMap), 0)
})
