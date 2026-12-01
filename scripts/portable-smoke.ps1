# Portable smoke test: copy the Portable file to an empty folder, start it, check it unpacks its engine
# and keeps its data next to itself, then check the engine stops with the app.
# Usage: pwsh scripts/portable-smoke.ps1 -Portable path\to\Repodeck-Portable-*.exe
param(
  [Parameter(Mandatory = $true)][string]$Portable,
  [int]$WaitSeconds = 30
)
$ErrorActionPreference = "Stop"
$dir = Join-Path $env:RUNNER_TEMP ("portable-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Path $dir | Out-Null
$exe = Join-Path $dir "Repodeck.exe"
Copy-Item $Portable $exe
$log = Join-Path $dir "startup.log"
$env:REPODECK_STARTUP_LOG = $log

function Show-State($p) {
  Write-Output "---- what happened ----"
  if (Test-Path $log) { Write-Output "startup log:"; Get-Content $log } else { Write-Output "startup log: (none)" }
  Write-Output "app exited: $($p.HasExited)"
  Write-Output "files next to the app:"
  Get-ChildItem $dir -Recurse | Select-Object FullName, Length | Format-Table -AutoSize | Out-String -Width 200 | Write-Output
}

$p = Start-Process -FilePath $exe -PassThru
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$engine = $null
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 500
  if ($p.HasExited) { Show-State $p; throw "Portable closed early with code $($p.ExitCode)" }
  $engine = Get-Process -Name "repodeck-engine*" -ErrorAction SilentlyContinue
  if ($engine) { break }
}
if (-not $engine) { Show-State $p; Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; throw "The engine is not running after $WaitSeconds seconds" }
Show-State $p

$unpacked = Get-ChildItem (Join-Path $dir "Repodeck-data\engine") -Filter "repodeck-engine-*.exe" -ErrorAction SilentlyContinue
if (-not $unpacked) { Stop-Process -Id $p.Id -Force; throw "The engine was not unpacked into Repodeck-data\engine next to the app" }
if (-not (Select-String -Path $log -Pattern "mode: portable" -Quiet)) { Stop-Process -Id $p.Id -Force; throw "The app did not start in portable mode" }
Write-Output "OK: portable mode, engine unpacked to $($unpacked.FullName)"

Stop-Process -Id $p.Id -Force
Start-Sleep -Seconds 3
if (Get-Process -Name "repodeck-engine*" -ErrorAction SilentlyContinue) { throw "The engine kept running after the app was stopped" }
Write-Output "OK: the engine stopped with the app"
