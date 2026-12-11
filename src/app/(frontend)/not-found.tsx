import Link from 'next/link'

/**
 * Custom not-found page for the frontend.
 * This renders when `notFound()` is called from any page in the (frontend) route group.
 *
 * Customize this component to match your app's design and provide helpful navigation.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[55vh] max-w-2xl flex-col items-center justify-center px-8 py-20 text-center">
      <p className="text-xs font-semibold tracking-[0.2em] text-zinc-400">404 NOT FOUND</p>
      <h1 className="mt-3 text-3xl font-medium tracking-[-0.04em] text-zinc-950">
        페이지를 찾을 수 없습니다
      </h1>
      <p className="mt-4 text-sm leading-6 text-zinc-600">
        요청하신 페이지가 존재하지 않거나 주소가 변경되었습니다.
      </p>
      <div className="mt-8 flex items-center gap-3">
        <Link
          className="rounded-full bg-zinc-950 px-6 py-2.5 text-xs font-semibold tracking-wide text-white transition hover:bg-zinc-800"
          href="/"
        >
          홈으로 돌아가기
        </Link>
        <Link
          className="rounded-full border border-zinc-300 bg-white px-6 py-2.5 text-xs font-semibold tracking-wide text-zinc-800 transition hover:border-zinc-950"
          href="/products"
        >
          전체 상품 보기
        </Link>
      </div>
    </main>
  )
}
