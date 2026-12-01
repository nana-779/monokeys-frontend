import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cancelPendingOrderApi, canRetryPaymentApproval, confirmPaymentApi,
  failPaymentApi, isApprovalUnconfirmed, isProviderFailureUnconfirmed, recoverPaymentApi,
} from './api'
import { ApiRequestError } from '../../../lib/api-client'
import { createCheckoutPaymentFlow, setCheckoutWidgetAmount, type CheckoutPaymentState } from './checkout-payment'
import {
  paymentSelectionError, trackPaymentSelection, unsupportedPaymentMethodMessage, virtualAccountMessage,
} from '../../../features/payments/order-widget-rendering'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => { resolve = yes })
  return { promise, resolve }
}

function checkout(isOffline?: () => boolean) {
  const calls: string[] = []
  let view: CheckoutPaymentState = { phase: 'idle' }
  let remembered: string | null = null
  const flow = createCheckoutPaymentFlow({
    onChange(state) { view = state },
    remember(order) { remembered = order },
    isOffline,
    async cancelOrder(order, _reason, keepalive) { calls.push(`cancel:${order}:${keepalive}`) },
    creationWasRejected: (error) => error === 'rejected',
    errorMessage: () => '결제를 요청하지 못했습니다.',
  })
  const input = {
    previousAmount: 10_000,
    async checkPaymentMethod() { return undefined },
    async createOrder() {
      calls.push('create')
      return { orderNumber: 'ORD-FIRST', finalPayAmount: 10_000 }
    },
    async setAmount(amount: number) { calls.push(`amount:${amount}`) },
    async requestPayment(order: string) { calls.push(`pay:${order}`) },
  }
  return { calls, flow, input, view: () => view, remembered: () => remembered }
}

for (const { name, selection } of [
  { name: 'card', selection: { method: 'CARD' } },
  { name: 'transfer', selection: { method: 'TRANSFER' } },
  { name: 'easy pay', selection: { method: 'CARD', card: { easyPay: 'TOSSPAY' } } },
]) {
  test(`checks ${name} twice and hands off to the PG with the server amount`, async () => {
    const { flow, calls, input } = checkout()
    const tracker = trackPaymentSelection({
      async getSelectedPaymentMethod() { calls.push('check method'); return selection },
      on() {},
    }, () => {})
    await flow.begin({ ...input, checkPaymentMethod: tracker.check })
    assert.deepEqual(calls, ['check method', 'create', 'amount:10000', 'check method', 'pay:ORD-FIRST'])
    tracker.dispose()
  })
}

for (const restriction of [virtualAccountMessage, unsupportedPaymentMethodMessage, paymentSelectionError]) {
  test(`blocks order creation when payment method verification returns ${restriction}`, async () => {
    const { flow, calls, input, remembered, view } = checkout()
    await flow.begin({ ...input, checkPaymentMethod: async () => restriction })
    assert.deepEqual(calls, [])
    assert.equal(remembered(), null)
    assert.deepEqual(view(), { phase: 'idle', message: restriction })
  })
}

test('cancels the pending order when a virtual account is selected during price review', async () => {
  const { flow, calls, input, view } = checkout()
  await flow.begin({
    ...input,
    createOrder: async () => ({ orderNumber: 'ORD-QUOTE', finalPayAmount: 12_000 }),
  })
  assert.equal(view().phase, 'review')
  await Promise.all([flow.cancelReview(virtualAccountMessage), flow.proceed()])
  assert.deepEqual(calls, ['cancel:ORD-QUOTE:false'])
  assert.deepEqual(view(), { phase: 'idle', message: virtualAccountMessage })
})

for (const restriction of [virtualAccountMessage, unsupportedPaymentMethodMessage, paymentSelectionError]) {
  test(`cancels before PG handoff when the latest method check returns ${restriction}`, async () => {
    const { flow, calls, input, remembered, view } = checkout()
    await flow.begin({
      ...input,
      async checkPaymentMethod() {
        calls.push('check method')
        if (calls.includes('amount:10000')) return restriction
      },
    })
    assert.deepEqual(calls, ['check method', 'create', 'amount:10000', 'check method', 'cancel:ORD-FIRST:false'])
    assert.equal(remembered(), null)
    assert.deepEqual(view(), { phase: 'idle', message: restriction })
  })
}

test('leaving during the first method check never creates an order', async () => {
  const { flow, calls, input, remembered } = checkout()
  const checked = deferred<undefined>()
  const pending = flow.begin({ ...input, checkPaymentMethod: () => checked.promise })
  assert.equal(remembered(), null)
  await flow.begin(input)
  await flow.leave()
  checked.resolve(undefined)
  await pending
  assert.deepEqual(calls, [])
})

test('leaving during the last method check cancels once and prevents handoff', async () => {
  const { flow, calls, input } = checkout()
  const started = deferred<void>()
  const checked = deferred<undefined>()
  const pending = flow.begin({
    ...input,
    async checkPaymentMethod() {
      if (!calls.includes('amount:10000')) return
      started.resolve()
      return checked.promise
    },
  })
  await started.promise
  await flow.leave()
  checked.resolve(undefined)
  await pending
  assert.deepEqual(calls, ['create', 'amount:10000', 'cancel:ORD-FIRST:true'])
})

test('sets the server amount and waits for completion before requesting payment', async () => {
  const { flow, calls, input, view } = checkout()
  const entered = deferred<void>()
  const amountReady = deferred<void>()
  const paying = flow.begin({
    ...input,
    async setAmount(amount) {
      calls.push(`amount:${amount}`)
      entered.resolve()
      await amountReady.promise
    },
  })
  await entered.promise
  assert.deepEqual(calls, ['create', 'amount:10000'])
  amountReady.resolve()
  await paying
  assert.deepEqual(calls, ['create', 'amount:10000', 'pay:ORD-FIRST'])
  assert.equal(view().phase, 'handedOff')
})

for (const finalPayAmount of [12_000, 8_000]) {
  test(`waits for explicit confirmation of a new total of ${finalPayAmount}`, async () => {
    const { flow, calls, input, view } = checkout()
    await flow.begin({ ...input, createOrder: async () => ({ orderNumber: 'ORD-QUOTE', finalPayAmount }) })
    assert.deepEqual(view(), { phase: 'review', previousAmount: 10_000, finalAmount: finalPayAmount })
    assert.deepEqual(calls, [])

    await Promise.all([flow.proceed(), flow.proceed(), flow.cancelReview()])
    assert.deepEqual(calls, [`amount:${finalPayAmount}`, 'pay:ORD-QUOTE'])
  })
}

test('coalesces duplicate checkout submissions while a new order is being created', async () => {
  const { flow, calls, input } = checkout()
  const created = deferred<{ orderNumber: string; finalPayAmount: number }>()
  const first = flow.begin({ ...input, createOrder: () => { calls.push('create'); return created.promise } })
  await flow.begin(input)
  created.resolve({ orderNumber: 'ORD-FIRST', finalPayAmount: 10_000 })
  await first
  assert.deepEqual(calls, ['create', 'amount:10000', 'pay:ORD-FIRST'])
})

test('cancels a changed quote once and uses a fresh order on retry', async () => {
  const { flow, calls, input, view, remembered } = checkout()
  await flow.begin({
    ...input,
    createOrder: async () => ({ orderNumber: 'ORD-OLD', finalPayAmount: 8000 }),
  })
  await Promise.all([flow.cancelReview(), flow.cancelReview(), flow.proceed()])
  assert.deepEqual(calls, ['cancel:ORD-OLD:false'])
  assert.equal(view().phase, 'idle')
  assert.equal(remembered(), null)

  await flow.begin(input)
  assert.deepEqual(calls, ['cancel:ORD-OLD:false', 'create', 'amount:10000', 'pay:ORD-FIRST'])
})

test('blocks new orders until a failed cancellation is confirmed', async () => {
  const calls: string[] = []
  let state: CheckoutPaymentState = { phase: 'idle' }
  let pending: string | null = null
  const flow = createCheckoutPaymentFlow({
    onChange(view) { state = view },
    remember(order) { pending = order },
    async cancelOrder(order) {
      calls.push(order)
      if (calls.length === 1) throw Error('network offline')
    },
    creationWasRejected: () => false,
    errorMessage: () => '결제를 요청하지 못했습니다.',
  })
  const { input } = checkout()
  const currentState = () => state
  await flow.begin({ ...input, createOrder: async () => ({ orderNumber: 'ORD-OLD', finalPayAmount: 8000 }) })
  await flow.cancelReview()
  assert.equal(currentState().phase, 'cleanupFailed')
  assert.equal(pending, 'ORD-OLD')
  await flow.begin({ ...input, createOrder: async () => assert.fail('created a duplicate order') })
  await Promise.all([flow.retryCancellation(), flow.retryCancellation()])
  assert.deepEqual(calls, ['ORD-OLD', 'ORD-OLD'])
  assert.equal(currentState().phase, 'idle')
  assert.equal(pending, null)
})

test('restores an unresolved pending order after remount and cancels that order only', async () => {
  const { flow, calls, input, view } = checkout()
  flow.restore('ORD-UNRESOLVED')
  assert.equal(view().phase, 'cleanupFailed')
  await flow.begin(input)
  await flow.leave()
  assert.deepEqual(calls, [])
  await flow.retryCancellation()
  assert.deepEqual(calls, ['cancel:ORD-UNRESOLVED:false'])
})

test('does not open the payment window when setAmount fails', async () => {
  const { flow, calls, input, view } = checkout()
  await flow.begin({ ...input, setAmount: async () => { throw Error('widget failure') } })
  assert.deepEqual(calls, ['create', 'cancel:ORD-FIRST:false'])
  assert.equal(view().phase, 'idle')
})

for (const finalPayAmount of [undefined, null, '10000', 0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  test(`rejects an invalid server amount: ${String(finalPayAmount)}`, async () => {
    const { flow, calls, input } = checkout()
    await flow.begin({ ...input, createOrder: async () => ({ orderNumber: 'ORD-BAD', finalPayAmount }) })
    assert.deepEqual(calls, ['cancel:ORD-BAD:false'])
  })
}

test('keeps the first ambiguous request time and blocks resubmission after reload and expiry', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 })
  const { flow, calls, input, view, remembered } = checkout()
  await flow.begin({ ...input, createOrder: async () => {
    t.mock.timers.tick(12_000)
    throw Error('response lost')
  } })
  await flow.begin(input)
  const unknown = view()
  assert.equal(unknown.phase, 'unknownOrder')
  if (unknown.phase === 'unknownOrder') assert.equal(unknown.startedAt, 1_000)
  assert.equal(remembered(), ':1000')
  assert.deepEqual(calls, [])

  t.mock.timers.tick(31 * 60_000)
  const remounted = checkout()
  remounted.flow.restore(remembered())
  await remounted.flow.begin(remounted.input)
  await remounted.flow.retryCancellation()
  assert.deepEqual(remounted.view(), unknown)
  assert.deepEqual(remounted.calls, [])
})

test('keeps a legacy unknown order locked without inventing its request time', async () => {
  const { flow, calls, input, view } = checkout()
  flow.restore('')
  await flow.begin(input)
  const state = view()
  assert.equal(state.phase, 'unknownOrder')
  if (state.phase === 'unknownOrder') assert.equal(state.startedAt, undefined)
  assert.deepEqual(calls, [])
})

test('allows a safe retry after going offline before order submission', async () => {
  let offline = true
  const { flow, calls, input, view, remembered } = checkout(() => offline)
  await flow.begin(input)
  assert.equal(view().phase, 'idle')
  assert.equal(remembered(), null)
  assert.deepEqual(calls, [])
  offline = false
  await Promise.all([flow.begin(input), flow.begin(input)])
  assert.deepEqual(calls, ['create', 'amount:10000', 'pay:ORD-FIRST'])
})

test('unlocks after an explicit order creation rejection', async () => {
  const { flow, calls, input, remembered } = checkout()
  await flow.begin({ ...input, createOrder: async () => { throw 'rejected' } })
  assert.equal(remembered(), null)
  await flow.begin(input)
  assert.deepEqual(calls, ['create', 'amount:10000', 'pay:ORD-FIRST'])
})

test('cleans up a known pending order if the page is left during setAmount', async () => {
  const { flow, calls, input } = checkout()
  const entered = deferred<void>()
  const amountReady = deferred<void>()
  const paying = flow.begin({
    ...input,
    async setAmount() { entered.resolve(); await amountReady.promise },
  })
  await entered.promise
  await flow.leave()
  amountReady.resolve()
  await paying
  assert.deepEqual(calls, ['create', 'cancel:ORD-FIRST:true'])
})

test('cleans up an order response that arrives after leaving the page', async () => {
  const { flow, calls, input } = checkout()
  const started = deferred<void>()
  const created = deferred<{ orderNumber: string; finalPayAmount: number }>()
  const submission = flow.begin({
    ...input,
    createOrder() { started.resolve(); return created.promise },
  })
  await started.promise
  await flow.leave()
  created.resolve({ orderNumber: 'ORD-LATE', finalPayAmount: 12_000 })
  await submission
  assert.deepEqual(calls, ['cancel:ORD-LATE:true'])
})

test('leaves successful provider handoff to the existing redirect pages', async () => {
  const { flow, calls, input, remembered } = checkout()
  await flow.begin(input)
  await flow.leave()
  await flow.begin(input)
  assert.deepEqual(calls, ['create', 'amount:10000', 'pay:ORD-FIRST'])
  assert.equal(remembered(), null)
})

test('cleans up a rejected SDK request before allowing another order', async () => {
  const { flow, calls, input, view } = checkout()
  await flow.begin({ ...input, requestPayment: async () => { throw Object.assign(new Error('사용자 취소'), { code: 'USER_CANCEL' }) } })
  assert.deepEqual(calls, ['create', 'amount:10000', 'cancel:ORD-FIRST:false'])
  assert.equal(view().phase, 'idle')
})

test('does not cancel a provider handoff when its SDK rejects after page exit', async () => {
  const { flow, calls, input } = checkout()
  const entered = deferred<void>()
  const sdkFinished = deferred<void>()
  const paying = flow.begin({
    ...input,
    async requestPayment(order) {
      calls.push(`pay:${order}`)
      entered.resolve()
      await sdkFinished.promise
      throw Error('SDK finished after redirect')
    },
  })
  await entered.promise
  await flow.leave()
  sdkFinished.resolve()
  await paying
  assert.deepEqual(calls, ['create', 'amount:10000', 'pay:ORD-FIRST'])
})

test('keeps an unknown SDK handoff out of the failed-order endpoint', async () => {
  const { flow, calls, input, view, remembered } = checkout()
  await flow.begin({ ...input, requestPayment: async () => { throw new Error('response lost') } })
  await flow.begin(input)
  assert.deepEqual(calls, ['create', 'amount:10000'])
  assert.equal(view().phase, 'unknownPayment')

  for (const [pending, fromSuccess] of [[remembered(), false], [null, true]] as const) {
    const remounted = checkout()
    remounted.flow.restore(pending, fromSuccess)
    await remounted.flow.retryCancellation()
    await remounted.flow.begin(remounted.input)
    assert.equal(remounted.view().phase, 'unknownPayment')
    assert.deepEqual(remounted.calls, [])
  }
})

test('a restored cleanup retries with the original definitive provider failure code', async () => {
  const calls: Array<string | undefined> = []
  const flow = createCheckoutPaymentFlow({
    onChange() {},
    remember() {},
    async cancelOrder(_order, _reason, _keepalive, code) { calls.push(code) },
    creationWasRejected: () => false,
    errorMessage: String,
  })
  flow.restore('ORD-FIRST:PAY_PROCESS_ABORTED')
  await flow.retryCancellation()
  assert.deepEqual(calls, ['PAY_PROCESS_ABORTED'])
})

test('serializes amount updates and skips stale widget initialization', async () => {
  const calls: number[] = []
  const entered = deferred<void>()
  const oldUpdate = deferred<void>()
  const widget = {
    async setAmount({ value }: { value: number }) {
      calls.push(value)
      if (value === 10_000) { entered.resolve(); await oldUpdate.promise }
    },
  }
  const first = setCheckoutWidgetAmount(widget, 10_000, () => true)
  await entered.promise
  const obsolete = setCheckoutWidgetAmount(widget, 11_000, () => false)
  const confirmed = setCheckoutWidgetAmount(widget, 12_000, () => true)
  assert.deepEqual(calls, [10_000])
  oldUpdate.resolve()
  await Promise.all([first, obsolete, confirmed])
  assert.deepEqual(calls, [10_000, 12_000])
})

test('keeps the existing approval and failure endpoints and reports a rejected cancellation', async (t) => {
  const calls: Array<{ path: string; code: string | null; options?: RequestInit }> = []
  const approval = { orderNumber: 'ORD-FIRST', finalPayAmount: 12_000 }
  t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    const { pathname: path, searchParams } = new URL(url)
    calls.push({ path, code: searchParams.get('code'), options })
    if (path.endsWith('/complete') || path.endsWith('/recover')) return Response.json({ success: true, data: approval })
    return Response.json({ success: false, message: 'cancel failed' }, { status: 503 })
  })
  const request = { orderId: 'ORD-FIRST', amount: 12_000, paymentKey: 'fixture' }
  assert.deepEqual(await confirmPaymentApi(request), approval)
  assert.deepEqual(await recoverPaymentApi(request), approval)
  await failPaymentApi(request.orderId, '결제 실패', 'PAY_PROCESS_ABORTED')
  await assert.rejects(cancelPendingOrderApi(request.orderId, '결제 취소', true))
  assert.deepEqual(calls.map(({ path, code }) => [path, code]), [
    ['/api/payments/complete', null], ['/api/payments/complete/recover', null],
    ['/api/payments/fail', 'PAY_PROCESS_ABORTED'], ['/api/payments/fail', 'USER_CANCEL'],
  ])
  assert.deepEqual(JSON.parse(String(calls[0].options?.body)), request)
  assert.deepEqual(JSON.parse(String(calls[1].options?.body)), request)
  assert.equal(calls[3].options?.keepalive, true)
})

test('treats network errors, gateway timeouts and in-progress approval as unconfirmed', () => {
  assert.equal(isApprovalUnconfirmed(new Error('connection lost')), true)
  for (const status of [401, 409, 504]) assert.equal(isApprovalUnconfirmed(new ApiRequestError('pending', status)), true)
  assert.equal(isApprovalUnconfirmed(new ApiRequestError('declined', 400)), false)
  assert.equal(canRetryPaymentApproval(new ApiRequestError('blocked', 409)), false)
  assert.equal(canRetryPaymentApproval(new ApiRequestError('blocked', 409, undefined, 'PAYMENT_APPROVAL_RETRYABLE')), true)
  assert.equal(isProviderFailureUnconfirmed(null), true)
  assert.equal(isProviderFailureUnconfirmed('NETWORK_ERROR'), true)
  assert.equal(isProviderFailureUnconfirmed('PAY_PROCESS_ABORTED'), false)
})
