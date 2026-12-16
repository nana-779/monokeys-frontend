import Image, { type ImageProps } from 'next/image'
import { isOptimizableImageSrc } from '@/lib/store-shared'

/**
 * 허용된 이미지 출처(S3, Unsplash, API 업로드 경로)는 Next.js 이미지 최적화를 적용하고,
 * 미등록 외부 URL이나 data URL 등은 unoptimized로 폴백해 페이지 렌더링 오류를 방지합니다.
 */
export function StoreImage({ src, unoptimized, ...props }: ImageProps) {
  const canOptimize = typeof src === 'string' ? isOptimizableImageSrc(src) : true
  return <Image src={src} unoptimized={unoptimized ?? !canOptimize} {...props} />
}
