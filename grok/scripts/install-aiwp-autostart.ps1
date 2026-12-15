# Install Windows Scheduled Task so AIWP intake starts at login and stays up.
# Run once:  npm run aiwp:autostart:install
# Remove:    npm run aiwp:autostart:uninstall
$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$StartScript = Join-Path $PSScriptRoot "start-aiwp-server.ps1"
$TaskName = "AIWP-Meet-Intake-Server"

if (-not (Test-Path $StartScript)) {
  throw "Missing start script: $StartScript"
}

# Start immediately so this meeting / next meeting works without waiting for reboot.
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $StartScript
if ($LASTEXITCODE -ne 0) {
  Write-Warning "Immediate start returned exit $LASTEXITCODE — task will still be installed."
}

$action = New-ScheduledTaskAction `
  -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`"" `
  -WorkingDirectory $RepoRoot

$watchTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 5) `
  -RepetitionDuration (New-TimeSpan -Days 3650)
$triggers = @(
  (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME),
  $watchTrigger
)

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit (New-TimeSpan -Hours 0)

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $triggers `
  -Settings $settings `
  -Principal $principal `
  -Description "Polls Google Meet transcripts every few minutes and wakes Grok website design automation. Safe if already running." `
  -Force | Out-Null

Write-Output "Installed Scheduled Task: $TaskName"
Write-Output "Starts at login + health-check every 5 minutes (no-op if server already healthy)."
Write-Output "Repo: $RepoRoot"
Get-ScheduledTask -TaskName $TaskName | Format-List TaskName, State
