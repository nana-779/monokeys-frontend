import Image from 'next/image'
import Link from 'next/link'
import { WishlistButton } from '@/features/wishlist/wishlist-button'
import { getWishlistProductId } from '@/features/wishlist/wishlist-store'
import { formatPrice, isProductSoldOut, mediaFrom, type StoreProduct } from '@/lib/store-shared'

export function ProductCard({
  product,
  priority = false,
}: {
  product: StoreProduct
  priority?: boolean
}) {
  const image = mediaFrom(product.images[0])
  const isSoldOut = isProductSoldOut(product)
  const wishlistProductId = getWishlistProductId(product)
  const soldOutOpacity = isSoldOut ? ' opacity-80' : ''

  return (
    <div className="group relative flex aspect-[4/5] min-w-0 flex-col overflow-hidden rounded-xl bg-zinc-100 transition">
      <div className={`relative min-h-0 flex-1 overflow-hidden${soldOutOpacity}`}>
        {image?.url ? (
          <Image
            alt={image.alt || product.name}
            className="object-cover transition duration-700 group-hover:scale-[1.035]"
            fill
            priority={priority}
            sizes="(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 20vw"
            src={image.url}
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-xs tracking-[0.14em] text-zinc-400">
            이미지 준비 중
          </div>
        )}
        {isSoldOut && (
          <span className="absolute right-3 top-3 rounded bg-zinc-950 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-white">
            품절
          </span>
        )}
      </div>
      <div className="flex min-h-24 flex-col justify-end gap-1 px-4 py-3 sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-2">
          {wishlistProductId !== null && (
            <WishlistButton productId={wishlistProductId} productName={product.name} />
          )}
          <h3 className="truncate text-sm font-medium tracking-[-0.025em]" title={product.name}>
            {/* 상품 링크는 카드 전체를 덮고, 하트는 링크 위에 별도 버튼으로 둔다. */}
            <Link
              className={`after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-zinc-950${soldOutOpacity}`}
              href={`/products/${product.id}`}
            >
              {product.name}
            </Link>
          </h3>
        </div>
        <div className={`flex min-w-0 items-baseline justify-between gap-2${soldOutOpacity}`}>
          <p className="truncate text-[11px] text-zinc-500">
            {product.brand}
            {product.subCategoryName ? ` · ${product.subCategoryName}` : ''}
          </p>
          <span className="shrink-0 text-sm font-medium">{formatPrice(product.basePrice)}</span>
        </div>
      </div>
    </div>
  )
}
