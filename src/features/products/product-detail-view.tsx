"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { CloseIcon, MinusIcon, PlusIcon } from "@/components/icons";
import { ProductDetailSkeleton } from "@/components/common/skeleton";
import { StoreImage } from "@/components/common/store-image";
import { useCart } from "@/features/cart/cart-provider";
import { ProductDetailStory } from "@/features/products/product-detail-story";
import { WishlistButton } from "@/features/wishlist/wishlist-button";
import { getWishlistProductId } from "@/features/wishlist/wishlist-store";

// 일반 상품 상세 진입 시 2,100줄대 커스텀 키캡 캔버스 에디터 번들을 분리해 초기 JS 부담을 줄입니다.
const CustomKeycapEditorView = dynamic(
  () =>
    import("@/features/products/custom-keycap-editor-view").then(
      (mod) => mod.CustomKeycapEditorView,
    ),
  {
    loading: () => <ProductDetailSkeleton embedded />,
  },
);
import {
  getCategoryDisplayName,
  getProductSummarySpecs,
  isMountedKeycapPreview,
  MOUNTED_KEYCAP_PREVIEW_BADGE,
  MOUNTED_KEYCAP_PREVIEW_NOTE,
} from "@/features/products/product-specs";
import {
  formatPrice,
  isProductSoldOut,
  mediaFrom,
  type StoreProduct,
} from "@/lib/store-shared";

interface ProductDetailViewProps {
  product: StoreProduct;
}

export function ProductDetailView({ product }: ProductDetailViewProps) {
  if (product.categoryId === "keycap-custom") {
    return <CustomKeycapEditorView product={product} />;
  }

  return <StandardProductDetailView product={product} />;
}

function StandardProductDetailView({ product }: ProductDetailViewProps) {
  const { addItem } = useCart();
  const wishlistProductId = getWishlistProductId(product);

  // 갤러리 이미지 세트 (images 우선, 비어 있을 경우 galleryImages fallback)
  const rawImages = product.images.length
    ? product.images.map(mediaFrom).filter((image) => Boolean(image?.url))
    : (product.galleryImages || []).map((url, index) => ({
      id: index + 1,
      url,
      alt: product.name,
      imageRole: null,
    }));

  const images = rawImages.map((image, index) => ({
    id: image?.id ?? index + 1,
    url: image!.url as string,
    alt: image?.alt || `${product.name} 이미지 ${index + 1}`,
    imageRole: image?.imageRole ?? null,
  }));

  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const safeImageIndex =
    images.length > 0 ? selectedImageIndex % images.length : 0;
  const currentImage = images[safeImageIndex];
  const isMountedPreview = isMountedKeycapPreview(product, currentImage);
  const categoryName = getCategoryDisplayName(product);
  const summarySpecs = getProductSummarySpecs(product);

  useEffect(() => {
    if (!zoomOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setZoomOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [zoomOpen]);

  const handlePrevImage = () => {
    if (images.length <= 1) return;
    setSelectedImageIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  const handleNextImage = () => {
    if (images.length <= 1) return;
    setSelectedImageIndex((prev) => (prev + 1) % images.length);
  };

  // 단일 상품 가격
  const unitPrice = product.basePrice;

  // 수량
  const [quantity, setQuantity] = useState(1);
  // 장바구니 담기 요청 중인지 ("담는 중..." 표시·버튼 잠금용)
  const [adding, setAdding] = useState(false);
  // 연타 차단용: state는 다음 화면 갱신 때 바뀌어 아주 빠른 두 번째 클릭을 못 막으므로, 즉시 바뀌는 ref로 막음
  const addingRef = useRef(false);

  // 품절 상태
  const isSoldOut = isProductSoldOut(product);

  // 수량 조절
  const handleDecreaseQuantity = () => {
    setQuantity((prev) => Math.max(1, prev - 1));
  };

  const handleIncreaseQuantity = () => {
    if (quantity >= product.stockQuantity) {
      alert(`최대 주문 가능 수량은 ${product.stockQuantity}개입니다.`);
      return;
    }
    setQuantity((prev) => prev + 1);
  };

  // 장바구니 담기: 요청 중에는 다시 누를 수 없고, 끝나면(성공·실패 모두) 버튼을 원래대로 되돌림
  const handleAddToCart = async () => {
    if (addingRef.current) return;
    if (isSoldOut) {
      alert("현재 품절되어 장바구니에 담을 수 없습니다.");
      return;
    }

    addingRef.current = true;
    setAdding(true);
    try {
      await addItem({
        productId: String(product.id),
        slug: product.slug,
        name: product.name,
        image: currentImage?.url ?? undefined,
        unitPrice,
        shippingFee: product.shippingFee,
        quantity,
        stockQuantity: product.stockQuantity,
        totalStockQuantity: product.stockQuantity,
      });
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  };

  return (
    <>
      <nav
        aria-label="상품 탐색 경로"
        className="mb-8 flex flex-wrap items-center gap-2 text-xs text-zinc-500"
      >
        <Link className="transition hover:text-zinc-950" href="/products">
          전체 상품
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          className="transition hover:text-zinc-950"
          href={`/products?category=${product.category}`}
        >
          {categoryName}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="truncate font-medium text-zinc-900">{product.name}</span>
      </nav>

      <div className="grid grid-cols-[1.25fr_.75fr] gap-16 max-lg:grid-cols-1">
        {/* 좌측: 메인 이미지 & 갤러리 썸네일 */}
        <div>
          <div className="group relative aspect-square overflow-hidden rounded-xl bg-zinc-100">
            {currentImage?.url ? (
              <button
                aria-label="이미지 크게 보기"
                className="relative h-full w-full cursor-zoom-in text-left"
                onClick={() => setZoomOpen(true)}
                type="button"
              >
                <StoreImage
                  alt={currentImage.alt || product.name}
                  className={`object-cover transition-all duration-300 group-hover:scale-[1.02] ${isSoldOut ? "opacity-60" : ""
                    }`}
                  fetchPriority="high"
                  fill
                  priority
                  sizes="(max-width: 1024px) 92vw, 50vw"
                  src={currentImage.url}
                />
              </button>
            ) : (
              <div className="absolute inset-0 grid place-items-center text-xs tracking-[0.14em] text-zinc-600">
                이미지 준비 중
              </div>
            )}

            {/* 좌우 이미지 전환 버튼 */}
            {images.length > 1 && (
              <>
                <button
                  aria-label="이전 이미지"
                  className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-lg font-medium text-zinc-900 shadow-sm backdrop-blur transition hover:bg-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrevImage();
                  }}
                  type="button"
                >
                  ‹
                </button>
                <button
                  aria-label="다음 이미지"
                  className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-lg font-medium text-zinc-900 shadow-sm backdrop-blur transition hover:bg-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNextImage();
                  }}
                  type="button"
                >
                  ›
                </button>
                <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-zinc-950/75 px-2.5 py-1 text-[11px] font-medium tracking-wider text-white backdrop-blur">
                  {safeImageIndex + 1} / {images.length}
                </span>
              </>
            )}

            {currentImage?.url && (
              <button
                className="absolute bottom-3 right-3 rounded-full bg-white/85 px-3 py-1 text-[11px] font-medium text-zinc-800 shadow-sm backdrop-blur transition hover:bg-white"
                onClick={() => setZoomOpen(true)}
                type="button"
              >
                확대 보기
              </button>
            )}

            {/* 품절 배지 */}
            {isSoldOut && (
              <span className="absolute right-4 top-4 rounded bg-zinc-950 px-3 py-1 text-xs font-semibold tracking-wider text-white">
                품절
              </span>
            )}

            {/* 키캡 마지막 컷 장착 예시 안내 */}
            {isMountedPreview && (
              <div className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-5.5rem)] rounded-lg bg-zinc-950/80 px-3 py-1.5 text-white shadow-sm backdrop-blur">
                <p className="text-[11px] font-semibold tracking-tight">
                  {MOUNTED_KEYCAP_PREVIEW_BADGE}
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-zinc-200">
                  {MOUNTED_KEYCAP_PREVIEW_NOTE}
                </p>
              </div>
            )}
          </div>

          {/* 썸네일 리스트 */}
          {images.length > 1 && (
            <div className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-6">
              {images.slice(0, 8).map((image, index) => {
                const isSelected = safeImageIndex === index;
                const isThumbMountedPreview = isMountedKeycapPreview(
                  product,
                  image,
                );
                return (
                  <button
                    aria-label={`${product.name} ${index + 1}번 이미지${isThumbMountedPreview ? `, ${MOUNTED_KEYCAP_PREVIEW_BADGE}` : ""}`}
                    aria-pressed={isSelected}
                    className={`relative aspect-square overflow-hidden rounded-md bg-zinc-100 transition ${isSelected
                        ? "ring-2 ring-zinc-950 ring-offset-2"
                        : "opacity-70 hover:opacity-100"
                      }`}
                    key={image.id || index}
                    onClick={() => setSelectedImageIndex(index)}
                    type="button"
                  >
                    <StoreImage
                      alt={image.alt || product.name}
                      className="object-cover"
                      fill
                      sizes="15vw"
                      src={image.url}
                    />
                    {isThumbMountedPreview && (
                      <span className="pointer-events-none absolute inset-x-1 bottom-1 rounded bg-zinc-950/80 px-1 py-0.5 text-center text-[10px] font-medium leading-tight text-white">
                        장착 예시
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 우측: 상품 정보 및 주문 컨트롤 */}
        <div className="lg:sticky lg:top-28 lg:self-start">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">
            {product.brand} · {categoryName}
            {product.subCategoryName ? ` · ${product.subCategoryName}` : ""}
          </p>
          <h1 className="mt-4 min-w-0 break-words text-5xl font-medium leading-[1.08] tracking-[-0.05em] max-md:text-3xl">
            {product.name}
          </h1>

          <div className="mt-5 flex items-baseline gap-3">
            <p className="text-2xl font-semibold tracking-[-0.02em]">
              {formatPrice(unitPrice)}
            </p>
          </div>

          <p className="my-7 border-y border-zinc-200 py-6 text-base leading-7 text-zinc-600">
            {product.description}
          </p>

          {/* 수량, 장바구니 담기 및 찜(하트) 버튼 */}
          <div className="flex items-center gap-3">
            <div className="flex h-14 items-center rounded-md border border-zinc-200">
              <button
                aria-label="수량 감소"
                className="h-full px-3 text-zinc-600 hover:text-black disabled:opacity-40"
                disabled={isSoldOut}
                onClick={handleDecreaseQuantity}
                type="button"
              >
                <MinusIcon />
              </button>
              <span className="w-8 text-center text-sm font-medium">
                {quantity}
              </span>
              <button
                aria-label="수량 증가"
                className="h-full px-3 text-zinc-600 hover:text-black disabled:opacity-40"
                disabled={isSoldOut}
                onClick={handleIncreaseQuantity}
                type="button"
              >
                <PlusIcon />
              </button>
            </div>

            <button
              className={`h-14 flex-1 rounded-md px-6 text-base font-semibold tracking-wide transition ${isSoldOut
                  ? "cursor-not-allowed bg-zinc-200 text-zinc-400"
                  : adding
                    ? "cursor-wait bg-zinc-700 text-white"
                    : "bg-zinc-950 text-white hover:bg-zinc-800 active:scale-[0.99]"
                }`}
              disabled={isSoldOut || adding}
              onClick={handleAddToCart}
              type="button"
            >
              {isSoldOut
                ? "품절된 상품입니다"
                : adding
                  ? "담는 중..."
                  : "장바구니 담기"}
            </button>

            {wishlistProductId !== null && (
              <div className="shrink-0 transition duration-200 hover:scale-110 active:scale-90 [&>button]:size-12 [&>button>svg]:size-5">
                <WishlistButton productId={wishlistProductId} productName={product.name} />
              </div>
            )}
          </div>

          {/* 제품 사양 및 상세 정보 */}
          <dl className="mt-10 grid grid-cols-2 gap-y-4 border-t border-zinc-200 pt-7 text-sm">
            {summarySpecs.map((spec) => (
              <div className="contents" key={spec.label}>
                <dt className="text-zinc-500">{spec.label}</dt>
                <dd className="text-right font-medium text-zinc-900">
                  {spec.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* 하단 스크롤 상세 콘텐츠 */}
      <ProductDetailStory galleryImages={images} product={product} />

      {/* 이미지 확대 라이트박스 모달 */}
      {zoomOpen && currentImage?.url && (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/90 p-6 backdrop-blur-sm"
          onClick={() => setZoomOpen(false)}
          role="dialog"
        >
          <button
            aria-label="확대 창 닫기"
            className="absolute right-6 top-6 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            onClick={() => setZoomOpen(false)}
            type="button"
          >
            <CloseIcon className="h-5 w-5" />
          </button>

          <div
            className="relative flex max-h-[85vh] w-full max-w-4xl flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-square w-full max-w-170 overflow-hidden rounded-2xl bg-zinc-900">
              <StoreImage
                alt={currentImage.alt || product.name}
                className="object-contain"
                fill
                sizes="90vw"
                src={currentImage.url}
              />

              {images.length > 1 && (
                <>
                  <button
                    aria-label="이전 이미지"
                    className="absolute left-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-xl font-medium text-zinc-900 shadow transition hover:bg-white"
                    onClick={handlePrevImage}
                    type="button"
                  >
                    ‹
                  </button>
                  <button
                    aria-label="다음 이미지"
                    className="absolute right-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-xl font-medium text-zinc-900 shadow transition hover:bg-white"
                    onClick={handleNextImage}
                    type="button"
                  >
                    ›
                  </button>
                </>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs text-zinc-300">
              <span className="font-medium text-white">{product.name}</span>
              {images.length > 1 && (
                <span className="rounded-full bg-white/10 px-3 py-1">
                  {safeImageIndex + 1} / {images.length}
                </span>
              )}
              {isMountedPreview && (
                <span className="rounded-full bg-white/15 px-3 py-1 text-zinc-100">
                  {MOUNTED_KEYCAP_PREVIEW_BADGE} · {MOUNTED_KEYCAP_PREVIEW_NOTE}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}