import { BUILD_PART_TYPE_LABELS } from '@/components/common/custom-build-thumbnail'

export type BuildPart = {
  productId: number
  productName: string
  partType?: string | null
  thumbnailUrl?: string | null
}

export function BuildParts({ parts }: { parts?: BuildPart[] }) {
  if (!parts?.length) return null
  return (
    <details className="mt-2 text-xs text-zinc-600">
      <summary className="cursor-pointer">조립 구성 부품 ({parts.length})</summary>
      <ul className="mt-1 space-y-1">
        {parts.map((part, index) => (
          <li key={`${part.productId}-${index}`} className="flex items-center gap-1.5">
            {part.partType && (
              <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600">
                {BUILD_PART_TYPE_LABELS[part.partType] || part.partType}
              </span>
            )}
            <span>{part.productName}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}
