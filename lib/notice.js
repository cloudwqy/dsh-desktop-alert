/**
 * How a notice reads on each delivery path.
 *
 * The toast has two lines (heading, body); the danmaku has one. Both start from
 * the same heading, so the subagent marker is applied once here instead of at
 * each call site.
 */

/** Heading used as the toast title and as the first part of the danmaku line. */
const SUBAGENT_PREFIX = '子代理 · '
/** What a session with no readable title falls back to; the danmaku then shows only the body. */
const UNNAMED = 'DSH'

/**
 * @param {string} title - session title, or the unnamed fallback.
 * @param {boolean} subagent - true when the session belongs to a subagent.
 * @returns {string} the heading to show.
 */
export function noticeHeading(title, subagent) {
  return subagent ? `${SUBAGENT_PREFIX}${title}` : title
}

/**
 * The single line a danmaku carries: who is talking and what happened. An
 * unnamed session has nothing to put in front, so the body stands alone.
 *
 * @param {string} heading - result of {@link noticeHeading}.
 * @param {string} action - what happened, for example 「本轮完成」.
 * @param {string} body - action plus detail, used only when the heading is empty.
 * @returns {string} the line to draw.
 */
export function danmakuLine(heading, action, body) {
  if (heading === UNNAMED) return body
  const what = typeof action === 'string' ? action.trim() : ''
  return what === '' ? heading : `${heading} · ${what}`
}
