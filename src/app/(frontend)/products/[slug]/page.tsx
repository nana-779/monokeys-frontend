import { cache } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackendErrorState } from '@/components/common/backend-error-state'
import { getProductById } from '@/features/products/api'
import { ProductDetailView } from '@/features/products/product-detail-view'
import { ApiRequestError } from '@/lib/api-client'
import { formatPrice, mediaFrom, type StoreProduct } from '@/lib/store-shared'

// 같은 서버 렌더링 요청에서 generateMetadata와 페이지 본문이 상품 단건 조회를 1회만 공유합니다.
const loadProductDetail = cache(async (slug: string): Promise<StoreProduct> => {
  return await getProductById(slug)
})

function resolveMetadataImage(product: StoreProduct): string | undefined {
  const firstMedia = product.images.length ? mediaFrom(product.images[0]) : null
  return firstMedia?.url || product.galleryImages?.[0] || undefined
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  try {
    const product = await loadProductDetail(slug)
    const title = `${product.name} | MONO / KEYS`
    const trimmedDesc = product.description?.trim()
    const summaryFallback = [
      product.brand,
      product.subCategoryName,
      formatPrice(product.basePrice),
    ]
      .filter(Boolean)
      .join(' · ')
    const description = trimmedDesc || summaryFallback
    const imageUrl = resolveMetadataImage(product)

    return {
      title,
      description,
      openGraph: {
        title,
        description,
        images: imageUrl ? [{ url: imageUrl, alt: product.name }] : undefined,
      },
      twitter: imageUrl
        ? {
            card: 'summary_large_image',
            title,
            description,
            images: [imageUrl],
          }
        : undefined,
    }
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) {
      return {
        title: '상품을 찾을 수 없습니다 | MONO / KEYS',
        description: '요청하신 상품 정보를 찾을 수 없습니다. MONO / KEYS 스토어에서 다른 커스텀 키보드 파츠를 확인해 보세요.',
      }
    }
    return {
      title: '상품 상세 | MONO / KEYS',
      description: '기판, 스위치, 키캡과 액세서리로 완성하는 나만의 키보드. MONO / KEYS 상품 상세 페이지입니다.',
    }
  }
}

export default async function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  let product: StoreProduct | null = null
  let backendError: string | null = null

  try {
    product = await loadProductDetail(slug)
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) {
      notFound()
    }
    backendError = err instanceof Error ? err.message : '알 수 없는 네트워크/서버 오류'
  }

  if (backendError) {
    return (
      <section className="mx-auto w-[min(80%,1440px)] py-16 max-lg:w-[92%]">
        <BackendErrorState
          message={backendError}
          title="상품 정보를 불러오지 못했습니다"
        />
        <div className="mt-6 text-center">
          <Link
            className="text-xs font-semibold tracking-wider text-zinc-500 underline underline-offset-4 hover:text-zinc-950"
            href="/products"
          >
            전체 상품 목록으로 돌아가기
          </Link>
        </div>
      </section>
    )
  }

  if (!product) notFound()

  return (
    <section className="mx-auto w-[min(80%,1440px)] py-10 max-lg:w-[92%]">
      <ProductDetailView product={product} />
    </section>
  )
}
