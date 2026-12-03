import { apiRequest } from '@/lib/api-client'

const WISHLIST_PATH = '/api/wishlist'
const MAX_BATCH_SIZE = 100
const REQUEST_TIMEOUT_MS = 12_000
const PAGE_SIZE = 20

export type WishlistItem = {
  productId: number
  name: string
  basePrice: number
  thumbnailUrl: string | null
  status: 'ACTIVE' | 'SOLD_OUT' | 'INACTIVE'
  stockQuantity: number
  createdAt: string
}

export type WishlistPage = {
  content: WishlistItem[]
  pageNumber: number
  pageSize: number
  totalElements: number
  totalPages: number
}

function requestSignal(session: AbortSignal) {
  // 회원 전환에 따른 취소와 개별 요청의 응답 제한 시간을 함께 적용한다.
  return AbortSignal.any([session, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
}

export async function getWishlistPage(page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) })
  const { success, data } = await apiRequest<{ success: boolean; data: WishlistPage }>(
    `${WISHLIST_PATH}?${params}`, { signal: requestSignal(signal) },
  )
  if (!success || !Array.isArray(data?.content) || !Number.isInteger(data.totalPages)) {
    throw new Error('위시리스트를 불러오지 못했습니다.')
  }
  return data
}

export async function getWishlistProductIds(productIds: readonly number[], session: AbortSignal) {
  // 화면의 상품 ID만 중복 없이 모아 서버의 한 요청당 상한에 맞춰 조회한다.
  const ids = [...new Set(productIds)]
  const requests = []
  for (let start = 0; start < ids.length; start += MAX_BATCH_SIZE) {
    const batch = ids.slice(start, start + MAX_BATCH_SIZE)
    requests.push(apiRequest<{ success: boolean; data: { productIds: number[] } }>(
      `${WISHLIST_PATH}?productIds=${batch.join(',')}`,
      { signal: requestSignal(session) },
    ))
  }
  const responses = await Promise.all(requests)
  return new Set(responses.flatMap(({ success, data }) => {
    if (!success || !Array.isArray(data?.productIds)) {
      throw new Error('찜 상태를 확인하지 못했습니다.')
    }
    return data.productIds
  }))
}

export async function setWishlistStatus(productId: number, wishlisted: boolean, session: AbortSignal) {
  const { success, data } = await apiRequest<{
    success: boolean
    data: { productId: number; wishlisted: boolean }
  }>(`${WISHLIST_PATH}/${productId}`, {
    method: wishlisted ? 'PUT' : 'DELETE',
    signal: requestSignal(session),
  })
  if (!success || data?.productId !== productId || typeof data.wishlisted !== 'boolean') {
    throw new Error('찜 처리 결과를 확인하지 못했습니다.')
  }
  return data.wishlisted
}
