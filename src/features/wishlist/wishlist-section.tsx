'use client'

import Link from 'next/link'
import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { ProductImage } from '@/components/common/product-image'
import { ProductCartContext } from '@/features/cart/components/CartContext'
import { formatPrice } from '@/lib/store-shared'
import { getWishlistPage, type WishlistItem, type WishlistPage } from './api'
import { useWishlistStore } from './wishlist-provider'

type WishlistStore = NonNullable<ReturnType<typeof useWishlistStore>>
type PageState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; page: WishlistPage }

const SALE_LABEL = { ACTIVE: '판매 중', SOLD_OUT: '품절', INACTIVE: '판매 중지' }
const buttonClass = 'rounded-md border border-zinc-200 px-3 py-2 text-sm font-medium enabled:hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-50'
const serverNotPending = () => false

export function WishlistSection() {
  const store = useWishlistStore()
  if (!store) return null

  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3 shadow-sm sm:px-6 sm:py-4">
      <WishlistPages store={store} />
    </div>
  )
}

function WishlistPages({ store }: { store: WishlistStore }) {
  // 상품 화면에서 찜이 바뀌면 목록의 현재 페이지도 서버에서 다시 조회한다.
  const revision = useSyncExternalStore(store.subscribe, store.getRevision, store.getRevision)
  const [page, setPage] = useState(0)
  const [retry, setRetry] = useState(0)
  const [loaded, setLoaded] = useState<{ request: string; state: PageState }>()
  const request = `${page}:${revision}:${retry}`

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, store.getSessionSignal()])

    void getWishlistPage(page, signal).then(result => {
      if (signal.aborted) return
      const lastPage = Math.max(0, result.totalPages - 1)
      // 마지막 상품을 해제해 페이지가 사라지면 남아 있는 마지막 페이지를 조회한다.
      if (page > lastPage) {
        setPage(lastPage)
        return
      }
      setLoaded({ request, state: { status: 'ready', page: result } })
    }).catch(error => {
      if (signal.aborted || store.handleUnauthorized(error)) return
      setLoaded({ request, state: { status: 'error' } })
    })

    return () => controller.abort()
  }, [page, request, store])

  return <WishlistPageContent
    state={loaded?.request === request ? loaded.state : { status: 'loading' }}
    store={store}
    onPageChange={setPage}
    onRetry={() => setRetry(value => value + 1)}
  />
}

export function WishlistPageContent({ state, store, onPageChange, onRetry }: {
  state: PageState
  store: WishlistStore
  onPageChange: (page: number) => void
  onRetry: () => void
}) {
  if (state.status === 'loading') {
    return <p role="status" className="mt-4 text-sm text-zinc-600">위시리스트를 불러오는 중입니다.</p>
  }
  if (state.status === 'error') {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-zinc-600">위시리스트를 불러오지 못했습니다.</p>
        <button type="button" className={buttonClass} onClick={onRetry}>다시 시도</button>
      </div>
    )
  }

  const { content, pageNumber, totalPages } = state.page
  if (!content.length) {
    return <p className="mt-4 text-sm text-zinc-600">찜한 상품이 없습니다.</p>
  }

  return (
    <>
      <ul className="mt-3 divide-y divide-zinc-200">
        {content.map(item => <WishlistRow key={item.productId} item={item} store={store} />)}
      </ul>
      {totalPages > 1 && (
        <nav aria-label="위시리스트 페이지" className="mt-4 flex items-center justify-center gap-3">
          <button type="button" className={buttonClass} disabled={pageNumber <= 0}
            onClick={() => onPageChange(pageNumber - 1)}>이전</button>
          <span className="text-sm tabular-nums text-zinc-600">{pageNumber + 1} / {totalPages}</span>
          <button type="button" className={buttonClass} disabled={pageNumber + 1 >= totalPages}
            onClick={() => onPageChange(pageNumber + 1)}>다음</button>
        </nav>
      )}
    </>
  )
}

function WishlistRow({ item, store }: { item: WishlistItem; store: WishlistStore }) {
  const { refreshCart } = useContext(ProductCartContext)
  const { productId, name, status } = item
  // 기존 상품 상세 조회와 장바구니의 판매 가능 조건에 맞춰 동작을 제한한다.
  const available = status === 'ACTIVE' && item.stockQuantity > 0
  const removing = useSyncExternalStore(store.subscribe,
    () => store.getItem(productId).status === 'saving', serverNotPending)
  const adding = useSyncExternalStore(store.subscribe,
    () => store.isAddingToCart(productId), serverNotPending)

  return (
    <li className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3 py-4 sm:grid-cols-[4rem_minmax(0,1fr)_auto]">
      <ProductImage src={item.thumbnailUrl} alt={name} className="size-14 rounded-md object-cover sm:size-16" />
      <div className="min-w-0">
        {available ? (
          <Link href={`/products/${productId}`} className="block break-words text-sm font-semibold hover:underline">
            {name}
          </Link>
        ) : <p className="break-words text-sm font-semibold">{name}</p>}
        <p className="mt-1 text-sm">{formatPrice(item.basePrice)}</p>
        <p className="mt-1 text-xs text-zinc-600">{SALE_LABEL[status]}</p>
      </div>
      <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-1 sm:grid-cols-1">
        <button type="button" className={buttonClass} disabled={!available || adding}
          onClick={() => void store.addToCart(productId, refreshCart)}>
          {adding ? '담는 중' : '장바구니 담기'}
        </button>
        <button type="button" className={buttonClass} disabled={removing} aria-label={`${name} 찜 해제`}
          onClick={() => void store.remove(productId)}>
          {removing ? '해제 중' : '찜 해제'}
        </button>
      </div>
    </li>
  )
}
