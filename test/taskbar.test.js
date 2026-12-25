/**
 * Host side of the taskbar unread badge. The renderer paints the badge with
 * navigator.setAppBadge; these tests cover the state it draws from and the
 * EventSource that pushes that state. No browser or PowerShell is involved.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// `lib/state.js` reads DSH_HOME at import time, so set it before importing the Host.
const tempHome = mkdtempSync(path.join(os.tmpdir(), 'dsh-alert-badge-test-'))
process.env.DSH_HOME = tempHome

const { apply } = await import('../index.js')

const API = '/dsh-desktop-alert/api'
const EVENTS = '/dsh-desktop-alert/events'
const configFile = path.join(tempHome, 'desktop-alert', 'config.json')

/** Load the Host with a temp config and captured routes/listeners. */
function harness(initial = {}) {
  mkdirSync(path.dirname(configFile), { recursive: true })
  writeFileSync(configFile, JSON.stringify(initial), 'utf8')
  const routes = new Map()
  const listeners = new Map()
  const cleanups = []

  function effect(callback) {
    const dispose = callback()
    if (typeof dispose === 'function') cleanups.push(dispose)
    return typeof dispose === 'function' ? dispose : () => {}
  }

  const ctx = {
    // Root effects start/reset real PowerShell workers. Tests exercise only
    // the routes and listeners, so leave that effect unstarted.
    effect: () => () => {},
    on(name, listener) {
      const list = listeners.get(name) ?? []
      list.push(listener)
      listeners.set(name, list)
    },
    get() {
      return undefined
    },
    inject(_deps, callback) {
      callback({
        effect,
        webServer: {
          register(route) {
            routes.set(route.path, route)
            return () => routes.delete(route.path)
          },
        },
      })
    },
  }

  apply(ctx, {})

  return {
    routes,
    listeners,
    close() {
      for (const dispose of cleanups.splice(0).reverse()) {
        try { dispose() } catch { /* already gone */ }
      }
    },
  }
}

/** POST JSON to the panel route through the same handler the webserver calls. */
function post(handler, body) {
  return new Promise((resolve) => {
    const text = JSON.stringify(body)
    const req = {
      method: 'POST',
      url: API,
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

/** Open the events route and record the SSE frames written to the socket. */
function connect(route) {
  const req = new EventEmitter()
  req.method = 'GET'
  req.url = EVENTS
  req.headers = {}
  const res = new EventEmitter()
  res.statusCode = 0
  res.headers = {}
  res.chunks = []
  res.writableEnded = false
  res.setHeader = (name, value) => { res.headers[String(name).toLowerCase()] = String(value) }
  res.writeHead = (status, headers) => {
    res.statusCode = status
    for (const [name, value] of Object.entries(headers)) res.headers[name.toLowerCase()] = String(value)
  }
  res.write = (chunk) => {
    if (res.writableEnded) return false
    res.chunks.push(String(chunk))
    return true
  }
  res.end = (chunk) => {
    if (chunk) res.chunks.push(String(chunk))
    if (!res.writableEnded) {
      res.writableEnded = true
      res.emit('close')
    }
    return res
  }
  route.handler(req, res)
  return { req, res, events: () => badgeEvents(res) }
}

function badgeEvents(res) {
  const events = []
  for (const block of res.chunks.join('').split('\n\n')) {
    const data = block.split('\n').find((line) => line.startsWith('data:'))
    if (data !== undefined) events.push(JSON.parse(data.slice(5).trim()))
  }
  return events
}

function lastBadge(res) {
  const events = badgeEvents(res)
  return events[events.length - 1]
}

test('both badge routes are exact and explicitly require auth', (t) => {
  const h = harness({ mode: 'toast' })
  t.after(h.close)
  assert.equal(h.routes.get(API)?.kind, 'exact')
  assert.equal(h.routes.get(API)?.auth, 'required')
  assert.equal(h.routes.get(EVENTS)?.kind, 'exact')
  assert.equal(h.routes.get(EVENTS)?.auth, 'required')
})

test('a new event stream receives the current unread state immediately', (t) => {
  const h = harness({ mode: 'toast' })
  t.after(h.close)
  const stream = connect(h.routes.get(EVENTS))
  assert.equal(stream.res.statusCode, 200)
  assert.match(stream.res.headers['content-type'], /^text\/event-stream/)
  assert.equal(stream.res.headers['cache-control'], 'no-store')
  const state = lastBadge(stream.res)
  assert.equal(state.unread, 0)
  assert.equal(state.hold, false)
  assert.equal(state.taskbar, true)
  assert.equal(state.skipWhenForeground, true)
})

test('the test button holds an unread count until the Client acknowledges it', async (t) => {
  const h = harness({ mode: 'danmaku' })
  t.after(h.close)
  const stream = connect(h.routes.get(EVENTS))
  const handler = h.routes.get(API).handler

  let reply = await post(handler, { op: 'test' })
  assert.equal(reply.body.data.badge.unread, 1)
  assert.equal(reply.body.data.badge.hold, true)
  assert.equal(lastBadge(stream.res).unread, 1)
  assert.equal(lastBadge(stream.res).hold, true)

  reply = await post(handler, { op: 'seen' })
  assert.equal(reply.body.data.badge.unread, 0)
  assert.equal(reply.body.data.badge.hold, false)
  assert.equal(lastBadge(stream.res).unread, 0)
  assert.equal(lastBadge(stream.res).hold, false)
})

test('turning the taskbar switch off clears and broadcasts zero unread', async (t) => {
  const h = harness({ mode: 'danmaku', taskbar: true })
  t.after(h.close)
  const stream = connect(h.routes.get(EVENTS))
  const handler = h.routes.get(API).handler

  await post(handler, { op: 'test' })
  assert.equal(lastBadge(stream.res).unread, 1)

  // Joining the mode flip avoids starting the danmaku overlay in this test.
  const reply = await post(handler, { op: 'save', patch: { taskbar: false, mode: 'toast' } })
  assert.equal(reply.body.data.badge.unread, 0)
  assert.equal(reply.body.data.effective.taskbar, false)
  assert.equal(lastBadge(stream.res).taskbar, false)
  assert.equal(lastBadge(stream.res).unread, 0)
})

test('two sessions finishing together both count; a repeat of one session coalesces', (t) => {
  const h = harness({ mode: 'danmaku', coalesceMs: 1500 })
  t.after(h.close)
  const stream = connect(h.routes.get(EVENTS))
  const listener = h.listeners.get('session/event')[0]
  const session = (id, cwd) => ({ id, header: { id, cwd } })
  const finish = (s) => listener(s, { type: 'turn/end', data: { reason: { kind: 'completed' } } })

  finish(session('session-aaaaaaaa1111', 'E:\\work\\one'))
  finish(session('session-bbbbbbbb2222', 'E:\\work\\two'))
  assert.equal(lastBadge(stream.res).unread, 2)

  finish(session('session-aaaaaaaa1111', 'E:\\work\\one'))
  assert.equal(lastBadge(stream.res).unread, 2, 'same session inside the window is coalesced')

  listener(session('session-aaaaaaaa1111', 'E:\\work\\one'), { type: 'user/message' })
  assert.equal(lastBadge(stream.res).unread, 0, 'sending a message acknowledges the badge')
})

test('disposing the plugin ends streams and clears the badge state', (t) => {
  const h = harness({ mode: 'danmaku' })
  const stream = connect(h.routes.get(EVENTS))
  assert.equal(stream.res.writableEnded, false)
  h.close()
  assert.equal(stream.res.writableEnded, true)
  const state = lastBadge(stream.res)
  assert.equal(state.taskbar, false)
  assert.equal(state.unread, 0)
  assert.equal(h.routes.size, 0)
  t.after(() => rmSync(tempHome, { recursive: true, force: true }))
})
