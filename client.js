/* dsh-desktop-alert — Client half.
 *
 * One sidebar panel: every switch the plugin has, plus a test button that
 * proves the notification path works. The panel is usable before the Host
 * answers, and every step is reported back to the Host log so a broken screen
 * is diagnosable from `diag.log`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-alert',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'ma'
    const API = '/dsh-desktop-alert/api'
    const EVENTS = '/dsh-desktop-alert/events'

    /** Mirrors the Host defaults so the first paint is never empty. */
    const FALLBACK = {
      approval: true,
      question: true,
      turnEnd: true,
      job: false,
      subagent: false,
      useSessionTitle: true,
      summaryChars: 80,
      jobMinSeconds: 20,
      approvalSticky: true,
      sound: 'default',
      skipWhenForeground: true,
      taskbar: true,
      coalesceMs: 1500,
      announceOnStart: false,
      mode: 'danmaku',
      danmakuSize: 24,
      danmakuColor: '#FFFFFF',
      danmakuOpacity: 0.5,
      danmakuTrack: 'top',
      danmakuMotion: 'scroll-left',
      danmakuSeconds: 8,
      danmakuFont: 'Microsoft YaHei UI',
      danmakuColorMode: 'fixed',
      danmakuBorder: true,
      danmakuBorderColor: '#000000',
    }

    function cls(...names) {
      return names.filter(Boolean).map((name) => `${NS}-${name}`).join(' ')
    }

    function messageOf(problem) {
      return String(problem?.message ?? problem ?? '未知错误')
    }

    /** Fire-and-forget trace into the Host log; never let logging break the panel. */
    function log(text) {
      try {
        fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ op: 'log', text: String(text).slice(0, 200) }),
        }).catch(() => {})
      } catch {
        /* diagnostics are best effort */
      }
    }

    async function request(init) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 6000)
      try {
        const response = await fetch(API, { ...init, signal: controller.signal, cache: 'no-store' })
        const body = await response.json().catch(() => null)
        if (body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
        return body.data
      } finally {
        clearTimeout(timer)
      }
    }

    function readState() {
      return request({ headers: { accept: 'application/json' } })
    }

    function post(op, patch) {
      return request({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op, patch }),
      })
    }

    const CSS = `
.${NS}-root { display: flex; flex-direction: column; gap: 14px; box-sizing: border-box; width: 100%;
  min-height: 100%; padding: 16px 16px 28px; overflow-y: auto; background: var(--dsw-alias-bg-layer-1); }
.${NS}-head { display: flex; align-items: center; gap: 8px; }
.${NS}-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.${NS}-pill { display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border-radius: 999px; font-size: 11px;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.${NS}-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-label-tertiary); }
.${NS}-dot.${NS}-on { background: var(--dsw-alias-state-success-primary, #2f9e63); }
.${NS}-dot.${NS}-warn { background: var(--dsw-alias-state-warn-primary, #d98324); }
.${NS}-lead { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.${NS}-group { display: flex; flex-direction: column; gap: 8px; }
.${NS}-groupTitle { font-size: 11px; letter-spacing: .06em; color: var(--dsw-alias-label-tertiary); }
.${NS}-row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 11px; text-align: left;
  background: var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));
  border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.22)); border-radius: 9px;
  transition: border-color .12s ease, background .12s ease; }
.${NS}-row.${NS}-on { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.16)); }
.${NS}-switch { flex: none; display: flex; padding: 4px; margin: -4px; border: 0; border-radius: 999px;
  background: none; cursor: pointer; }
.${NS}-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4f6ef7); outline-offset: 2px; }
.${NS}-rowText { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.${NS}-state { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums; }
.${NS}-row.${NS}-on .${NS}-state { color: var(--dsw-alias-brand-primary, #4f6ef7); }
.${NS}-rowLabel { font-size: 13px; color: var(--dsw-alias-label-primary); }
.${NS}-rowHint { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.${NS}-track { flex: none; width: 30px; height: 18px; border-radius: 999px; padding: 2px;
  background: var(--dsw-alias-border-l2, rgba(127,127,127,.42)); transition: background .14s ease; }
.${NS}-row.${NS}-on .${NS}-track { background: var(--dsw-alias-brand-primary, #4f6ef7); }
.${NS}-knob { display: block; width: 14px; height: 14px; border-radius: 50%;
  background: var(--dsw-alias-bg-layer-1, #fff); box-shadow: 0 1px 2px rgba(0,0,0,.35);
  transition: transform .14s ease; }
.${NS}-row.${NS}-on .${NS}-knob { transform: translateX(12px); }
.${NS}-num { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 11px;
  background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; }
.${NS}-num input { width: 68px; padding: 4px 8px; font-size: 13px; text-align: right; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; }
.${NS}-choice { cursor: pointer; font: inherit; color: inherit; }
.${NS}-radio { position: relative; flex: none; width: 16px; height: 16px; border-radius: 50%;
  border: 2px solid var(--dsw-alias-border-l2, rgba(127,127,127,.55));
  background: transparent; transition: border-color .12s ease; }
.${NS}-choice.${NS}-on .${NS}-radio { border-color: #4f6ef7; }
.${NS}-choice.${NS}-on .${NS}-radio::after { content: ''; position: absolute; inset: 2px; border-radius: 50%; background: #4f6ef7; }
.${NS}-choice:focus-visible { outline: 2px solid #4f6ef7; outline-offset: 2px; }
.${NS}-sel { min-width: 96px; padding: 4px 8px; font-size: 13px; border-radius: 6px; cursor: pointer;
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2); }
.${NS}-color { width: 44px; height: 26px; padding: 0; border-radius: 6px; cursor: pointer;
  background: transparent; border: 1px solid var(--dsw-alias-border-l2); }
.${NS}-color:disabled { opacity: .35; cursor: not-allowed; }
.${NS}-inline { display: flex; align-items: center; gap: 8px; }
.${NS}-check { display: flex; align-items: center; gap: 5px; font-size: 12px; cursor: pointer;
  color: var(--dsw-alias-label-secondary); }
.${NS}-range { width: 132px; accent-color: var(--dsw-alias-brand-primary, #4f6ef7); }
.${NS}-testBtn { padding: 8px 12px; font-size: 13px; border-radius: 8px; cursor: pointer;
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2); }
.${NS}-testBtn:hover { border-color: var(--dsw-alias-brand-primary); }
.${NS}-testBtn:disabled { opacity: .55; cursor: default; }
.${NS}-note { margin: 0; font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.${NS}-last { padding: 10px 11px; border-radius: 9px; border: 1px dashed var(--dsw-alias-border-l2); }
.${NS}-lastWhen { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.${NS}-lastTitle { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-primary); }
.${NS}-lastBody { margin-top: 2px; font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere; }
.${NS}-err { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-error-primary); }
.${NS}-disk { padding: 9px 11px; border-radius: 9px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2); font-size: 11px; line-height: 1.6; overflow-wrap: anywhere;
  color: var(--dsw-alias-label-secondary); font-family: var(--dsw-font-mono, ui-monospace, monospace); }
`

    function Switch(props) {
      return h('div', { className: cls('row', props.on && 'on') },
        h('span', { className: cls('rowText') },
          h('span', { className: cls('rowLabel') }, props.label),
          props.hint ? h('span', { className: cls('rowHint') }, props.hint) : null,
        ),
        h('span', { className: cls('state') }, props.on ? '开' : '关'),
        h('button', {
          type: 'button',
          role: 'switch',
          'aria-checked': props.on ? 'true' : 'false',
          'aria-label': props.label,
          className: cls('switch'),
          onClick: () => props.onToggle(!props.on),
        }, h('span', { className: cls('track'), 'aria-hidden': true }, h('span', { className: cls('knob') }))),
      )
    }

    /**
     * A radio row. The accent is a literal colour on purpose: this profile's
     * theme makes `--dsw-alias-brand-primary` white, which turned the old filled
     * segment into white-on-white.
     */
    function Choice(props) {
      return h('button', {
        type: 'button',
        role: 'radio',
        'aria-checked': props.on ? 'true' : 'false',
        className: cls('row', 'choice', props.on && 'on'),
        onClick: props.onPick,
      },
        h('span', { className: cls('rowText') },
          h('span', { className: cls('rowLabel') }, props.label),
          props.hint ? h('span', { className: cls('rowHint') }, props.hint) : null,
        ),
        h('span', { className: cls('radio'), 'aria-hidden': true }),
      )
    }

    const SWITCHES = [
      { key: 'approval', label: '需要授权', hint: '工具动手之前先停下来问你一句。' },
      { key: 'question', label: '等你回答', hint: '它拿不准，把选项摆给你。' },
      { key: 'turnEnd', label: '一轮跑完', hint: '这次答完了，附一句结论。' },
      { key: 'job', label: '后台任务', hint: '默认关着。长命令收尾或失败才值得知道。' },
      { key: 'subagent', label: '子代理', hint: '默认关着，活儿多的时候再开。' },
    ]

    const MANNERS = [
      { key: 'skipWhenForeground', label: '前台安静', hint: '你正看着 DSH，它就不吭声。' },
      { key: 'taskbar', label: '任务栏角标', hint: 'DSH 在后台收到提醒后，任务栏图标显示未读数；回到窗口自动清掉。' },
      { key: 'sound', label: '提示音', hint: '关掉就只弹窗，不出声。' },
      { key: 'approvalSticky', label: '通知常驻', hint: '需要授权的那条留在通知中心，处理完才走。' },
    ]

    const MODES = [
      { value: 'toast', label: '系统通知', hint: '右下角弹一条，带正文摘要。' },
      { value: 'danmaku', label: '桌面弹幕', hint: '整屏飘一行，点不到它。' },
    ]

    const TRACKS = [
      { value: 'top', label: '上半区' },
      { value: 'bottom', label: '下半区' },
      { value: 'quarter', label: '上四分之一' },
      { value: 'center', label: '正中' },
      { value: 'left', label: '左侧' },
      { value: 'right', label: '右侧' },
    ]

    const MOTIONS = [
      { value: 'scroll-left', label: '向左滚' },
      { value: 'scroll-right', label: '向右滚' },
      { value: 'static', label: '原地出现' },
    ]

    /** Fonts shipped with Windows 10/11; the stored value is the family name. */
    const FONTS = [      { value: 'Microsoft YaHei UI', label: '微软雅黑' },
      { value: 'DengXian', label: '等线' },
      { value: 'SimHei', label: '黑体' },
      { value: 'SimSun', label: '宋体' },
      { value: 'KaiTi', label: '楷体' },
      { value: 'FangSong', label: '仿宋' },
      { value: 'YouYuan', label: '幼圆' },
      { value: 'LiSu', label: '隶书' },
      { value: 'Segoe UI', label: 'Segoe UI' },
      { value: 'Consolas', label: 'Consolas' },
    ]

    const COLOR_HINTS = {
      fixed: '弹幕文字颜色。',
      random: '每条从调色板里随机取一个颜色。',
    }

    /** Turn the PowerShell trace word into something a person can act on. */
    function deliveryLabel(delivery) {
      if (typeof delivery !== 'string' || delivery === '') return '还没发过'
      if (delivery === 'shown') return '已经投递'
      if (delivery === 'worker-ready') return '通道刚热起来'
      if (delivery === 'skipped-foreground') return '前台安静，这条跳过了'
      return delivery
    }

    function timeLabel(at) {
      if (typeof at !== 'number' || at === 0) return ''
      try {
        return new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      } catch {
        return ''
      }
    }

    /**
     * Paint the Host's unread count with the Chromium Badging API. Electron
     * implements setAppBadge as an overlay icon on the DSH window's taskbar
     * button, so the call has to happen here in the renderer, not in the Host's
     * Node process (SetOverlayIcon was denied cross-process on the Windows 10
     * 19045 host this was tested on).
     */
    function createBadgeWatcher() {
      const api = typeof navigator === 'object' && navigator !== null ? navigator : null
      const canSet = typeof api?.setAppBadge === 'function'
      const canClear = typeof api?.clearAppBadge === 'function'
      let shown = null
      let latest = null
      let lastAck = 0
      let source = null
      let timer = null
      let retry = null
      let retryAttempt = 0
      let disposed = false
      let connected = false
      let unavailableReported = false

      const report = (text) => log(`badge: ${text}`)

      function reportUnavailable() {
        if (unavailableReported) return
        unavailableReported = true
        report('Badging API unavailable; taskbar count stays off')
      }

      function clear(force = false) {
        if (!canClear || disposed) return
        if (!force && shown === 0) return
        const hadBadge = typeof shown === 'number' && shown > 0
        shown = 0
        try {
          Promise.resolve(api.clearAppBadge()).then(() => {
            if (hadBadge) report('cleared')
          }, (problem) => report(`clear failed: ${messageOf(problem)}`))
        } catch (problem) {
          report(`clear threw: ${messageOf(problem)}`)
        }
      }

      function acknowledge() {
        if (disposed) return
        const now = Date.now()
        if (now - lastAck < 600) return
        lastAck = now
        post('seen').catch(() => {})
      }

      function apply(state) {
        if (disposed || state === null || typeof state !== 'object') return
        latest = state
        if (!canSet) {
          reportUnavailable()
          return
        }
        const unread = Number(state.unread) || 0
        if (state.taskbar !== true || unread <= 0) {
          clear()
          return
        }
        const focused = typeof document.hasFocus === 'function' && document.hasFocus()
        // The test button sets hold=true so the badge is visible even while the
        // window is focused. A normal alert stays silent in front. Once the
        // window loses focus, both paths show the count until focus comes back.
        if (state.skipWhenForeground === true && focused && state.hold !== true) {
          clear()
          acknowledge()
          return
        }
        const next = Math.max(1, Math.min(999, Math.round(unread)))
        if (shown === next) return
        shown = next
        try {
          Promise.resolve(api.setAppBadge(next)).then(() => {
            if (!disposed) report(`set ${next}`)
          }, (problem) => {
            shown = null
            report(`set failed: ${messageOf(problem)}`)
          })
        } catch (problem) {
          shown = null
          report(`set threw: ${messageOf(problem)}`)
        }
      }

      function onFocus() {
        if (latest === null) {
          clear()
          return
        }
        const hadUnread = Number(latest.unread) > 0 || latest.hold === true
        clear()
        if (hadUnread) {
          latest = { ...latest, unread: 0, hold: false }
          acknowledge()
        }
      }

      function onVisibility() {
        if (document.visibilityState === 'visible') onFocus()
      }

      function scheduleReconnect() {
        if (disposed || retry !== null) return
        const delay = Math.min(30_000, 2_000 * (2 ** retryAttempt))
        retryAttempt += 1
        retry = setTimeout(() => {
          retry = null
          connectSource()
        }, delay)
      }

      function connectSource() {
        if (disposed) return
        try {
          const next = new EventSource(EVENTS)
          source = next
          next.addEventListener('badge', (event) => {
            if (source !== next) return
            try {
              apply(JSON.parse(event.data))
            } catch (problem) {
              report(`bad payload: ${messageOf(problem)}`)
            }
          })
          next.onopen = () => {
            if (source !== next) return
            retryAttempt = 0
            if (!connected) report('stream open')
            connected = true
          }
          next.onerror = () => {
            if (source !== next) return
            if (connected) report('stream reconnecting')
            connected = false
            // Network blips reconnect by themselves (readyState CONNECTING).
            // An HTTP error such as the plugin being disabled closes the
            // EventSource for good, so retry with a capped backoff.
            if (next.readyState === 2) {
              try { next.close() } catch { /* already closed */ }
              source = null
              scheduleReconnect()
            }
          }
        } catch (problem) {
          report(`stream failed: ${messageOf(problem)}`)
          scheduleReconnect()
        }
      }

      function start() {
        if (canSet) {
          clear(true)
          report('watcher ready')
        } else {
          reportUnavailable()
        }

        if (typeof EventSource === 'function') {
          connectSource()
        } else {
          // Fallback for an old renderer: a slow read of the REST state.
          const pull = () => readState().then((data) => {
            apply({
              unread: data?.badge?.unread ?? 0,
              hold: data?.badge?.hold === true,
              taskbar: data?.effective?.taskbar === true,
              skipWhenForeground: data?.effective?.skipWhenForeground !== false,
            })
          }).catch(() => {})
          pull()
          timer = setInterval(pull, 3000)
        }

        window.addEventListener('focus', onFocus)
        document.addEventListener('visibilitychange', onVisibility)
      }

      function stop() {
        disposed = true
        try { source?.close() } catch { /* already closed */ }
        source = null
        if (timer !== null) {
          clearInterval(timer)
          timer = null
        }
        if (retry !== null) {
          clearTimeout(retry)
          retry = null
        }
        window.removeEventListener('focus', onFocus)
        document.removeEventListener('visibilitychange', onVisibility)
        try {
          if (canClear) Promise.resolve(api.clearAppBadge()).catch(() => {})
        } catch {
          /* the window is going away */
        }
      }

      return { start, stop }
    }

    function Panel() {
      const [effective, setEffective] = React.useState(FALLBACK)
      const [status, setStatus] = React.useState('loading')
      const [error, setError] = React.useState('')
      const [testing, setTesting] = React.useState(false)
      const [sent, setSent] = React.useState(false)
      const [chars, setChars] = React.useState(String(FALLBACK.summaryChars))
      const [jobDraft, setJobDraft] = React.useState(String(FALLBACK.jobMinSeconds))
      const [last, setLast] = React.useState(null)
      const [persisted, setPersisted] = React.useState(null)
      const [delivery, setDelivery] = React.useState('')
      const [running, setRunning] = React.useState(false)
      const [platform, setPlatform] = React.useState('')
      const [colorDraft, setColorDraft] = React.useState(FALLBACK.danmakuColor)
      const [opacityDraft, setOpacityDraft] = React.useState(FALLBACK.danmakuOpacity)
      // Numbers are typed through a draft: clamping on every keystroke makes the
      // first digit of "34" impossible to type.
      const [sizeDraft, setSizeDraft] = React.useState(String(FALLBACK.danmakuSize))
      const [secondsDraft, setSecondsDraft] = React.useState(String(FALLBACK.danmakuSeconds))
      const [borderDraft, setBorderDraft] = React.useState(FALLBACK.danmakuBorderColor)

      /** Current switches, readable synchronously from a click handler. */
      const current = React.useRef(effective)
      current.current = effective
      /** True once the person touched a switch: a late first load must not undo that. */
      const touched = React.useRef(false)
      /** Saves run one at a time so two quick clicks cannot race each other. */
      const queue = React.useRef(Promise.resolve())

      /** Server-owned facts: delivery state and recent activity. Never the switches. */
      const adoptFacts = React.useCallback((data) => {
        setLast(data?.last ?? null)
        setPersisted(data?.config ?? null)
        setDelivery(data?.delivery ?? '')
        setRunning(data?.worker?.running === true)
        setPlatform(data?.platform ?? '')
        setStatus('live')
      }, [])

      React.useEffect(() => {
        log('panel mounted')
        readState().then((data) => {
          if (data?.effective !== undefined && !touched.current) {
            setEffective(data.effective)
            if (typeof data.effective.summaryChars === 'number') setChars(String(data.effective.summaryChars))
            if (typeof data.effective.jobMinSeconds === 'number') setJobDraft(String(data.effective.jobMinSeconds))
            if (typeof data.effective.danmakuColor === 'string') setColorDraft(data.effective.danmakuColor.toLowerCase())
            if (typeof data.effective.danmakuOpacity === 'number') setOpacityDraft(data.effective.danmakuOpacity)
            if (typeof data.effective.danmakuSize === 'number') setSizeDraft(String(data.effective.danmakuSize))
            if (typeof data.effective.danmakuSeconds === 'number') setSecondsDraft(String(data.effective.danmakuSeconds))
            if (typeof data.effective.danmakuBorderColor === 'string') setBorderDraft(data.effective.danmakuBorderColor.toLowerCase())
          }
          adoptFacts(data)
          setError('')
        }).catch((problem) => {
          log(`panel load failed: ${messageOf(problem)}`)
          setStatus('offline')
          setError(`读不到设置：${messageOf(problem)}`)
        })
      }, [adoptFacts])

      /**
       * Flip one switch locally first, then persist it in order. A failed write
       * puts that single switch back; a successful one only refreshes the
       * server-owned facts, so an older reply can never undo a newer click.
       */
      const change = React.useCallback((key, value, undo) => {
        touched.current = true
        setEffective((store) => ({ ...store, [key]: value }))
        setError('')
        queue.current = queue.current
          .then(() => post('save', { [key]: value }))
          .then((data) => {
            adoptFacts(data)
          })
          .catch((problem) => {
            setEffective((store) => ({ ...store, [key]: undo }))
            setError(`没写进去：${messageOf(problem)}`)
            setStatus('offline')
            log(`save ${key} failed: ${messageOf(problem)}`)
          })      }, [adoptFacts])

      const toggle = React.useCallback((key, on) => {
        const value = key === 'sound' ? (on ? 'default' : 'none') : on
        const undo = current.current[key]
        log(`toggle ${key} -> ${String(value)}`)
        change(key, value, undo)
      }, [change])

      const fireTest = React.useCallback(() => {
        setTesting(true)
        setError('')
        const job = queue.current.then(() => post('test'))
        // Keep the queue usable even when this one fails.
        queue.current = job.catch(() => {})
        job.then((data) => {
          adoptFacts(data)
          setTesting(false)
          setSent(true)
        }).catch((problem) => {
          setTesting(false)
          setError(`发不出去：${messageOf(problem)}`)
          log(`test failed: ${messageOf(problem)}`)
        })
      }, [adoptFacts])

      React.useEffect(() => {
        if (!sent) return undefined
        const timer = setTimeout(() => setSent(false), 2200)
        return () => clearTimeout(timer)
      }, [sent])

      // Colour and opacity change continuously while dragging, so settle first.
      React.useEffect(() => {
        const timer = setTimeout(() => {
          if (colorDraft !== String(effective.danmakuColor).toLowerCase()) {
            change('danmakuColor', colorDraft, effective.danmakuColor)
          }
          if (opacityDraft !== effective.danmakuOpacity) {
            change('danmakuOpacity', opacityDraft, effective.danmakuOpacity)
          }
          if (borderDraft !== String(effective.danmakuBorderColor).toLowerCase()) {
            change('danmakuBorderColor', borderDraft, effective.danmakuBorderColor)
          }
        }, 500)
        return () => clearTimeout(timer)
      }, [colorDraft, opacityDraft, borderDraft, effective.danmakuColor, effective.danmakuOpacity, effective.danmakuBorderColor, change])

      const windows = platform === '' || platform === 'win32'
      // The desktop preload exposes this object. A browser tab can have the
      // Badging API too, but it cannot put a count on DSH's taskbar button.
      const desktopBadge = typeof window.dshDesktop === 'object' && window.dshDesktop !== null

      /** Clamp on commit (blur / Enter), never while the person is still typing. */
      const commitSize = () => {
        const parsed = Number(sizeDraft)
        const safe = Number.isFinite(parsed) && sizeDraft.trim() !== ''
          ? Math.max(12, Math.min(96, Math.round(parsed)))
          : effective.danmakuSize
        setSizeDraft(String(safe))
        if (safe !== effective.danmakuSize) change('danmakuSize', safe, effective.danmakuSize)
      }

      const commitSeconds = () => {
        const parsed = Number(secondsDraft)
        const safe = Number.isFinite(parsed) && secondsDraft.trim() !== ''
          ? Math.max(2, Math.min(30, Math.round(parsed)))
          : effective.danmakuSeconds
        setSecondsDraft(String(safe))
        if (safe !== effective.danmakuSeconds) change('danmakuSeconds', safe, effective.danmakuSeconds)
      }

      return h('div', { className: cls('root') },
        h('div', { className: cls('head') },
          h('span', { className: cls('title') }, '提醒'),
          h('span', { className: cls('pill') },
            h('span', { className: cls('dot', running ? 'on' : status === 'offline' ? 'warn' : '') }),
            running ? '在跑' : status === 'offline' ? '连不上后台' : '没起来',
          ),
        ),
        h('p', { className: cls('lead') }, 'DSH 在后台干活，有事会来敲你一下。'),

        h('div', { className: cls('group') },
          h('span', { className: cls('groupTitle') }, '提醒方式'),
          ...MODES.map((item) => h(Choice, {
            key: item.value,
            label: item.label,
            hint: item.hint,
            on: effective.mode === item.value,
            onPick: () => {
              if (effective.mode !== item.value) change('mode', item.value, effective.mode)
            },
          })),
        ),

        h('button', {
          type: 'button',
          className: cls('testBtn'),
          disabled: testing,
          onClick: fireTest,
        }, testing ? '正在发…' : sent ? '已发出 ✓' : effective.mode === 'danmaku' ? '发一条测试弹幕' : '发一条测试通知'),
        // One fixed line carries both the hint and any failure, so a transient
        // message never pushes everything below it down.
        h('p', { className: cls(error === '' ? 'note' : 'err') },
          error === ''
            ? effective.mode === 'danmaku'
              ? `弹幕浮在整个桌面上，点它下面的东西不受影响。${effective.taskbar && desktopBadge ? ' 任务栏角标也会亮，切回窗口自动清。' : ''}`
              : `这条不走「前台安静」，你正看着也会弹。${effective.taskbar && desktopBadge ? ' 任务栏角标也会亮，切回窗口自动清。' : ''}`
            : error),

        windows ? null : h('p', { className: cls('err') }, '这台机器不是 Windows，通知发不出去。'),

        effective.mode === 'danmaku'
          ? h('div', { className: cls('group') },
            h('span', { className: cls('groupTitle') }, '弹幕样式'),
            h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '出现位置'),
                h('span', { className: cls('rowHint') }, '六条轨迹，连着来会一档档往下排。'),
              ),
              h('select', {
                className: cls('sel'),
                value: effective.danmakuTrack,
                onChange: (event) => change('danmakuTrack', event.target.value, effective.danmakuTrack),
              }, ...TRACKS.map((item) => h('option', { key: item.value, value: item.value }, item.label))),
            ),
            h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '怎么动'),
                h('span', { className: cls('rowHint') }, '原地出现会在停留结束前淡出。'),
              ),
              h('select', {
                className: cls('sel'),
                value: effective.danmakuMotion,
                onChange: (event) => change('danmakuMotion', event.target.value, effective.danmakuMotion),
              }, ...MOTIONS.map((item) => h('option', { key: item.value, value: item.value }, item.label))),
            ),
            h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '字号'),
                h('span', { className: cls('rowHint') }, '12 到 96，只显示标题，没有摘要。'),
              ),
              h('input', {
                type: 'number',
                min: 12,
                max: 96,
                value: sizeDraft,
                onChange: (event) => setSizeDraft(event.target.value),
                onBlur: commitSize,
                onKeyDown: (event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                },
              }),
            ),
            h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '字体'),
                h('span', { className: cls('rowHint') }, '系统自带的字体。'),
              ),
              h('select', {
                className: cls('sel'),
                value: effective.danmakuFont,
                onChange: (event) => change('danmakuFont', event.target.value, effective.danmakuFont),
              }, ...FONTS.map((item) => h('option', { key: item.value, value: item.value }, item.label))),
            ),
            h('div', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '颜色'),
                h('span', { className: cls('rowHint') },
                  COLOR_HINTS[effective.danmakuColorMode] ?? COLOR_HINTS.fixed),
              ),
              h('span', { className: cls('inline') },
                h('input', {
                  type: 'color',
                  className: cls('color'),
                  value: colorDraft,
                  disabled: effective.danmakuColorMode === 'random',
                  onChange: (event) => setColorDraft(String(event.target.value).toLowerCase()),
                }),
                h('label', { className: cls('check') },
                  h('input', {
                    type: 'checkbox',
                    checked: effective.danmakuColorMode === 'random',
                    onChange: (event) => change('danmakuColorMode', event.target.checked ? 'random' : 'fixed', effective.danmakuColorMode),
                  }),
                  '彩色',
                ),
              ),
            ),
            h('div', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '边框'),
                h('span', { className: cls('rowHint') },
                  effective.danmakuBorder ? '沿着字形描一圈边，字在花哨壁纸上也看得清。' : '不给文字描边。'),
              ),
              h('span', { className: cls('inline') },
                h('input', {
                  type: 'color',
                  className: cls('color'),
                  value: borderDraft,
                  disabled: effective.danmakuBorder !== true,
                  onChange: (event) => setBorderDraft(String(event.target.value).toLowerCase()),
                }),
                h('label', { className: cls('check') },
                  h('input', {
                    type: 'checkbox',
                    checked: effective.danmakuBorder === true,
                    onChange: (event) => change('danmakuBorder', event.target.checked, effective.danmakuBorder),
                  }),
                  '启用',
                ),
              ),
            ),
            h('div', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '不透明度'),
                h('span', { className: cls('rowHint') }, `${Math.round(opacityDraft * 100)}%`),
              ),
              h('input', {
                type: 'range',
                className: cls('range'),
                min: 10,
                max: 100,
                step: 5,
                value: Math.round(opacityDraft * 100),
                onChange: (event) => setOpacityDraft(Math.max(10, Math.min(100, Number(event.target.value))) / 100),
              }),
            ),
            h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '停留'),
                h('span', { className: cls('rowHint') }, '秒。滚动越快，停留越短。'),
              ),
              h('input', {
                type: 'number',
                min: 2,
                max: 30,
                value: secondsDraft,
                onChange: (event) => setSecondsDraft(event.target.value),
                onBlur: commitSeconds,
                onKeyDown: (event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                },
              }),
            ),
          )
          : null,

        h('div', { className: cls('group') },
          h('span', { className: cls('groupTitle') }, '什么时候响'),
          ...SWITCHES.map((item) => h(Switch, {
            key: item.key,
            label: item.label,
            hint: item.hint,
            on: effective[item.key] === true,
            onToggle: (next) => toggle(item.key, next),
          })),
          // Only meaningful while job notices are on, so it appears with them.
          effective.job === true
            ? h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '短命令不报'),
                h('span', { className: cls('rowHint') }, '跑够这么多秒才提醒；失败的命令一律提醒。'),
              ),
              h('input', {
                type: 'number',
                min: 0,
                max: 3600,
                value: jobDraft,
                onChange: (event) => setJobDraft(event.target.value),
                onBlur: () => {
                  const value = Number(jobDraft)
                  const safe = Number.isFinite(value) ? Math.max(0, Math.min(3600, Math.round(value))) : 20
                  setJobDraft(String(safe))
                  if (safe !== effective.jobMinSeconds) change('jobMinSeconds', safe, effective.jobMinSeconds)
                },
                onKeyDown: (event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                },
              }),
            )
            : null,
        ),

        h('div', { className: cls('group') },
          h('span', { className: cls('groupTitle') }, '怎么打扰'),
          ...MANNERS
            .filter((item) => {
              if (item.key === 'taskbar') return desktopBadge
              return effective.mode === 'toast' || item.key !== 'approvalSticky'
            })
            .map((item) => {
              const value = item.key === 'sound' ? effective.sound !== 'none' : effective[item.key] === true
              return h(Switch, {
                key: item.key,
                label: item.label,
                hint: item.hint,
                on: value,
                onToggle: (next) => toggle(item.key, next),
              })
            }),
          effective.mode === 'toast'
            ? h('label', { className: cls('num') },
              h('span', { className: cls('rowText') },
                h('span', { className: cls('rowLabel') }, '正文摘几个字'),
                h('span', { className: cls('rowHint') }, '填 0 就只报事由，不摘内容。'),
              ),
              h('input', {
                type: 'number',
                min: 0,
                max: 200,
                value: chars,
                onChange: (event) => setChars(event.target.value),
                onBlur: () => {
                  const value = Number(chars)
                  const safe = Number.isFinite(value) ? Math.max(0, Math.min(200, Math.round(value))) : 80
                  setChars(String(safe))
                  if (safe !== effective.summaryChars) change('summaryChars', safe, effective.summaryChars)
                },
              }),
            )
            : h('p', { className: cls('note') }, '弹幕只有一行，所以没有「通知常驻」和「正文摘字」。'),
        ),

        h('div', { className: cls('group') },
          h('span', { className: cls('groupTitle') }, '最近一条'),
          last === null
            ? h('p', { className: cls('note') }, '这个进程还没发过通知。')
            : h('div', { className: cls('last') },
              h('div', { className: cls('lastWhen') }, `${timeLabel(last.at)} · ${deliveryLabel(delivery)}`),
              h('div', { className: cls('lastTitle') }, last.title),
              h('div', { className: cls('lastBody') }, last.body),
            ),
        ),

        h('div', { className: cls('group') },
          h('span', { className: cls('groupTitle') }, '已落盘'),
          h('div', { className: cls('disk') },
            persisted === null
              ? '还没读到'
              : Object.keys(persisted).length === 0
                ? '{}  ← 全是默认值'
                : JSON.stringify(persisted),
          ),
        ),
      )
    }

    /** Keeps one bad render from blanking the whole panel. */
    class Guard extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failure: null }
      }

      static getDerivedStateFromError(failure) {
        return { failure }
      }

      componentDidCatch(failure) {
        log(`panel crashed: ${messageOf(failure)}`)
      }

      render() {
        if (this.state.failure !== null) {
          return h('div', { className: cls('root') },
            h('div', { className: cls('head') }, h('span', { className: cls('title') }, '提醒')),
            h('p', { className: cls('err') }, `面板崩了：${messageOf(this.state.failure)}`),
          )
        }
        return this.props.children
      }
    }

    function RailIcon(props) {
      const edge = typeof props?.size === 'number' && props.size > 0 ? props.size : 22
      return h('svg', {
        width: edge, height: edge, viewBox: '0 0 36 36', fill: 'none',
        'aria-hidden': true, style: { display: 'block' },
      },
        h('path', {
          d: 'M18 5.4a1.6 1.6 0 0 1 1.6 1.6v1.3c3.8.8 6.7 4.1 6.7 8.1v3.3l1.8 3a1.6 1.6 0 0 1-1.4 2.4H8.7a1.6 1.6 0 0 1-1.4-2.4l1.8-3v-3.3c0-4 2.9-7.3 6.7-8.1V7a1.6 1.6 0 0 1 1.6-1.6z',
          stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M14.9 25.9a3.2 3.2 0 0 0 6.2 0',
          stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
        }),
        h('circle', { cx: 25.2, cy: 9.8, r: 3.2, fill: 'var(--dsw-alias-state-warn-primary)' }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        log('client apply')
        const style = document.createElement('style')
        style.setAttribute('data-plugin', 'dsh-desktop-alert')
        style.textContent = CSS
        // A module reload gets a fresh apply; drop the previous copy first so
        // hot reloads do not stack identical stylesheets in <head>.
        for (const old of document.querySelectorAll('style[data-plugin="dsh-desktop-alert"]')) old.remove()
        const own = (callback) => {
          if (typeof ctx.effect === 'function') return ctx.effect(callback)
          const dispose = callback()
          return typeof dispose === 'function' ? dispose : () => {}
        }
        own(() => {
          document.head.appendChild(style)
          return () => style.remove()
        })
        own(() => {
          const badge = createBadgeWatcher()
          badge.start()
          return () => badge.stop()
        })

        const slots = typeof ctx.get === 'function' ? ctx.get('slots') : undefined
        if (slots === undefined || typeof slots.inject !== 'function') {
          log('client: slots service missing')
          return
        }

        slots.inject('sidebar.panellist', () => slots.register({
          name: 'sidebar.panellist',
          id: 'desktop-alert',
          order: 56,
          label: '提醒',
        }, RailIcon))

        slots.inject('main', () => slots.register({
          name: 'main',
          key: 'desktop-alert',
        }, () => h(Guard, null, h(Panel))))

        log('client: slots registered')
      },
    }
  },
})
