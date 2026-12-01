# Starts the app, waits for its engine, checks the engine stops with the app. Prints what it saw when something is wrong.
# Usage: pwsh scripts/app-smoke.ps1 -App path\to\repodeck.exe -Log path\to\startup.log
# The app writes to the file named by the REPODECK_STARTUP_LOG environment variable.
param(
  [Parameter(Mandatory = $true)][string]$App,
  [Parameter(Mandatory = $true)][string]$Log,
  [int]$WaitSeconds = 25
)
$ErrorActionPreference = "Stop"
$env:REPODECK_STARTUP_LOG = $Log

function Show-State($p) {
  Write-Output "---- what happened ----"
  if (Test-Path $Log) { Write-Output "startup log:"; Get-Content $Log } else { Write-Output "startup log: (no file, main() never ran or could not write)" }
  Write-Output "app exited: $($p.HasExited)"
  Get-Process | Where-Object { $_.ProcessName -like "repodeck*" -or $_.ProcessName -like "msedgewebview2*" } |
    Select-Object ProcessName, Id | Format-Table | Out-String | Write-Output
}

$p = Start-Process -FilePath $App -PassThru
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$engine = $null
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 500
  if ($p.HasExited) { Show-State $p; throw "Repodeck closed early with code $($p.ExitCode)" }
  $engine = Get-Process -Name "repodeck-engine*" -ErrorAction SilentlyContinue
  if ($engine) { break }
}
if (-not $engine) { Show-State $p; Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; throw "The engine is not running after $WaitSeconds seconds" }
Write-Output "Repodeck and its engine are running"
Show-State $p

Stop-Process -Id $p.Id -Force
Start-Sleep -Seconds 3
if (Get-Process -Name "repodeck-engine*" -ErrorAction SilentlyContinue) { throw "The engine kept running after the app was stopped" }
Write-Output "OK: the engine stopped with the app"
