import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  OrderWidgetRenderingError, paymentSelectionError, renderPaymentWidgets, trackPaymentSelection, virtualAccountMessage,
  unsupportedPaymentMethodMessage,
} from './order-widget-rendering'

const selectors = { payment: '#payment', agreement: '#agreement' }

function selectionFixture() {
  let selected: { method: string; card?: { easyPay: string } } = { method: 'CARD' }
  let notify = (_selection: { method: string }) => {}
  const errors: (string | undefined)[] = []
  const widget = {
    async getSelectedPaymentMethod() { return selected },
    on(event: 'paymentMethodSelect', callback: typeof notify) {
      assert.equal(event, 'paymentMethodSelect')
      notify = callback
    },
    async destroy() {},
  }
  return {
    errors,
    widget,
    select(method: string, card?: { easyPay: string }) {
      selected = { method, card }
      notify(selected)
    },
  }
}

test('blocks a default virtual account and enables card, transfer and card-based easy pay', async () => {
  const { widget, select, errors } = selectionFixture()
  select('VIRTUAL_ACCOUNT')
  const mounted = renderPaymentWidgets({
    renderPaymentMethods: async () => widget,
    renderAgreement: async () => ({ destroy: async () => {} }),
  }, selectors)
  await mounted.ready
  const paymentWidget = mounted.getPaymentWidget()
  assert.ok(paymentWidget)
  const tracker = trackPaymentSelection(paymentWidget, (error) => errors.push(error))
  assert.equal(await tracker.check(), virtualAccountMessage)
  for (const selection of [{ method: 'CARD' }, { method: 'TRANSFER' }, { method: 'CARD', card: { easyPay: 'TOSSPAY' } }]) {
    select(selection.method, selection.card)
    assert.equal(errors.at(-1), undefined)
    assert.equal(await tracker.check(), undefined)
    select('VIRTUAL_ACCOUNT')
    assert.equal(errors.at(-1), virtualAccountMessage)
  }
  tracker.dispose()
  await mounted.dispose()
  assert.equal(mounted.getPaymentWidget(), undefined)
})

test('blocks a failed selection lookup and recovers on a selection event', async () => {
  const { widget, select, errors } = selectionFixture()
  widget.getSelectedPaymentMethod = async () => { throw new Error('private SDK detail') }
  const tracker = trackPaymentSelection(widget, (error) => errors.push(error))
  assert.equal(await tracker.check(), paymentSelectionError)
  assert.deepEqual(errors, [paymentSelectionError])
  select('CARD')
  assert.equal(errors.at(-1), undefined)
  tracker.dispose()
})

test('blocks every unsupported or missing method both on selection and on lookup', async () => {
  const { widget, select, errors } = selectionFixture()
  const tracker = trackPaymentSelection(widget, (error) => errors.push(error))
  for (const method of [
    'MOBILE_PHONE', 'CULTURE_GIFT_CERTIFICATE', 'BOOK_GIFT_CERTIFICATE', 'GAME_GIFT_CERTIFICATE',
    'FOREIGN_EASY_PAY', 'BRANDPAY', 'KEYIN', 'CUSTOM', 'EASY_PAY', 'UNKNOWN',
  ]) {
    select(method)
    assert.equal(errors.at(-1), unsupportedPaymentMethodMessage)
    assert.equal(await tracker.check(), unsupportedPaymentMethodMessage)
  }
  for (const method of ['', '   ']) {
    select(method)
    assert.equal(errors.at(-1), paymentSelectionError)
    assert.equal(await tracker.check(), paymentSelectionError)
  }
  select('TRANSFER')
  assert.equal(errors.at(-1), undefined)
  assert.equal(await tracker.check(), undefined)
  tracker.dispose()
})

test('interrupts an SDK lookup on selection or disposal and ignores late results', async () => {
  const { widget, select, errors } = selectionFixture()
  let resolve!: (selection: { method: string }) => void
  widget.getSelectedPaymentMethod = () => new Promise((done) => { resolve = done })
  const tracker = trackPaymentSelection(widget, (error) => errors.push(error))
  const stale = tracker.check()
  select('MOBILE_PHONE')
  assert.equal(await stale, unsupportedPaymentMethodMessage)
  resolve({ method: 'CARD' })
  assert.deepEqual(errors, [unsupportedPaymentMethodMessage])

  const unmounted = tracker.check()
  tracker.dispose()
  select('CARD')
  assert.equal(await unmounted, paymentSelectionError)
  resolve({ method: 'CARD' })
  assert.equal(await tracker.check(), paymentSelectionError)
  assert.deepEqual(errors, [unsupportedPaymentMethodMessage])
})

test('fails closed if the SDK never returns the selected payment method', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { widget, errors } = selectionFixture()
  widget.getSelectedPaymentMethod = () => new Promise(() => {})
  const tracker = trackPaymentSelection(widget, (error) => errors.push(error))
  const pending = tracker.check()
  t.mock.timers.tick(5_000)
  assert.equal(await pending, paymentSelectionError)
  assert.deepEqual(errors, [paymentSelectionError])
  tracker.dispose()
})

test('renders official methods and agreement and disposes both exactly once', async () => {
  const calls: string[] = []
  const mounted = renderPaymentWidgets({
    renderPaymentMethods: async ({ selector }) => {
      calls.push(selector)
      return { destroy: async () => { calls.push('payment destroyed') } }
    },
    renderAgreement: async ({ selector }) => {
      calls.push(selector)
      return { destroy: async () => { calls.push('agreement destroyed') } }
    },
  }, selectors)
  await mounted.ready
  await Promise.all([mounted.dispose(), mounted.dispose()])
  assert.deepEqual(calls, ['#payment', '#agreement', 'agreement destroyed', 'payment destroyed'])
})

test('Strict Mode cleanup before rendering creates no stale widgets', async () => {
  let renders = 0
  const widgets = {
    renderPaymentMethods: async () => { renders++; return { destroy: async () => {} } },
    renderAgreement: async () => { renders++; return { destroy: async () => {} } },
  }
  const stale = renderPaymentWidgets(widgets, selectors)
  const disposal = stale.dispose()
  const current = renderPaymentWidgets(widgets, selectors)
  await Promise.all([stale.ready, disposal, current.ready])
  assert.equal(renders, 2)
  await current.dispose()
})

test('late render is destroyed before a replacement mounts', async () => {
  const calls: string[] = []
  let finish!: () => void
  let started!: () => void
  const begun = new Promise<void>(resolve => { started = resolve })
  const gate = new Promise<void>(resolve => { finish = resolve })
  let count = 0
  const widgets = {
    renderPaymentMethods: async () => {
      const id = ++count
      calls.push('start ' + id)
      if (id === 1) { started(); await gate }
      return { destroy: async () => { calls.push('destroy ' + id) } }
    },
    renderAgreement: async () => ({ destroy: async () => {} }),
  }
  const stale = renderPaymentWidgets(widgets, selectors)
  await begun
  const disposal = stale.dispose()
  const current = renderPaymentWidgets(widgets, selectors)
  finish()
  await Promise.all([stale.ready, disposal, current.ready])
  assert.deepEqual(calls, ['start 1', 'destroy 1', 'start 2'])
  await current.dispose()
})

for (const stage of ['payment', 'agreement'] as const) {
  test(stage + ' failure is sanitized and partial widgets are cleaned before retry', async () => {
    let failing = true
    let destroyed = 0
    const widgets = {
      renderPaymentMethods: async () => {
        if (failing && stage === 'payment') throw new Error('private SDK detail')
        return { destroy: async () => { destroyed++ } }
      },
      renderAgreement: async () => {
        if (failing) throw new Error('private SDK detail')
        return { destroy: async () => { destroyed++ } }
      },
    }
    const first = renderPaymentWidgets(widgets, selectors)
    await assert.rejects(first.ready, (error: unknown) => {
      assert.ok(error instanceof OrderWidgetRenderingError)
      assert.equal(error.stage, stage)
      assert.ok(!error.message.includes('private SDK detail'))
      return true
    })
    assert.equal(destroyed, stage === 'agreement' ? 1 : 0)
    await first.dispose()
    failing = false
    const second = renderPaymentWidgets(widgets, selectors)
    await second.ready
    await second.dispose()
  })
}

test('failed destroy blocks duplicate rendering until a page reload', async () => {
  let renders = 0
  const widgets = {
    renderPaymentMethods: async () => {
      renders++
      return { destroy: async () => { throw new Error('private') } }
    },
    renderAgreement: async () => ({ destroy: async () => {} }),
  }
  const first = renderPaymentWidgets(widgets, selectors)
  await first.ready
  await assert.rejects(first.dispose(), { stage: 'cleanup' })
  const second = renderPaymentWidgets(widgets, selectors)
  await assert.rejects(second.ready, { stage: 'cleanup' })
  assert.equal(renders, 1)
  await second.dispose()
})
