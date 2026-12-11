import { publicRequest, type PublicRequestOptions } from '@/lib/api-client'
import type { StoreProduct } from '@/lib/store-shared'
import type { Category, GetProductsParams, ProductListResponse } from './types'

const CATEGORIES_REVALIDATE_SECONDS = 300
const PRODUCTS_REVALIDATE_SECONDS = 30
const MAX_CACHED_PRODUCT_PAGE = 20

export type ParsedProductListQuery = {
  category: string
  subcategory: string
  keyword: string
  sort: string
  page: number
}

function pickFirstQueryValue(value: string | string[] | null | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

export function parseProductListQuery(
  raw: Record<string, string | string[] | undefined> | URLSearchParams,
): ParsedProductListQuery {
  const getParam = (key: string) =>
    raw instanceof URLSearchParams ? raw.get(key) ?? '' : pickFirstQueryValue(raw[key])

  const parsedPage = Number.parseInt(getParam('page') || '0', 10)
  return {
    category: getParam('category') || 'all',
    subcategory: getParam('subcategory') || '',
    keyword: getParam('keyword') || '',
    sort: getParam('sort') || 'default',
    page: Number.isNaN(parsedPage) || parsedPage < 0 ? 0 : parsedPage,
  }
}

export function serializeProductListQuery(query: ParsedProductListQuery): string {
  return JSON.stringify([
    query.category,
    query.subcategory,
    query.keyword.trim(),
    query.sort,
    query.page,
  ])
}

type ProductApiEnvelope<T> = {
  success?: boolean
  message?: string | null
  data?: T
}

// 백엔드 ApiResponse({ success, message, data }) 래핑과 비래핑 JSON을 모두 지원합니다.
async function productRequest<T>(path: string, options?: PublicRequestOptions): Promise<T> {
  const result = await publicRequest<T | ProductApiEnvelope<T>>(path, options)
  if (result && typeof result === 'object' && !Array.isArray(result) && 'success' in result) {
    if (result.success !== true) {
      throw new Error(result.message || '상품 정보를 불러올 수 없습니다.')
    }
    return result.data as T
  }
  return result as T
}

/**
 * 카테고리 목록 조회 (Spring Boot /api/categories 직접 호출)
 */
export async function getCategories(): Promise<Category[]> {
  return await productRequest<Category[]>('/api/categories', {
    revalidate: CATEGORIES_REVALIDATE_SECONDS,
    tags: ['categories'],
  })
}

/**
 * DB 재고·찜·주문 기반 실시간 추천 검색어 조회 (요청마다 캐시 없이 새 조합 수신)
 */
export async function getSearchSuggestions(limit = 6): Promise<string[]> {
  return await productRequest<string[]>(`/api/products/search-suggestions?limit=${limit}`, {
    cache: 'no-store',
  })
}

/**
 * 페이징 및 소분류 필터링을 지원하는 상품 목록 조회
 */
export async function getPaginatedProducts(
  params: GetProductsParams = {},
): Promise<ProductListResponse> {
  const search = new URLSearchParams()
  if (params.categoryId && params.categoryId !== 'all') search.set('category', params.categoryId)
  if (params.subcategoryId) search.set('subcategory', params.subcategoryId)
  if (params.keyword && params.keyword.trim()) search.set('keyword', params.keyword.trim())
  if (params.sort && params.sort !== 'default') search.set('sort', params.sort)
  if (params.page !== undefined) search.set('page', String(params.page))
  if (params.size !== undefined) search.set('size', String(params.size))

  const queryString = search.toString() ? `?${search.toString()}` : ''
  const hasInvalidPage =
    params.page !== undefined &&
    (!Number.isInteger(params.page) || params.page < 0 || params.page > MAX_CACHED_PRODUCT_PAGE)
  const hasInvalidSize =
    params.size !== undefined &&
    (!Number.isInteger(params.size) || params.size < 1 || params.size > 100)
  const skipServerCache =
    Boolean(params.keyword && params.keyword.trim()) ||
    hasInvalidPage ||
    hasInvalidSize

  return await productRequest<ProductListResponse>(
    `/api/products${queryString}`,
    skipServerCache
      ? { cache: 'no-store' }
      : {
          revalidate: PRODUCTS_REVALIDATE_SECONDS,
          tags: ['products'],
        },
  )
}

/**
 * 전체 상품 카탈로그를 페이지 단위로 모두 조회합니다. (커스텀 빌더 서버 선로딩 및 재시도 공용)
 */
export async function getAllCatalogProducts(pageSize = 100): Promise<StoreProduct[]> {
  const firstPage = await getPaginatedProducts({ page: 0, size: pageSize })
  if (firstPage.totalPages <= 1) {
    return firstPage.content
  }
  const restPages = await Promise.all(
    Array.from({ length: firstPage.totalPages - 1 }, (_, i) =>
      getPaginatedProducts({ page: i + 1, size: pageSize }),
    ),
  )
  return [firstPage.content, ...restPages.map((pageRes) => pageRes.content)].flat()
}

/**
 * 상품 목록 조회 (백엔드 API 직접 호출, 목업 fallback 없음)
 */
export async function getProducts(
  categoryOrParams?: StoreProduct['category'] | GetProductsParams,
): Promise<StoreProduct[]> {
  if (typeof categoryOrParams === 'object' && categoryOrParams !== null) {
    const res = await getPaginatedProducts(categoryOrParams)
    return res.content
  }

  const category = categoryOrParams as StoreProduct['category'] | undefined
  const query = category ? `?category=${category}` : ''
  const result = await productRequest<StoreProduct[] | ProductListResponse>(`/api/products${query}`, {
    revalidate: PRODUCTS_REVALIDATE_SECONDS,
    tags: ['products'],
  })
  if (Array.isArray(result)) return result
  if (result && Array.isArray(result.content)) return result.content
  throw new Error('백엔드 상품 목록 응답 형식이 올바르지 않습니다.')
}

/**
 * 상품 단건 상세 조회 (productId 또는 slug 기준)
 */
export async function getProductById(productId: string | number): Promise<StoreProduct> {
  const idStr = String(productId)
  return await productRequest<StoreProduct>(`/api/products/${encodeURIComponent(idStr)}`, {
    revalidate: PRODUCTS_REVALIDATE_SECONDS,
    tags: ['products', `product-${idStr}`],
  })
}

/**
 * nextcode 호환용 별칭
 */
export const getProductDetail = getProductById
