import { Suspense } from 'react'
import {
  getCategories,
  getPaginatedProducts,
  parseProductListQuery,
  serializeProductListQuery,
} from '@/features/products/api'
import { ProductGrid, ProductGridSkeleton } from '@/features/products/product-grid'
import type { Category, ProductListResponse } from '@/features/products/types'

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const resolvedParams = await searchParams
  const initialQuery = parseProductListQuery(resolvedParams)
  const initialQueryKey = serializeProductListQuery(initialQuery)

  const [categoriesResult, productsResult] = await Promise.allSettled([
    getCategories(),
    getPaginatedProducts({
      categoryId: initialQuery.category === 'all' ? undefined : initialQuery.category,
      subcategoryId: initialQuery.subcategory || undefined,
      keyword: initialQuery.keyword || undefined,
      sort: initialQuery.sort === 'default' ? undefined : initialQuery.sort,
      page: initialQuery.page,
      size: 16,
    }),
  ])

  const initialCategories: Category[] =
    categoriesResult.status === 'fulfilled' && Array.isArray(categoriesResult.value)
      ? categoriesResult.value
      : []
  const initialData: ProductListResponse | null =
    productsResult.status === 'fulfilled' ? productsResult.value : null
  const initialError: string | null =
    productsResult.status === 'rejected'
      ? productsResult.reason instanceof Error
        ? productsResult.reason.message
        : '상품 목록을 불러오지 못했습니다.'
      : null

  return (
    <section className="mx-auto w-[min(80%,1440px)] py-20 max-lg:w-[92%]">
      <div className="mb-16 max-w-3xl">
        <p className="mb-4 text-xs font-semibold tracking-[0.2em] text-zinc-500">
          THE FULL COLLECTION
        </p>
        <h1 className="text-6xl font-medium tracking-[-0.065em] max-md:text-4xl">
          Everything for a more considered desk.
        </h1>
      </div>
      <Suspense fallback={<ProductGridSkeleton withToolbar />}>
        <ProductGrid
          initialCategories={initialCategories}
          initialData={initialData}
          initialError={initialError}
          initialQueryKey={initialQueryKey}
        />
      </Suspense>
    </section>
  )
}
