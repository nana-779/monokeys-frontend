import { revalidateTag } from 'next/cache'
import { handleCatalogRevalidateRequest } from '@/lib/revalidate-handler'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  return handleCatalogRevalidateRequest(request, (tag) => {
    revalidateTag(tag, { expire: 0 })
  })
}
