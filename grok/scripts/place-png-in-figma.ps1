# Copy a PNG onto the Windows image clipboard, focus Figma canvas, Ctrl+V.
# Usage: powershell -File place-png-in-figma.ps1 -PngPath "C:\path\design.png"
param(
  [Parameter(Mandatory = $true)]
  [string]$PngPath
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $PngPath)) {
  Write-Output (@{ ok = $false; error = "png_missing"; path = $PngPath } | ConvertTo-Json -Compress)
  exit 2
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class AiwpWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr hWnd);
  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP = 0x0004;
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

function Find-FigmaWindow {
  $procs = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 }
  foreach ($p in $procs) {
    $t = [string]$p.MainWindowTitle
    if ($t -match 'Figma' -or $t -match 'AIWP-Designs' -or $t -match 'AIWP Designs') {
      return $p
    }
  }
  $desktop = Get-Process -Name "Figma" -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 } |
    Select-Object -First 1
  if ($desktop) { return $desktop }
  return $null
}

function Click-WindowCanvas([IntPtr]$hwnd) {
  $rect = New-Object AiwpWin+RECT
  if (-not [AiwpWin]::GetWindowRect($hwnd, [ref]$rect)) { return $false }
  $w = $rect.Right - $rect.Left
  $h = $rect.Bottom - $rect.Top
  if ($w -lt 200 -or $h -lt 200) { return $false }
  # Click toward center-right of the window (Figma canvas), away from left plugin rail.
  $x = [int]($rect.Left + ($w * 0.62))
  $y = [int]($rect.Top + ($h * 0.52))
  [void][AiwpWin]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 120
  [AiwpWin]::mouse_event([AiwpWin]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [AiwpWin]::mouse_event([AiwpWin]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
  return $true
}

$figma = Find-FigmaWindow
if (-not $figma) {
  Write-Output (@{ ok = $false; error = "figma_not_open"; path = $PngPath } | ConvertTo-Json -Compress)
  exit 3
}

$img = $null
try {
  $img = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $PngPath).Path)
  [System.Windows.Forms.Clipboard]::SetImage($img)
} finally {
  if ($img) { $img.Dispose() }
}

$hwnd = $figma.MainWindowHandle
if ([AiwpWin]::IsIconic($hwnd)) {
  [void][AiwpWin]::ShowWindowAsync($hwnd, 9) # SW_RESTORE
}
[void][AiwpWin]::ShowWindowAsync($hwnd, 5) # SW_SHOW
[void][AiwpWin]::BringWindowToTop($hwnd)
[void][AiwpWin]::SetForegroundWindow($hwnd)
Start-Sleep -Milliseconds 450

$wshell = New-Object -ComObject WScript.Shell
[void]$wshell.AppActivate($figma.Id)
Start-Sleep -Milliseconds 300

$clicked = Click-WindowCanvas $hwnd
Start-Sleep -Milliseconds 350
# Escape any text focus / plugin search, then paste
$wshell.SendKeys("{ESC}")
Start-Sleep -Milliseconds 150
$wshell.SendKeys("^v")
Start-Sleep -Milliseconds 600

Write-Output (@{
  ok = $true
  path = $PngPath
  windowTitle = $figma.MainWindowTitle
  processName = $figma.ProcessName
  pid = $figma.Id
  canvasClicked = [bool]$clicked
} | ConvertTo-Json -Compress)
exit 0
