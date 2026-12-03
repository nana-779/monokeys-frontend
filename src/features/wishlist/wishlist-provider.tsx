'use client'

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { useAuthChecking, useWithdrawalSession } from '@/features/user/withdrawal-session'
import { activateWishlist, createWishlistStore, LOADING_WISHLIST_ITEM } from './wishlist-store'

type WishlistStore = ReturnType<typeof createWishlistStore>
const WishlistContext = createContext<WishlistStore | null>(null)
const noSubscription = () => () => {}
const noNotice = () => null
const loadingItem = () => LOADING_WISHLIST_ITEM

export function WishlistProvider({ children }: { children: ReactNode }) {
  const authSession = useWithdrawalSession()
  const memberId = authSession?.user.id
  const generation = authSession?.sessionVersion
  // 같은 회원이 다시 로그인해도 세션 버전이 달라지면 찜 상태를 새로 만든다.
  const store = useMemo(
    () => memberId === undefined ? null : createWishlistStore(),
    [memberId, generation],
  )

  useLayoutEffect(() => {
    store?.start()
    // 계정 화면이 바뀌는 시점에 이전 세션의 진행 중 요청을 취소한다.
    return () => store?.clear()
  }, [store])

  const notice = useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getNotice ?? noNotice, noNotice)

  return (
    <WishlistContext.Provider value={store}>
      {children}
      {notice && (
        <div className="fixed bottom-4 left-1/2 z-50 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-md bg-zinc-950 px-4 py-3 text-sm text-white shadow-lg">
          <p role="status">{notice}</p>
          <button className="shrink-0 rounded px-1 py-1 text-zinc-200 hover:text-white" type="button" onClick={store?.dismissNotice}>
            닫기
          </button>
        </div>
      )}
    </WishlistContext.Provider>
  )
}

export function useWishlistProduct(productId: number) {
  const store = useContext(WishlistContext)
  const authChecking = useAuthChecking()
  const item = useSyncExternalStore(store?.subscribe ?? noSubscription,
    store ? () => store.getItem(productId) : loadingItem, loadingItem)

  useEffect(() => {
    store?.queue(productId)
  }, [store, productId])

  return {
    busy: authChecking || Boolean(store && (item.status === 'loading' || item.status === 'saving')),
    retry: item.status === 'unavailable',
    wishlisted: !store ? false : 'wishlisted' in item ? item.wishlisted : undefined,
    click: () => activateWishlist(store, productId),
  }
}

export function useWishlistStore() {
  return useContext(WishlistContext)
}
