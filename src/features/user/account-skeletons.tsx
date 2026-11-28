import { Skeleton } from '@/components/common/skeleton'

/** 마이페이지 메뉴 목록 스켈레톤 */
export function MyPageMenuSkeleton({ withTitle = false }: { withTitle?: boolean }) {
  return (
    <div aria-busy="true" aria-label="마이페이지를 불러오는 중입니다" role="status">
      {withTitle && <Skeleton className="mx-auto mb-8 h-11 w-44" tone="strong" />}
      <Skeleton className="mx-auto mb-6 h-5 w-40" />
      <div className="grid gap-4">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-9" key={idx}>
            <Skeleton className="h-4 w-28" tone={idx < 2 ? 'strong' : 'soft'} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** 회원정보 수정 / 비밀번호 변경 폼 스켈레톤 */
export function ProfilePageSkeleton({ withTitle = false }: { withTitle?: boolean }) {
  return (
    <div aria-busy="true" aria-label="회원 정보를 불러오는 중입니다" role="status">
      {withTitle && <Skeleton className="mx-auto mb-8 h-11 w-52" tone="strong" />}
      <div className="grid gap-6">
        <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-9">
          <Skeleton className="h-6 w-32" tone="strong" />
          {[0, 1, 2, 3].map((field) => (
            <div className="space-y-2" key={field}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-12 w-full rounded-md" />
            </div>
          ))}
          <Skeleton className="h-12 w-full rounded-md" tone="strong" />
        </div>
        <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-9">
          <Skeleton className="h-6 w-36" tone="strong" />
          {[0, 1].map((field) => (
            <div className="space-y-2" key={field}>
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-12 w-full rounded-md" />
            </div>
          ))}
          <Skeleton className="h-12 w-full rounded-md" tone="strong" />
        </div>
      </div>
    </div>
  )
}

/** 회원탈퇴 폼 스켈레톤 */
export function DeleteAccountSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="회원탈퇴 화면을 불러오는 중입니다"
      className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-9"
      role="status"
    >
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-12 w-full rounded-md" />
      </div>
      <Skeleton className="h-12 w-full rounded-md" tone="strong" />
    </div>
  )
}
