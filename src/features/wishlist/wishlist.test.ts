import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { REQUIRE_LOGIN_EVENT } from '@/features/auth/login-prompt'
import { ApiRequestError } from '@/lib/api-client'
import { getWishlistProductIds, setWishlistStatus } from './api'
import { activateWishlist, createWishlistStore, getWishlistProductId } from './wishlist-store'

const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function useBrowser(t: TestContext) {
  const browser = new EventTarget()
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser })
  t.after(() => {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  return browser
}

test('batch requests send distinct IDs in groups of at most 100 with credentials', async t => {
  const batches: number[][] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url)
    assert.equal(path.pathname, '/api/wishlist')
    assert.equal(init.credentials, 'include')
    const ids = path.searchParams.get('productIds')!.split(',').map(Number)
    batches.push(ids)
    return Response.json({ success: true, data: { productIds: ids.filter(id => id % 2 === 0) } })
  })
  const ids = Array.from({ length: 203 }, (_, i) => i + 1)
  const response = await getWishlistProductIds([...ids, 1, 100], new AbortController().signal)
  assert.deepEqual(batches.map(batch => batch.length), [100, 100, 3])
  assert.deepEqual(batches.flat(), ids)
  assert.deepEqual([...response], ids.filter(id => id % 2 === 0))
})

test('wishlist PUT and DELETE reuse the shared CSRF and cookie client', async t => {
  useBrowser(t)
  const methods: Array<string | undefined> = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.credentials, 'include')
    const path = new URL(url).pathname
    if (path === '/api/auth/csrf') {
      return Response.json({ success: true, data: { token: 'test-csrf' } })
    }
    methods.push(init.method)
    assert.equal(path, '/api/wishlist/7')
    assert.equal(new Headers(init.headers).get('X-XSRF-TOKEN'), 'test-csrf')
    return Response.json({ success: true, data: { productId: 7, wishlisted: init.method === 'PUT' } })
  })
  const { signal } = new AbortController()
  assert.equal(await setWishlistStatus(7, true, signal), true)
  assert.equal(await setWishlistStatus(7, false, signal), false)
  assert.deepEqual(methods, ['PUT', 'DELETE'])
})

test('home, grid and detail subscribers share a batch, a request lock and the server result', async () => {
  const cardId = getWishlistProductId({ id: '7' })
  const detailId = getWishlistProductId({ id: 7 })
  assert.ok(cardId !== null && detailId !== null)
  const loads: number[][] = []
  const write = deferred<boolean>()
  const mutations: Array<[number, boolean]> = []
  const store = createWishlistStore({
    getProductIds: async ids => { loads.push([...ids]); return new Set([8]) },
    setStatus: (id, state) => { mutations.push([id, state]); return state ? write.promise : Promise.resolve(false) },
  })
  const views = new Map<string, string>()
  const unsubscribers = ['home', 'grid', 'detail'].map(view => {
    const id = view === 'detail' ? detailId : cardId
    store.queue(id)
    return store.subscribe(() => views.set(view, store.getItem(id).status))
  })
  store.queue(8)
  await nextTurn()
  assert.deepEqual(loads, [[7, 8]])
  assert.deepEqual(store.getItem(8), { status: 'ready', wishlisted: true })

  activateWishlist(store, cardId)
  activateWishlist(store, detailId)
  assert.deepEqual(mutations, [[7, true]])
  assert.deepEqual([...views.values()], ['saving', 'saving', 'saving'])
  write.resolve(true)
  await nextTurn()
  assert.deepEqual([...views.values()], ['ready', 'ready', 'ready'])
  unsubscribers.forEach(unsubscribe => unsubscribe())

  store.queue(cardId)
  await nextTurn()
  assert.deepEqual(loads, [[7, 8]])
  assert.deepEqual(store.getItem(cardId), { status: 'ready', wishlisted: true })
  await store.toggle(detailId)
  assert.deepEqual(mutations, [[7, true], [7, false]])
  assert.deepEqual(store.getItem(cardId), { status: 'ready', wishlisted: false })
})

test('signed-out activation dispatches the existing login prompt', t => {
  const browser = useBrowser(t)
  let message: string | undefined
  browser.addEventListener(REQUIRE_LOGIN_EVENT, event => {
    message = (event as CustomEvent<{ message: string }>).detail.message
  })
  activateWishlist(null, 7)
  assert.match(message ?? '', /로그인/)
})

test('a write error holds the button until the server state has been recovered', async () => {
  const repair = deferred<Set<number>>()
  let reads = 0
  let writes = 0
  const store = createWishlistStore({
    getProductIds: async () => ++reads === 1 ? new Set() : repair.promise,
    setStatus: async () => { writes++; throw new Error('lost response') },
  })
  store.queue(7)
  await nextTurn()
  activateWishlist(store, 7)
  await nextTurn()
  assert.deepEqual(store.getItem(7), { status: 'saving', wishlisted: false })
  activateWishlist(store, 7)
  repair.resolve(new Set([7]))
  await nextTurn()
  assert.equal(writes, 1)
  assert.equal(reads, 2)
  assert.deepEqual(store.getItem(7), { status: 'ready', wishlisted: true })
  assert.match(store.getNotice() ?? '', /응답을 확인하지 못했습니다/)
})

test('when recovery fails the next click retries the read before allowing a mutation', async () => {
  let reads = 0
  let writes = 0
  const store = createWishlistStore({
    getProductIds: async () => {
      if (++reads === 2) throw new Error('read failed')
      return new Set()
    },
    setStatus: async () => { writes++; throw new ApiRequestError('서버 오류', 500) },
  })
  store.queue(7)
  await nextTurn()
  await store.toggle(7)
  assert.equal(store.getItem(7).status, 'unavailable')
  assert.match(store.getNotice() ?? '', /다시 확인/)
  await store.toggle(7)
  assert.equal(writes, 1)
  assert.equal(reads, 3)
  assert.deepEqual(store.getItem(7), { status: 'ready', wishlisted: false })
})

test('a session switch aborts old reads and writes and restores the new session from the server', async () => {
  const oldBatch = deferred<Set<number>>()
  const oldWrite = deferred<boolean>()
  const signals: AbortSignal[] = []
  let reads = 0
  let loginPrompts = 0
  const previous = createWishlistStore({
    getProductIds: async (_ids, signal) => {
      signals.push(signal)
      return ++reads === 1 ? new Set([7]) : oldBatch.promise
    },
    setStatus: (_id, _state, signal) => { signals.push(signal); return oldWrite.promise },
    promptLogin: () => { loginPrompts++ },
  })
  previous.queue(7)
  await nextTurn()
  activateWishlist(previous, 7)
  previous.queue(8)
  await nextTurn()
  previous.clear()

  const current = createWishlistStore({ getProductIds: async () => new Set([8]) })
  current.queue(7)
  current.queue(8)
  await nextTurn()
  oldBatch.resolve(new Set([7]))
  oldWrite.reject(new ApiRequestError('expired', 401))
  await nextTurn()

  assert.equal(signals.length, 3)
  assert.ok(signals.every(signal => signal.aborted))
  assert.equal(previous.getItem(7).status, 'loading')
  assert.equal(loginPrompts, 0)
  assert.deepEqual(current.getItem(7), { status: 'ready', wishlisted: false })
  assert.deepEqual(current.getItem(8), { status: 'ready', wishlisted: true })
})

test('a final 401 clears previously loaded wishlist state and requests login', async () => {
  let loginPrompts = 0
  const store = createWishlistStore({
    getProductIds: async () => new Set([7, 8]),
    setStatus: async () => { throw new ApiRequestError('expired', 401) },
    promptLogin: () => { loginPrompts++ },
  })
  store.queue(7)
  store.queue(8)
  await nextTurn()
  await store.toggle(7)
  assert.equal(loginPrompts, 1)
  assert.equal(store.getItem(8).status, 'loading')
})

test('an already canceled request does not start token refresh after a stale 401', async t => {
  useBrowser(t)
  const response = deferred<Response>()
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', (url: string) => {
    paths.push(new URL(url).pathname)
    return response.promise
  })
  const controller = new AbortController()
  const lookup = getWishlistProductIds([7], controller.signal)
  await nextTurn()
  controller.abort()
  response.resolve(Response.json({ success: false }, { status: 401 }))
  await assert.rejects(lookup, { name: 'AbortError' })
  assert.deepEqual(paths, ['/api/wishlist'])
})

test('custom keycap editor products are excluded from storefront wishlist actions', () => {
  assert.equal(getWishlistProductId({ id: 7, categoryId: 'keycap-custom' }), null)
  assert.equal(getWishlistProductId({ id: '7', categoryId: 'KEYCAP-CUSTOM' }), null)
  assert.equal(getWishlistProductId({ id: '7', categoryId: 'keycap-standard' }), 7)
})

test('wishlist IDs normalize decimal strings and reject out-of-range or malformed values', () => {
  assert.equal(getWishlistProductId({ id: 1 }), 1)
  assert.equal(getWishlistProductId({ id: '2147483647' }), 2_147_483_647)
  for (const id of [0, -1, 1.5, NaN, Infinity, '0', '2147483648', '-1', '1.5', '', ' ', '1e2', '0x7', '7a']) {
    assert.equal(getWishlistProductId({ id }), null)
  }
})
