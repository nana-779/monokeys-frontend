import test from 'node:test'
import assert from 'node:assert/strict'
import { getPaginatedProducts } from './api'

type RecordedFetchCall = {
  url: string
  init: RequestInit | undefined
}

async function withMockedServerFetch(
  fn: (calls: RecordedFetchCall[]) => Promise<void>,
) {
  const originalFetch = globalThis.fetch
  const hadWindow = 'window' in globalThis
  const originalWindow = (globalThis as { window?: unknown }).window
  const calls: RecordedFetchCall[] = []

  delete (globalThis as { window?: unknown }).window
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          content: [],
          pageNumber: 0,
          pageSize: 16,
          totalElements: 0,
          totalPages: 0,
        },
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      },
    )
  }) as typeof fetch

  try {
    await fn(calls)
  } finally {
    globalThis.fetch = originalFetch
    if (hadWindow) {
      ;(globalThis as { window?: unknown }).window = originalWindow
    }
  }
}

test('일반 카탈로그 목록 조회는 서버 Data Cache(30초, products 태그)를 사용한다', async () => {
  await withMockedServerFetch(async (calls) => {
    await getPaginatedProducts({ categoryId: 'housing', page: 0, size: 16 })
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]?.init?.next, {
      revalidate: 30,
      tags: ['products'],
    })
    assert.equal(calls[0]?.init?.cache, undefined)
  })
})

test('키워드 검색과 비정상(소수·음수·과도한) 페이지·size는 캐시 폭증을 막기 위해 no-store로 요청한다', async () => {
  await withMockedServerFetch(async (calls) => {
    await getPaginatedProducts({ keyword: '스위치', page: 0, size: 16 })
    await getPaginatedProducts({ categoryId: 'housing', page: 21, size: 16 })
    await getPaginatedProducts({ categoryId: 'housing', page: 1.1, size: 16 })
    await getPaginatedProducts({ categoryId: 'housing', page: Number.NaN, size: 16 })
    await getPaginatedProducts({ categoryId: 'housing', page: 0, size: 1.5 })

    assert.equal(calls.length, 5)
    for (const call of calls) {
      assert.equal(call.init?.cache, 'no-store')
      assert.equal(call.init?.next, undefined)
    }
  })
})
