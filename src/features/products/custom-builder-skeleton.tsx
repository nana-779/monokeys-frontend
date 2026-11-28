import { Skeleton } from '@/components/common/skeleton'

/** CustomBuilderPage(AUTO 설문 / MANUAL 조립) 공용 스켈레톤 */
export function CustomBuilderSkeleton({
  mode = 'manual',
  withHeader = false,
}: {
  mode?: 'auto' | 'manual'
  withHeader?: boolean
}) {
  const body =
    mode === 'auto' ? (
      <div
        aria-busy="true"
        aria-label="커스텀 추천 빌더를 불러오는 중입니다"
        className="mx-auto max-w-3xl rounded-2xl border border-zinc-200 bg-white p-10 shadow-sm"
        role="status"
      >
        <div className="mb-6 flex items-center justify-between">
          <Skeleton className="h-3.5 w-28" tone="strong" />
          <Skeleton className="h-3.5 w-20" />
        </div>
        <Skeleton className="mb-8 h-1 w-full rounded-full" tone="strong" />
        <Skeleton className="mb-6 h-8 w-3/4" tone="strong" />
        <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          {[0, 1, 2, 3].map((idx) => (
            <div className="space-y-2.5 rounded-xl border border-zinc-200 p-5" key={idx}>
              <Skeleton className="h-5 w-2/3" tone="strong" />
              <Skeleton className="h-3.5 w-full" />
            </div>
          ))}
        </div>
        <div className="mt-10 flex items-center justify-between border-t border-zinc-100 pt-6">
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-10 w-36 rounded-full" tone="strong" />
        </div>
      </div>
    ) : (
      <div
        aria-busy="true"
        aria-label="커스텀 부품 목록을 불러오는 중입니다"
        className="grid grid-cols-[1fr_360px] gap-10 max-lg:grid-cols-1"
        role="status"
      >
        <div>
          <div className="mb-6 grid grid-cols-4 gap-2 max-sm:grid-cols-2">
            {[0, 1, 2, 3].map((step) => (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3.5" key={step}>
                <Skeleton className="h-3.5 w-20" tone="strong" />
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
          <Skeleton className="mb-6 h-10 w-full rounded-lg" />
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-2 max-sm:grid-cols-1">
            {[0, 1, 2, 3, 4, 5].map((card) => (
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white" key={card}>
                <Skeleton className="aspect-video w-full rounded-none" />
                <div className="space-y-2 p-4">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-4 w-3/4" tone="strong" />
                  <Skeleton className="h-3.5 w-1/3" tone="strong" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="h-fit rounded-2xl border border-zinc-200 bg-zinc-50 p-6">
          <Skeleton className="mb-5 h-5 w-32" tone="strong" />
          <div className="space-y-4">
            {[0, 1, 2, 3].map((row) => (
              <div className="flex items-center justify-between gap-4" key={row}>
                <Skeleton className="h-4 w-2/3" tone="strong" />
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </div>
          <div className="mt-6 border-t border-zinc-200 pt-5">
            <div className="flex items-baseline justify-between">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-7 w-28" tone="strong" />
            </div>
            <Skeleton className="mt-6 h-11 w-full rounded-md" tone="strong" />
          </div>
        </div>
      </div>
    )

  if (!withHeader) return body

  return (
    <section className="mx-auto w-[min(80%,1440px)] py-14 max-lg:w-[92%]">
      <div className="mb-12 flex flex-col items-center border-b border-zinc-200 pb-8 text-center">
        <Skeleton className="mb-3 h-3 w-28" />
        <Skeleton className="h-12 w-96 max-w-full" tone="strong" />
        <Skeleton className="mt-4 h-4 w-80 max-w-full" />
        <Skeleton className="mt-8 h-10 w-80 max-w-full rounded-full" />
      </div>
      {body}
    </section>
  )
}
