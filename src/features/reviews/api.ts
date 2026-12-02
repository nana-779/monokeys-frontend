import { API_BASE_URL, ApiRequestError, apiRequest, csrfFetch, type ApiErrorBody } from '@/lib/api-client'
import type {
  OrderReviewStatus,
  OrderReviewSummary,
  ProductReviewList,
  ReviewItem,
  ReviewList,
  ReviewSortOption,
  WritableReviewItem,
} from './types'

type ApiEnvelope<T> = {
  success: boolean
  message: string | null
  data: T | null
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
export const MAX_REVIEW_IMAGES = 5
export const MAX_REVIEW_IMAGE_BYTES = 5 * 1024 * 1024

function unwrap<T>(res: ApiEnvelope<T>, fallbackMessage: string): T {
  if (!res.success || res.data === null || res.data === undefined) {
    throw new Error(res.message || fallbackMessage)
  }
  return res.data
}

/** 리뷰 이미지를 업로드합니다. (JPG/JPEG/PNG/WEBP, 장당 5MB 이하) */
export async function uploadReviewImage(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('JPG, JPEG, PNG, WEBP 형식의 이미지 파일만 첨부할 수 있습니다.')
  }
  if (file.size > MAX_REVIEW_IMAGE_BYTES) {
    throw new Error('리뷰 이미지는 1장당 최대 5MB까지 업로드할 수 있습니다.')
  }

  const send = () => {
    const formData = new FormData()
    formData.append('image', file)
    return csrfFetch(`${API_BASE_URL}/api/reviews/images`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
  }

  let response = await send()
  if (response.status === 401) {
    const refreshed = await csrfFetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then((res) => res.ok)
      .catch(() => false)
    if (refreshed) {
      response = await send()
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiErrorBody | null
    throw new ApiRequestError(
      body?.message || body?.error || '리뷰 이미지를 업로드하지 못했습니다.',
      response.status,
    )
  }

  const envelope = (await response.json()) as ApiEnvelope<{ imageUrl: string }>
  return unwrap(envelope, '이미지 업로드 응답을 확인할 수 없습니다.').imageUrl
}

/** 작성·수정 취소 시 연결되지 않은 고아 리뷰 이미지를 정리합니다. */
export async function deleteUnreferencedReviewImage(imageUrl: string): Promise<void> {
  if (!imageUrl.trim()) return
  const params = new URLSearchParams({ imageUrl })
  await apiRequest(`/api/reviews/images?${params.toString()}`, { method: 'DELETE' }).catch(() => undefined)
}

/** 상품별 공개 리뷰 목록 및 평점 요약을 조회합니다. */
export async function getProductReviews(
  productId: number | string,
  options: { sort?: ReviewSortOption; photoOnly?: boolean; page?: number; size?: number } = {},
  signal?: AbortSignal,
): Promise<ProductReviewList> {
  const params = new URLSearchParams()
  if (options.sort) params.set('sort', options.sort)
  if (options.photoOnly) params.set('photoOnly', 'true')
  if (options.page !== undefined) params.set('page', String(options.page))
  if (options.size !== undefined) params.set('size', String(options.size))
  const qs = params.toString() ? `?${params.toString()}` : ''
  const res = await apiRequest<ApiEnvelope<ProductReviewList>>(
    `/api/products/${encodeURIComponent(String(productId))}/reviews${qs}`,
    { signal },
  )
  return unwrap(res, '상품 리뷰를 불러오지 못했습니다.')
}

/** 내가 작성한 리뷰 목록을 조회합니다. */
export async function getMyReviews(page = 0, size = 10, signal?: AbortSignal): Promise<ReviewList> {
  const res = await apiRequest<ApiEnvelope<ReviewList>>(
    `/api/reviews/me?page=${page}&size=${size}`,
    { signal },
  )
  return unwrap(res, '작성한 리뷰를 불러오지 못했습니다.')
}

/** 작성 가능한 구매 확정 주문 상품 목록을 조회합니다. */
export async function getWritableReviews(signal?: AbortSignal): Promise<WritableReviewItem[]> {
  const res = await apiRequest<ApiEnvelope<WritableReviewItem[]>>('/api/reviews/writable', { signal })
  return unwrap(res, '작성 가능한 리뷰 목록을 불러오지 못했습니다.')
}

/** 주문 내역 목록용 구매 확정 주문별 리뷰 진행 요약을 조회합니다. */
export async function getMyOrderReviewSummaries(
  signal?: AbortSignal,
): Promise<OrderReviewSummary[]> {
  const res = await apiRequest<ApiEnvelope<OrderReviewSummary[]>>(
    '/api/reviews/orders/summary',
    { signal },
  )
  return unwrap(res, '주문별 리뷰 요약을 불러오지 못했습니다.')
}

/** 주문 상세에서 품목별 리뷰 자격 및 작성 상태를 조회합니다. */
export async function getOrderReviewStatuses(
  orderNumber: string,
  signal?: AbortSignal,
): Promise<OrderReviewStatus> {
  const res = await apiRequest<ApiEnvelope<OrderReviewStatus>>(
    `/api/reviews/orders/${encodeURIComponent(orderNumber)}`,
    { signal },
  )
  return unwrap(res, '주문 리뷰 상태를 불러오지 못했습니다.')
}

/** 리뷰를 등록합니다. */
export async function createReview(payload: {
  orderItemId: number
  rating: number
  content: string
  imageUrls: string[]
}): Promise<ReviewItem> {
  const res = await apiRequest<ApiEnvelope<ReviewItem>>(
    '/api/reviews',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    201,
  )
  return unwrap(res, '리뷰를 등록하지 못했습니다.')
}

/** 리뷰를 수정합니다. (작성 후 24시간 이내 1회, 별점 고정) */
export async function updateReview(
  reviewId: number,
  payload: { content: string; imageUrls: string[] },
): Promise<ReviewItem> {
  const res = await apiRequest<ApiEnvelope<ReviewItem>>(`/api/reviews/${reviewId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return unwrap(res, '리뷰를 수정하지 못했습니다.')
}

/** 리뷰를 삭제합니다. (소프트 삭제, 동일 주문 상품 재작성 불가) */
export async function deleteReview(reviewId: number): Promise<void> {
  await apiRequest<ApiEnvelope<unknown>>(`/api/reviews/${reviewId}`, { method: 'DELETE' })
}
