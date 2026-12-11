import { connection } from 'next/server'
import { getAllCatalogProducts } from '@/features/products/api'
import { CustomBuilderClient } from '@/features/products/custom-builder-client'
import type { StoreProduct } from '@/lib/store-shared'

export default async function CustomBuilderPage() {
  // 빌드 시 백엔드 미실행 상태의 정적 에러 고착을 막고, 부품 카탈로그는 Data Cache(30초)를 활용합니다.
  await connection()
  let initialProducts: StoreProduct[] | null = null
  let initialError: string | null = null

  try {
    initialProducts = await getAllCatalogProducts()
  } catch (err) {
    initialError = err instanceof Error ? err.message : '부품 목록을 불러오지 못했습니다.'
  }

  return (
    <CustomBuilderClient
      initialError={initialError}
      initialProducts={initialProducts}
    />
  )
}
