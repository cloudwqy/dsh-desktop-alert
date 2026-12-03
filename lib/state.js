/**
 * Where everything lives on disk, and the append-only diagnostic log that makes
 * a field report actionable.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
export const STATE_DIR = path.join(HOME, 'message-alert')
export const CONFIG_FILE = path.join(STATE_DIR, 'config.json')
export const DIAG_FILE = path.join(STATE_DIR, 'diag.log')
export const TRACE_FILE = path.join(STATE_DIR, 'toast.log')
export const DANMAKU_DIR = path.join(STATE_DIR, 'danmaku')
export const HEARTBEAT_FILE = path.join(STATE_DIR, 'danmaku.beat')
export const DANMAKU_PID_FILE = path.join(STATE_DIR, 'danmaku.pid')
export const DIAG_LIMIT = 256 * 1024
export function ensureStateDir() {
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    return true
  } catch {
    return false
  }
}

/** Append one bounded diagnostic line; a broken state directory must never break the plugin. */
export function diag(line) {
  try {
    if (!ensureStateDir()) return
    const stat = statSync(DIAG_FILE, { throwIfNoEntry: false })
    if (stat !== undefined && stat.size > DIAG_LIMIT) return
    appendFileSync(DIAG_FILE, `${new Date().toISOString()} ${line}\n`)
  } catch {
    /* diagnostics are best effort */
  }
}

export function readJsonFile(file) {
  try {
    // PowerShell's Set-Content adds a UTF-8 BOM; JSON.parse rejects it.
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    return JSON.parse(text)
  } catch {
    return null
  }
}

