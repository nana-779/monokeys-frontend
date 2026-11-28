import { Skeleton } from '@/components/common/skeleton'

export default function CheckoutLoading() {
  return (
    <section
      aria-busy="true"
      aria-label="주문 결제 화면을 불러오는 중입니다"
      className="mx-auto w-[min(80%,1200px)] py-20 max-lg:w-[92%]"
      role="status"
    >
      <div className="grid grid-cols-[1fr_.75fr] gap-16 max-lg:grid-cols-1">
        <div>
          <Skeleton className="mb-4 h-3.5 w-24" />
          <Skeleton className="mb-12 h-12 w-80 max-w-full" tone="strong" />
          <div className="space-y-6">
            {[0, 1, 2, 3].map((field) => (
              <div className="space-y-2" key={field}>
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-14 w-full rounded-md" />
              </div>
            ))}
          </div>
          <div className="mt-10 rounded-xl border border-zinc-200 p-6">
            <Skeleton className="mb-4 h-6 w-32" tone="strong" />
            <Skeleton className="h-36 w-full rounded-lg" />
          </div>
        </div>

        <div className="h-fit rounded-xl bg-zinc-100 p-7">
          <Skeleton className="h-6 w-36" tone="strong" />
          <div className="my-6 space-y-4 border-y border-zinc-200 py-4">
            {[0, 1].map((row) => (
              <div className="flex items-start gap-4" key={row}>
                <Skeleton className="size-16 shrink-0 rounded-md" tone="strong" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" tone="strong" />
                  <Skeleton className="h-3.5 w-20" tone="strong" />
                </div>
                <Skeleton className="h-4 w-16" tone="strong" />
              </div>
            ))}
          </div>
          <Skeleton className="mt-7 h-14 w-full rounded-md" tone="strong" />
        </div>
      </div>
    </section>
  )
}
