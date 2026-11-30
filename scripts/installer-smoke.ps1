# Silent install, start, check, uninstall. Used by CI on the Setup installer.
# Usage: pwsh scripts/installer-smoke.ps1 -Installer path\to\Repodeck-Setup.exe
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "Repodeck")
)
$ErrorActionPreference = "Stop"

function Fail($m) { Write-Output "FAIL: $m"; exit 1 }

if (-not (Test-Path $Installer)) { Fail "installer not found: $Installer" }
if (Test-Path $InstallDir) { Fail "$InstallDir already exists before the install" }

Write-Output "Installing silently (no admin, current user)..."
$i = Start-Process -FilePath $Installer -ArgumentList "/S" -Wait -PassThru
if ($i.ExitCode -ne 0) { Fail "installer exit code $($i.ExitCode)" }

foreach ($f in @("repodeck.exe", "repodeck-engine.exe")) {
  if (-not (Test-Path (Join-Path $InstallDir $f))) { Fail "$f is missing from $InstallDir" }
}
$uninstaller = Get-ChildItem -Path $InstallDir -Filter "uninstall*.exe" | Select-Object -First 1
if (-not $uninstaller) { Fail "no uninstaller in $InstallDir" }
Write-Output "Installed: $((Get-ChildItem $InstallDir | ForEach-Object Name) -join ', ')"

Write-Output "Starting the installed app..."
$p = Start-Process -FilePath (Join-Path $InstallDir "repodeck.exe") -PassThru
Start-Sleep -Seconds 8
if ($p.HasExited) { Fail "the installed app closed early with code $($p.ExitCode)" }
if (-not (Get-Process -Name "repodeck-engine" -ErrorAction SilentlyContinue)) { Fail "the engine is not running" }
Stop-Process -Id $p.Id -Force
Start-Sleep -Seconds 3
if (Get-Process -Name "repodeck-engine" -ErrorAction SilentlyContinue) { Fail "the engine kept running after the app stopped" }

Write-Output "Uninstalling silently..."
$u = Start-Process -FilePath $uninstaller.FullName -ArgumentList "/S" -Wait -PassThru
if ($u.ExitCode -ne 0) { Fail "uninstaller exit code $($u.ExitCode)" }
Start-Sleep -Seconds 2
if (Test-Path (Join-Path $InstallDir "repodeck.exe")) { Fail "repodeck.exe is still there after the uninstall" }
Write-Output "OK: install, start, stop and uninstall all worked"
