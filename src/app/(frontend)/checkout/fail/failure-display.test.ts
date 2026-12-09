import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveCheckoutFailureDisplay } from './failure-display'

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
