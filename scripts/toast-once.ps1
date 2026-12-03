# One-shot toast, used only when the warm worker is unavailable.
#
# Reads a single base64 line of UTF-8 JSON from stdin:
#   { "appId": "...", "xml": "<toast>...</toast>", "skip": true|false }
#
# Environment:
#   DSH_ALERT_TRACE  path of the trace log

$ErrorActionPreference = 'Stop'

$trace = $env:DSH_ALERT_TRACE
try {
  [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($trace))
} catch { }
function Write-Trace([string]$state) {
  try { Add-Content -LiteralPath $trace -Value ((Get-Date).ToString('o') + ' ' + $state) -Encoding UTF8 } catch { }
}

try {
  $line = [Console]::In.ReadLine()
  $payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json

  if ($payload.skip) {
    $fg = $false
    try {
      Add-Type -Namespace DshAlert -Name Foreground -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr hWnd, out int lpdwProcessId);'
      $handle = [DshAlert.Foreground]::GetForegroundWindow()
      $owner = 0
      [void][DshAlert.Foreground]::GetWindowThreadProcessId($handle, [ref]$owner)
      $front = Get-Process -Id $owner -ErrorAction SilentlyContinue
      if ($front -and $front.ProcessName -eq 'DeepSeek Harness') { $fg = $true }
    } catch { }
    if ($fg) { Write-Trace 'skipped-foreground'; exit 0 }
  }

  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType=WindowsRuntime] | Out-Null
  $document = New-Object Windows.Data.Xml.Dom.XmlDocument
  $document.LoadXml($payload.xml)
  $toast = New-Object Windows.UI.Notifications.ToastNotification $document
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($payload.appId).Show($toast)
  Write-Trace 'shown'
} catch {
  Write-Trace ('failed: ' + $_.Exception.Message)
}
