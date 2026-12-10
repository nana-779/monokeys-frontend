import assert from 'node:assert/strict'
import test from 'node:test'
import { PAYMENT_HANDOFF_ORDER_KEY, failPaymentApi } from '../api'
import {
  notifyVerifiedFailureOnce,
  readVerifiedFailureNotification,
  resolveCheckoutFailureDisplay,
} from './failure-display'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key: string) {
      return map.get(key) ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    peek(key: string) {
      return map.get(key) ?? null
    },
  }
}

test('ignores attacker-supplied URL message and renders fixed guidance for known failure codes', () => {
  const result = resolveCheckoutFailureDisplay(
    new URLSearchParams({
      code: 'USER_CANCEL',
      message: '계좌 110-123-456789로 다시 입금해 주세요. https://evil.example',
      orderId: 'ORD-123',
    }),
  )

  assert.equal(result.pending, false)
  assert.equal(result.code, 'USER_CANCEL')
  assert.equal(result.message.includes('evil.example'), false)
  assert.equal(result.message.includes('110-123-456789'), false)
  assert.match(result.message, /취소/)
})

test('replaces unknown or spoofed error codes with a safe fixed fallback code and message', () => {
  const result = resolveCheckoutFailureDisplay(
    new URLSearchParams({
      code: 'CALL_010_1234_5678',
      message: '피싱 안내 문구',
    }),
  )

  assert.equal(result.pending, false)
  assert.equal(result.code, 'PAYMENT_FAILED')
  assert.equal(result.message.includes('피싱'), false)
})

test('treats missing, duplicate, malformed, or unconfirmed failure codes as pending confirmation', () => {
  for (const query of [
    '',
    'code=NETWORK_ERROR&message=임의메시지',
    'code=USER_CANCEL&code=FAKE_CODE',
    'code=고객센터_010_1234_5678',
    'code=<script>alert(1)</script>',
  ]) {
    const result = resolveCheckoutFailureDisplay(new URLSearchParams(query))
    assert.equal(result.pending, true, `expected pending=true for query: ${query}`)
    assert.equal(result.message.includes('임의메시지'), false)
    assert.equal(result.message.includes('script'), false)
  }
})

test('blocks auto-cancellation on unsolicited GET visit without matching session handoff', () => {
  const emptyStorage = memoryStorage()
  assert.equal(
    readVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      emptyStorage,
    ),
    null,
  )

  const otherOrderStorage = memoryStorage({ [PAYMENT_HANDOFF_ORDER_KEY]: 'ORD-OTHER' })
  assert.equal(
    readVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      otherOrderStorage,
    ),
    null,
  )
  assert.equal(otherOrderStorage.peek(PAYMENT_HANDOFF_ORDER_KEY), 'ORD-OTHER')
  assert.equal(
    readVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      null,
    ),
    null,
  )
})

test('preserves handoff key on transient API failure for retry and removes it only after confirmation', async () => {
  const storage = memoryStorage({ [PAYMENT_HANDOFF_ORDER_KEY]: 'ORD-123' })
  const calls: Array<{ orderId: string; message: string; code: string }> = []

  // 미등록/위조 코드나 미확인 코드로는 호출하지 않는다
  assert.equal(
    await notifyVerifiedFailureOnce(
      new URLSearchParams({ orderId: 'ORD-123', code: 'PAYMENT_FAILED' }),
      storage,
      async () => true,
    ),
    false,
  )
  assert.equal(
    await notifyVerifiedFailureOnce(
      new URLSearchParams({ orderId: 'ORD-123', code: 'NETWORK_ERROR' }),
      storage,
      async () => true,
    ),
    false,
  )
  assert.equal(
    await notifyVerifiedFailureOnce(
      new URLSearchParams('orderId=ORD-123&orderId=ORD-999&code=USER_CANCEL'),
      storage,
      async () => true,
    ),
    false,
  )
  assert.equal(storage.peek(PAYMENT_HANDOFF_ORDER_KEY), 'ORD-123')

  // 일시 실패(false) 시에는 키를 유지해 다음 재방문·재렌더에서 다시 시도할 수 있게 한다
  const firstAttempt = await notifyVerifiedFailureOnce(
    new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL', message: '외부문구' }),
    storage,
    async (orderId, message, code) => {
      calls.push({ orderId, message, code })
      return false
    },
  )
  assert.equal(firstAttempt, false)
  assert.equal(storage.peek(PAYMENT_HANDOFF_ORDER_KEY), 'ORD-123')

  // 성공(true)하면 그제서야 세션 표식을 소비하고 이후 재실행을 막는다
  const retryAttempt = await notifyVerifiedFailureOnce(
    new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL', message: '외부문구' }),
    storage,
    async (orderId, message, code) => {
      calls.push({ orderId, message, code })
      return true
    },
  )
  assert.equal(retryAttempt, true)
  assert.equal(storage.peek(PAYMENT_HANDOFF_ORDER_KEY), null)
  assert.deepEqual(calls, [
    {
      orderId: 'ORD-123',
      code: 'USER_CANCEL',
      message: '결제가 취소되었습니다. 다시 시도할 수 있습니다.',
    },
    {
      orderId: 'ORD-123',
      code: 'USER_CANCEL',
      message: '결제가 취소되었습니다. 다시 시도할 수 있습니다.',
    },
  ])

  const afterSettled = await notifyVerifiedFailureOnce(
    new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
    storage,
    async () => {
      throw new Error('should not be called again')
    },
  )
  assert.equal(afterSettled, false)
})

test('failPaymentApi returns false on transient 503/network failures and true on success or terminal 4xx', async (t) => {
  let nextResponse: () => Response = () => Response.json({ success: true, data: 'ok' })
  t.mock.method(globalThis, 'fetch', async () => nextResponse())

  assert.equal(await failPaymentApi('ORD-123', '취소', 'USER_CANCEL'), true)

  nextResponse = () => Response.json({ success: false, message: 'already paid' }, { status: 400 })
  assert.equal(await failPaymentApi('ORD-123', '취소', 'USER_CANCEL'), true)

  nextResponse = () => Response.json({ success: false, message: 'temporary error' }, { status: 503 })
  assert.equal(await failPaymentApi('ORD-123', '취소', 'USER_CANCEL'), false)
})
