$ErrorActionPreference = 'SilentlyContinue'
$script:log = $env:DSH_ALERT_LOG
function Log([string]$t) { try { [System.IO.File]::AppendAllText($script:log, (Get-Date -Format 'HH:mm:ss.fff') + ' ' + $t + [Environment]::NewLine) } catch { } }
Log ("boot pid=" + $PID)
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase | Out-Null
$fgType = $null
try {
  Add-Type -Namespace DshAlert -Name Foreground -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr hWnd, out int lpdwProcessId);'
  $fgType = [DshAlert.Foreground]
} catch { }
Add-Type -Namespace DshDmk -Name W -MemberDefinition @'
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
'@
$mutex = New-Object System.Threading.Mutex($false, "Global\DshDesktopAlertDanmaku")
if (-not $mutex.WaitOne(0)) { Log "another overlay already holds the mutex"; exit 0 }
Log "mutex acquired"
$script:pidFile = $env:DSH_ALERT_PID
try { [System.IO.File]::WriteAllText($script:pidFile, [string]$PID) } catch { }
$script:queue = $env:DSH_ALERT_QUEUE
$script:beat = $env:DSH_ALERT_BEAT
$script:items = New-Object System.Collections.ArrayList
$script:lane = @{ top = 0; bottom = 0; quarter = 0; center = 0; left = 0; right = 0 }
$script:conv = New-Object System.Windows.Media.BrushConverter

# Idle housekeeping. WPF keeps whatever it allocated for the last message, so a
# resident overlay costs ~90 MB of working set while showing nothing. Trimming
# hands those pages back to the system; exiting frees everything, at the price of
# a cold start the next time a message arrives.
$script:idleTrimSeconds = 3
$script:idleExitSeconds = 300
# WPF keeps touching pages while it idles (the 100 ms tick alone is enough to
# grow the working set back), so the trim repeats while nothing is happening.
$script:trimIntervalSeconds = 30
if ($env:DSH_ALERT_IDLE_TRIM) { $script:idleTrimSeconds = [double]$env:DSH_ALERT_IDLE_TRIM }
if ($env:DSH_ALERT_IDLE_EXIT) { $script:idleExitSeconds = [double]$env:DSH_ALERT_IDLE_EXIT }
if ($env:DSH_ALERT_TRIM_INTERVAL) { $script:trimIntervalSeconds = [double]$env:DSH_ALERT_TRIM_INTERVAL }
$script:lastActivity = [DateTime]::UtcNow.Ticks
$script:lastTrim = 0
$script:trimLogged = $false
$script:stopping = $false

# Lowering the working-set cap makes Windows page the idle pages out at once;
# restoring it immediately leaves no lasting limit. No P/Invoke needed.
function Trim-WorkingSet() {
  try {
    $proc = [System.Diagnostics.Process]::GetCurrentProcess()
    $cap = $proc.MaxWorkingSet
    $proc.MaxWorkingSet = [System.IntPtr]::new(1048576)
    $proc.MaxWorkingSet = $cap
    return $true
  } catch {
    Log ("trim failed: " + $_.Exception.Message)
    return $false
  }
}


# One window per line; nothing is on screen while idle.
function Make-Window([double]$left, [double]$top, [double]$w, [double]$h, $content) {
  $win = New-Object System.Windows.Window
  $win.WindowStyle = [System.Windows.WindowStyle]::None
  $win.ResizeMode = [System.Windows.ResizeMode]::NoResize
  $win.AllowsTransparency = $true
  $win.Background = [System.Windows.Media.Brushes]::Transparent
  $win.Topmost = $true
  $win.ShowInTaskbar = $false
  $win.ShowActivated = $false
  $win.Focusable = $false
  $win.IsHitTestVisible = $false
  $win.Left = $left
  $win.Top = $top
  $win.Width = $w
  $win.Height = $h
  $win.Content = $content
  $win.add_SourceInitialized({
    try {
      $helper = New-Object System.Windows.Interop.WindowInteropHelper $win
      $hnd = $helper.Handle
      $style = [DshDmk.W]::GetWindowLong($hnd, -20)
      # LAYERED | TRANSPARENT (click-through) | NOACTIVATE | TOOLWINDOW
      [DshDmk.W]::SetWindowLong($hnd, -20, $style -bor 0x80000 -bor 0x20 -bor 0x8000000 -bor 0x80) | Out-Null
    } catch { Log ("style error: " + $_.Exception.Message) }
  })
  $win.Show()
  return $win
}

$app = New-Object System.Windows.Application
$app.ShutdownMode = [System.Windows.ShutdownMode]::OnExplicitShutdown
$script:app = $app
$script:misses = 0
Log ("application created, sta=" + [System.Threading.Thread]::CurrentThread.GetApartmentState())
$script:screenW = [System.Windows.SystemParameters]::PrimaryScreenWidth
$script:screenH = [System.Windows.SystemParameters]::PrimaryScreenHeight
if ($script:screenW -le 0) { $script:screenW = 1536.0 }
if ($script:screenH -le 0) { $script:screenH = 864.0 }
Log ("screen " + $script:screenW + "x" + $script:screenH)

$timer = New-Object System.Windows.Threading.DispatcherTimer
  # Only new messages and cleanup happen here; the motion itself is WPF animation.
$timer.Interval = [TimeSpan]::FromMilliseconds(100)
$timer.Add_Tick({
  try {
  if ([System.IO.File]::Exists($script:beat)) {
    $age = ([DateTime]::UtcNow - [System.IO.File]::GetLastWriteTimeUtc($script:beat)).TotalSeconds
    if ($age -gt 45) { Log ("host heartbeat stale (" + [int]$age + "s), exiting"); $script:app.Shutdown(); return }
  } else {
    $script:misses = [int]$script:misses + 1
    if ($script:misses -gt 150) { Log "no heartbeat file, exiting"; $script:app.Shutdown(); return }
  }
  $areaW = [double]$script:screenW
  $areaH = [double]$script:screenH
  foreach ($file in [System.IO.Directory]::GetFiles($script:queue, "*.json")) {
    $msg = $null
    try { $msg = [System.IO.File]::ReadAllText($file) | ConvertFrom-Json } catch { }
    try { [System.IO.File]::Delete($file) } catch { }
    if ($null -eq $msg) { continue }
    if ($msg.skip -and $null -ne $fgType) {
      $isFront = $false
      try {
        $handle = $fgType::GetForegroundWindow()
        $owner = 0
        [void]$fgType::GetWindowThreadProcessId($handle, [ref]$owner)
        $front = Get-Process -Id $owner -ErrorAction SilentlyContinue
        if ($front -and $front.ProcessName -eq "DeepSeek Harness") { $isFront = $true }
      } catch { }
      if ($isFront) { Log "skipped-foreground"; continue }
    }
    $size = [double]$msg.size
    $fontName = "Microsoft YaHei UI"
    if (-not [string]::IsNullOrWhiteSpace([string]$msg.font)) { $fontName = [string]$msg.font }
    $fontFamily = New-Object System.Windows.Media.FontFamily($fontName)
    $textBrush = $script:conv.ConvertFromString([string]$msg.color)
    if ($msg.border -eq $true) {
      # Outline: the glyphs as one filled geometry plus a stroke, so the frame
      # hugs every character instead of boxing the whole line.
      $typeface = New-Object System.Windows.Media.Typeface($fontFamily, [System.Windows.FontStyles]::Normal, [System.Windows.FontWeights]::SemiBold, [System.Windows.FontStretches]::Normal)
      $ft = New-Object System.Windows.Media.FormattedText([string]$msg.title, [System.Globalization.CultureInfo]::CurrentUICulture, [System.Windows.FlowDirection]::LeftToRight, $typeface, $size, $textBrush, 1.0)
      $geo = $ft.BuildGeometry((New-Object System.Windows.Point(0.0, 0.0)))
      $stroke = [Math]::Max(1.0, $size / 14.0)
      $path = New-Object System.Windows.Shapes.Path
      $path.Data = $geo
      $path.Fill = $textBrush
      $path.Stroke = $script:conv.ConvertFromString([string]$msg.borderColor)
      $path.StrokeThickness = $stroke
      $path.StrokeLineJoin = [System.Windows.Media.PenLineJoin]::Round
      $pad = $stroke + 2.0
      $canvas = New-Object System.Windows.Controls.Canvas
      $canvas.Width = [Math]::Ceiling([double]$ft.Width + $pad * 2.0)
      $canvas.Height = [Math]::Ceiling([double]$ft.Height + $pad * 2.0)
      $path.RenderTransform = [System.Windows.Media.TranslateTransform]::new($pad, $pad)
      [void]$canvas.Children.Add($path)
      $canvas.Opacity = [double]$msg.opacity
      $canvas.IsHitTestVisible = $false
      $content = $canvas
      $textW = [double]$canvas.Width
      $textH = [double]$canvas.Height
    } else {
      $tb = New-Object System.Windows.Controls.TextBlock
      $tb.Text = [string]$msg.title
      $tb.FontSize = $size
      $tb.FontWeight = [System.Windows.FontWeights]::SemiBold
      $tb.FontFamily = $fontFamily
      $tb.Foreground = $textBrush
      $tb.Opacity = [double]$msg.opacity
      $tb.IsHitTestVisible = $false
      $tb.Measure([System.Windows.Size]::new(100000.0, 100000.0))
      $content = $tb
      $textW = [Math]::Ceiling([double]$tb.DesiredSize.Width) + 6.0
      $textH = [Math]::Ceiling([double]$tb.DesiredSize.Height) + 6.0
    }
    $key = [string]$msg.track
    $lane = [int]$script:lane[$key]
    $script:lane[$key] = ($lane + 1) % 6
    $gap = $size * 1.9
    if ($key -eq "top") { $posY = $areaH * 0.10 + $lane * $gap }
    elseif ($key -eq "bottom") { $posY = $areaH * 0.70 + $lane * $gap }
    elseif ($key -eq "quarter") { $posY = $areaH * 0.02 + $lane * $gap }
    elseif ($key -eq "left") { $posY = ($areaH - $textH) / 2 - $gap * 1.5 + $lane * $gap }
    elseif ($key -eq "right") { $posY = ($areaH - $textH) / 2 + $gap * 1.5 - $lane * $gap }
    else { $posY = ($areaH - $textH) / 2 - $gap * 0.5 + $lane * $gap }
    $motion = [string]$msg.motion
    if ($motion -eq "scroll-left") { $fromX = $areaW; $toX = -$textW }
    elseif ($motion -eq "scroll-right") { $fromX = -$textW; $toX = $areaW }
    elseif ($key -eq "left") { $fromX = 24.0; $toX = 24.0 }
    elseif ($key -eq "right") { $fromX = $areaW - $textW - 24.0; $toX = $fromX }
    else { $fromX = ($areaW - $textW) / 2.0; $toX = $fromX }
    if ($posY -lt 0) { $posY = 0 }
    if ($posY -gt $areaH - $textH) { $posY = [Math]::Max(0, $areaH - $textH) }
    # The window itself never moves: it is one full-width, text-height band,
    # and WPF animates Canvas.Left inside it. Moving a layered top-level window
    # every frame is what made the first version stutter.
    $stage = New-Object System.Windows.Controls.Grid
    [void]$stage.Children.Add($content)
    [System.Windows.Controls.Canvas]::SetLeft($stage, $fromX)
    [System.Windows.Controls.Canvas]::SetTop($stage, 0.0)
    $canvasHost = New-Object System.Windows.Controls.Canvas
    $canvasHost.Width = $areaW
    $canvasHost.Height = $textH
    [void]$canvasHost.Children.Add($stage)
    $dur = [TimeSpan]::FromSeconds([Math]::Max(1.0, [double]$msg.seconds))
    if ($fromX -ne $toX) {
      $slide = New-Object System.Windows.Media.Animation.DoubleAnimation
      $slide.From = $fromX
      $slide.To = $toX
      $slide.Duration = [System.Windows.Duration]::new($dur)
      $stage.BeginAnimation([System.Windows.Controls.Canvas]::LeftProperty, $slide)
    } else {
      $fade = New-Object System.Windows.Media.Animation.DoubleAnimationUsingKeyFrames
      $fade.Duration = [System.Windows.Duration]::new($dur)
      $hold = New-Object System.Windows.Media.Animation.LinearDoubleKeyFrame(1.0)
      $hold.KeyTime = [System.Windows.Media.Animation.KeyTime]::FromPercent(0.72)
      $gone = New-Object System.Windows.Media.Animation.LinearDoubleKeyFrame(0.0)
      $gone.KeyTime = [System.Windows.Media.Animation.KeyTime]::FromPercent(1.0)
      [void]$fade.KeyFrames.Add($hold)
      [void]$fade.KeyFrames.Add($gone)
      $stage.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $fade)
    }
    $win = Make-Window 0.0 $posY $areaW $textH $canvasHost
    if ($null -eq $win) { continue }
    if ($msg.sound -ne "none") { try { [System.Media.SystemSounds]::Asterisk.Play() } catch { } }
    [void]$script:items.Add(@{ win = $win; t0 = [DateTime]::UtcNow.Ticks; dur = [double]$msg.seconds })
    $script:lastActivity = [DateTime]::UtcNow.Ticks
    $script:lastTrim = 0
    $script:trimLogged = $false
    Log ("show track=" + $key + " motion=" + $motion + " from=" + [int]$fromX + " to=" + [int]$toX + " y=" + [int]$posY + " box=" + [int]$textW + "x" + [int]$textH + " font=" + $fontName + " color=" + $msg.color + " msg=" + $msg.title)
  }
  $now = [DateTime]::UtcNow.Ticks
  $drop = New-Object System.Collections.ArrayList
  foreach ($item in $script:items) {
    if ($null -eq $item.win) { [void]$drop.Add($item); continue }
    if ((($now - $item.t0) / 10000000.0) -ge ($item.dur + 0.2)) { [void]$drop.Add($item) }
  }
  foreach ($item in $drop) { try { $item.win.Close() } catch { }; [void]$script:items.Remove($item) }

  if (-not $script:stopping -and $script:items.Count -eq 0) {
    $idle = ($now - $script:lastActivity) / 10000000.0
    $sinceTrim = ($now - $script:lastTrim) / 10000000.0
    if ($idle -ge $script:idleTrimSeconds -and $sinceTrim -ge $script:trimIntervalSeconds) {
      if (Trim-WorkingSet) {
        $script:lastTrim = $now
        if (-not $script:trimLogged) {
          $script:trimLogged = $true
          Log ("idle " + [int]$idle + "s, working set trimmed")
        }
      }
    }
    if ($idle -ge $script:idleExitSeconds) {
      $script:stopping = $true
      Log ("idle " + [int]$idle + "s, exiting to free memory")
      try { if (([System.IO.File]::ReadAllText($script:pidFile)).Trim() -eq [string]$PID) { [System.IO.File]::Delete($script:pidFile) } } catch { }
      $script:app.Shutdown()
      return
    }
  }
  } catch { Log ("tick error: " + $_.Exception.Message) }
})
$timer.Start()
Log "run starting"
$app.Run() | Out-Null
Log "run returned"
