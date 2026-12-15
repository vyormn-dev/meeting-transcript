# Always-on AIWP intake: Meet → Drive → wake Grok design webhook.
# Safe to run repeatedly — reuses a healthy existing server on the same port.
$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Port = if ($env:AIWP_SERVER_PORT) { [int]$env:AIWP_SERVER_PORT } else { 8787 }
$LogDir = Join-Path $RepoRoot "grok\jobs\logs"
$OutLog = Join-Path $LogDir "aiwp-server.out.log"
$ErrLog = Join-Path $LogDir "aiwp-server.err.log"
$PidFile = Join-Path $LogDir "aiwp-server.pid"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
Set-Location $RepoRoot

function Test-AiwpHealthy {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -UseBasicParsing -TimeoutSec 3
    return $r.StatusCode -eq 200
  } catch {
    return $false
  }
}

if (Test-AiwpHealthy) {
  Write-Output "AIWP server already healthy on port $Port"
  exit 0
}

# Stale pid cleanup (process may have died without releasing the file).
if (Test-Path $PidFile) {
  $oldPid = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  if ($oldPid -and (Get-Process -Id $oldPid -ErrorAction SilentlyContinue)) {
    try { Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue } catch {}
    Start-Sleep -Seconds 1
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

$node = (Get-Command node -ErrorAction Stop).Source
$serverJs = Join-Path $RepoRoot "grok\server.mjs"
$stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path (Join-Path $LogDir "aiwp-server.start.log") -Value "==== start $stamp ===="

# Quote the script path — repo folder contains a space ("meeting transcript").
$proc = Start-Process -FilePath $node `
  -ArgumentList ("`"{0}`"" -f $serverJs) `
  -WorkingDirectory $RepoRoot `
  -WindowStyle Hidden `
  -RedirectStandardOutput $OutLog `
  -RedirectStandardError $ErrLog `
  -PassThru

Set-Content -Path $PidFile -Value $proc.Id -Encoding ascii

$ok = $false
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Seconds 1
  if (Test-AiwpHealthy) { $ok = $true; break }
}

if (-not $ok) {
  Write-Error "AIWP server failed to become healthy on port $Port. See $OutLog / $ErrLog"
  exit 1
}

Write-Output "AIWP server started (pid $($proc.Id)) on port $Port"
exit 0
