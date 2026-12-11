import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import MyPage from '@/app/(frontend)/mypage/page'
import MyWishlistPage from '@/app/(frontend)/mypage/wishlist/page'
import { addCartItemApi } from '@/features/cart/api'
import { WithdrawalSessionContext } from '@/features/user/withdrawal-session'
import { getWishlistPage, type WishlistItem, type WishlistPage } from './api'
import { WishlistPageContent } from './wishlist-section'
import { WishlistProvider } from './wishlist-provider'
import { createWishlistStore } from './wishlist-store'

const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve))
const item: WishlistItem = {
  productId: 7,
  name: '모노 키캡',
  basePrice: 12000,
  thumbnailUrl: 'https://example.test/keycap.png',
  status: 'ACTIVE',
  stockQuantity: 5,
  createdAt: '2026-12-03T11:00:00',
}

test('my page keeps one wishlist menu linking to the dedicated route', () => {
  const markup = renderToStaticMarkup(createElement(WithdrawalSessionContext.Provider, {
    value: {
      user: { id: 7 }, sessionVersion: 1,
      clearAfterWithdrawal() {}, updateUser() {}, signOutAfterPasswordChange() {},
    },
    children: createElement(MyPage),
  }))
  assert.match(markup, /href="\/mypage\/wishlist"[^>]*><span[^>]*>위시리스트<\/span>/)
  assert.equal(markup.match(/위시리스트/g)?.length, 1)
  assert.match(markup, /href="\/mypage\/orders"/)
})

test('wishlist route keeps a return link and displays the appropriate session state', () => {
  const signedOut = renderToStaticMarkup(createElement(MyWishlistPage))
  assert.match(signedOut, /href="\/\?login=1"/)
  assert.match(signedOut, /href="\/mypage"[^>]*>마이페이지로 돌아가기/)

  const signedIn = renderToStaticMarkup(createElement(WithdrawalSessionContext.Provider, {
    value: {
      user: { id: 7 }, sessionVersion: 1,
      clearAfterWithdrawal() {}, updateUser() {}, signOutAfterPasswordChange() {},
    },
    children: createElement(WishlistProvider, { children: createElement(MyWishlistPage) }),
  }))
  assert.match(signedIn, /role="status"[^>]*>위시리스트를 불러오는 중입니다/)
  assert.doesNotMatch(signedIn, /href="\/\?login=1"/)
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function mockAlerts(t: TestContext) {
  const alerts: string[] = []
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'alert')
  Object.defineProperty(globalThis, 'alert', { configurable: true, value: (message: string) => alerts.push(message) })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'alert', descriptor)
    else Reflect.deleteProperty(globalThis, 'alert')
  })
  return alerts
}

function renderPage(state: Parameters<typeof WishlistPageContent>[0]['state']) {
  return renderToStaticMarkup(createElement(WishlistPageContent, {
    state,
    store: createWishlistStore(),
    onPageChange() {},
    onRetry() {},
  }))
}

test('my page requests the agreed server page and preserves server ordering and metadata', async t => {
  const page: WishlistPage = {
    content: [item, { ...item, productId: 9, createdAt: '2026-12-02T10:00:00' }],
    pageNumber: 1, pageSize: 20, totalPages: 2, totalElements: 22,
  }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url)
    assert.equal(path.pathname, '/api/wishlist')
    assert.equal(path.search, '?page=1&size=20')
    assert.equal(init.credentials, 'include')
    return Response.json({ success: true, data: page })
  })
  assert.deepEqual(await getWishlistPage(1, new AbortController().signal), page)
})

test('my page displays server order, current price, item image, and pagination boundaries', () => {
  const page: WishlistPage = {
    content: [item, { ...item, productId: 9, name: '이전 상품', createdAt: '2026-12-02T10:00:00' }],
    pageNumber: 1, pageSize: 20, totalPages: 2, totalElements: 22,
  }
  const markup = renderPage({ status: 'ready', page })
  assert.ok(markup.indexOf('모노 키캡') < markup.indexOf('이전 상품'))
  assert.match(markup, /12,000/)
  assert.match(markup, /src="https:\/\/example\.test\/keycap\.png"/)
  assert.match(markup, /2 \/ 2/)
  assert.match(markup, /<button[^>]*disabled=""[^>]*>다음<\/button>/)
  assert.doesNotMatch(markup, /<button[^>]*disabled=""[^>]*>이전<\/button>/)
})

test('sold-out and inactive rows allow removal but disable buying and omit detail links', () => {
  const markup = renderPage({ status: 'ready', page: {
    content: [
      item,
      { ...item, productId: 8, name: '품절 상품', status: 'SOLD_OUT', stockQuantity: 0 },
      { ...item, productId: 9, name: '판매 중지 상품', status: 'INACTIVE' },
    ],
    pageNumber: 0, pageSize: 20, totalPages: 1, totalElements: 3,
  } })
  const rows = markup.match(/<li[^>]*>[\s\S]*?<\/li>/g)!
  assert.match(rows[0], /href="\/products\/7"/)
  assert.doesNotMatch(rows[0], /disabled=""/)
  for (const row of rows.slice(1)) {
    assert.doesNotMatch(row, /href=/)
    assert.match(row, /<button[^>]*disabled=""[^>]*>장바구니 담기<\/button>/)
    assert.doesNotMatch(row, /<button[^>]*disabled=""[^>]*>찜 해제<\/button>/)
  }
  assert.match(rows[1], />품절</)
  assert.match(rows[2], />판매 중지</)
})

test('my page distinguishes loading, empty, and retryable errors', () => {
  assert.match(renderPage({ status: 'loading' }), /role="status".*불러오는 중/)
  assert.match(renderPage({ status: 'error' }), /role="alert".*다시 시도/)
  assert.match(renderPage({ status: 'ready', page: {
    content: [], pageNumber: 0, pageSize: 20, totalPages: 0, totalElements: 0,
  } }), /찜한 상품이 없습니다/)
})

test('removing a list item sends DELETE, invalidates the page and defeats an older card lookup', async t => {
  const olderLookup = deferred<Set<number>>()
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(`${init.method} ${new URL(url).pathname}`)
    return Response.json({ success: true, data: { productId: 7, wishlisted: false } })
  })
  const store = createWishlistStore({ getProductIds: () => olderLookup.promise })
  store.queue(7)
  await nextTurn()
  await store.remove(7)
  olderLookup.resolve(new Set([7]))
  await nextTurn()

  assert.deepEqual(requests, ['DELETE /api/wishlist/7'])
  assert.equal(store.getRevision(), 1)
  assert.deepEqual(store.getItem(7), { status: 'ready', wishlisted: false })
})

test('a successful addition posts one unit, locks the row through refresh, and keeps the wishlist', async t => {
  const response = deferred<Response>()
  const refresh = deferred<void>()
  const bodies: unknown[] = []
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, '/api/cart')
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'include')
    bodies.push(JSON.parse(String(init.body)))
    return response.promise
  })
  const store = createWishlistStore({ getProductIds: async () => new Set([7]) })
  store.queue(7)
  await nextTurn()
  let refreshes = 0
  const refreshCart = () => { refreshes++; return refresh.promise }
  const adding = store.addToCart(7, refreshCart)
  await store.addToCart(7, refreshCart)
  response.resolve(Response.json({ success: true, data: '장바구니에 추가되었습니다.' }))
  await nextTurn()
  assert.equal(store.isAddingToCart(7), true)
  await store.addToCart(7, refreshCart)
  refresh.resolve()
  await adding

  assert.deepEqual(bodies, [{ productId: 7, quantity: 1 }])
  assert.equal(refreshes, 1)
  assert.equal(store.isAddingToCart(7), false)
  assert.equal(store.getRevision(), 0)
  assert.deepEqual(store.getItem(7), { status: 'ready', wishlisted: true })
})

test('cart stock errors reuse server alerts and a lost response sends no extra POST', async t => {
  const alerts = mockAlerts(t)
  let posts = 0
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, '/api/cart')
    assert.equal(init.method, 'POST')
    if (++posts === 1) {
      return Response.json({ success: false, message: '재고가 부족합니다.' }, { status: 400 })
    }
    throw new TypeError('connection lost')
  })
  const store = createWishlistStore({ getProductIds: async () => new Set([7]) })
  const refreshCart = async () => assert.fail('unconfirmed requests must not trigger the success path')
  store.queue(7)
  await nextTurn()
  await store.addToCart(7, refreshCart)
  assert.equal(posts, 1)
  await store.addToCart(7, refreshCart)
  assert.equal(posts, 2)
  assert.match(alerts[0], /재고가 부족/)
  assert.match(alerts[1], /다시 시도하기 전에 장바구니를 확인/)
  assert.equal(store.isAddingToCart(7), false)
  assert.deepEqual(store.getItem(7), { status: 'ready', wishlisted: true })
})

test('account clear cancels page and cart requests and discards late success', async t => {
  const pageResponse = deferred<Response>()
  const cartResponse = deferred<Response>()
  const signals: AbortSignal[] = []
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    signals.push(init.signal!)
    return new URL(url).pathname === '/api/cart' ? cartResponse.promise : pageResponse.promise
  })
  const store = createWishlistStore()
  const load = getWishlistPage(1, store.getSessionSignal())
  const adding = store.addToCart(7, async () => assert.fail('previous session must not refresh the cart'))
  await nextTurn()
  store.clear()
  pageResponse.resolve(Response.json({ success: true, data: {} }))
  cartResponse.resolve(Response.json({ success: true, data: '장바구니에 추가되었습니다.' }))
  await assert.rejects(load, { name: 'AbortError' })
  await adding
  assert.equal(signals.length, 2)
  assert.ok(signals.every(signal => signal.aborted))
  assert.equal(store.isAddingToCart(7), false)
  assert.equal(store.getNotice(), null)
})

test('existing cart callers can still add a specified quantity without a session signal', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, '/api/cart')
    assert.deepEqual(JSON.parse(String(init.body)), { productId: 7, quantity: 3 })
    return Response.json({ success: true, data: '장바구니에 추가되었습니다.' })
  })
  assert.equal(await addCartItemApi(7, 3), true)
})
