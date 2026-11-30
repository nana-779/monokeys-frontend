import { Skeleton } from '@/components/common/skeleton'

/** 주문 목록(MyOrderList) 1:1 스켈레톤 */
export function MyOrderListSkeleton({ withPageHeader = false }: { withPageHeader?: boolean }) {
  const list = (
    <div aria-busy="true" aria-label="주문 목록을 불러오는 중입니다" className="space-y-3" role="status">
      <ul className="divide-y divide-neutral-300 border-y border-neutral-300">
        {[0, 1, 2].map((idx) => (
          <li className="space-y-3 px-2 py-4" key={idx}>
            <div className="flex items-center gap-3">
              <Skeleton className="h-4 w-20" tone="strong" />
              <Skeleton className="h-4 w-44 max-w-full" />
            </div>
            <div className="grid grid-cols-2 items-center gap-x-3 gap-y-3 sm:grid-cols-[1fr_1fr_6rem_7rem] lg:grid-cols-[minmax(0,1fr)_6rem_5rem_6rem_7rem]">
              <div className="col-span-full flex items-center gap-8 lg:col-span-1">
                <Skeleton className="size-16 shrink-0 rounded-sm" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-48 max-w-full" tone="strong" />
                  <Skeleton className="h-3.5 w-24" />
                </div>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <Skeleton className="h-3 w-14" />
                <Skeleton className="h-4 w-20" tone="strong" />
              </div>
              <div className="flex justify-center">
                <Skeleton className="h-4 w-16" />
              </div>
              <div className="flex justify-center">
                <Skeleton className="h-9 w-24 rounded-md" />
              </div>
              <div className="flex justify-center">
                <Skeleton className="h-9 w-24 rounded-md" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )

  if (!withPageHeader) return list

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <Skeleton className="mb-2 h-3.5 w-32" />
      <Skeleton className="mb-6 h-9 w-36" tone="strong" />
      <div className="mb-5 flex gap-2">
        <Skeleton className="h-8 w-20 rounded-md" tone="strong" />
        <Skeleton className="h-8 w-20 rounded-md" />
        <Skeleton className="h-8 w-16 rounded-md" />
      </div>
      {list}
    </section>
  )
}

/** 주문 상세(OrderDetailPage) 1:1 스켈레톤 */
export function OrderDetailSkeleton({ withPageHeader = false }: { withPageHeader?: boolean }) {
  const card = (
    <div
      aria-busy="true"
      aria-label="주문 상세 정보를 불러오는 중입니다"
      className="space-y-5 rounded-md border border-neutral-200 p-5"
      role="status"
    >
      <div className="space-y-3">
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div className="flex items-center gap-6" key={row}>
            <Skeleton className="h-4 w-20 shrink-0" />
            <Skeleton className="h-4 w-56 max-w-full" tone={row === 0 ? 'strong' : 'soft'} />
          </div>
        ))}
      </div>
      <div className="space-y-3 border-t border-neutral-200 pt-4">
        <Skeleton className="h-4 w-20" tone="strong" />
        {[0, 1].map((item) => (
          <div className="flex items-center gap-3" key={item}>
            <Skeleton className="size-16 shrink-0 rounded-sm" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-44" tone="strong" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )

  if (!withPageHeader) return card

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <Skeleton className="mb-2 h-3.5 w-44" />
      <Skeleton className="mb-6 h-9 w-36" tone="strong" />
      {card}
    </section>
  )
}

/** 환불 신청/내역 페이지 스켈레톤 */
export function RefundPageSkeleton({ withHeader = false }: { withHeader?: boolean }) {
  const card = (
    <div
      aria-busy="true"
      aria-label="취소 및 환불 정보를 불러오는 중입니다"
      className="mx-auto max-w-lg space-y-4 rounded-xl border border-neutral-200 bg-white p-6 text-center"
      role="status"
    >
      <Skeleton className="mx-auto h-5 w-40" tone="strong" />
      <Skeleton className="mx-auto h-4 w-64 max-w-full" />
      <Skeleton className="h-32 w-full rounded-md" />
      <Skeleton className="mx-auto h-10 w-36 rounded-md" tone="strong" />
    </div>
  )

  if (!withHeader) return card

  return (
    <section className="mx-auto w-[92%] max-w-5xl py-10 sm:py-14">
      <div className="mb-6 flex flex-col items-center space-y-2">
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="h-9 w-56" tone="strong" />
      </div>
      {card}
    </section>
  )
}
