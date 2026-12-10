# Interactive helper: loads each code.to.design clipboard payload,
# then waits for you to Ctrl+V into Figma.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms

$dir = Join-Path $PSScriptRoot "..\exports\figma-clipboard"
$files = @(
  "Claude_claude-sonnet-5-5.figclip.html",
  "ChatGPT_gpt-4.1.figclip.html",
  "Gemini_gemini-3.5-flash.figclip.html"
)

Write-Host ""
Write-Host "1) Open https://www.figma.com/design/jtTvtQxLXhUGxuBSdnOiy6"
Write-Host "2) Click empty canvas"
Write-Host "3) For each design: press Ctrl+V in Figma, then come back here and press Enter"
Write-Host ""

foreach ($name in $files) {
  $path = Join-Path $dir $name
  if (-not (Test-Path $path)) {
    Write-Host "Missing: $path"
    continue
  }
  $html = [System.IO.File]::ReadAllText($path)
  [System.Windows.Forms.Clipboard]::SetText($html, [System.Windows.Forms.TextDataFormat]::Html)
  Write-Host ""
  Write-Host "Ready: $name  ($([Math]::Round($html.Length/1KB)) KB on HTML clipboard)"
  Write-Host "Switch to Figma → Ctrl+V → then press Enter here..."
  [void](Read-Host)
}

Write-Host ""
Write-Host "Done. You should see Claude / ChatGPT / Gemini layers titled by model name."
