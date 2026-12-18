// Modified 2026-12-18: cover dependent signal state before abort callbacks.
const test = require('brittle')
const { AbortController, AbortSignal } = require('.')

function noop() {}

test('basic', (t) => {
  t.plan(6)

  const controller = new AbortController()

  const signal = controller.signal

  signal.addEventListener('abort', (event) => {
    t.is(event.type, 'abort')
    t.is(event.target, signal)
  })

  t.is(signal.aborted, false)

  controller.abort(new Error('Abort reason'))

  t.is(signal.aborted, true)
  t.is(signal.reason.message, 'Abort reason')
  t.exception(() => signal.throwIfAborted(), /Abort reason/)
})

test('AbortSignal, abort', (t) => {
  t.plan(2)

  const signal = AbortSignal.abort(new Error('boom!'))

  signal.addEventListener('abort', (event) => {
    t.fail()
  })

  t.is(signal.aborted, true)
  t.is(signal.reason.message, 'boom!')
})

test('AbortSignal, abort, default reason', (t) => {
  t.plan(2)

  const signal = AbortSignal.abort()

  signal.addEventListener('abort', (event) => {
    t.fail()
  })

  t.is(signal.aborted, true)
  t.is(signal.reason.message, 'The operation was aborted')
})

test('AbortSignal, timeout', (t) => {
  t.plan(1)

  const keepTestAlive = setInterval(noop)
  t.teardown(() => clearInterval(keepTestAlive))

  const signal = AbortSignal.timeout(100)

  signal.addEventListener('abort', (event) => {
    t.is(signal.reason.message, 'The operation timed out')
  })
})

test('AbortSignal, from aborted', (t) => {
  t.plan(2)

  const signal = AbortSignal.any([AbortSignal.abort(new Error('boom!'))])

  signal.addEventListener('abort', (event) => {
    t.fail()
  })

  t.is(signal.aborted, true)
  t.is(signal.reason.message, 'boom!')
})

test('AbortSignal, any, from controller', (t) => {
  t.plan(4)

  const controller = new AbortController()

  const signal = AbortSignal.any([controller.signal])

  signal.addEventListener('abort', (event) => {
    t.is(signal.reason.message, 'boom!')
  })

  t.is(signal.aborted, false)

  controller.abort(new Error('boom!'))

  t.is(signal.aborted, true)
  t.is(signal.reason.message, 'boom!')
})

test('AbortSignal, any, recursive', (t) => {
  t.plan(3)

  const first = new AbortController()
  const second = AbortSignal.any([first.signal])
  const third = AbortSignal.any([second])

  third.addEventListener('abort', (event) => {
    t.is(third.reason.message, 'boom!')
  })

  first.abort(new Error('boom!'))

  t.is(third.aborted, true)
  t.is(third.reason.message, 'boom!')
})

test('AbortSignal, any, dependents are aborted before source listeners run', (t) => {
  const controller = new AbortController()
  const first = AbortSignal.any([controller.signal])
  const nested = AbortSignal.any([first])
  const reason = new Error('first reason')
  const events = []

  controller.signal.addEventListener('abort', () => {
    events.push('source')
    for (const signal of [first, nested]) {
      t.is(signal.aborted, true)
      t.is(signal.reason, reason)
      t.exception(() => signal.throwIfAborted(), reason)
    }
  })
  first.addEventListener('abort', () => events.push('first'))
  nested.addEventListener('abort', () => events.push('nested'))

  controller.abort(reason)

  t.alike(events, ['source', 'first', 'nested'])
})

test('AbortSignal, any, reentrant sources cannot replace the first reason', (t) => {
  const first = new AbortController()
  const second = new AbortController()
  const signal = AbortSignal.any([first.signal, second.signal, first.signal])
  const nested = AbortSignal.any([signal, second.signal])
  const reason = new Error('first reason')
  const events = []

  first.signal.addEventListener('abort', () => {
    events.push('first source')
    second.abort(new Error('second reason'))
  })
  second.signal.addEventListener('abort', () => events.push('second source'))
  signal.addEventListener('abort', () => events.push('dependent'))
  nested.addEventListener('abort', () => events.push('nested'))

  first.abort(reason)

  t.is(signal.reason, reason)
  t.is(nested.reason, reason)
  t.alike(events, ['first source', 'second source', 'dependent', 'nested'])
})

test('AbortSignal, any, callback-created signals see the settled dependency', (t) => {
  const first = new AbortController()
  const second = new AbortController()
  const signal = AbortSignal.any([first.signal])
  const reason = new Error('first reason')
  let created
  let events = 0

  first.signal.addEventListener('abort', () => {
    created = AbortSignal.any([second.signal, signal])
    t.is(created.aborted, true)
    t.is(created.reason, reason)
    created.addEventListener('abort', () => events++)
    second.abort(new Error('second reason'))
  })

  first.abort(reason)

  t.is(created.reason, reason)
  t.is(events, 0)
})
