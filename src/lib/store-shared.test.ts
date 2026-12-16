import assert from 'node:assert/strict'
import test from 'node:test'
import { isOptimizableImageSrc } from './store-shared'

test('S3 상품 이미지, Unsplash, API 업로드 경로와 로컬 루트 경로는 최적화를 허용한다', () => {
  assert.equal(
    isOptimizableImageSrc(
      'https://monokeys-uploads-2026.s3.ap-northeast-2.amazonaws.com/uploads/products/sample.jpg',
      'production',
    ),
    true,
  )
  assert.equal(
    isOptimizableImageSrc(
      'https://images.unsplash.com/photo-1511467687858-23d96c32e4ae?auto=format&fit=crop&w=900&q=80',
      'production',
    ),
    true,
  )
  assert.equal(
    isOptimizableImageSrc('https://api.monokeys.xyz/uploads/products/sample.webp', 'production'),
    true,
  )
  assert.equal(isOptimizableImageSrc('/images/hero.png', 'production'), true)
})

test('로컬 백엔드 경로는 비운영 환경에서만 최적화를 허용한다', () => {
  assert.equal(
    isOptimizableImageSrc('http://localhost:8080/uploads/products/a.jpg', 'development'),
    true,
  )
  assert.equal(
    isOptimizableImageSrc('http://localhost:8080/uploads/products/a.jpg', 'production'),
    false,
  )
})

test('미등록 도메인, data URL, 쿼리 포함 S3 경로는 unoptimized 폴백(false)으로 안전 처리한다', () => {
  assert.equal(isOptimizableImageSrc('https://example.com/photo.jpg', 'production'), false)
  assert.equal(isOptimizableImageSrc('data:image/png;base64,AAAA', 'production'), false)
  assert.equal(
    isOptimizableImageSrc(
      'https://monokeys-uploads-2026.s3.ap-northeast-2.amazonaws.com/uploads/products/sample.jpg?v=1',
      'production',
    ),
    false,
  )
  assert.equal(isOptimizableImageSrc('//cdn.example.com/photo.jpg', 'production'), false)
  assert.equal(isOptimizableImageSrc('/icon.svg', 'production'), false)
  assert.equal(
    isOptimizableImageSrc(
      'https://monokeys-uploads-2026.s3.ap-northeast-2.amazonaws.com/uploads/products/logo.svg',
      'production',
    ),
    false,
  )
  assert.equal(
    isOptimizableImageSrc('https://images.unsplash.com/vector.SVG?auto=format', 'production'),
    false,
  )
  assert.equal(isOptimizableImageSrc('', 'production'), false)
})
