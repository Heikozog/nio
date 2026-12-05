param([Parameter(Mandatory=$true)][string]$EmbeddedScript)
. $EmbeddedScript

# Windows boundaries are mocked. Actual install, snapshot and pointer code runs.
$env:LOCALAPPDATA=Join-Path ([IO.Path]::GetDirectoryName($EmbeddedScript)) 'test-profile'
Initialize-Paths
$desktop=Join-Path $script:root 'Desktop.lnk'
$startup=Join-Path $script:root 'Autostart.lnk'
$launcher=Join-Path $script:root 'Nio-Programm.ps1'
$previousDir=Join-Path $script:versions '3.0.4'
$currentDir=Join-Path $script:versions '3.1.0'
foreach ($dir in @($previousDir,$currentDir)) {
  $null=[IO.Directory]::CreateDirectory($dir)
  New-Bundle $dir
}
$manifest=Join-Path $previousDir 'release.json'
[IO.File]::WriteAllText($manifest,([IO.File]::ReadAllText($manifest).Replace('"3.1.0"','"3.0.4"')))
$previousHash=$script:bundleHash
Save-State $script:pointer @{active='3.0.4';activeHash=$previousHash;previous='';previousHash='';legacy=''}
[IO.File]::WriteAllText($launcher,'bisheriger Starter')
[IO.File]::WriteAllText($desktop,'bisherige Verknuepfung')
[IO.File]::WriteAllText($startup,'bisheriger Autostart')
$script:current=$previousDir
$script:events=[Collections.Generic.List[string]]::new()
$script:fault=$true
function Get-ShortcutPaths { return [pscustomobject]@{desktop=$desktop;startup=$startup} }
function Get-LegacyInfo($startupPath,$launcherPath) { return $null }
function Assert-DesktopLink($file,$scriptPath) {}
function Read-LegacyFolder($st,$owner,$hint) { return '' }
function Get-Listener($port) { if ($script:current) { return [pscustomobject]@{dir=$script:current} } }
function Stop-Known($owner) { $script:events.Add('stop '+(Split-Path -Leaf $owner.dir));$script:current=$null }
function Launch-Server($dir,$port,$legacy) {
  $script:current=$dir
  $script:events.Add('launch '+(Split-Path -Leaf $dir))
  return [pscustomobject]@{HasExited=$true}
}
function Wait-Version($version,$port,$process) { return $true }
function Open-Nio {}
function Set-Link([string]$file,[string]$scriptPath,[switch]$background) {
  [IO.File]::WriteAllText($file,'neue Verknuepfung')
  if ($script:fault -and $background) { throw 'simulierter Fehler beim Autostart' }
}
$failed=$false
try { Invoke-Switch (Read-State $script:pointer) } catch {
  if ($_.Exception.Message -notmatch 'simulierter Fehler') { throw }
  $failed=$true
}
if (-not $failed -or (Read-State $script:pointer).active -ne '3.0.4' -or
    [IO.File]::ReadAllText($launcher) -ne 'bisheriger Starter' -or
    [IO.File]::ReadAllText($desktop) -ne 'bisherige Verknuepfung' -or
    [IO.File]::ReadAllText($startup) -ne 'bisheriger Autostart' -or
    ($script:events -join '|') -ne 'stop 3.0.4|launch 3.1.0|launch 3.0.4') {
  throw 'Fehlerbehandlung hat alte Version oder Verknuepfungen nicht wiederhergestellt.'
}
$script:fault=$false
Invoke-Switch (Read-State $script:pointer)
if ((Read-State $script:pointer).active -ne '3.1.0' -or (Read-State $script:pointer).previous -ne '3.0.4') {
  throw 'Update hat keine Rueckkehrversion gespeichert.'
}
Invoke-Switch (Read-State $script:pointer) -rollback
if ((Read-State $script:pointer).active -ne '3.0.4') { throw 'Bewusster Versionswechsel ist fehlgeschlagen.' }
Write-Host 'OK: simulierte Windows-Aktualisierung, Rueckkehr bei Linkfehler und bewusster Rollback'
