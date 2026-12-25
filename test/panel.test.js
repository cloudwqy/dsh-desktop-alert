/**
 * The panel talks to the Host over one POST route. These tests drive that route
 * with a stub context: no DSH process, no browser, no PowerShell — just the
 * request/response contract the sidebar depends on.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// `lib/state.js` resolves DSH_HOME at import time, so this has to happen first.
const tempHome = mkdtempSync(path.join(os.tmpdir(), 'dsh-alert-test-'))
process.env.DSH_HOME = tempHome

const { apply, name, Config } = await import('../index.js')

const configFile = path.join(tempHome, 'desktop-alert', 'config.json')

/** Build the minimal Host context the plugin uses, capturing the web route. */
function harness() {
  const routes = []
  const ctx = {
    // In production this starts the warm PowerShell workers. These tests only
    // exercise the HTTP contract, so keep the root effect a no-op.
    effect: () => () => {},
    on() {},
    get() {
      return undefined
    },
    inject(deps, callback) {
      callback({
        effect(fn) {
          const dispose = fn()
          return typeof dispose === 'function' ? dispose : () => {}
        },
        webServer: {
          register(route) {
            routes.push(route)
            return () => {}
          },
        },
      })
    },
  }
  apply(ctx, {})
  return routes[0]
}

/** POST one JSON body to the panel route. */
function post(handler, body) {
  return new Promise((resolve) => {
    const text = JSON.stringify(body)
    const req = {
      method: 'POST',
      url: '/dsh-desktop-alert/api',
      headers: {},
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(text)
      },
    }
    const res = {
      statusCode: 0,
      setHeader() {},
      end(payload) {
        resolve({ status: this.statusCode, body: JSON.parse(payload) })
      },
    }
    Promise.resolve(handler(req, res)).catch((error) => resolve({ status: 500, body: { error: String(error) } }))
  })
}

test('the module exports what the bundle needs', () => {
  assert.equal(name, 'desktop-alert')
  assert.ok(Config === undefined || Config !== null)
})

test('the panel route is registered', () => {
  const route = harness()
  assert.equal(route.path, '/dsh-desktop-alert/api')
  assert.equal(route.auth, 'required')
})

test('saving one switch writes only that key and keeps defaults out of the file', async () => {
  rmSync(configFile, { force: true })
  const route = harness()
  const reply = await post(route.handler, { op: 'save', patch: { danmakuSize: 40 } })
  assert.equal(reply.status, 200)
  assert.equal(reply.body.ok, true)
  const stored = JSON.parse(readFileSync(configFile, 'utf8'))
  assert.equal(stored.danmakuSize, 40)
  assert.equal('danmakuTrack' in stored, false, 'defaults must not be persisted')
})

test('a saved value survives the next resolve', async () => {
  const route = harness()
  const reply = await post(route.handler, { op: 'save', patch: { danmakuBorderColor: '#ff6699' } })
  assert.equal(reply.body.data.effective.danmakuBorderColor, '#FF6699')
})

test('an unknown op is a 400, not a crash', async () => {
  const route = harness()
  const reply = await post(route.handler, { op: 'nonsense' })
  assert.equal(reply.status, 400)
  assert.equal(reply.body.ok, false)
})

test('a test notification always reports success', async () => {
  const route = harness()
  const reply = await post(route.handler, { op: 'test' })
  assert.equal(reply.status, 200)
  assert.equal(reply.body.ok, true)
})

test('the panel state carries everything the sidebar renders', async () => {
  const route = harness()
  const reply = await post(route.handler, { op: 'test' })
  const state = reply.body.data
  for (const key of ['config', 'effective', 'defaults', 'worker', 'delivery', 'platform']) {
    assert.ok(key in state, `missing ${key}`)
  }
  assert.equal(typeof state.effective.danmakuSize, 'number')
})

test('cleanup', () => {
  rmSync(tempHome, { recursive: true, force: true })
})
