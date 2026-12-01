import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiRequestError, apiRequest } from './api-client'

async function withMockedBrowserFetch(mockFetch: typeof fetch, fn: () => Promise<void>) {
  const originalFetch = globalThis.fetch
  const hadWindow = 'window' in globalThis
  const originalWindow = (globalThis as { window?: unknown }).window

  ;(globalThis as { window?: unknown }).window = {}
  globalThis.fetch = mockFetch

  try {
    await fn()
  } finally {
    globalThis.fetch = originalFetch
    if (hadWindow) {
      ;(globalThis as { window?: unknown }).window = originalWindow
    } else {
      delete (globalThis as { window?: unknown }).window
    }
  }
}

test('GET /api/cart가 401을 반환하면 토큰 재발급 후 재시도한다', async () => {
  const calls: string[] = []
  let cartAttempts = 0

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)

      if (url.endsWith('/api/cart')) {
        cartAttempts += 1
        if (cartAttempts === 1) {
          return new Response(JSON.stringify({ message: 'Unauthorized' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ success: true, data: [{ cartItemId: 1 }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      if (url.endsWith('/api/auth/csrf')) {
        return new Response(JSON.stringify({ success: true, data: { headerName: 'X-XSRF-TOKEN', token: 'test-csrf' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      if (url.endsWith('/api/auth/refresh')) {
        // 재발급 요청에 CSRF 헤더가 붙었는지 확인합니다.
        assert.equal(new Headers(init?.headers).get('X-XSRF-TOKEN'), 'test-csrf')
        return new Response(null, { status: 204 })
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as typeof fetch,
    async () => {
      const res = await apiRequest<{ success: boolean; data: Array<{ cartItemId: number }> }>(
        '/api/cart',
      )
      assert.equal(res.data[0]?.cartItemId, 1)
      // 재발급(POST) 전에 CSRF 토큰을 먼저 받아 옵니다.
      assert.deepEqual(calls, ['GET /api/cart', 'GET /api/auth/csrf', 'POST /api/auth/refresh', 'GET /api/cart'])
    },
  )
})

test('NO_REFRESH_PATHS에 포함된 /api/auth/me는 401 시 재발급을 시도하지 않는다', async () => {
  const calls: string[] = []

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)
      return new Response(JSON.stringify({ message: '로그인이 필요합니다.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch,
    async () => {
      await assert.rejects(
        () => apiRequest('/api/auth/me'),
        (err: unknown) => err instanceof ApiRequestError && err.status === 401,
      )
      assert.deepEqual(calls, ['GET /api/auth/me'])
    },
  )
})
