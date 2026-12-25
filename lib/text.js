/** Session naming and the small string helpers shared by both delivery modes. */
import path from 'node:path'

const ERRORS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

export function xmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ERRORS[character])
}
/** Collapse whitespace and cut on a character boundary. */
export function tidy(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (max <= 0 || text.length <= max) return text
  return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}

/** Human label for a session: workspace folder plus a short id. */
export function sessionLabel(session) {
  try {
    const header = session?.header ?? {}
    const folder = typeof header.cwd === 'string' && header.cwd !== '' ? path.basename(header.cwd) : ''
    const id = String(header.id ?? session?.id ?? '').replace(/^session-/, '')
    const short = id === '' ? '' : id.slice(0, 8)
    return [folder, short].filter((part) => part !== '').join(' · ')
  } catch {
    return ''
  }
}

export function isSubagentSession(session) {
  const header = session?.header
  if (header === undefined) return false
  return header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0
}

/**
 * First line of the toast: the conversation name when the session-title service
 * is mounted, else the workspace folder, else the product name.
 * @param {object} ctx - Host plugin context.
 * @param {object|null|undefined} session - the session the notice is about.
 * @param {object} config - resolved plugin config.
 * @returns {string} the toast heading.
 */
export function sessionHeading(ctx, session, config) {
  if (!config.useSessionTitle) return 'DSH'
  try {
    // `sessionTitle.get()` hands back a snapshot ({ title, source, … }) on the
    // installed version; tolerate a bare string so a shape change degrades to
    // the workspace fallback instead of throwing.
    const snapshot = ctx?.get?.('sessionTitle')?.get?.(session)
    const text = typeof snapshot === 'string' ? snapshot : snapshot?.title
    if (typeof text === 'string' && text.trim() !== '') return tidy(text, 60)
  } catch {
    /* the title service is optional */
  }
  return sessionLabel(session) || 'DSH'
}
