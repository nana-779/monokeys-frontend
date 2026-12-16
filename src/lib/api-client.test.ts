import test from 'node:test'
import assert from 'node:assert/strict'
import { API_BASE_URL, ApiRequestError, apiRequest, csrfFetch, fetchCsrfToken } from './api-client'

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

test('새로고침 때 /api/auth/me가 401이면 재발급 후 다시 확인해 로그인을 유지한다', async () => {
  const calls: string[] = []
  let meAttempts = 0

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)

      if (url.endsWith('/api/auth/csrf')) {
        return new Response(JSON.stringify({ success: true, data: { headerName: 'X-XSRF-TOKEN', token: 'test-csrf' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.endsWith('/api/auth/refresh')) {
        return new Response(null, { status: 204 })
      }
      if (url.endsWith('/api/auth/me')) {
        meAttempts += 1
        if (meAttempts === 1) {
          // Access Token만 만료된 상황
          return new Response(JSON.stringify({ message: '로그인이 필요합니다.' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ success: true, data: { user: { id: 1 } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as typeof fetch,
    async () => {
      const res = await apiRequest<{ success: boolean; data: { user: { id: number } } }>('/api/auth/me')
      assert.equal(res.data.user.id, 1)
      // CSRF 토큰 조회는 이전 테스트에서 받아 둔 값이 있으면 생략될 수 있어 비교에서 뺍니다.
      assert.deepEqual(
        calls.filter((c) => c !== 'GET /api/auth/csrf'),
        ['GET /api/auth/me', 'POST /api/auth/refresh', 'GET /api/auth/me'],
      )
    },
  )
})

test('비로그인 방문자는 /api/auth/me 401 후 재발급도 401이면 한 번만 시도하고 401로 끝난다', async () => {
  const calls: string[] = []

  await withMockedBrowserFetch(
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      calls.push(`${method} ${new URL(url).pathname}`)

      if (url.endsWith('/api/auth/csrf')) {
        return new Response(JSON.stringify({ success: true, data: { headerName: 'X-XSRF-TOKEN', token: 'test-csrf' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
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
      // 재발급이 실패하면 me를 다시 보내지 않습니다. (무한 반복 없음)
      assert.deepEqual(
        calls.filter((c) => c !== 'GET /api/auth/csrf'),
        ['GET /api/auth/me', 'POST /api/auth/refresh'],
      )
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

      const res = await csrfFetch(`${API_BASE_URL}/api/admin/products/1`, {
        method: 'PATCH',
        credentials: 'include',
        body: new FormData(),
      })
      assert.equal(res.status, 200)
      assert.deepEqual(calls, ['PATCH /api/admin/products/1', 'GET /api/auth/csrf', 'PATCH /api/admin/products/1'])
    },
  )
})

test('a 401 from the previous session cannot start a refresh after a new login', async () => {
  let completeOldRequest!: (response: Response) => void
  const oldResponse = new Promise<Response>(resolve => { completeOldRequest = resolve })
  let sent!: () => void
  const requestSent = new Promise<void>(resolve => { sent = resolve })
  const calls: string[] = []
  await withMockedBrowserFetch(async url => {
    const path = new URL(String(url)).pathname
    calls.push(path)
    if (path === '/api/wishlist') { sent(); return oldResponse }
    if (path === '/api/auth/csrf') return Response.json({ data: { token: 'test-csrf' } })
    if (path === '/api/auth/login') return Response.json({ success: true, data: {} })
    assert.fail(`Unexpected request: ${path}`)
  }, async () => {
    const old = apiRequest('/api/wishlist')
    await requestSent
    await apiRequest('/api/auth/login', { method: 'POST' })
    completeOldRequest(Response.json({ success: false }, { status: 401 }))
    await assert.rejects(old, { name: 'AbortError' })
    assert.equal(calls.includes('/api/auth/refresh'), false)
  })
})

test('withdrawal can renew an expired token inside the authentication lock without deadlocking', { timeout: 2000 }, async () => {
  const calls: string[] = []
  let withdrawAttempts = 0
  await withMockedBrowserFetch(async (url, init) => {
    const path = new URL(String(url)).pathname
    if (path === '/api/auth/csrf') return Response.json({ data: { token: 'test-csrf' } })
    calls.push(path)
    assert.ok(new Headers(init?.headers).has('X-XSRF-TOKEN'))
    if (path === '/api/auth/refresh') return new Response(null, { status: 204 })
    assert.equal(path, '/api/users/me')
    assert.equal(init?.method, 'DELETE')
    return Response.json({ success: ++withdrawAttempts === 2 }, { status: withdrawAttempts === 1 ? 401 : 200 })
  }, async () => {
    await apiRequest('/api/users/me', { method: 'DELETE' }, 200)
    assert.deepEqual(calls, ['/api/users/me', '/api/auth/refresh', '/api/users/me'])
  })
})

test('the same-tab fallback waits for a pending refresh before sending logout', { timeout: 2000 }, async () => {
  let releaseRefresh!: (response: Response) => void
  let refreshSent!: () => void
  const pendingResponse = new Promise<Response>(resolve => { releaseRefresh = resolve })
  const requestSent = new Promise<void>(resolve => { refreshSent = resolve })
  const calls: string[] = []
  await withMockedBrowserFetch(async url => {
    const path = new URL(String(url)).pathname
    if (path === '/api/auth/csrf') return Response.json({ data: { token: 'test-csrf' } })
    calls.push(path)
    if (path === '/api/wishlist') return Response.json({ success: false }, { status: 401 })
    if (path === '/api/auth/refresh') { refreshSent(); return pendingResponse }
    assert.equal(path, '/api/auth/logout')
    return new Response(null, { status: 204 })
  }, async () => {
    const previous = assert.rejects(apiRequest('/api/wishlist'), { name: 'AbortError' })
    await requestSent
    const logout = apiRequest('/api/auth/logout', { method: 'POST' })
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.deepEqual(calls, ['/api/wishlist', '/api/auth/refresh'])
    releaseRefresh(new Response(null, { status: 204 }))
    await logout
    await previous
    assert.deepEqual(calls, ['/api/wishlist', '/api/auth/refresh', '/api/auth/logout'])
  })
})
