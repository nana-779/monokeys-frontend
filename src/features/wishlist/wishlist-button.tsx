'use client'

import { useWishlistProduct } from './wishlist-provider'

export function WishlistButton({ productId, productName }: {
  productId: number
  productName: string
}) {
  const { busy, retry, wishlisted, click } = useWishlistProduct(productId)
  const action = retry ? '찜 상태 다시 확인' : wishlisted ? '찜 해제' : '찜하기'

  return (
    <button
      type="button"
      aria-label={`${productName} ${retry ? action : '찜'}`}
      aria-pressed={wishlisted}
      aria-busy={busy}
      title={action}
      disabled={busy}
      onClick={click}
      className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full border border-zinc-300 bg-white text-zinc-800 shadow-none transition hover:border-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950 disabled:cursor-wait disabled:opacity-70"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4"
        fill={wishlisted ? '#EF4444' : 'none'}
        stroke={wishlisted ? '#EF4444' : 'currentColor'}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
      </svg>
      {retry && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 text-[10px] font-bold text-red-700">!</span>}
    </button>
  )
}