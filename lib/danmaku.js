/**
 * The desktop danmaku overlay: a long-lived PowerShell process that owns a few
 * transparent, click-through, always-on-top band windows.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { diag, STATE_DIR, DANMAKU_DIR, HEARTBEAT_FILE, DANMAKU_PID_FILE } from './state.js'
import { danmakuColor } from './config.js'
import { tidy } from './text.js'
import { powershellPath } from './powershell.js'

const SCRIPTS_DIR = fileURLToPath(new URL('../scripts/', import.meta.url))
const DANMAKU_SCRIPT = path.join(SCRIPTS_DIR, 'danmaku.ps1')

let danmakuWorker = null
let danmakuSeq = 0
/** After a spawn that dies at once (another copy owns the mutex), stop retrying for a while. */
let danmakuRetryAfter = 0

export function stopDanmakuWorker() {
  if (danmakuWorker !== null) {
    try {
      danmakuWorker.kill()
    } catch {
      /* already gone */
    }
    danmakuWorker = null
  }
  // An overlay started by an earlier host generation has no handle here.
  try {
    const pid = Number(readFileSync(DANMAKU_PID_FILE, 'utf8').trim())
    if (Number.isInteger(pid) && pid > 0) {
      process.kill(pid, 0)
      process.kill(pid)
      diag(`danmaku overlay ${pid} stopped`)
    }
  } catch {
    /* not running */
  }
}

/** Start the overlay exactly once; it exits by itself when another copy holds the mutex. */
/** True when the pid in the file belongs to a process that still exists. */
export function danmakuOverlayAlive() {
  try {
    const pid = Number(readFileSync(DANMAKU_PID_FILE, 'utf8').trim())
    if (!Number.isInteger(pid) || pid <= 0) return false
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function ensureDanmakuWorker() {
  if (danmakuWorker !== null) return
  if (process.platform !== 'win32') return
  if (Date.now() < danmakuRetryAfter) return
  // One overlay serves every host generation; only start another when it is gone.
  if (danmakuOverlayAlive()) return
  try {
    const startedAt = Date.now()
    const child = spawn(
      powershellPath(),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', DANMAKU_SCRIPT],
      {
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          DSH_ALERT_LOG: path.join(STATE_DIR, 'danmaku.log'),
          DSH_ALERT_PID: DANMAKU_PID_FILE,
          DSH_ALERT_QUEUE: DANMAKU_DIR,
          DSH_ALERT_BEAT: HEARTBEAT_FILE,
        },
      },
    )
    child.on('error', (error) => diag(`danmaku error: ${error?.message ?? error}`))
    child.on('exit', (code) => {
      diag(`danmaku exited ${code}`)
      if (Date.now() - startedAt < 2500) danmakuRetryAfter = Date.now() + 20_000
      if (danmakuWorker !== null && danmakuWorker.child === child) danmakuWorker = null
    })
    child.unref()
    danmakuWorker = { child }
    diag(`danmaku worker started pid=${child.pid}`)
  } catch (error) {
    diag(`danmaku start failed: ${error?.message ?? error}`)
  }
}

/** Queue one danmaku line; the overlay picks it up within ~30 ms. */
export function queueDanmaku(config, title, options = {}) {
  if (process.platform !== 'win32') return
  try {
    mkdirSync(DANMAKU_DIR, { recursive: true })
    const payload = {
      title: tidy(title, 60),
      size: config.danmakuSize,
      color: danmakuColor(config),
      font: config.danmakuFont,
      border: config.danmakuBorder === true,
      borderColor: config.danmakuBorderColor,
      opacity: config.danmakuOpacity,
      track: config.danmakuTrack,
      motion: config.danmakuMotion,
      seconds: config.danmakuSeconds,
      // The test line must show even when the DSH window is in front.
      skip: options.test === true ? false : config.skipWhenForeground !== false,
      sound: config.sound === 'none' ? 'none' : 'default',
    }
    danmakuSeq += 1
    writeFileSync(path.join(DANMAKU_DIR, `${Date.now()}-${danmakuSeq}.json`), JSON.stringify(payload), 'utf8')
    diag(`danmaku queued ${JSON.stringify(payload.title)} color=${payload.color} font=${payload.font}`)
  } catch (error) {
    diag(`danmaku write failed: ${error?.message ?? error}`)
    return
  }
  ensureDanmakuWorker()
}

/** Drop messages left behind by an earlier host, so nothing stale flashes at startup. */
export function clearDanmakuQueue() {
  try {
    for (const name of readdirSync(DANMAKU_DIR)) {
      if (name.endsWith('.json')) rmSync(path.join(DANMAKU_DIR, name), { force: true })
    }
  } catch {
    /* the folder does not exist yet */
  }
}
