/**
 * Every tunable, plus the merge pipeline that turns "defaults -> config file ->
 * bundle row config -> panel patch" into one effective object.
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CONFIG_FILE, readJsonFile } from './state.js'

export const DEFAULTS = {
  /** Pop a notification when a tool asks for approval. */
  approval: true,
  /** Pop a notification when `ask_user_question` is waiting for you. */
  question: true,
  /** Pop a notification when a turn ends. */
  turnEnd: true,
  /** Pop a notification when a background job finishes or fails. Off by default: every shell command settles as one. */
  job: false,
  /** Also notify for subagent sessions; top-level sessions always notify. */
  subagent: false,
  /** Lead the toast with the conversation name instead of the product name. */
  useSessionTitle: true,
  /** Characters of the assistant reply (or failure text) shown in the body; 0 hides it. */
  summaryChars: 80,
  /** Keep a "needs you" toast on screen until it is dismissed. */
  approvalSticky: true,
  /** 'default' plays the standard notification sound, 'none' is silent. */
  sound: 'default',
  /** Windows AppUserModelID the toast is attributed to. */
  appId: 'electron.app.DeepSeek Harness',
  /** Skip the toast while the DeepSeek Harness window is the foreground window. */
  skipWhenForeground: true,
  /** Show an unread count on the DSH taskbar button while reminders are waiting. */
  taskbar: true,
  /** Collapse repeats of the same kind within this many milliseconds. */
  coalesceMs: 1500,
  /** Skip job notices for commands that finished faster than this; 0 announces every job. */
  jobMinSeconds: 20,
  /** Send one confirmation toast when the plugin activates. */
  announceOnStart: false,
  /** 'toast' shows a Windows notification; 'danmaku' floats text over the desktop. */
  mode: 'danmaku',
  /** Danmaku text size in points. */
  danmakuSize: 24,
  /** Danmaku text colour, `#RRGGBB`. */
  danmakuColor: '#FFFFFF',
  /** Danmaku text opacity, 0.1–1. */
  danmakuOpacity: 0.5,
  /** Where the danmaku appears: 'top' | 'bottom' | 'quarter' | 'center' | 'left' | 'right'. */
  danmakuTrack: 'top',
  /** How it moves: 'scroll-left' | 'scroll-right' | 'static'. */
  danmakuMotion: 'scroll-left',
  /** Seconds one danmaku stays on screen. */
  danmakuSeconds: 8,
  /** Any installed Windows font family name. */
  danmakuFont: 'Microsoft YaHei UI',
  /** 'fixed' keeps danmakuColor; 'random' picks a palette colour per line. */
  danmakuColorMode: 'fixed',
  /** Draw a stroke along the glyphs. */
  danmakuBorder: true,
  /** Stroke colour, `#RRGGBB`. */
  danmakuBorderColor: '#000000',
}

/**
 * `@deepseek-ai/schemastery` cannot be resolved from a `link:`-installed plugin:
 * ESM resolves bare specifiers from this package's real path, which sits outside
 * any node_modules tree. DSH ships the library inside its installation, so the
 * settings form is built from that copy when it can be found. Without it the
 * plugin still runs, driven by the patch's `config` and the user config file.
 * @returns the schemastery namespace, or undefined when unreachable.
 */
async function loadSchemastery() {
  const loaded = []
  try {
    loaded.push(await import('@deepseek-ai/schemastery'))
  } catch {
    /* expected for a linked install */
  }
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir === 'string' && installDir !== '') {
    for (const entry of ['lib/index.mjs', 'lib/index.cjs']) {
      const file = path.resolve(installDir, '..', 'schemastery', entry)
      try {
        loaded.push(await import(pathToFileURL(file).href))
        break
      } catch {
        /* try the next entry point */
      }
    }
  }
  for (const module of loaded) {
    const schema = module?.default ?? module
    if (typeof schema?.object === 'function' && typeof schema?.boolean === 'function') return schema
  }
  return undefined
}

const z = await loadSchemastery()

/** Settings form under Settings → Plugins; absent when the schema library is unreachable. */
export const Config = z === undefined ? undefined : z.object({
  approval: z.boolean().default(DEFAULTS.approval).description('工具请求授权时弹通知'),
  question: z.boolean().default(DEFAULTS.question).description('模型向你提问、等你选择时弹通知'),
  turnEnd: z.boolean().default(DEFAULTS.turnEnd).description('一轮跑完时弹通知'),
  job: z.boolean().default(DEFAULTS.job).description('后台任务跑完/失败时弹通知'),
  subagent: z.boolean().default(DEFAULTS.subagent).description('子代理的轮次也提醒'),
  useSessionTitle: z.boolean().default(DEFAULTS.useSessionTitle).description('用会话名当通知标题'),
  summaryChars: z.number().default(DEFAULTS.summaryChars).description('正文摘要最多多少字，0 表示不带摘要'),
  approvalSticky: z.boolean().default(DEFAULTS.approvalSticky).description('授权/提问通知常驻，直到手动清掉'),
  sound: z.union(['default', 'none']).default(DEFAULTS.sound).description('提示音'),
  appId: z.string().default(DEFAULTS.appId).description('通知归属的 AppUserModelID'),
  skipWhenForeground: z.boolean().default(DEFAULTS.skipWhenForeground).description('DSH 窗口在前台时不打扰'),
  taskbar: z.boolean().default(DEFAULTS.taskbar).description('DSH 在后台时在任务栏图标显示未读提醒数'),
  jobMinSeconds: z.number().default(DEFAULTS.jobMinSeconds).description('命令跑够多少秒才提醒（0 = 每条都提醒，失败一律提醒）'),
  coalesceMs: z.number().default(DEFAULTS.coalesceMs).description('同类通知的合并窗口（毫秒）'),
  announceOnStart: z.boolean().default(DEFAULTS.announceOnStart).description('插件激活时发一条「已就绪」自检通知'),
  mode: z.union(['toast', 'danmaku']).default(DEFAULTS.mode).description('提醒方式：系统通知 / 桌面弹幕'),
  danmakuSize: z.number().default(DEFAULTS.danmakuSize).description('弹幕字号'),
  danmakuColor: z.string().default(DEFAULTS.danmakuColor).description('弹幕颜色 #RRGGBB'),
  danmakuOpacity: z.number().default(DEFAULTS.danmakuOpacity).description('弹幕不透明度 0.1–1'),
  danmakuTrack: z.union(['top', 'bottom', 'quarter', 'center', 'left', 'right']).default(DEFAULTS.danmakuTrack).description('弹幕出现的位置'),
  danmakuMotion: z.union(['scroll-left', 'scroll-right', 'static']).default(DEFAULTS.danmakuMotion).description('弹幕怎么动'),
  danmakuSeconds: z.number().default(DEFAULTS.danmakuSeconds).description('弹幕停留秒数'),
  danmakuFont: z.string().default(DEFAULTS.danmakuFont).description('弹幕字体（系统已安装的字体名）'),
  danmakuColorMode: z.union(['fixed', 'random']).default(DEFAULTS.danmakuColorMode).description('颜色：固定 / 每条随机'),
  danmakuBorder: z.boolean().default(DEFAULTS.danmakuBorder).description('沿字形描边'),
  danmakuBorderColor: z.string().default(DEFAULTS.danmakuBorderColor).description('描边颜色 #RRGGBB'),
})


/** Narrow an integer into range, falling back when the input is not a number. */
function clampInt(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}
/** Overlay every known key of one source onto `target`, ignoring null and undefined. */
export function overlayConfig(target, source) {
  if (source === null || typeof source !== 'object') return target
  for (const key of Object.keys(DEFAULTS)) {
    if (source[key] !== undefined && source[key] !== null) target[key] = source[key]
  }
  return target
}

/** Coerce whatever came from disk or the panel into the shapes the plugin uses. */
export function normalizeConfig(merged) {
  for (const flag of ['approval', 'question', 'turnEnd', 'job', 'subagent', 'useSessionTitle', 'approvalSticky', 'skipWhenForeground', 'taskbar', 'announceOnStart']) {
    merged[flag] = merged[flag] === 'false' ? false : Boolean(merged[flag])
  }
  merged.summaryChars = clampInt(merged.summaryChars, 0, 400, DEFAULTS.summaryChars)
  merged.coalesceMs = clampInt(merged.coalesceMs, 0, 60_000, DEFAULTS.coalesceMs)
  merged.jobMinSeconds = clampInt(merged.jobMinSeconds, 0, 3600, DEFAULTS.jobMinSeconds)
  merged.sound = merged.sound === 'none' ? 'none' : 'default'
  merged.appId = typeof merged.appId === 'string' && merged.appId.trim() !== ''
    ? merged.appId.trim()
    : DEFAULTS.appId
  merged.mode = merged.mode === 'danmaku' || merged.mode === 'toast' ? merged.mode : DEFAULTS.mode
  merged.danmakuSize = clampInt(merged.danmakuSize, 12, 96, DEFAULTS.danmakuSize)
  merged.danmakuSeconds = clampInt(merged.danmakuSeconds, 2, 30, DEFAULTS.danmakuSeconds)
  const opacity = Number(merged.danmakuOpacity)
  merged.danmakuOpacity = Number.isFinite(opacity)
    ? Math.min(1, Math.max(0.1, opacity))
    : DEFAULTS.danmakuOpacity
  merged.danmakuColor = /^#[0-9a-fA-F]{6}$/.test(String(merged.danmakuColor ?? ''))
    ? String(merged.danmakuColor).toUpperCase()
    : DEFAULTS.danmakuColor
  const tracks = ['top', 'bottom', 'quarter', 'center', 'left', 'right']
  merged.danmakuTrack = tracks.includes(merged.danmakuTrack) ? merged.danmakuTrack : DEFAULTS.danmakuTrack
  const motions = ['scroll-left', 'scroll-right', 'static']
  merged.danmakuMotion = motions.includes(merged.danmakuMotion) ? merged.danmakuMotion : DEFAULTS.danmakuMotion
  merged.danmakuFont = sanitizeFont(merged.danmakuFont)
  // Older configs only had the boolean; keep their choice working.
  if (merged.danmakuColorMode === undefined && merged.danmakuRainbow === true) merged.danmakuColorMode = 'random'
  delete merged.danmakuRainbow
  const colorModes = ['fixed', 'random']
  merged.danmakuColorMode = colorModes.includes(merged.danmakuColorMode)
    ? merged.danmakuColorMode
    : DEFAULTS.danmakuColorMode
  merged.danmakuBorder = typeof merged.danmakuBorder === 'boolean' ? merged.danmakuBorder : DEFAULTS.danmakuBorder
  merged.danmakuBorderColor = /^#[0-9a-fA-F]{6}$/.test(String(merged.danmakuBorderColor ?? ''))
    ? String(merged.danmakuBorderColor).toUpperCase()
    : DEFAULTS.danmakuBorderColor
  return merged
}

/**
 * Font names travel to PowerShell as JSON, so the only real risk is junk input.
 * @param {unknown} value - the configured family name.
 * @returns {string} a safe family name, or the default.
 */
export function sanitizeFont(value) {
  if (typeof value !== 'string') return DEFAULTS.danmakuFont
  const cleaned = value.replace(/["'<>\\\r\n\t]/g, '').trim().slice(0, 64)
  return cleaned === '' ? DEFAULTS.danmakuFont : cleaned
}

/** Bilibili-ish bright palette; readable on both dark and light wallpapers. */
const DANMAKU_PALETTE = [
  '#FFFFFF', '#FF6699', '#FF9900', '#66CCFF', '#99FF66',
  '#FFCC00', '#FF6666', '#CC99FF', '#00E0FF', '#FF9966',
  '#66FFFF', '#FF66CC', '#B3B3FF', '#7CFC00',
]

/** The colour one line should use, honouring the colour mode. */
export function danmakuColor(config) {
  if (config.danmakuColorMode === 'random') {
    return DANMAKU_PALETTE[Math.floor(Math.random() * DANMAKU_PALETTE.length)]
  }
  return config.danmakuColor
}

/** Defaults < each source in order. Never touches the config file. */
export function mergeConfig(...sources) {
  const merged = { ...DEFAULTS }
  for (const source of sources) overlayConfig(merged, source)
  return normalizeConfig(merged)
}

/** Defaults < bundle row config < `<DSH_HOME>/desktop-alert/config.json`. */
export function resolveConfig(rowConfig) {
  return mergeConfig(rowConfig, readJsonFile(CONFIG_FILE))
}
