import type { HTMLAttributes } from 'react'

type SkeletonProps = HTMLAttributes<HTMLDivElement> & {
  tone?: 'soft' | 'strong'
}

/**
 * MONO / KEYS 공통 Shimmer 스켈레톤 프리미티브입니다.
 * 실제 레이아웃의 크기·모서리를 1:1로 맞춰 CLS(화면 튐)를 최소화합니다.
 */
export function Skeleton({ tone = 'soft', className = '', ...props }: SkeletonProps) {
  const toneClass = tone === 'strong' ? 'mk-skeleton-strong' : 'mk-skeleton'
  return <div aria-hidden="true" className={`${toneClass} rounded ${className}`.trim()} {...props} />
}

/** ProductCard(aspect-[4/5], bg-zinc-100)와 동일한 비율·구조의 상품 카드 스켈레톤 */
export function ProductCardSkeleton() {
  return (
    <div className="flex aspect-[4/5] flex-col overflow-hidden bg-zinc-100">
      <Skeleton className="min-h-0 w-full flex-1 rounded-none" tone="strong" />
      <div className="flex min-h-24 items-end justify-between gap-4 px-5 py-5">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-4 w-3/4 rounded" tone="strong" />
          <Skeleton className="h-3 w-1/3 rounded" tone="strong" />
        </div>
        <Skeleton className="h-4 w-16 shrink-0 rounded" tone="strong" />
      </div>
    </div>
  )
}

/** HomePage(히어로 배너 + Best sellers 3열 + 카테고리 3열) 1:1 스켈레톤 */
export function HomePageSkeleton() {
  return (
    <div aria-busy="true" aria-label="스토어 메인 화면을 불러오는 중입니다" role="status">
      <section className="mx-auto w-[min(80%,1440px)] py-8 max-lg:w-[92%]">
        <div className="relative min-h-155 overflow-hidden rounded-xl bg-zinc-100 max-md:min-h-130">
          <Skeleton className="absolute inset-0 rounded-none" />
          <div className="absolute inset-x-0 bottom-0 space-y-5 p-12 max-md:p-7">
            <Skeleton className="h-3 w-40 rounded" tone="strong" />
            <Skeleton className="h-14 w-96 max-w-full rounded-md" tone="strong" />
            <Skeleton className="h-5 w-80 max-w-full rounded" tone="strong" />
            <Skeleton className="mt-3 h-11 w-44 rounded-full" tone="strong" />
          </div>
        </div>
      </section>

      <section className="mx-auto w-[min(80%,1440px)] py-24 max-lg:w-[92%]">
        <div className="mb-10 flex items-end justify-between">
          <div className="space-y-3">
            <Skeleton className="h-3 w-36 rounded" />
            <Skeleton className="h-10 w-52 rounded" tone="strong" />
          </div>
          <Skeleton className="h-4 w-20 rounded" />
        </div>
        <div className="grid grid-cols-3 gap-7 max-lg:grid-cols-2 max-sm:grid-cols-1">
          {[0, 1, 2].map((idx) => (
            <ProductCardSkeleton key={idx} />
          ))}
        </div>
      </section>

      <section className="bg-zinc-100 py-24">
        <div className="mx-auto w-[min(80%,1440px)] max-lg:w-[92%]">
          <Skeleton className="mb-3 h-3 w-40 rounded" />
          <Skeleton className="mb-12 h-10 w-60 rounded" tone="strong" />
          <div className="grid grid-cols-4 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {[0, 1, 2, 3].map((idx) => (
              <div
                className="flex aspect-4/5 flex-col justify-between rounded-xl bg-white p-7 shadow-[0_16px_40px_rgba(0,0,0,0.035)]"
                key={idx}
              >
                <Skeleton className="h-3 w-6 rounded" />
                <div className="space-y-3">
                  <Skeleton className="h-7 w-28 rounded" tone="strong" />
                  <Skeleton className="h-4 w-3/4 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

/** ProductDetailView와 1:1로 맞춘 상품 상세(일반/커스텀 공용) 스켈레톤 */
export function ProductDetailSkeleton({ embedded = false }: { embedded?: boolean } = {}) {
  const grid = (
    <div
      aria-busy={embedded ? 'true' : undefined}
      aria-label={embedded ? '커스텀 키캡 에디터를 불러오는 중입니다' : undefined}
      className="grid grid-cols-[1.25fr_.75fr] gap-16 max-lg:grid-cols-1"
      role={embedded ? 'status' : undefined}
    >
      <div>
        <Skeleton className="aspect-square w-full rounded-xl" />
        <div className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-6">
          {[0, 1, 2, 3].map((idx) => (
            <Skeleton className="aspect-square w-full rounded-md" key={idx} />
          ))}
        </div>
      </div>

      <div className="space-y-6 lg:sticky lg:top-28 lg:self-start">
        <Skeleton className="h-3.5 w-32 rounded" />
        <Skeleton className="h-12 w-4/5 rounded" tone="strong" />
        <Skeleton className="h-8 w-32 rounded" tone="strong" />
        <div className="space-y-2.5 border-y border-zinc-200 py-6">
          <Skeleton className="h-4 w-full rounded" />
          <Skeleton className="h-4 w-11/12 rounded" />
          <Skeleton className="h-4 w-2/3 rounded" />
        </div>
        <div className="flex gap-3">
          <Skeleton className="h-14 w-28 rounded-md" />
          <Skeleton className="h-14 flex-1 rounded-md" tone="strong" />
        </div>
        <div className="space-y-4 border-t border-zinc-200 pt-7">
          {[0, 1, 2, 3].map((row) => (
            <div className="flex items-center justify-between" key={row}>
              <Skeleton className="h-4 w-20 rounded" />
              <Skeleton className="h-4 w-28 rounded" tone="strong" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  if (embedded) return grid

  return (
    <section
      aria-busy="true"
      aria-label="상품 상세 정보를 불러오는 중입니다"
      className="mx-auto w-[min(80%,1440px)] py-10 max-lg:w-[92%]"
      role="status"
    >
      {grid}
    </section>
  )
}
