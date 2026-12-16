import Link from 'next/link'
import { connection } from 'next/server'
import { BackendErrorState } from '@/components/common/backend-error-state'
import { ArrowIcon } from '@/components/icons'
import { ProductCard } from '@/components/common/product-card'
import { StoreImage } from '@/components/common/store-image'
import { getPaginatedProducts } from '@/features/products/api'
import { mediaFrom, type StoreProduct } from '@/lib/store-shared'

const categoryCards = [
  {
    label: 'HOUSING',
    detail: 'CNC 알루미늄부터 원목까지 다양한 바디',
    href: '/products?category=housing',
  },
  {
    label: 'PCB',
    detail: '배열·방식별로 고르는 정밀 기판 (PCB)',
    href: '/products?category=pcb',
  },
  {
    label: 'SWITCHES',
    detail: '손끝에 맞는 타건감과 사운드',
    href: '/products?category=switches',
  },
  {
    label: 'KEYCAPS',
    detail: '소재와 각인으로 완성하는 데스크 무드',
    href: '/products?category=keycaps',
  },
]

export default async function HomePage() {
  // 빌드 시 백엔드 미실행 상태의 정적 에러 고착을 막고, 데이터 요청 자체는 Data Cache(revalidate)를 탑니다.
  await connection()
  let products: StoreProduct[] = []
  let backendError: string | null = null

  try {
    const res = await getPaginatedProducts({ page: 0, size: 3 })
    products = res.content
  } catch (err) {
    backendError = err instanceof Error ? err.message : '알 수 없는 네트워크/서버 오류'
  }

  const hero = products[0]
  const heroImage = hero ? mediaFrom(hero.images[0]) : null

  return (
    <>
      <section className="mx-auto w-[min(80%,1440px)] py-8 max-lg:w-[92%]">
        <div className="relative min-h-155 overflow-hidden rounded-xl bg-zinc-900 max-md:min-h-130">
          {heroImage?.url && (
            <StoreImage
              alt={heroImage.alt || hero.name}
              className="object-cover grayscale"
              fetchPriority="high"
              fill
              loading="eager"
              priority
              sizes="(max-width: 1024px) 92vw, (min-width: 1800px) 1440px, 80vw"
              src={heroImage.url}
            />
          )}
          <div className="absolute inset-0 bg-linear-to-r from-black/75 via-black/35 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-12 text-white max-md:p-7">
            <p className="mb-5 text-xs font-semibold tracking-[0.2em]">DESIGNED FOR THE DESK</p>
            <h1 className="max-w-3xl text-6xl font-medium leading-[1.02] tracking-[-0.055em] max-md:text-4xl">
              집중을 완성하는 데스크 오브제.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-white/80">
              매일의 작업이 기분 좋은 감각이 되도록 정교하게 설계된 하우징, 기판, 스위치,
              키캡을 만나보세요.
            </p>
            <Link
              className="mt-8 inline-flex items-center gap-4 rounded-full bg-white px-6 py-3 text-sm font-semibold text-black transition hover:gap-6"
              href="/products"
            >
              전체 상품 보러가기 <ArrowIcon />
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto w-[min(80%,1440px)] py-24 max-lg:w-[92%]">
        <div className="mb-10 flex items-end justify-between">
          <div>
            <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-zinc-600">
              CURATED ESSENTIALS
            </p>
            <h2 className="text-4xl font-medium tracking-[-0.045em]">베스트셀러</h2>
          </div>
          <Link className="flex items-center gap-3 text-sm font-medium transition hover:text-zinc-600" href="/products">
            전체 보기 <ArrowIcon />
          </Link>
        </div>
        {backendError ? (
          <BackendErrorState
            message={backendError}
            title="상품을 불러오지 못했습니다"
          />
        ) : products.length ? (
          <div className="grid grid-cols-3 gap-7 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {products.slice(0, 3).map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-300 py-24 text-center text-sm text-zinc-600">
            등록된 상품이 없습니다.
          </div>
        )}
      </section>

      <section className="bg-zinc-100 py-24">
        <div className="mx-auto w-[min(80%,1440px)] max-lg:w-[92%]">
          <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-zinc-600">
            SHOP BY CATEGORY
          </p>
          <h2 className="mb-12 text-4xl font-medium tracking-[-0.045em]">카테고리별 보기</h2>
          <div className="grid grid-cols-4 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {categoryCards.map((category, index) => (
              <Link
                className="group flex min-h-56 flex-col rounded-xl bg-white p-7 shadow-[0_16px_40px_rgba(0,0,0,0.035)] transition hover:-translate-y-1"
                href={category.href}
                key={category.label}
              >
                <span className="text-[10px] font-semibold tracking-[0.18em]">0{index + 1}</span>
                <h3 className="mt-3 text-2xl font-medium tracking-[-0.04em]">{category.label}</h3>
                <p className="mt-5 mb-6 break-keep text-sm leading-relaxed text-zinc-600">{category.detail}</p>
                <ArrowIcon className="mt-auto size-5 shrink-0 self-end text-zinc-600 transition-transform group-hover:translate-x-1" />
              </Link>
            ))}
          </div>
        </div>
      </section>
      <footer className="bg-zinc-950 py-16 text-white">
        <div className="mx-auto flex w-[min(80%,1440px)] items-end justify-between max-lg:w-[92%] max-sm:block">
          <div>
            <p className="text-2xl font-semibold tracking-[-0.04em]">MONO / KEYS</p>
            <p className="mt-3 text-sm text-zinc-400">
              집중의 시간을 위한 커스텀 키보드 스튜디오
            </p>
          </div>
          <p className="text-xs tracking-widest text-zinc-400 max-sm:mt-10">© 2026 MONO / KEYS</p>
        </div>
      </footer>
    </>
  )
}
