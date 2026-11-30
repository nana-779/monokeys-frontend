export type BuildPart = { productId: number; productName: string }

export function BuildParts({ parts }: { parts?: BuildPart[] }) {
  if (!parts?.length) return null
  return (
    <details className="mt-2 text-xs text-zinc-600">
      <summary className="cursor-pointer">조립 구성 부품 ({parts.length})</summary>
      <ul className="mt-1 space-y-1">
        {parts.map((part, index) => (
          <li key={index}>{part.productName}</li>
        ))}
      </ul>
    </details>
  )
}
