import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiRequestError, apiRequest, csrfFetch, fetchCsrfToken } from './api-client'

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

// 서버 CSRF 오류 응답 (ETC-005)
function csrfErrorResponse() {
  return new Response(
    JSON.stringify({ success: false, message: '유효하지 않은 요청입니다.', data: { code: 'CSRF_TOKEN_INVALID' } }),
    { status: 403, headers: { 'Content-Type': 'application/json' } },
  )
}

function csrfTokenResponse(token: string) {
  return new Response(JSON.stringify({ success: true, data: { headerName: 'X-XSRF-TOKEN', token } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('POST가 CSRF 토큰 오류(403)이면 토큰을 새로 받아 한 번만 다시 보낸다', async () => {
  const calls: string[] = []
  const issued = ['stale-token', 'fresh-token'] // 처음 받은 토큰은 서버 쿠키와 맞지 않는 상황을 흉내

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)

      if (url.endsWith('/api/auth/csrf')) return csrfTokenResponse(issued.shift() ?? 'fresh-token')
      if (url.endsWith('/api/cart') && method === 'POST') {
        if (new Headers(init?.headers).get('X-XSRF-TOKEN') !== 'fresh-token') return csrfErrorResponse()
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as typeof fetch,
    async () => {
      await fetchCsrfToken() // 오래된 토큰(stale-token)을 먼저 보관
      calls.length = 0

      const res = await apiRequest<{ success: boolean }>('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ productId: 1 }),
      })
      assert.equal(res.success, true)
      assert.deepEqual(calls, ['POST /api/cart', 'GET /api/auth/csrf', 'POST /api/cart'])
    },
  )
})

test('새 토큰으로 다시 보내도 CSRF 오류이면 더 반복하지 않고 오류를 던진다', async () => {
  const calls: string[] = []

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)

      if (url.endsWith('/api/auth/csrf')) return csrfTokenResponse('any-token')
      if (url.endsWith('/api/cart') && method === 'POST') return csrfErrorResponse()
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as typeof fetch,
    async () => {
      await assert.rejects(
        apiRequest('/api/cart', { method: 'POST', body: JSON.stringify({ productId: 1 }) }),
        (error: unknown) =>
          error instanceof ApiRequestError && error.status === 403 && error.code === 'CSRF_TOKEN_INVALID',
      )
      // 처음 요청 1번 + 토큰 새로 받기 1번 + 다시 보내기 1번 (무한 반복 없음)
      assert.equal(calls.filter((c) => c === 'POST /api/cart').length, 2)
    },
  )
})

test('csrfFetch도 CSRF 토큰 오류(403)이면 토큰을 새로 받아 한 번만 다시 보낸다', async () => {
  const calls: string[] = []
  const issued = ['stale-token', 'fresh-token']

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)

      if (url.endsWith('/api/auth/csrf')) return csrfTokenResponse(issued.shift() ?? 'fresh-token')
      if (url.endsWith('/api/admin/products/1') && method === 'PATCH') {
        if (new Headers(init?.headers).get('X-XSRF-TOKEN') !== 'fresh-token') return csrfErrorResponse()
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as typeof fetch,
    async () => {
      await fetchCsrfToken() // 오래된 토큰(stale-token)을 먼저 보관
      calls.length = 0

      const res = await csrfFetch('http://localhost:8080/api/admin/products/1', {
        method: 'PATCH',
        credentials: 'include',
        body: new FormData(),
      })
      assert.equal(res.status, 200)
      assert.deepEqual(calls, ['PATCH /api/admin/products/1', 'GET /api/auth/csrf', 'PATCH /api/admin/products/1'])
    },
  )
})
