import { createHash, timingSafeEqual } from 'node:crypto'

const MAX_REVALIDATE_TAGS = 100
const ALLOWED_TAG_PATTERN = /^(products|categories|product-\d+)$/

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

function isSecretMatch(provided: string, expected: string): boolean {
  return timingSafeEqual(sha256Digest(provided), sha256Digest(expected))
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

export function isAllowedCatalogTag(tag: unknown): tag is string {
  return typeof tag === 'string' && ALLOWED_TAG_PATTERN.test(tag)
}

/**
 * 백엔드 커밋 직후 전달된 카탈로그 캐시 태그 무효화 웹훅을 검증·실행합니다.
 */
export async function handleCatalogRevalidateRequest(
  request: Request,
  invalidateTag: (tag: string) => void,
  expectedSecret: string | undefined = process.env.REVALIDATE_SECRET,
): Promise<Response> {
  const configuredSecret = expectedSecret?.trim()
  if (!configuredSecret) {
    return jsonResponse(
      { success: false, message: 'Revalidation secret is not configured.' },
      503,
    )
  }

  const providedSecret = request.headers.get('x-revalidate-secret')?.trim()
  if (!providedSecret || !isSecretMatch(providedSecret, configuredSecret)) {
    return jsonResponse({ success: false, message: 'Unauthorized' }, 401)
  }

  let body: { tags?: unknown }
  try {
    body = (await request.json()) as { tags?: unknown }
  } catch {
    return jsonResponse({ success: false, message: 'Invalid JSON body.' }, 400)
  }

  if (!Array.isArray(body?.tags) || body.tags.length === 0 || body.tags.length > MAX_REVALIDATE_TAGS) {
    return jsonResponse({ success: false, message: 'Valid non-empty tags array is required.' }, 400)
  }

  const uniqueTags = new Set<string>()
  for (const tag of body.tags) {
    if (!isAllowedCatalogTag(tag)) {
      return jsonResponse({ success: false, message: 'Unsupported cache tag.' }, 400)
    }
    uniqueTags.add(tag)
  }

  const revalidated = [...uniqueTags]
  for (const tag of revalidated) {
    invalidateTag(tag)
  }

  return jsonResponse({ success: true, revalidated }, 200)
}
