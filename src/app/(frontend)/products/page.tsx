import { Suspense } from 'react'
import { ProductGrid, ProductGridSkeleton } from '@/features/products/product-grid'

export default function ProductsPage() {
  return (
    <section className="mx-auto w-[min(80%,1440px)] py-20 max-lg:w-[92%]">
      <div className="mb-12 max-w-3xl">
        <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-zinc-500">
          THE FULL COLLECTION
        </p>
        <h1 className="text-5xl font-medium leading-[1.08] tracking-[-0.05em] max-md:text-3xl">
          당신의 데스크를 완성하는 모든 파츠
        </h1>
        <p className="mt-4 text-sm leading-6 text-zinc-600">
          하우징, 기판, 스위치, 키캡까지 원하는 조합을 한눈에 살펴보세요.
        </p>
      </div>
      <Suspense fallback={<ProductGridSkeleton withToolbar />}>
        <ProductGrid />
      </Suspense>
    </section>
  )
}
