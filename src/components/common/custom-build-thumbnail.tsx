'use client'

import { useEffect, useMemo, useState } from 'react'
import { BUILD_PART_TYPE_LABELS } from '@/lib/build-parts'

export type CustomBuildThumbnailPart = {
  productId?: number
  name?: string
  productName?: string
  partType?: string | null
  thumbnailUrl?: string | null
}

const SLOT_ORDER: Record<string, number> = {
  HOUSING: 0,
  PCB: 1,
  SWITCH: 2,
  KEYCAP: 3,
}

function normalizeUrl(url?: string | null): string | null {
  const trimmed = url?.trim()
  return trimmed ? trimmed : null
}

function sortPartsForCollage(parts: CustomBuildThumbnailPart[]): CustomBuildThumbnailPart[] {
  return parts
    .map((part, index) => ({ part, index }))
    .sort((a, b) => {
      const rankA = a.part.partType ? (SLOT_ORDER[a.part.partType] ?? 99) : 99
      const rankB = b.part.partType ? (SLOT_ORDER[b.part.partType] ?? 99) : 99
      return rankA !== rankB ? rankA - rankB : a.index - b.index
    })
    .map(({ part }) => part)
}

/**
 * 4개 부품 조합 커스텀 빌드의 대표 썸네일을 렌더링합니다.
 * 유효한 부품 이미지가 2개 이상이면 2x2 콜라주(하우징·기판·스위치·키캡),
 * 1개 이하이면 대표/단일 썸네일 또는 빈 상태 폴백을 표시합니다.
 */
export function CustomBuildThumbnail({
  parts,
  fallbackUrl,
  alt,
  className = '',
  id,
  loading = 'lazy',
}: {
  parts?: CustomBuildThumbnailPart[]
  fallbackUrl?: string | null
  alt: string
  className?: string
  id?: string
  loading?: 'lazy' | 'eager'
}) {
  const orderedSlots = useMemo(() => sortPartsForCollage(parts ?? []).slice(0, 4), [parts])
  const signature = useMemo(
    () => [fallbackUrl ?? '', ...orderedSlots.map((slot) => slot.thumbnailUrl ?? '')].join('|'),
    [fallbackUrl, orderedSlots],
  )
  const [failedUrls, setFailedUrls] = useState<string[]>([])

  useEffect(() => {
    setFailedUrls([])
  }, [signature])

  const failedSet = useMemo(() => new Set(failedUrls), [failedUrls])
  const markFailed = (url: string) => {
    setFailedUrls((prev) => (prev.includes(url) ? prev : [...prev, url]))
  }

  const validSlotImages = orderedSlots
    .map((slot) => normalizeUrl(slot.thumbnailUrl))
    .filter((url): url is string => Boolean(url && !failedSet.has(url)))

  if (validSlotImages.length >= 2) {
    return (
      <div
        id={id}
        role="img"
        aria-label={alt}
        className={`grid grid-cols-2 grid-rows-2 gap-px overflow-hidden bg-zinc-200 ${className}`}
      >
        {orderedSlots.map((slot, idx) => {
          const url = normalizeUrl(slot.thumbnailUrl)
          const partLabel = slot.partType ? (BUILD_PART_TYPE_LABELS[slot.partType] || slot.partType) : '부품'
          const partName = slot.productName || slot.name || partLabel
          const usable = Boolean(url && !failedSet.has(url))
          return (
            <div
              key={`${slot.partType ?? 'PART'}-${slot.productId ?? idx}`}
              className="min-h-0 min-w-0 overflow-hidden bg-white"
              title={`${partLabel}: ${partName}`}
            >
              {usable && url ? (
                <img
                  src={url}
                  alt={partName}
                  className="size-full object-cover"
                  decoding="async"
                  loading={loading}
                  onError={() => markFailed(url)}
                />
              ) : (
                <div className="grid size-full place-items-center bg-zinc-100 text-[9px] font-medium text-zinc-400">
                  {partLabel}
                </div>
              )}
            </div>
          )
        })}
      </div>
    )
  }

  const singleUrl =
    validSlotImages[0] ??
    (() => {
      const normalizedFallback = normalizeUrl(fallbackUrl)
      return normalizedFallback && !failedSet.has(normalizedFallback) ? normalizedFallback : null
    })()

  if (singleUrl) {
    return (
      <img
        id={id}
        src={singleUrl}
        alt={alt}
        className={`object-cover ${className}`}
        decoding="async"
        loading={loading}
        onError={() => markFailed(singleUrl)}
      />
    )
  }

  return (
    <div
      id={id}
      role="img"
      aria-label={alt}
      className={`grid place-items-center bg-zinc-100 text-xs text-zinc-400 ${className}`}
    >
      이미지 없음
    </div>
  )
}
