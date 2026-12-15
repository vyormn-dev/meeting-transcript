# Remove AIWP always-on Scheduled Task. Does not kill a running server.
$ErrorActionPreference = "Stop"
$TaskName = "AIWP-Meet-Intake-Server"
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Write-Output "Removed Scheduled Task (if it existed): $TaskName"
