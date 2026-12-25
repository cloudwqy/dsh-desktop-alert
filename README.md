# dsh-desktop-alert

> **English**: a DeepSeek Harness plugin that tells you, from the Windows desktop,
> when the agent needs your approval, is waiting for an answer, finishes a turn, or
> finishes a background job. Two delivery modes: native Windows toasts, or
> click-through desktop danmaku; the DSH desktop window also shows an unread-count
> badge on its taskbar button. Windows 10/11 only, because the whole delivery path
> is PowerShell + WinRT. The rest of this file is in Chinese.

DSH 挂在后台时，用**Windows 系统通知**、盖在整个桌面上的**弹幕**，或者 DSH 桌面版任务栏上的
**未读角标**告诉你：

- **需要你授权** —— 模型要做一个需要你批准的操作，通知常驻后台直到你处理（`scenario="reminder"`）。
- **等你回答** —— 模型用 `ask_user_question` 向你提问、等你选的时候。
- **某一轮跑完了** —— 标题按结果分「本轮完成 / 出错 / 已中止 / 被截断」，正文带这一轮回复的最后一段话。
- **后台任务结束了** —— 背景 job 完成 / 失败 / 被终止，正文带命令、用时和退出码。
- **任务栏未读角标**（DSH 桌面版）—— 后台有未读提醒时，任务栏按钮叠上数字；回到 DSH 窗口自动清掉。

通知第一行是**会话名**（`dsh-session-title` 给的标题；拿不到时退回工作区文件夹名 + 短 id），
第二行才是发生了什么，所以几个会话同时跑时不会分不清谁在叫你。
窗口在前台时默认不打扰；通知归属显示为 **DeepSeek Harness**，沿用它的 AppUserModelID 和图标。

## 长什么样

**桌面弹幕** —— 盖在所有窗口之上，鼠标直接穿透过去，不影响你点下面的东西：

![桌面弹幕](screenshots/danmaku.png)

**系统通知** —— 右下角横幅，带这一轮的正文摘要：

![系统通知](screenshots/toast.png)

**提醒面板** —— 侧边栏「提醒」里切换方式、调样式，「什么时候响」也在这儿：

![提醒面板](screenshots/panel-toast.png)

深色模式下是同一套界面：

![深色模式](screenshots/panel-dark.png)

## 两种提醒方式

面板里一句话切换：**系统通知** / **桌面弹幕**。

| | 系统通知 | 桌面弹幕 |
|---|---|---|
| 出现位置 | 右下角通知中心 | 整个桌面，永远置顶 |
| 内容 | 会话名 + 发生了什么 + 正文摘要 | 只有一行：会话名 + 发生了什么 |
| 能不能点 | 能 | **不能**，鼠标直接穿透到下面 |
| 调什么 | 正文摘要字数、提示音、通知常驻 | 字号、字体、颜色（或彩色弹幕）、不透明度、位置、动效、停留时长 |

弹幕是给「不想被通知横幅打断，但又想知道有没有事」的场景：它浮在所有窗口之上，
你正在点的地方照样能点，滚过去就没了。

### 弹幕的位置和动效

- **位置**：上半区 / 下半区 / 上四分之一 / 正中 / 左侧 / 右侧。连着来的时候会一档档往下排，不重叠。
- **动效**：向左滚（从右边缘进）/ 向右滚（从左边缘进）/ 原地出现（停在设定位置，最后 1/4 时间淡出）。
- 滚动速度和停留时长是同一件事：`停留` 秒数就是走完全程的时间。
- **字体**：系统自带的十个常用字体（微软雅黑、等线、黑体、宋体、楷体、仿宋、幼圆、隶书、Segoe UI、Consolas）。
  存的是字体族名，WPF 找不到时自动回退，不会报错。
- **颜色**：不勾「彩色」就用你挑的固定颜色；勾上之后每条从 14 色调色板里随机取一个。
- **边框**：可选，**沿字形描一圈边**（不是给整行套框），颜色单独选。描边粗细跟着字号走，
  白字黑边是默认思路——花哨壁纸上最稳的搭法。

### 弹幕是怎么做到"能看见但点不到"的

一个常驻的隐藏 PowerShell 进程，**每条弹幕一个独立的小窗口**：

- 窗口只有一行文字那么高，`AllowsTransparency` + 全透明背景，`Topmost`。
- **滚动是窗口内部的事**：窗口本身是一条铺满屏幕宽度、只有一行高的横带，固定不动；
  文字在横带里由 WPF 的 `DoubleAnimation` 驱动 `Canvas.Left`。WPF 动画跑在合成线程上、
  跟着屏幕刷新率走，比"每 33 毫秒用 SetWindowPos 挪一次窗口"顺得多——早期版本正是后者，
  所以看着一顿一顿的。
- 横带虽宽，但只有一行高，不是全屏窗口，不会触发第 5 节讲的勿扰规则。
- 扩展样式设成 `WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`，
  其中 `WS_EX_TRANSPARENT` 就是"鼠标穿透"——点击事件直接落到下面的窗口上。
- 空闲时屏幕上**没有任何窗口**，进程只是空转。
- 消息通过一个队列目录传进去（宿主写 JSON，弹幕进程每 100 ms 扫一次），比走 stdin 更稳。
- 诊断日志在 `%USERPROFILE%\.dsh\desktop-alert\danmaku.log`，脚本本体是包里的
  `scripts/danmaku.ps1`——不在状态目录，也不在运行时就地生成，所以能直接拿去单独跑。

#### 为什么不是"一个铺满屏幕的窗口"

第一版就是那样，结果踩了个大坑：**一个全屏置顶窗口会让 Windows 停止显示通知横幅**。
Windows 的「专注助手 / 勿扰」有一条自动规则——检测到全屏应用就开启勿扰。一条铺满屏幕、
永远存在的置顶窗口正好满足条件，于是切到弹幕模式之后，系统通知就只剩通知中心里的记录、
不再弹横幅，而且**切回系统通知模式也不会恢复**，直到重启。

所以现在改成每条一个小窗口，任何时候都不会出现全屏窗口；并且**切回系统通知模式时会立刻停掉弹幕进程**
（不是等插件停用）。

限制：只覆盖主显示器。进程是单例的（全局互斥量 + `danmaku.pid`），插件停用会结束它；
宿主每 10 秒写一次心跳，弹幕进程发现心跳超过 45 秒没更新就自己退出，
所以就算宿主被强杀也不会留下一个看不见的置顶窗口。

**内存**：WPF 画过一条弹幕后会把渲染用的页面留着，实测工作集停在约 90 MB。
所以有两条自动回收，都不需要你管：

- **空闲 3 秒**：把工作集还给系统（压低再恢复工作集上限），实测 100 MB → 约 14 MB。
  之后每 30 秒重裁一次，否则那个 100 ms 的计时器会把页面一点点读回来。
  代价是下一条弹幕要把页面换回来，几十毫秒，肉眼看不出。
- **空闲 5 分钟**：进程整个退出，内存归零。下次有弹幕时宿主自动重新拉起，冷启动约 1.3 秒——
  那一条会晚一点出现，之后恢复正常。


### 什么时候不吵你

两种提醒方式共用「怎么打扰」这几项，弹幕模式少了两个不适用的（「通知常驻」和「正文摘字」——弹幕只有一行）：

- **前台安静**：DSH 窗口在最前面时不弹。弹幕模式同样生效，所以你在 DSH 里干活时不会被自己的弹幕刷屏。
- **任务栏角标**（DSH 桌面版，默认开）：DSH 在后台收到提醒后，任务栏按钮显示未读数；回到窗口自动清零。
- **提示音**：弹幕出现时也响一声，关掉就纯视觉。
- **同一对话框不重复报**：你点了授权之后 10 秒内，同一个会话、同一个工具又来要一次授权，不再提醒第二次。
- **通知常驻**（仅系统通知）：需要授权的那条留在通知中心，处理完才走。

## 任务栏未读角标（DSH 桌面版）

只要 DSH 窗口不处于前台，任务栏上的 DSH 图标就会叠一个圆形数字角标：1–99 显示数字，
超过 99 显示 99+。它和系统通知、弹幕是并行的提醒通道——选哪种方式都行，角标另有开关
（默认开）。在普通浏览器里打开 DSH Web 页面没有 DSH 的任务栏按钮，所以这个开关不显示。

- **清零**：DSH 窗口重新获得焦点；在会话里发出新消息；切换「任务栏角标」为关；插件停用或更新。
  「前台安静」开着时，你正看着 DSH 收到的提醒不会留下角标；关掉「前台安静」时角标会立即亮。
- **测试**：点「发一条测试通知/弹幕」也会亮角标。为了让你在正看着窗口时能验收，这次会保持到窗口
  重新获得焦点——切到别的窗口再切回来即可清除。
- **实现**：Host 只存未读计数，用 `/dsh-desktop-alert/events` 的 EventSource 推给渲染进程；
  真正的画图标是 Chromium 的 `navigator.setAppBadge(count)` / `clearAppBadge()`。Electron 在
  Windows 上把它实现成在自己窗口进程里调用 `ITaskbarList3::SetOverlayIcon`（圆形和数字由
  Electron 生成）。所以没有新增常驻进程，也没有轮询定时器，空闲时只有一条 SSE 连接；
  连接断开或 Host 重启时，客户端按 2 s 起、最长 30 s 的退避重连（只在断开期间重试）。
- **为什么不在 PowerShell 里设置**：Host 是独立的 Node 进程，不是窗口的主进程。在这台
  Windows 10 22H2（19045）上实测，从 PowerShell/Node 对 DSH 窗口调用 `ITaskbarList3::SetOverlayIcon` 返回
  `E_FAIL (0x80004005)`；同一个调用对调用者自己的 WinForms 窗口 `S_OK`，对另一个进程的
  WinForms 窗口同样 `E_FAIL`。因此必须让拥有窗口的 Electron 主进程来画，Badging API 正好走这条路径。
- **限制**：DSH 窗口隐藏到系统托盘时没有任务栏按钮，自然看不到角标；把窗口恢复出来时之前
  累计的计数会按「回到窗口」清掉（提醒本身已经由 toast/弹幕发过）。任务栏被全屏应用盖住或自动隐藏
  时也看不到；计数会保留到下一次回到 DSH。

## 它怎么做的

Host 插件跑在纯 Node 进程里，拿不到 Electron 的 `Notification`，所以每条通知交给一个
**常驻的隐藏 PowerShell 进程**，通过 WinRT 的 `ToastNotificationManager` 弹出。

### 代码结构

```
index.js              Host 入口：apply() 里接线，事件监听、emit、面板路由
client.js             浏览器半边：侧边栏面板 + 任务栏角标的渲染进程 watcher
lib/config.js         所有可调项、合并顺序（默认 ← 配置文件 ← 行配置）、取值校验
lib/state.js          磁盘路径、diag.log、JSON 读写
lib/text.js           会话名、正文摘要、XML 转义
lib/toast.js          系统通知：常驻 worker + 一次性备用进程
lib/danmaku.js        桌面弹幕：overlay 生命周期、消息队列
lib/powershell.js     powershell.exe 的路径
scripts/toast-worker.ps1   常驻通知进程（stdin 收 base64 JSON）
scripts/toast-once.ps1     备用一次性进程
scripts/danmaku.ps1        WPF 弹幕 overlay
test/                 node --test：配置合并/归一化、文案、面板路由、SSE 与未读状态
```

PowerShell 是**真实的 `.ps1` 文件**，不是拼在 JS 字符串里的。需要知道的东西（日志路径、
队列目录、心跳文件）都通过环境变量传进去，所以脚本本身是静态的，可以单独用
`powershell -File scripts/danmaku.ps1` 复现问题。

### 开发

```bash
npm test          # node --test，32 个用例，跨平台可跑
npm run check     # node --check 语法
```

Windows 上的手工验收：装上 bundle → 面板点「发一条测试通知」→ 看
`%USERPROFILE%\.dsh\desktop-alert\toast.log` 里有没有 `shown`。

为什么常驻：新起一个 `powershell.exe` 再跑首次 WinRT 激活要 **4–6 秒**，而「有人在等你」这件事
等不起。所以插件激活时付一次启动代价，之后每条通知只要 **约 20 毫秒**：

```
toast.log
worker-ready   ← 冷启动，约 5–7 秒，只在插件激活时发生一次
shown          ← 第一条通知
shown          ← 之后每条都在几十毫秒内
```

代价是两个常驻 PowerShell 进程。弹幕那个空闲时会自动把内存还回去（约 20 MB），
五分钟没消息连进程都退出；通知 worker 实测工作集约 70–110 MB（本次实测 72.6 MB），
它没有回收逻辑。不想付这个代价就把插件停掉。任务栏角标不占第三个进程。

几个踩过的坑，写在这儿免得再踩：

- **不能 `detached: true`**：无控制台的 DETACHED_PROCESS 下这个 PowerShell 会以退出码 0
  结束，却根本不执行命令。必须保持 attached + `windowsHide` + `stdio: 'ignore'`。
- **同步用 `windowsHide`**：否则会闪一下黑框。
- 负载走 stdin 的一行 base64(JSON)，所以标题里的引号、中文、换行都不需要转义。

## 侧边栏面板

左侧栏多一个铃铛图标「提醒」，点开是一整页开关，不用改文件：

- **什么时候响**：需要授权 / 等你回答 / 一轮跑完 / 后台任务 / 子代理，五个按钮，点一下就切。
- **怎么打扰**：前台安静、任务栏角标（DSH 桌面版）、提示音、通知常驻；下面是正文摘要字数。
- **发一条测试通知**：这条**不走「前台安静」**，你正盯着 DSH 也会弹 —— 想确认通不通就点它。
- **最近一条**：时间、标题、正文，外加投递状态（`已投递` / `前台安静，这条跳过了` / `失败：…`）。

面板里的改动落到 `%USERPROFILE%\.dsh\desktop-alert\config.json`，只写和默认值不同的项，
所以以后默认值变了你还跟得上。写完立刻生效，不用重启。

**改动客户端代码后要刷新页面（F5）**；如果这次是新装插件、左侧栏没出现铃铛，重启一次 DSH。

## 配置

两个入口，优先级：默认值 < bundle 行 `config` < `%USERPROFILE%\.dsh\desktop-alert\config.json`。

1. **设置 → 插件** → 展开这个 bundle，在 `desktop-alert` 行上点配置（走 `Config` schema）。
2. 直接写 `%USERPROFILE%\.dsh\desktop-alert\config.json`。这个文件**每次发通知都会重读**，
   改完不用重启、不用重新启用插件：

```json
{
  "approval": true,
  "question": true,
  "turnEnd": true,
  "job": true,
  "subagent": false,
  "useSessionTitle": true,
  "summaryChars": 80,
  "approvalSticky": true,
  "sound": "default",
  "appId": "electron.app.DeepSeek Harness",
  "skipWhenForeground": true,
  "taskbar": true,
  "coalesceMs": 1500,
  "announceOnStart": false
}
```

| 字段 | 默认 | 说明 |
|---|---|---|
| `approval` | `true` | 授权请求提醒 |
| `question` | `true` | `ask_user_question` 提问提醒 |
| `turnEnd` | `true` | 轮次结束提醒 |
| `job` | `false` | 后台任务（背景 job）完成/失败提醒 |
| `subagent` | `false` | 子代理的轮次也提醒 |
| `useSessionTitle` | `true` | 用会话名当第一行 |
| `summaryChars` | `80` | 正文摘要字数，`0` 不带摘要 |
| `approvalSticky` | `true` | 授权/提问通知常驻通知中心，直到手动清掉 |
| `sound` | `default` | `default` / `none` |
| `appId` | `electron.app.DeepSeek Harness` | 通知归属的 AppUserModelID |
| `skipWhenForeground` | `true` | DSH 窗口在前台时不弹 |
| `taskbar` | `true` | DSH 桌面版在后台收到提醒时，任务栏按钮显示未读数 |
| `coalesceMs` | `1500` | 同类通知合并窗口，防并发工具调用刷屏 |
| `jobMinSeconds` | `20` | 命令跑够多少秒才算「后台任务结束」并提醒；`0` 表示每条都提醒，失败一律提醒 |
| `announceOnStart` | `false` | 插件激活时发一条「已就绪」自检 |
| `mode` | `danmaku` | `toast` 系统通知 / `danmaku` 桌面弹幕 |
| `danmakuSize` | `24` | 弹幕字号，12–96 |
| `danmakuColor` | `#FFFFFF` | 弹幕文字颜色 |
| `danmakuOpacity` | `0.5` | 弹幕不透明度，0.1–1 |
| `danmakuTrack` | `top` | 出现位置：`top` / `bottom` / `quarter` / `center` / `left` / `right` |
| `danmakuMotion` | `scroll-left` | `scroll-left` / `scroll-right` / `static` |
| `danmakuSeconds` | `8` | 停留秒数（滚动就是走完全程的时间） |
| `danmakuFont` | `Microsoft YaHei UI` | 系统已安装的字体族名 |
| `danmakuColorMode` | `fixed` | `fixed` 用 `danmakuColor` / `random` 每条随机取色 |
| `danmakuBorder` | `true` | 沿字形描边 |
| `danmakuBorderColor` | `#000000` | 描边颜色 |

## 安装

发布到 npm 之后，就是常规流程：

```bash
dsh plugin install dsh-desktop-alert
```

本地开发时改用目录链接：装的是这个目录本身，改代码不用重新安装，客户端按 F5、
宿主在**插件**里把 bundle 关一次再打开即可。

```bash
dsh plugin install link:/path/to/dsh-desktop-alert
```

## 怎么确认它在工作

1. 在 `%USERPROFILE%\.dsh\desktop-alert\config.json` 里写 `{"announceOnStart": true, "skipWhenForeground": false}`。
2. 到 **插件** 里把这个 bundle 关掉再打开（重新启用会重新加载代码，不用重启 DSH）。
3. 屏幕上应该弹一条「DSH · 提醒已就绪」，`toast.log` 里出现 `worker-ready` 和 `shown`。

确认完把 `config.json` 删掉就回到默认值。

四类提醒都验证过：授权、提问、轮次结束、后台任务各弹过一次真通知；热态延迟约 20 毫秒（后台任务提醒默认关闭）。

**任务栏角标怎么验收**：确认「怎么打扰 → 任务栏角标」是开的，点一次「发一条测试通知 / 弹幕」。DSH
窗口这时在前台，角标也会亮起并保持；切到别的窗口再切回来，它应该消失。`diag.log` 里对应的
客户端记录是 `panel client: badge: set 1` 和 `panel client: badge: cleared`。测试通知以外的
后台提醒同样计数；急着清掉测试留下的角标，也可以切一次窗口，或把「任务栏角标」关一下再开。

### 在 DSH 0.3.0-rc.5 上的本轮实测

环境：Windows 10 22H2（19045）、DSH 桌面版 0.3.0-rc.5、profile `desktop`。工作区版本
0.4.0 以 `link:` 装进 profile，Host 日志显示 `activate`，客户端重新 `apply` 并出现
`badge: watcher ready`、`badge: stream open`。

- `node --test`：32/32 通过（约 0.4 s）。
- 临时探针（验证后已从源码移除）让 Host 产生 `unread=1, hold=true`，渲染进程收到
  `state unread=1 hold=true taskbar=true skip=true focus=true`，随后 `badge: set 1`；
  两条 Host 日志的时间戳相隔约 **3 ms**（03:54:40.881 → .884，包含日志 POST 的往返）。
  重载回 `unread=0` 后，新的 watcher 执行 `clearAppBadge()`，状态归零。
- 无鉴权的 `GET /dsh-desktop-alert/api` 和 `/dsh-desktop-alert/events` 都返回 **401**。
- 任务栏角标没有增加进程：插件仍只有 toast worker 和弹幕 worker；通知 worker 实测工作集
  72.6 MB、私有内存 64.4 MB。
- **未做视觉截图验收**：桌面 CUA 访问该应用超时，所以没有拿到任务栏截图；验证到的是
  Electron 的 `navigator.setAppBadge` Promise 成功执行与状态流，像素呈现未人工确认。

## 排查

`%USERPROFILE%\.dsh\desktop-alert\` 下三个文件：

- `diag.log` —— 插件自己的记录：激活时的生效配置、`worker started`、每条发出去的通知（含标题和正文）。
- `toast.log` —— 通知进程的结果：`worker-ready` / `shown` / `skipped-foreground` / `failed: <原因>`。
- `danmaku.log` —— 弹幕进程的结果：`boot` / `show` / `skipped-foreground` / 鼠标穿透窗口的位置和尺寸。

`shown` 只表示「Windows 收下了这条通知」，不保证没被专注助手吞掉。
`emit` 有、`shown` 没有，说明进程那头出了问题；两边都没有，说明监听事件没触发。
面板里的「最近一条」直接给你投递状态，`skipped-foreground` 会写成「前台安静，这条跳过了」。

## 限制

- 只支持 Windows（非 win32 直接不做事）。
- 系统「专注助手 / 勿扰」开启时可能静音或不显示。
- 通知归属沿用 DSH 的 AppUserModelID；想换成自己的应用要看那个应用有没有注册过通知身份。
- 常驻两个 PowerShell 进程：通知 worker 实测工作集约 70–110 MB（本次 72.6 MB）；弹幕空闲约 20 MB
  （弹幕在屏幕上时约 70–100 MB）。弹幕进程空闲五分钟会自己退出，下次弹幕晚约 1.3 秒。
- 任务栏角标只在 DSH 桌面版窗口有任务栏按钮时看得到；隐藏到托盘或任务栏被盖住时没有可见的角标，
  计数保留到下一次聚焦窗口（然后清零）。
