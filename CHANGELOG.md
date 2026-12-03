# Changelog

## 0.3.0 — first public release

- **改名**：包名与插件 id 从 `dsh-message-alert` 改为 `dsh-desktop-alert`，API 路由与状态目录同步调整。
- **两种提醒方式**：Windows 系统通知，或盖在桌面上的弹幕（默认）。弹幕可点穿，位置、动效、字号、
  颜色、字体、不透明度、描边都能在侧边栏「提醒」面板里调。
- **拆包**：`index.js` 只留接线，逻辑进 `lib/`；三段 PowerShell 从字符串数组变成
  `scripts/*.ps1` 真实文件，参数走环境变量。
- **弹幕滚动改用 WPF 动画**：窗口不动，文字在窗口内由合成线程驱动，不再逐帧 `SetWindowPos`。
- **描边是矢量路径**：沿字形轮廓描一圈，而不是给整行套一个矩形框。
- **短命令不再提醒**：DSH 里每条 shell 命令都会结算成一个 job，默认跑够 20 秒才提醒，失败的命令一律提醒。
- 修：不透明度填 0 会跳回默认值（`0 || 默认值` 的 falsy 陷阱）。
- 修：非法的 `mode` 值会被强行改成 `toast`，而不是回落到默认值。
- 加：`node --test`（17 例）与 GitHub Actions CI。
