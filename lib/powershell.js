/**
 * Where PowerShell lives.
 *
 * The Host runs as plain Node inside Electron, so there is no shell to borrow:
 * every notification and the danmaku overlay start `powershell.exe` themselves.
 * Windows PowerShell 5.1 is deliberate — it is the one that ships with the
 * WinRT projection this plugin relies on.
 */

/**
 * Absolute path of the Windows PowerShell executable.
 * @returns {string} `...\System32\WindowsPowerShell\v1.0\powershell.exe`
 */
export function powershellPath() {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  return `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
}
