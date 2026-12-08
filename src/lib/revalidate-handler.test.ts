import test from 'node:test'
import assert from 'node:assert/strict'
import { handleCatalogRevalidateRequest } from './revalidate-handler'

function createRevalidateRequest(
  body: unknown,
  secretHeader?: string,
): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (secretHeader !== undefined) {
    headers['x-revalidate-secret'] = secretHeader
  }
  return new Request('http://localhost:3000/api/revalidate', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

test('비밀키가 설정되지 않으면 503으로 차단하고 태그를 무효화하지 않는다', async () => {
  const invalidated: string[] = []
  const res = await handleCatalogRevalidateRequest(
    createRevalidateRequest({ tags: ['products'] }, 'any-secret'),
    (tag) => invalidated.push(tag),
    '',
  )

  assert.equal(res.status, 503)
  assert.deepEqual(invalidated, [])
})

test('비밀키 헤더가 없거나 일치하지 않으면 401로 차단한다', async () => {
  const invalidated: string[] = []
  const resMissing = await handleCatalogRevalidateRequest(
    createRevalidateRequest({ tags: ['products'] }),
    (tag) => invalidated.push(tag),
    'super-secret-value',
  )
  const resWrong = await handleCatalogRevalidateRequest(
    createRevalidateRequest({ tags: ['products'] }, 'wrong-secret'),
    (tag) => invalidated.push(tag),
    'super-secret-value',
  )

  assert.equal(resMissing.status, 401)
  assert.equal(resWrong.status, 401)
  assert.deepEqual(invalidated, [])
})

test('허용되지 않은 태그가 섞여 있으면 400으로 거부하고 아무 태그도 무효화하지 않는다', async () => {
  const invalidated: string[] = []
  const res = await handleCatalogRevalidateRequest(
    createRevalidateRequest({ tags: ['products', 'admin-users'] }, 'super-secret-value'),
    (tag) => invalidated.push(tag),
    'super-secret-value',
  )

  assert.equal(res.status, 400)
  assert.deepEqual(invalidated, [])
})

test('유효한 비밀키와 허용된 카탈로그 태그는 중복 제거 후 모두 무효화한다', async () => {
  const invalidated: string[] = []
  const res = await handleCatalogRevalidateRequest(
    createRevalidateRequest(
      { tags: ['products', 'product-12', 'products', 'categories'] },
      'super-secret-value',
    ),
    (tag) => invalidated.push(tag),
    'super-secret-value',
  )

  assert.equal(res.status, 200)
  assert.deepEqual(invalidated, ['products', 'product-12', 'categories'])
  const json = (await res.json()) as { success: boolean; revalidated: string[] }
  assert.equal(json.success, true)
  assert.deepEqual(json.revalidated, ['products', 'product-12', 'categories'])
})
