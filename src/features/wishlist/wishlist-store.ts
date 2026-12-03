import { requestLoginPrompt } from '@/features/auth/login-prompt'
import { addCartItemApi } from '@/features/cart/api'
import { ApiRequestError } from '@/lib/api-client'
import { getWishlistProductIds, setWishlistStatus } from './api'

const LOGIN_REQUIRED = '찜을 이용하려면 로그인이 필요합니다.'
const LOOKUP_FAILED = '찜 상태를 확인하지 못했습니다. 하트를 눌러 다시 확인해 주세요.'
const UPDATE_FAILED = '찜 요청의 응답을 확인하지 못했습니다.'

type ItemState =
  | { status: 'loading' | 'unavailable' }
  | { status: 'ready' | 'saving'; wishlisted: boolean }

type WishlistDependencies = {
  getProductIds?: typeof getWishlistProductIds
  setStatus?: typeof setWishlistStatus
  promptLogin?: typeof requestLoginPrompt
  addCartItem?: typeof addCartItemApi
}

export const LOADING_WISHLIST_ITEM: ItemState = { status: 'loading' }
const UNAVAILABLE_ITEM: ItemState = { status: 'unavailable' }

// 회원 세션의 상품별 찜 상태를 메모리에 보관하고 서버 응답으로 갱신한다.
export function createWishlistStore({
  getProductIds = getWishlistProductIds,
  setStatus = setWishlistStatus,
  promptLogin = requestLoginPrompt,
  addCartItem = addCartItemApi,
}: WishlistDependencies = {}) {
  let session = new AbortController()
  let notice: string | null = null
  let revision = 0
  let cartRefresh = Promise.resolve()
  const items = new Map<number, ItemState>()
  const queuedIds = new Set<number>()
  const cartPending = new Set<number>()
  const listeners = new Set<() => void>()

  function notify() {
    listeners.forEach(listener => listener())
  }

  function clear() {
    session.abort()
    items.clear()
    queuedIds.clear()
    cartPending.clear()
    cartRefresh = Promise.resolve()
    notice = null
    notify()
  }

  function handleUnauthorized(error: unknown) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) return false
    clear()
    promptLogin(LOGIN_REQUIRED)
    return true
  }

  async function readStatuses(ids: number[], signal: AbortSignal, mutationMessage?: string) {
    // 조회보다 나중에 시작한 등록·해제가 있으면 오래된 조회 결과를 반영하지 않는다.
    const previous = new Map(ids.map(id => [id, items.get(id)]))
    try {
      const wishlisted = await getProductIds(ids, signal)
      if (signal.aborted) return
      for (const id of ids) {
        if (items.get(id) === previous.get(id)) {
          items.set(id, { status: 'ready', wishlisted: wishlisted.has(id) })
        }
      }
      if (mutationMessage) notice = mutationMessage
    } catch (error) {
      if (signal.aborted || handleUnauthorized(error)) return
      for (const id of ids) {
        if (items.get(id) === previous.get(id)) items.set(id, UNAVAILABLE_ITEM)
      }
      notice = mutationMessage ? `${mutationMessage} ${LOOKUP_FAILED}` : LOOKUP_FAILED
    }
    notify()
  }

  function queue(productId: number) {
    const signal = session.signal
    if (signal.aborted || items.has(productId)) return
    items.set(productId, { status: 'loading' })
    queuedIds.add(productId)
    if (queuedIds.size !== 1) return
    // 같은 화면에서 등록된 상품 ID를 모아 한 번에 조회한다.
    queueMicrotask(() => {
      if (signal.aborted) return
      const batch = [...queuedIds].filter(id => items.get(id)?.status === 'loading')
      queuedIds.clear()
      if (batch.length) void readStatuses(batch, signal)
    })
  }

  async function toggle(productId: number) {
    const signal = session.signal
    const current = items.get(productId)
    if (signal.aborted || !current) return
    if (current.status === 'unavailable') {
      items.set(productId, { status: 'loading' })
      notice = null
      notify()
      await readStatuses([productId], signal)
      return
    }
    if (current.status !== 'ready') return
    await changeStatus(productId, !current.wishlisted, current.wishlisted)
  }

  async function changeStatus(productId: number, next: boolean, previous: boolean) {
    const signal = session.signal
    // 같은 상품의 요청은 모든 화면에서 함께 잠가 연속 클릭을 막는다.
    if (signal.aborted || items.get(productId)?.status === 'saving') return
    items.set(productId, { status: 'saving', wishlisted: previous })
    notice = null
    notify()
    try {
      const wishlisted = await setStatus(productId, next, signal)
      if (signal.aborted) return
      items.set(productId, { status: 'ready', wishlisted })
    } catch (error) {
      if (signal.aborted || handleUnauthorized(error)) return
      const message = error instanceof ApiRequestError ? error.message : UPDATE_FAILED
      // 응답이 유실되더라도 서버에서 반영됐을 수 있으므로 상태를 다시 조회한다.
      await readStatuses([productId], signal, message)
    } finally {
      if (!signal.aborted) {
        revision++
        notify()
      }
    }
  }

  async function addToCart(productId: number, refreshCart: () => Promise<void>) {
    const signal = session.signal
    if (signal.aborted || cartPending.has(productId)) return
    cartPending.add(productId)
    notice = null
    notify()
    try {
      // 장바구니에 한 개 추가하고 합산 재고 판정은 기존 서버 API에 맡긴다.
      const added = await addCartItem(productId, 1, signal)
      if (!added || signal.aborted) return
      // 같은 세션의 장바구니 재조회는 이전 조회가 끝난 뒤 실행한다.
      const refresh = cartRefresh.then(() => {
        if (!signal.aborted) return refreshCart()
      })
      cartRefresh = refresh.catch(() => {})
      await refresh
      if (!signal.aborted) notice = '장바구니에 담았습니다.'
    } catch {
      if (!signal.aborted) notice = '장바구니 상태를 확인하지 못했습니다. 장바구니를 확인해 주세요.'
    } finally {
      if (!signal.aborted) {
        cartPending.delete(productId)
        notify()
      }
    }
  }

  return {
    start() {
      if (session.signal.aborted) session = new AbortController()
    },
    clear,
    queue,
    toggle,
    remove(productId: number) {
      return changeStatus(productId, false, true)
    },
    addToCart,
    handleUnauthorized,
    getSessionSignal: () => session.signal,
    getRevision: () => revision,
    isAddingToCart: (productId: number) => cartPending.has(productId),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getItem(productId: number) {
      return items.get(productId) ?? LOADING_WISHLIST_ITEM
    },
    getNotice() {
      return notice
    },
    dismissNotice() {
      notice = null
      notify()
    },
  }
}

export function activateWishlist(store: ReturnType<typeof createWishlistStore> | null, productId: number) {
  if (store) void store.toggle(productId)
  else requestLoginPrompt(LOGIN_REQUIRED)
}

export function getWishlistProductId({ id, categoryId }: { id: number | string; categoryId?: string }) {
  if (categoryId?.toLowerCase() === 'keycap-custom') return null

  // 상품 API의 문자열 ID도 같은 숫자 키로 변환해 화면 간 찜 상태를 공유한다.
  const productId = typeof id === 'string' && /^[0-9]+$/.test(id) ? Number(id) : id
  if (typeof productId !== 'number' || !Number.isInteger(productId)
    || productId <= 0 || productId > 2_147_483_647) return null
  return productId
}
