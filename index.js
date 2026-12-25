/**
 * dsh-desktop-alert — Host half.
 *
 * Windows system notifications and a desktop danmaku overlay for a backgrounded
 * DeepSeek Harness: one when a tool needs your approval or the model asks you a
 * question, one when a turn or a background job finishes.
 *
 * Wiring only. Configuration lives in `lib/config.js`, on-disk paths and the
 * diagnostic log in `lib/state.js`, delivery in `lib/toast.js` and
 * `lib/danmaku.js`, and the PowerShell programs in `scripts/*.ps1`.
 *
 * Nothing here answers anything — every listener delegates with `next()`, it
 * only observes.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { DEFAULTS, mergeConfig, resolveConfig } from './lib/config.js'
import { clearDanmakuQueue, ensureDanmakuWorker, queueDanmaku, stopDanmakuWorker } from './lib/danmaku.js'
import { CONFIG_FILE, HEARTBEAT_FILE, diag, ensureStateDir, readJsonFile, TRACE_FILE } from './lib/state.js'
import { isSubagentSession, sessionHeading, tidy } from './lib/text.js'
import { danmakuLine, noticeHeading } from './lib/notice.js'
import { showToast, startWorker, stopWorker, toastWorkerRunning } from './lib/toast.js'

export { Config } from './lib/config.js'

export const name = 'desktop-alert'

/**
 * Register the notification sources.
 * @param {object} ctx - Host plugin context.
 * @param {object} [rowConfig] - the bundle row's `config` mapping.
 */
export function apply(ctx, rowConfig) {
  ensureStateDir()
  const startup = resolveConfig(rowConfig)
  diag(`activate ${JSON.stringify(startup)}`)

  // Keep the toast worker warm: a cold powershell.exe plus its first WinRT
  // activation costs 4–6 s, which is exactly the delay a "someone is waiting on
  // you" notification cannot afford. One idle PowerShell is the price.
  if (process.platform === 'win32') {
    ctx.effect(() => {
      startWorker()
      clearDanmakuQueue()
      // The overlay exits on its own when this stops: a dead plugin leaves no
      // invisible always-on-top window behind.
      const beat = () => {
        try {
          writeFileSync(HEARTBEAT_FILE, String(Date.now()))
        } catch {
          /* state dir gone */
        }
      }
      beat()
      const timer = setInterval(beat, 10_000)
      if (typeof timer.unref === 'function') timer.unref()
      // Danmaku mode pays the ~1 s WPF start up front so the first line is instant.
      if (startup.mode === 'danmaku') ensureDanmakuWorker()
      return () => {
        clearInterval(timer)
        stopWorker()
        stopDanmakuWorker()
      }
    }, 'desktop-alert: toast worker')
  }

  /** Last emission time per notification kind, for coalescing. */
  const lastEmit = new Map()
  /** Most recent assistant text per session id, used as the turn-end summary. */
  const lastText = new Map()
  /** What the panel shows as "最近一条": the last toast this plugin handed off. */
  const lastNotice = { at: 0, title: '', body: '' }
  /** When the person last answered an approval/question, per session id. */
  const lastAnswer = new Map()
  /** Last approval we told them about, per session id, so a re-ask does not double up. */
  const lastApproval = new Map()
  /** The same tool asking again this soon after you clicked is the same dialog. */
  const REASK_QUIET_MS = 10_000
  /**
   * Taskbar unread state. The Host only counts; Electron's Badging API (called
   * by the Client, inside the window's renderer) paints the count. A plain
   * Node process cannot set another process's taskbar overlay directly:
   * SetOverlayIcon returned E_FAIL cross-process on the Windows 10 19045 host
   * this was tested on.
   */
  const badge = { unread: 0, hold: false, seq: 0 }
  const badgeClients = new Set()

  function sessionKey(session) {
    return String(session?.header?.id ?? session?.id ?? '')
  }

  /** True when this kind may emit now for this session; records the emission. */
  function admit(kind, config, scope = '') {
    const now = Date.now()
    const key = `${kind}\u0000${scope}`
    if (now - (lastEmit.get(key) ?? 0) < config.coalesceMs) return false
    lastEmit.set(key, now)
    return true
  }

  /** The state a Client needs to decide whether the taskbar should show a count. */
  function badgeSnapshot(config = resolveConfig(rowConfig), bump = true) {
    if (bump) badge.seq += 1
    return {
      seq: badge.seq,
      unread: badge.unread,
      hold: badge.hold === true,
      taskbar: config.taskbar === true,
      skipWhenForeground: config.skipWhenForeground === true,
      at: Date.now(),
    }
  }

  function badgeFrame(config) {
    return `event: badge\ndata: ${JSON.stringify(badgeSnapshot(config))}\n\n`
  }

  /** Push the unread state to every open EventSource. */
  function broadcastBadge(config = resolveConfig(rowConfig)) {
    const state = badgeSnapshot(config)
    const frame = `event: badge\ndata: ${JSON.stringify(state)}\n\n`
    for (const client of [...badgeClients]) {
      try {
        if (client.writableEnded === true) {
          badgeClients.delete(client)
          continue
        }
        client.write(frame)
      } catch (error) {
        badgeClients.delete(client)
        diag(`badge stream write: ${error?.message ?? error}`)
      }
    }
    return state
  }

  function markUnread(hold, config = resolveConfig(rowConfig)) {
    if (badge.unread < 999) badge.unread += 1
    if (hold) badge.hold = true
    broadcastBadge(config)
  }

  /** Clear everything the user has now seen (window focus, a message, or the test reset). */
  function acknowledgeBadge(config = resolveConfig(rowConfig)) {
    const changed = badge.unread !== 0 || badge.hold === true || badge.seq === 0
    badge.unread = 0
    badge.hold = false
    if (changed) broadcastBadge(config)
    return changed
  }

  /**
   * Resolve the live config, build the two-line toast, and hand it to PowerShell.
   * @param {object} notice - heading source, second line, and stickiness.
   */
  function emit(notice) {
    const config = resolveConfig(rowConfig)
    const title = sessionHeading(ctx, notice.session, config)
    const heading = noticeHeading(title, isSubagentSession(notice.session))
    const body = [notice.action, notice.detail]
      .filter((part) => typeof part === 'string' && part.trim() !== '')
      .join(' · ')
      .slice(0, 220)
    diag(`emit ${heading} :: ${body.slice(0, 160)}`)
    lastNotice.at = Date.now()
    lastNotice.title = heading
    lastNotice.body = body
    if (config.taskbar === true) markUnread(false, config)
    if (config.mode === 'danmaku') {
      // Danmaku carries one line only, and nothing that would outlive it: a
      // 「常驻」 marker belongs to the toast, where it is actually true.
      queueDanmaku(config, tidy(danmakuLine(heading, notice.action, body), 60))
      return config
    }
    showToast(config, { title: heading, body, sticky: notice.sticky })
    return config
  }

  function rememberAssistantText(session, event) {
    try {
      const content = event?.data?.message?.content
      if (!Array.isArray(content)) return
      const text = content
        .filter((block) => block?.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join(' ')
        .trim()
      if (text === '') return
      const id = String(session?.header?.id ?? session?.id ?? '')
      if (id === '') return
      if (lastText.size > 200) lastText.clear()
      lastText.set(id, text)
    } catch (error) {
      diag(`assistant text: ${error?.message ?? error}`)
    }
  }

  function takeAssistantText(session) {
    const id = String(session?.header?.id ?? session?.id ?? '')
    if (id === '') return ''
    const text = lastText.get(id) ?? ''
    lastText.delete(id)
    return text
  }

  // Observe only: both waterfall listeners must always delegate to `next()` so
  // the composed answerers still own the decision. `prepend` keeps them ahead of
  // the bridge that forwards the request to the Web UI, which would otherwise
  // consume the waterfall before these listeners ran.
  ctx.on('approval/request', (request, next) => {
    try {
      const config = resolveConfig(rowConfig)
      const key = sessionKey(request?.agent?.session)
      const tool = tidy(request?.toolName, 48)
      const answeredAt = lastAnswer.get(key) ?? 0
      const previous = lastApproval.get(key)
      // You just clicked on this very tool; a second toast for the same dialog
      // adds nothing.
      if (previous !== undefined && previous.tool === tool && Date.now() - answeredAt < REASK_QUIET_MS) {
        diag(`skip approval: ${tool} re-asked ${Math.round((Date.now() - answeredAt) / 1000)}s after your click`)
      } else if (config.approval && admit('approval', config, key)) {
        lastApproval.set(key, { tool, at: Date.now() })
        emit({
          kind: 'approval',
          session: request?.agent?.session,
          action: '需要你授权',
          detail: [tool, tidy(request?.reason, config.summaryChars)]
            .filter((part) => part !== '')
            .join(' · '),
          sticky: config.approvalSticky,
        })
      }
    } catch (error) {
      diag(`approval listener: ${error?.message ?? error}`)
    }
    const settled = next()
    // Resolves once the person clicks: from then on they are at the keyboard.
    Promise.resolve(settled).then(() => {
      lastAnswer.set(sessionKey(request?.agent?.session), Date.now())
    }, () => {})
    return settled
  }, { prepend: true })

  ctx.on('user-questions/request', (request, next) => {
    try {
      const config = resolveConfig(rowConfig)
      if (config.question && admit('question', config, sessionKey(request?.agent?.session))) {
        const first = Array.isArray(request?.questions) ? request.questions[0] : undefined
        emit({
          kind: 'question',
          session: request?.agent?.session,
          action: '等你回答',
          detail: tidy(first?.question ?? '', config.summaryChars),
          sticky: config.approvalSticky,
        })
      }
    } catch (error) {
      diag(`question listener: ${error?.message ?? error}`)
    }
    const settled = next()
    Promise.resolve(settled).then(() => {
      lastAnswer.set(sessionKey(request?.agent?.session), Date.now())
    }, () => {})
    return settled
  }, { prepend: true })

  ctx.on('session/event', (session, event) => {
    try {
      if (event === null || typeof event !== 'object') return
      if (event.type === 'user/message') {
        // Typing a new message is an acknowledgement, even when the focus
        // event was missed while the renderer was loading.
        acknowledgeBadge()
        return
      }
      if (event.type === 'assistant/message') {
        rememberAssistantText(session, event)
        return
      }
      if (event.type === 'job/settled') {
        const data = event.data ?? {}
        const config = resolveConfig(rowConfig)
        // `teardown` means the owning agent went away — nobody is waiting on it.
        if (!config.job || data.cause === 'teardown') return
        const action = data.status === 'completed'
          ? '后台任务完成'
          : data.status === 'failed' ? '后台任务失败' : '后台任务被终止'
        const seconds = Number.isFinite(data.startedAt) && Number.isFinite(data.finishedAt)
          ? Math.max(0, Math.round((data.finishedAt - data.startedAt) / 1000))
          : undefined
        // Every shell command settles as a job here, so a threshold keeps a run of
        // two-second commands from turning into a danmaku queue. Failures always speak.
        if (data.status === 'completed' && seconds !== undefined && seconds < config.jobMinSeconds) {
          diag(`job skipped: ${seconds}s < ${config.jobMinSeconds}s`)
          return
        }
        if (!admit('job', config, sessionKey(session))) return
        emit({
          kind: 'job',
          session,
          action,
          detail: [
            tidy(data.kind, 16),
            tidy(data.label, config.summaryChars),
            seconds === undefined ? '' : `用时 ${seconds}s`,
            tidy(data.detail, config.summaryChars),
          ].filter((part) => part !== '').join(' · '),
          sticky: false,
        })
        return
      }
      if (event.type !== 'turn/end') return

      const config = resolveConfig(rowConfig)
      const summary = takeAssistantText(session)
      if (!config.turnEnd) return
      if (isSubagentSession(session) && !config.subagent) return
      if (!admit('turn', config, sessionKey(session))) return

      const reason = event.data?.reason ?? {}
      let action = '本轮完成'
      let detail = tidy(summary, config.summaryChars)
      switch (reason.kind) {
        case 'error':
          action = '本轮出错'
          detail = tidy(reason.error?.message, config.summaryChars)
          break
        case 'aborted':
          action = '本轮已中止'
          break
        case 'max-tokens':
          action = '本轮被截断'
          break
        case 'blocked':
          action = '本轮被拦下'
          break
        case 'interrupted':
          action = '本轮中断'
          break
        default:
          break
      }
      emit({ kind: 'turnEnd', session, action, detail, sticky: false })
    } catch (error) {
      diag(`session listener: ${error?.message ?? error}`)
    }
  })

  /**
   * Only the values that differ from the defaults go to disk, so a future
   * default change still reaches a user who only flipped one switch.
   * @param {object} current - the resolved config the panel is editing.
   * @returns {object} the sparse config file contents to persist.
   */
  function sparseConfig(current) {
    const sparse = {}
    for (const key of Object.keys(DEFAULTS)) {
      if (current[key] !== DEFAULTS[key]) sparse[key] = current[key]
    }
    return sparse
  }

  /** Last line the PowerShell side wrote: shown / skipped-foreground / failed: … */
  function lastDelivery() {
    try {
      const text = readFileSync(TRACE_FILE, 'utf8').trim()
      if (text === '') return ''
      const lines = text.split(/\r?\n/)
      const line = lines[lines.length - 1] ?? ''
      const match = /^\S+\s+(.*)$/.exec(line)
      return match === null ? '' : match[1].trim()
    } catch {
      return ''
    }
  }

  /** What the panel renders: live settings, delivery state, and the last toast. */
  function panelState() {
    const config = resolveConfig(rowConfig)
    return {
      config: sparseConfig(config),
      effective: config,
      defaults: DEFAULTS,
      worker: { running: toastWorkerRunning() },
      last: lastNotice.at === 0 ? null : { ...lastNotice },
      delivery: lastDelivery(),
      badge: { unread: badge.unread, hold: badge.hold, seq: badge.seq },
      platform: process.platform,
    }
  }

  /** Queue a toast that ignores the foreground rule, so the panel can always prove itself. */
  function fireTest(text) {
    const config = resolveConfig(rowConfig)
    const body = tidy(text, 160) || '看到这条，就说明通知这条路是通的。'
    diag(`test :: ${body}`)
    lastNotice.at = Date.now()
    lastNotice.title = 'DSH 测试通知'
    lastNotice.body = body
    if (config.taskbar === true) markUnread(true, config)
    if (config.mode === 'danmaku') {
      queueDanmaku(config, 'DSH 测试弹幕 · 这条能看见就通了', { test: true })
      return
    }
    showToast({ ...config, skipWhenForeground: false }, {
      title: 'DSH 测试通知',
      body,
      sticky: false,
    })
  }

  const ROUTE = '/dsh-desktop-alert/api'
  const EVENTS_ROUTE = '/dsh-desktop-alert/events'

  function sendJson(res, status, payload) {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(payload))
  }

  async function readJsonBody(req) {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 64 * 1024) return null
      chunks.push(chunk)
    }
    const text = Buffer.concat(chunks).toString('utf8')
    if (text.trim() === '') return {}
    try {
      return JSON.parse(text)
    } catch {
      return undefined
    }
  }

  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => {
      const disposePanel = scope.webServer.register({
        kind: 'exact',
        path: ROUTE,
        // The DSH webserver already requires authentication by default; make
        // that explicit so a future web-composition change cannot expose the
        // configuration endpoint or its test button.
        auth: 'required',
        handler: async (req, res) => {
          diag(`panel ${req.method} ${String(req.url ?? '')} start`)
          try {
            if (req.method === 'GET') {
              sendJson(res, 200, { ok: true, data: panelState() })
              diag('panel GET ok')
              return
            }
            if (req.method !== 'POST') {
              res.statusCode = 405
              res.setHeader('allow', 'GET, POST')
              res.end()
              diag(`panel ${req.method} 405`)
              return
            }
            const body = await readJsonBody(req)
            if (body === undefined) {
              sendJson(res, 400, { ok: false, error: 'body must be JSON' })
              diag('panel POST 400 bad json')
              return
            }
            const op = String(body?.op ?? '')
            if (op === 'log') {
              diag(`panel client: ${tidy(body?.text, 200)}`)
              sendJson(res, 200, { ok: true, data: { logged: true } })
              return
            }
            if (op === 'seen') {
              acknowledgeBadge()
              sendJson(res, 200, { ok: true, data: panelState() })
              return
            }
            if (op === 'test') {
              fireTest(body?.text)
              sendJson(res, 200, { ok: true, data: panelState() })
              diag('panel POST test ok')
              return
            }
            if (op === 'save') {
              const patch = body?.patch
              const stored = readJsonFile(CONFIG_FILE)
              const base = stored !== null && typeof stored === 'object' ? { ...stored } : {}
              if (patch !== null && typeof patch === 'object') {
                for (const key of Object.keys(DEFAULTS)) {
                  if (patch[key] !== undefined) base[key] = patch[key]
                }
              }
              // Read, merge, and write in one synchronous stretch: a second click
              // can never interleave a stale snapshot into the file.
              const merged = mergeConfig(rowConfig, base)
              ensureStateDir()
              const saved = sparseConfig(merged)
              writeFileSync(CONFIG_FILE, `${JSON.stringify(saved, null, 2)}\n`, 'utf8')
              diag(`config saved ${JSON.stringify(saved)}`)
              // The overlay only exists while it is the chosen mode: leaving it
              // running in toast mode would be a stray topmost window for nothing.
              if (merged.mode === 'danmaku') ensureDanmakuWorker()
              else stopDanmakuWorker()
              if (merged.taskbar !== true) {
                badge.unread = 0
                badge.hold = false
              }
              // Also carries a flipped skipWhenForeground to the badge owner.
              broadcastBadge(merged)
              sendJson(res, 200, { ok: true, data: panelState() })
              return
            }
            sendJson(res, 400, { ok: false, error: `unknown op: ${op}` })
            diag(`panel POST 400 unknown op ${op}`)
          } catch (error) {
            diag(`panel threw: ${error?.message ?? error}`)
            sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
          }
        },
      })

      const disposeEvents = scope.webServer.register({
        kind: 'exact',
        path: EVENTS_ROUTE,
        auth: 'required',
        handler: (req, res) => {
          if (req.method !== 'GET') {
            res.statusCode = 405
            res.setHeader('allow', 'GET')
            res.end()
            return
          }
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-store',
            'connection': 'keep-alive',
            'x-accel-buffering': 'no',
          })
          res.write('retry: 1500\n\n')
          // Send the current state before registering, so a successful write
          // costs nothing and a closed socket cannot join the broadcast set.
          res.write(badgeFrame(resolveConfig(rowConfig)))
          badgeClients.add(res)
          diag('badge stream open')
          const remove = () => {
            if (badgeClients.delete(res)) diag('badge stream closed')
          }
          req.on?.('close', remove)
          res.on?.('close', remove)
        },
      })

      return () => {
        try { disposePanel?.() } catch { /* route already gone */ }
        try { disposeEvents?.() } catch { /* route already gone */ }
        badge.seq += 1
        const off = `event: badge\ndata: ${JSON.stringify({ seq: badge.seq, unread: 0, hold: false, taskbar: false, skipWhenForeground: true, at: Date.now() })}\n\n`
        for (const res of [...badgeClients]) {
          try { res.end(off) } catch { /* already closed */ }
        }
        badgeClients.clear()
      }
    }, 'desktop-alert: panel api and badge stream')
  })

  if (startup.announceOnStart) {
    try {
      emit({
        session: undefined,
        action: '提醒已就绪',
        detail: '授权、提问、轮次结束都会弹系统通知。',
        sticky: false,
      })
    } catch (error) {
      diag(`announce: ${error?.message ?? error}`)
    }
  }
}
