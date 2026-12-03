# Warm toast worker for dsh-message-alert.
#
# Staying alive is the whole point: a fresh powershell.exe plus its first WinRT
# activation costs 4-6 s, which is far too slow for "someone is waiting on you".
# This process pays that once and then shows each toast in tens of milliseconds.
#
# Protocol: one base64 line of UTF-8 JSON per toast on stdin,
#   { "appId": "...", "xml": "<toast>...</toast>", "skip": true|false }
# Base64 keeps the XML free of quoting problems in the shell.
#
# Environment:
#   DSH_ALERT_TRACE  path of the trace log (each shown/skipped/failed goes here)

$ErrorActionPreference = 'SilentlyContinue'

$trace = $env:DSH_ALERT_TRACE
try {
  [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($trace))
} catch { }
function Write-Trace([string]$state) {
  try { Add-Content -LiteralPath $trace -Value ((Get-Date).ToString('o') + ' ' + $state) -Encoding UTF8 } catch { }
}

# Foreground probe behind the "quiet while DSH is in front" switch.
$fgType = $null
try {
  Add-Type -Namespace DshAlert -Name Foreground -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr hWnd, out int lpdwProcessId);'
  $fgType = [DshAlert.Foreground]
} catch { }

try {
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType=WindowsRuntime] | Out-Null
} catch {
  Write-Trace ('init-failed: ' + $_.Exception.Message)
  exit 1
}
Write-Trace 'worker-ready'

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  try {
    $payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    if ($payload.skip -and $null -ne $fgType) {
      $isFront = $false
      try {
        $handle = $fgType::GetForegroundWindow()
        $owner = 0
        [void]$fgType::GetWindowThreadProcessId($handle, [ref]$owner)
        $front = Get-Process -Id $owner -ErrorAction SilentlyContinue
        if ($front -and $front.ProcessName -eq 'DeepSeek Harness') { $isFront = $true }
      } catch { }
      if ($isFront) { Write-Trace 'skipped-foreground'; continue }
    }
    $document = New-Object Windows.Data.Xml.Dom.XmlDocument
    $document.LoadXml($payload.xml)
    $toast = New-Object Windows.UI.Notifications.ToastNotification $document
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($payload.appId).Show($toast)
    Write-Trace 'shown'
  } catch {
    Write-Trace ('failed: ' + $_.Exception.Message)
  }
}
