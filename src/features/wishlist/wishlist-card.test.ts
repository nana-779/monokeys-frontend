import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ProductCard } from '@/components/common/product-card'
import type { StoreProduct } from '@/lib/store-shared'

const product: StoreProduct = {
  id: 7, slug: 'sample', name: '모노 키캡', basePrice: 12000, category: 'keycaps', categoryId: 'keycap-standard',
  description: '', stockQuantity: 4, shippingFee: 0, brand: 'Monokeys', images: [],
}

test('the storefront card renders the heart before the title link as a separate control', () => {
  // 서버 응답은 프런트 타입 선언과 달리 상품 ID를 문자열로 내려준다.
  const apiProduct = { ...product, id: '7' } as unknown as StoreProduct
  const markup = renderToStaticMarkup(createElement(ProductCard, { product: apiProduct }))
  const buttonEnd = markup.indexOf('</button>')
  const link = markup.indexOf('<a ')
  assert.match(markup, /<a[^>]*after:inset-0[^>]*href="\/products\/7"/)
  assert.ok(buttonEnd > 0 && link > buttonEnd)
  assert.match(markup, /<button[^>]*type="button"[^>]*aria-label="모노 키캡 찜"/)
  assert.match(markup, /<svg[^>]*fill="#FFFFFF"[^>]*stroke="currentColor"/)
})

test('the custom keycap card still links to its detail page and omits the heart', () => {
  const markup = renderToStaticMarkup(createElement(ProductCard, {
    product: { ...product, categoryId: 'keycap-custom' },
  }))
  assert.match(markup, /href="\/products\/7"/)
  assert.doesNotMatch(markup, /<button/)
})
