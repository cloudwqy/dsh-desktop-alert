/**
 * Windows toast delivery: one warm PowerShell worker, with a one-shot process as
 * the fallback when the worker cannot start.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { diag, TRACE_FILE } from './state.js'
import { xmlEscape } from './text.js'
import { powershellPath } from './powershell.js'

const SCRIPTS_DIR = fileURLToPath(new URL('../scripts/', import.meta.url))
const TOAST_WORKER_SCRIPT = path.join(SCRIPTS_DIR, 'toast-worker.ps1')
const TOAST_ONCE_SCRIPT = path.join(SCRIPTS_DIR, 'toast-once.ps1')

/** Assemble the toast payload for the WinRT API. */
export function toastXml({ title, body, sticky, sound }) {
  const attributes = sticky ? ' scenario="reminder"' : ''
  const audio = sound === 'none'
    ? '<audio silent="true"/>'
    : '<audio src="ms-winsoundevent:Notification.Default"/>'
  return `<toast${attributes}><visual><binding template="ToastText02">`
    + `<text id="1">${xmlEscape(title)}</text><text id="2">${xmlEscape(body)}</text>`
    + `</binding></visual>${audio}</toast>`
}

/** The warm toast worker; null while it is not running. */
let worker = null

/**
 * Whether the warm worker is up right now — the panel shows it as a health dot.
 * @returns {boolean} true while the long-lived process is alive.
 */
export function toastWorkerRunning() {
  return worker !== null
}

export function startWorker() {
  try {
    const child = spawn(
      powershellPath(),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', TOAST_WORKER_SCRIPT],
      {
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'ignore'],
        env: { ...process.env, DSH_ALERT_TRACE: TRACE_FILE },
      },
    )
    child.on('error', (error) => diag(`worker error: ${error?.message ?? error}`))
    child.on('exit', () => {
      if (worker?.child === child) worker = null
    })
    child.stdin?.on('error', () => {
      if (worker?.child === child) worker = null
    })
    child.unref()
    worker = { child }
    diag('worker started')
    return worker
  } catch (error) {
    diag(`worker threw: ${error?.message ?? error}`)
    return null
  }
}

export function stopWorker() {
  const current = worker
  worker = null
  if (current === null) return
  try {
    current.child.stdin?.end()
    current.child.kill()
  } catch {
    /* already gone */
  }
}

/** Slow path: one detached-free PowerShell per toast. */
export function showToastOnce(config, content) {
  const payload = {
    appId: config.appId,
    xml: toastXml({ ...content, sound: config.sound }),
    skip: config.skipWhenForeground,
  }
  try {
    // No `detached`: with DETACHED_PROCESS and no console attached, this
    // PowerShell exits 0 without running the encoded command at all.
    const child = spawn(
      powershellPath(),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', TOAST_ONCE_SCRIPT],
      {
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'ignore'],
        env: { ...process.env, DSH_ALERT_TRACE: TRACE_FILE },
      },
    )
    child.on('error', (error) => diag(`spawn failed: ${error?.message ?? error}`))
    child.stdin?.on('error', () => {})
    try {
      child.stdin?.end(`${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')}\n`)
    } catch (error) {
      diag(`oneshot stdin failed: ${error?.message ?? error}`)
    }
    child.unref()
  } catch (error) {
    diag(`spawn threw: ${error?.message ?? error}`)
  }
}

/** Queue one toast on the warm worker, falling back to a fresh process. */
export function showToast(config, content) {
  if (process.platform !== 'win32') return
  const payload = {
    appId: config.appId,
    xml: toastXml({ ...content, sound: config.sound }),
    skip: config.skipWhenForeground,
  }
  if (worker === null) startWorker()
  if (worker !== null) {
    try {
      worker.child.stdin.write(`${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')}\n`)
      return
    } catch (error) {
      diag(`worker write failed: ${error?.message ?? error}`)
      stopWorker()
    }
  }
  showToastOnce(config, content)
}
