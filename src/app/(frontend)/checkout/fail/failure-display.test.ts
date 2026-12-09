import assert from 'node:assert/strict'
import test from 'node:test'
import { PAYMENT_HANDOFF_ORDER_KEY } from '../api'
import { consumeVerifiedFailureNotification, resolveCheckoutFailureDisplay } from './failure-display'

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
    consumeVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      emptyStorage,
    ),
    null,
  )

  const otherOrderStorage = memoryStorage({ [PAYMENT_HANDOFF_ORDER_KEY]: 'ORD-OTHER' })
  assert.equal(
    consumeVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      otherOrderStorage,
    ),
    null,
  )
  assert.equal(otherOrderStorage.peek(PAYMENT_HANDOFF_ORDER_KEY), 'ORD-OTHER')
  assert.equal(
    consumeVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      null,
    ),
    null,
  )
})

test('consumes matching handoff once for known definitive failure codes only', () => {
  const storage = memoryStorage({ [PAYMENT_HANDOFF_ORDER_KEY]: 'ORD-123' })

  // 미등록/위조 코드나 미확인 코드로는 소비·취소하지 않는다
  assert.equal(
    consumeVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'PAYMENT_FAILED' }),
      storage,
    ),
    null,
  )
  assert.equal(
    consumeVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'NETWORK_ERROR' }),
      storage,
    ),
    null,
  )
  assert.equal(
    consumeVerifiedFailureNotification(
      new URLSearchParams('orderId=ORD-123&orderId=ORD-999&code=USER_CANCEL'),
      storage,
    ),
    null,
  )
  assert.equal(storage.peek(PAYMENT_HANDOFF_ORDER_KEY), 'ORD-123')

  const first = consumeVerifiedFailureNotification(
    new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL', message: '외부문구' }),
    storage,
  )
  assert.deepEqual(first, {
    orderId: 'ORD-123',
    code: 'USER_CANCEL',
    message: '결제가 취소되었습니다. 다시 시도할 수 있습니다.',
  })
  assert.equal(storage.peek(PAYMENT_HANDOFF_ORDER_KEY), null)

  // 새로고침·재방문 시 2차 취소 호출 차단
  assert.equal(
    consumeVerifiedFailureNotification(
      new URLSearchParams({ orderId: 'ORD-123', code: 'USER_CANCEL' }),
      storage,
    ),
    null,
  )
})
