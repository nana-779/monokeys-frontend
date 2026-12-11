import { ProfilePageSkeleton } from '@/features/user/account-skeletons'

export default function ProfileLoading() {
  return (
    <section className="mx-auto w-[min(92%,560px)] py-14 sm:py-20">
      <ProfilePageSkeleton withTitle />
    </section>
  )
}
