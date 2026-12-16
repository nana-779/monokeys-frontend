import Link from 'next/link'
import { StoreImage } from '@/components/common/store-image'
import { WishlistButton } from '@/features/wishlist/wishlist-button'
import { getWishlistProductId } from '@/features/wishlist/wishlist-store'
import { formatPrice, isProductSoldOut, mediaFrom, type StoreProduct } from '@/lib/store-shared'

export function ProductCard({
  product,
  priority = false,
  fetchPriority,
}: {
  product: StoreProduct
  priority?: boolean
  fetchPriority?: 'high' | 'low' | 'auto'
}) {
  const image = mediaFrom(product.images[0])
  const isSoldOut = isProductSoldOut(product)
  const wishlistProductId = getWishlistProductId(product)
  const soldOutOpacity = isSoldOut ? ' opacity-80' : ''

  return (
    <div className="relative flex aspect-4/5 min-w-0 flex-col overflow-hidden rounded-xl bg-zinc-100 transition">
      {/* 이미지 영역 */}
      <Link
        aria-label={product.name}
        className={`group/image relative block min-h-0 flex-1 overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-950${soldOutOpacity}`}
        href={`/products/${product.id}`}
      >
        {image?.url ? (
          <StoreImage
            alt={image.alt || product.name}
            className="object-cover transition duration-700 group-hover/image:scale-[1.035] group-active/image:scale-[0.995]"
            fetchPriority={fetchPriority}
            fill
            priority={priority}
            sizes="(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 25vw"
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
      </Link>

      {/* 하단 정보 영역 */}
      <div className="flex min-h-24 flex-col justify-end gap-1 px-4 py-3 sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-2">
          {/* 하트 영역 */}
          {wishlistProductId !== null && (
            <div className="shrink-0 transition duration-200 hover:scale-110 active:scale-95">
              <WishlistButton productId={wishlistProductId} productName={product.name} />
            </div>
          )}

          {/* 상품명 영역 */}
          <h3 className="min-w-0 flex-1 text-sm font-medium tracking-tight" title={product.name}>
            <Link
              className={`group/title block max-w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950${soldOutOpacity}`}
              href={`/products/${product.id}`}
            >
              <span className="block truncate origin-center transition duration-200 group-hover/title:scale-[1.025] group-active/title:scale-[0.975]">
                {product.name}
              </span>
            </Link>
          </h3>
        </div>

        <Link
          className={`group/meta flex min-w-0 items-baseline justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950${soldOutOpacity}`}
          href={`/products/${product.id}`}
        >
          <p className="truncate origin-left text-[11px] text-zinc-600 transition duration-200">
            {product.brand}
            {product.subCategoryName ? ` · ${product.subCategoryName}` : ''}
          </p>
          <span className="shrink-0 origin-right text-sm font-medium transition duration-200">
            {formatPrice(product.basePrice)}
          </span>
        </Link>
      </div>
    </div>
  )
}