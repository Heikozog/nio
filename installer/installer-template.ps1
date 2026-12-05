# NIO Windows Setup. Dieses Skript installiert nur das eingebettete Paket.
[CmdletBinding()]
param([switch]$Pruefen,[switch]$Zurueck,[switch]$Starten,[switch]$Hintergrund)
Set-StrictMode -Version 2
$ErrorActionPreference='Stop'
$script:release='@NIO_VERSION@'
$script:bundleHash='@NIO_BUNDLE_SHA@'
$script:payload=@{
@NIO_PAYLOAD@
}
$script:names=@('index.html','manifest.webmanifest','icon-192.png','icon-512.png','sw.js','nio-server.js','nio-persona.md','nio-sync.js','nio-sync-client.js','nio.ico')
$script:legacyHash='b8d12b6e292220b02fa237fdd197aa603ba67e4f9e7702ef042dbc37f458ea7d'
$script:utf8=[Text.UTF8Encoding]::new($false)
$script:node=$null
$script:root=$null
$script:installerSource=$PSCommandPath

function Hash-Bytes([byte[]]$bytes) {
  $sha=[Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant() }
  finally { $sha.Dispose() }
}

function Assert-PlainPath([string]$p) {
  if ((Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Umgeleiteter App-Pfad wird nicht beschrieben: $p"
  }
}

function Write-Atomic([string]$p,[byte[]]$bytes) {
  Assert-PlainPath $p
  $tmp="$p.$([Guid]::NewGuid().ToString('N')).tmp"
  $backup="$tmp.bak"
  try {
    [IO.File]::WriteAllBytes($tmp,$bytes)
    if ([IO.File]::Exists($p)) { [IO.File]::Replace($tmp,$p,$backup) }
    else { [IO.File]::Move($tmp,$p) }
  } finally {
    if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) }
    if ([IO.File]::Exists($backup)) {
      if ([IO.File]::Exists($p)) { [IO.File]::Delete($backup) }
      else { [IO.File]::Move($backup,$p) }
    }
  }
}

function New-Bundle([string]$dir) {
  if ($script:payload.Count -ne $script:names.Count) { throw 'Falsche Anzahl eingebetteter Dateien.' }
  $manifest=[ordered]@{}
  $hashes=foreach ($n in $script:names) {
    $record=$script:payload[$n]
    if (-not $record -or $record.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw "Paketdatei fehlt oder ist ungueltig: $n" }
    $bytes=[Convert]::FromBase64String($record.data)
    if ((Hash-Bytes $bytes) -cne $record.sha256) { throw "Paketdatei ist beschaedigt: $n" }
    [IO.File]::WriteAllBytes((Join-Path $dir $n),$bytes)
    $manifest[$n]=$record.sha256
    "$($n):$($record.sha256)"
  }
  if ((Hash-Bytes ($script:utf8.GetBytes(($hashes -join [char]10)))) -cne $script:bundleHash) {
    throw 'Die Gesamtpruefsumme des Pakets stimmt nicht.'
  }
  [IO.File]::WriteAllText((Join-Path $dir 'release.json'),(@{version=$script:release;files=$manifest;sha256=$script:bundleHash}|ConvertTo-Json -Depth 4),$script:utf8)
}

function Assert-Bundle([string]$dir,[string]$version,[string]$pinned) {
  Assert-PlainPath $dir
  $manifestFile=Join-Path $dir 'release.json'
  Assert-PlainPath $manifestFile
  $r=Get-Content -LiteralPath $manifestFile -Raw | ConvertFrom-Json
  if ($r.version -cne $version -or @($r.files.PSObject.Properties).Count -ne $script:names.Count) { throw 'Installiertes Paket ist ungueltig.' }
  $hashes=foreach ($n in $script:names) {
    $p=Join-Path $dir $n
    Assert-PlainPath $p
    $expected=$r.files.PSObject.Properties[$n].Value
    if ($expected -cnotmatch '^[a-f0-9]{64}$' -or (Hash-Bytes ([IO.File]::ReadAllBytes($p))) -cne $expected) {
      throw "Installierte Datei stimmt nicht: $n"
    }
    "$($n):$expected"
  }
  $actual=Hash-Bytes ($script:utf8.GetBytes(($hashes -join [char]10)))
  if ($actual -cne $r.sha256 -or $actual -cne $pinned) { throw "Installierte Version $version wurde veraendert." }
}

function Get-Node {
  $cmd=Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $cmd) { throw 'Node.js fehlt. Bitte vorhandene lokale NIO-Installation beziehungsweise Node.js LTS einrichten.' }
  $v=& $cmd.Source --version
  if ($LASTEXITCODE -ne 0 -or "$v" -notmatch '^v(2[2-9]|[3-9][0-9])\.') { throw "Node.js ab Version 22 erforderlich (gefunden: $v)." }
  return $cmd.Source
}

function Assert-JavaScript([string]$dir) {
  foreach ($file in @('nio-server.js','nio-sync.js','nio-sync-client.js')) {
    & $script:node --check (Join-Path $dir $file)
    if ($LASTEXITCODE -ne 0) { throw "JavaScript-Pruefung fehlgeschlagen: $file" }
  }
}

function Test-Legacy([string]$dir) {
  if (-not $dir) { return $false }
  try {
    $p=Join-Path $dir 'nio-server.js'
    if (-not [IO.Path]::IsPathRooted($p) -or -not [IO.File]::Exists($p)) { return $false }
    $txt=[IO.File]::ReadAllText($p).Replace(([string][char]13+[char]10),[string][char]10)
    return ((Hash-Bytes ($script:utf8.GetBytes($txt))) -ceq $script:legacyHash)
  } catch { return $false }
}

function Check-Revision($id,$hash) {
  if ($id -ceq 'legacy') { if ($hash) { throw 'Ungueltige Altdaten.' }; return }
  if ($id -cnotmatch '^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$' -or $hash -cnotmatch '^[a-f0-9]{64}$') { throw 'Ungueltiger Versionszeiger.' }
}

function Read-State([string]$file) {
  if (-not [IO.File]::Exists($file)) { return $null }
  Assert-PlainPath $file
  $p=Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
  Check-Revision $p.active $p.activeHash
  if ($p.previous) { Check-Revision $p.previous $p.previousHash }
  return $p
}

function Save-State([string]$file,$state) {
  Write-Atomic $file ($script:utf8.GetBytes(($state|ConvertTo-Json -Depth 4)))
}

function App-Dir($id,$hash,$legacy) {
  if ($id -eq 'legacy') {
    if (-not (Test-Legacy $legacy)) { throw 'V3.0.3 wurde am bisherigen Ort nicht gefunden oder ist veraendert.' }
    return $legacy
  }
  Check-Revision $id $hash
  $dir=Join-Path $script:versions $id
  Assert-Bundle $dir $id $hash
  return $dir
}

function Read-LocalJson([string]$uri,[int]$seconds=2) {
  try {
    $r=Invoke-WebRequest -UseBasicParsing -Uri $uri -TimeoutSec $seconds -MaximumRedirection 0
    return ($r.Content|ConvertFrom-Json)
  } catch { return $null }
}

function Test-Port([int]$port) {
  $client=[Net.Sockets.TcpClient]::new()
  try {
    $task=$client.ConnectAsync('127.0.0.1',$port)
    return ($task.Wait(300) -and $client.Connected)
  } catch { return $false }
  finally { $client.Dispose() }
}

function Get-Listener([int]$port) {
  if (-not (Test-Port $port)) { return $null }
  $owners=@(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop |
    Where-Object { $_.LocalAddress -in @('127.0.0.1','0.0.0.0','::') } |
    Select-Object -ExpandProperty OwningProcess -Unique)
  if ($owners.Count -ne 1) { throw "Port $port ist von einem unbekannten oder mehrdeutigen Dienst belegt." }
  $proc=Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$($owners[0])"
  if (-not $proc -or $proc.Name -ine 'node.exe' -or $proc.CommandLine -notmatch '^(?:"[^"]+"|\S+)\s+(?:"([^"]+)"|(\S+))\s*$') {
    throw "Port $port ist nicht eindeutig einem NIO-Server zugeordnet. Es wurde kein Prozess beendet."
  }
  $js=if ($Matches.ContainsKey(1)) { $Matches[1] } else { $Matches[2] }
  if (-not [IO.Path]::IsPathRooted($js) -or [IO.Path]::GetFileName($js) -ine 'nio-server.js') { throw "Port $port ist nicht eindeutig einem NIO-Server zugeordnet." }
  return [pscustomobject]@{processId=[int]$owners[0];dir=[IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($js));command=$proc.CommandLine;created=$proc.CreationDate}
}

function Stop-Known([object]$owner) {
  $live=Get-Listener 8770
  if (-not $live -or $live.processId -ne $owner.processId -or $live.command -cne $owner.command -or $live.created -ne $owner.created) {
    throw 'Der laufende NIO-Prozess hat sich geaendert. Bitte erneut versuchen.'
  }
  Stop-Process -Id $owner.processId -ErrorAction Stop
  for ($i=0;$i -lt 20;$i++) { if (-not (Test-Port 8770)) { return }; Start-Sleep -Milliseconds 100 }
  throw 'Der NIO-Port wurde nach dem Beenden nicht frei.'
}

function Launch-Server([string]$dir,[int]$port,[string]$legacy) {
  $beforePort=$env:NIO_PORT
  $beforeSecret=$env:NIO_GEHEIM
  try {
    $env:NIO_PORT=[string]$port
    if (-not $beforeSecret -and $legacy) {
      $p=Join-Path $legacy 'geheim.json'
      if ([IO.File]::Exists($p)) { $env:NIO_GEHEIM=$p }
    }
    $nodeFile=Join-Path $dir 'nio-server.js'
    $opts=@{FilePath=$script:node;ArgumentList=('"'+$nodeFile+'"');WorkingDirectory=$dir;PassThru=$true}
    if ($env:OS -eq 'Windows_NT') { $opts.WindowStyle='Hidden' }
    return (Start-Process @opts)
  } finally { $env:NIO_PORT=$beforePort; $env:NIO_GEHEIM=$beforeSecret }
}

function Wait-Version([string]$version,[int]$port,$process) {
  for ($i=0;$i -lt 25;$i++) {
    if ($process -and $process.HasExited) { return $false }
    if (Test-Port $port) {
      if ($version -eq 'legacy') { return (Test-Legacy (Get-Listener $port).dir) }
      $r=Read-LocalJson "http://127.0.0.1:$port/api/version"
      if ($r -and $r.PSObject.Properties['version'] -and $r.version -ceq $version) {
        if ($process -and $env:OS -eq 'Windows_NT' -and (Get-Listener $port).processId -ne $process.Id) { return $false }
        return $true
      }
    }
    Start-Sleep -Milliseconds 160
  }
  return $false
}

function Test-Server([string]$dir) {
  $listen=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  $listen.Start()
  try { $port=$listen.LocalEndpoint.Port } finally { $listen.Stop() }
  $probe=Join-Path ([IO.Path]::GetTempPath()) ('nio-probe-'+[Guid]::NewGuid().ToString('N'))
  $beforeData=$env:NIO_DATA_DIR
  $beforeSync=$env:NIO_SYNC_DIR
  $process=$null
  try {
    $null=[IO.Directory]::CreateDirectory($probe)
    $env:NIO_DATA_DIR=Join-Path $probe 'local'
    $env:NIO_SYNC_DIR=Join-Path $probe 'sync'
    $process=Launch-Server $dir $port ''
    if (-not (Wait-Version $script:release $port $process)) { throw 'Die neue Version antwortet nicht auf die lokale Versionspruefung.' }
  } finally {
    $env:NIO_DATA_DIR=$beforeData
    $env:NIO_SYNC_DIR=$beforeSync
    if ($process -and -not $process.HasExited) { $process.Kill(); $null=$process.WaitForExit(5000) }
    if ([IO.Directory]::Exists($probe)) { [IO.Directory]::Delete($probe,$true) }
  }
}

function Start-OllamaIfAvailable {
  if (Read-LocalJson 'http://127.0.0.1:11434/api/version') { return }
  $cmd=Get-Command ollama -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $cmd) { return }
  $before=$env:OLLAMA_HOST
  try {
    $env:OLLAMA_HOST='127.0.0.1:11434'
    Start-Process -FilePath $cmd.Source -ArgumentList 'serve' -WindowStyle Hidden
  } finally { $env:OLLAMA_HOST=$before }
}

function Open-Nio {
  Start-OllamaIfAvailable
  $edge=Get-Command msedge.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  $pf86=[Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  $entries=@($(if ($edge) { $edge.Source }),$(if ($pf86) { Join-Path $pf86 'Microsoft\Edge\Application\msedge.exe' }),$(if ($env:ProgramFiles) { Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe' }))
  $candidate=$entries | Where-Object { $_ -and [IO.File]::Exists($_) } | Select-Object -First 1
  if ($candidate) { Start-Process -FilePath $candidate -ArgumentList '--app=http://localhost:8770/' }
  else { Start-Process 'http://localhost:8770/' }
}

function Set-NioIcon {
  # Festes NIO-Symbol neben dem Starter, unabhaengig von der aktiven Version (auch nach -Zurueck).
  $record=$script:payload['nio.ico']
  if (-not $record) { return $null }
  $bytes=[Convert]::FromBase64String($record.data)
  if ((Hash-Bytes $bytes) -cne $record.sha256) { throw 'Paketdatei ist beschaedigt: nio.ico' }
  $ico=Join-Path $script:root 'nio.ico'
  if (-not [IO.File]::Exists($ico) -or (Hash-Bytes ([IO.File]::ReadAllBytes($ico))) -cne $record.sha256) { Write-Atomic $ico $bytes }
  return $ico
}

function Set-Link([string]$file,[string]$launcher,[switch]$background) {
  $temp=Join-Path ([IO.Path]::GetDirectoryName($file)) ('.nio-'+[Guid]::NewGuid().ToString('N')+'.lnk')
  try {
    $w=New-Object -ComObject WScript.Shell
    $l=$w.CreateShortcut($temp)
    $l.TargetPath=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $l.Arguments='-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$launcher+'" -Starten'
    if ($background) { $l.Arguments+=' -Hintergrund' }
    $l.WorkingDirectory=$script:root
    $l.Description='NIO lokal auf diesem Windows-PC starten'
    $icon=Set-NioIcon
    if ($icon) { $l.IconLocation=$icon+',0' }
    $l.Save()
    Write-Atomic $file ([IO.File]::ReadAllBytes($temp))
  } finally { if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) } }
}

function Snapshot([string]$p) {
  Assert-PlainPath $p
  if ([IO.File]::Exists($p)) { return [pscustomobject]@{path=$p;bytes=[IO.File]::ReadAllBytes($p)} }
  return [pscustomobject]@{path=$p;bytes=$null}
}

function Undo-Snapshot($snap) {
  if ($null -ne $snap.bytes) { Write-Atomic $snap.path $snap.bytes }
  elseif ([IO.File]::Exists($snap.path)) { [IO.File]::Delete($snap.path) }
}

function Get-LegacyInfo([string]$startup,[string]$launcher) {
  if (-not [IO.File]::Exists($startup)) { return $null }
  Assert-PlainPath $startup
  $shell=New-Object -ComObject WScript.Shell
  $link=$shell.CreateShortcut($startup)
  if ($link.Arguments.Contains('"'+$launcher+'"') -and [IO.Path]::GetFileName($link.TargetPath) -ieq 'powershell.exe') { return $null }
  if ([IO.Path]::GetFileName($link.TargetPath) -ieq 'wscript.exe' -and
      $link.Arguments -match '^\s*"?(.+?\\Nio-Server-unsichtbar\.vbs)"?\s*$') {
    $dir=[IO.Path]::GetDirectoryName($Matches[1])
    if (Test-Legacy $dir) { return $dir }
  }
  throw 'Der vorhandene Autostart NIO-Server.lnk ist nicht die bekannte V3.0.3-Verknuepfung. Er wird nicht ueberschrieben.'
}

function Read-LegacyFolder($state,$owner,$startupLegacy) {
  if ($owner -and (Test-Legacy $owner.dir)) { return $owner.dir }
  if ($state -and (Test-Legacy $state.legacy)) { return $state.legacy }
  if ($startupLegacy) { return $startupLegacy }
  $standard=Join-Path $env:SystemDrive 'Tools\NIO'
  if (Test-Legacy $standard) { return $standard }
  return ''
}

function Initialize-Paths {
  $prefix=Join-Path $env:LOCALAPPDATA 'NIO'
  $script:root=Join-Path $prefix 'app'
  $script:versions=Join-Path $script:root 'versions'
  foreach ($p in @($prefix,$script:root,$script:versions)) { Assert-PlainPath $p; $null=[IO.Directory]::CreateDirectory($p) }
  $script:pointer=Join-Path $script:root 'active.json'
}

function Invoke-InstalledStart($state,[switch]$quiet) {
  if (-not $state) { throw 'NIO wurde noch nicht installiert.' }
  $dir=App-Dir $state.active $state.activeHash $state.legacy
  $old=Get-Listener 8770
  if ($old -and $old.dir -ine $dir) { throw 'Eine andere NIO-Fassung laeuft bereits. Bitte das passende Installationsskript erneut ausfuehren.' }
  $process=if (-not $old) { Launch-Server $dir 8770 $state.legacy }
  if (-not (Wait-Version $state.active 8770 $process)) {
    if ($process -and -not $process.HasExited) { $process.Kill() }
    throw 'NIO konnte auf localhost:8770 nicht gestartet werden.'
  }
  if (-not $quiet) { Open-Nio }
}

function Get-ShortcutPaths {
  # Keine Verknuepfung auf einem durch OneDrive umgeleiteten Desktop ablegen.
  $desktopPath=[Environment]::GetFolderPath('DesktopDirectory')
  $shortcutDir=$desktopPath
  if (-not $desktopPath -or $desktopPath -match '(?i)[/\\]OneDrive(?:[^/\\]*)[/\\]') {
    $shortcutDir=[Environment]::GetFolderPath('Programs')
  } else {
    foreach ($cloud in @($env:OneDrive,$env:OneDriveConsumer,$env:OneDriveCommercial)) {
      if ($cloud -and ($desktopPath -ieq $cloud -or $desktopPath.StartsWith(($cloud.TrimEnd([char]92,[char]47)+[IO.Path]::DirectorySeparatorChar),[StringComparison]::OrdinalIgnoreCase))) {
        $shortcutDir=[Environment]::GetFolderPath('Programs')
        break
      }
    }
  }
  $desktop=Join-Path $shortcutDir 'NIO starten (lokal).lnk'
  $startup=Join-Path ([Environment]::GetFolderPath('Startup')) 'NIO-Server.lnk'
  return [pscustomobject]@{desktop=$desktop;startup=$startup}
}

function Assert-DesktopLink([string]$desktop,[string]$launcher) {
  if ([IO.File]::Exists($desktop)) {
    Assert-PlainPath $desktop
    $shell=New-Object -ComObject WScript.Shell
    if (-not $shell.CreateShortcut($desktop).Arguments.Contains('"'+$launcher+'"')) { throw 'Die Desktop-Verknuepfung ist bereits anderweitig belegt und wird nicht ueberschrieben.' }
  }
}

function Invoke-Switch([object]$state,[switch]$rollback) {
  $launcher=Join-Path $script:root 'Nio-Programm.ps1'
  $paths=Get-ShortcutPaths
  $desktop=$paths.desktop
  $startup=$paths.startup
  $startLink=[IO.File]::Exists($startup)
  $startupLegacy=Get-LegacyInfo $startup $launcher
  Assert-DesktopLink $desktop $launcher
  $owner=Get-Listener 8770
  $legacy=Read-LegacyFolder $state $owner $startupLegacy
  $oldDir=if ($state) {
    if ($state.active -eq 'legacy') { $legacy } else { Join-Path $script:versions $state.active }
  } else { $legacy }
  $oldId=if ($state) { $state.active } elseif ($legacy) { 'legacy' } else { '' }
  $oldHash=if ($state) { $state.activeHash } else { '' }
  if ($owner -and $owner.dir -ine $oldDir -and (-not $legacy -or $owner.dir -ine $legacy)) { throw 'Auf Port 8770 laeuft eine nicht verwaltete Version. Sie bleibt unveraendert.' }
  if ($rollback) {
    if (-not $state -or -not $state.previous) { throw 'Es ist keine vorherige Version zum Zurueckwechseln vorhanden.' }
    $id=$state.previous
    $hash=$state.previousHash
  } else {
    $id=$script:release
    $hash=$script:bundleHash
    if ($state -and $state.active -ne 'legacy' -and [version]$id -lt [version]$state.active) { throw 'Aeltere Pakete installieren nicht automatisch. Zum bewussten Zurueckwechseln -Zurueck verwenden.' }
    if ($state -and $state.active -eq $id -and $state.activeHash -cne $hash) { throw 'Eine andere Ausgabe derselben Versionsnummer ist installiert. Fuer Updates ist eine neue Versionsnummer erforderlich.' }
    $dest=Join-Path $script:versions $id
    if (-not [IO.Directory]::Exists($dest)) {
      $stage=Join-Path $script:versions ('.stage-'+[Guid]::NewGuid().ToString('N'))
      try {
        $null=[IO.Directory]::CreateDirectory($stage)
        New-Bundle $stage
        Assert-JavaScript $stage
        Test-Server $stage
        [IO.Directory]::Move($stage,$dest)
      } finally { if ([IO.Directory]::Exists($stage)) { [IO.Directory]::Delete($stage,$true) } }
    }
  }
  $newDir=App-Dir $id $hash $legacy
  $before=@((Snapshot $launcher),(Snapshot $script:pointer),(Snapshot $desktop))
  if ($startLink) { $before+=Snapshot $startup }
  $newProcess=$null
  $oldStopped=$false
  try {
    if ($owner -and $owner.dir -ine $newDir) { Stop-Known $owner; $oldStopped=$true }
    if (-not $owner -or $oldStopped) { $newProcess=Launch-Server $newDir 8770 $legacy }
    if (-not (Wait-Version $id 8770 $newProcess)) { throw "NIO $id hat den Starttest nicht bestanden." }
    Write-Atomic $launcher ([IO.File]::ReadAllBytes($script:installerSource))
    Set-Link $desktop $launcher
    if ($startLink) { Set-Link $startup $launcher -background }
    if ($state -and $oldId -eq $id) { $oldId=$state.previous; $oldHash=$state.previousHash }
    Save-State $script:pointer @{active=$id;activeHash=$hash;previous=$oldId;previousHash=$oldHash;legacy=$legacy}
  } catch {
    $failed=$_
    if ($newProcess -and -not $newProcess.HasExited) { try { $newProcess.Kill(); $null=$newProcess.WaitForExit(5000) } catch { Write-Warning $_ } }
    foreach ($snap in $before) { try { Undo-Snapshot $snap } catch { Write-Warning $_ } }
    if ($oldStopped -and $owner) { try { $null=Launch-Server $owner.dir 8770 $legacy } catch { Write-Warning $_ } }
    throw $failed
  }
  if ($id -eq 'legacy') { Write-Host 'NIO V3.0.3 reaktiviert. Die V3.1-Daten bleiben erhalten.' }
  else { Write-Host "NIO $id installiert. Startsymbol: NIO starten (lokal)." }
  try { Open-Nio } catch { Write-Warning "NIO laeuft. Bitte http://localhost:8770/ in Edge oeffnen. $_" }
}

if ($MyInvocation.InvocationName -eq '.') { return } # Nur fuer reproduzierbare Funktionstests.
try {
  if (($Pruefen -and ($Zurueck -or $Starten -or $Hintergrund)) -or ($Zurueck -and $Starten) -or ($Hintergrund -and -not $Starten)) { throw 'Ungueltige Kombination von Startoptionen.' }
  $script:node=Get-Node
  if ($Pruefen) {
    $stage=Join-Path ([IO.Path]::GetTempPath()) ('nio-verify-'+[Guid]::NewGuid().ToString('N'))
    try {
      $null=[IO.Directory]::CreateDirectory($stage)
      New-Bundle $stage
      Assert-Bundle $stage $script:release $script:bundleHash
      Assert-JavaScript $stage
      Test-Server $stage
      Write-Host ('NIO {0}: eingebettetes Paket, JavaScript und lokaler Serverstart geprueft.' -f $script:release)
    } finally { if ([IO.Directory]::Exists($stage)) { [IO.Directory]::Delete($stage,$true) } }
    exit 0
  }
  if ($env:OS -ne 'Windows_NT' -or -not $env:LOCALAPPDATA) { throw 'Die Installation ist fuer Windows 11 vorgesehen. -Pruefen laeuft auch unter anderem PowerShell.' }
  Initialize-Paths
  $lockId=(Hash-Bytes ($script:utf8.GetBytes($script:root.ToUpperInvariant()))).Substring(0,20)
  $lock=[Threading.Mutex]::new($false,"Local\NIO-$lockId")
  $locked=$false
  try {
    try { $locked=$lock.WaitOne(12000) } catch [Threading.AbandonedMutexException] { $locked=$true }
    if (-not $locked) { throw 'NIO wird bereits eingerichtet oder gestartet. Bitte kurz warten.' }
    $state=Read-State $script:pointer
    if ($Starten) { Invoke-InstalledStart $state -quiet:$Hintergrund }
    else { Invoke-Switch $state -rollback:$Zurueck }
  } finally {
    if ($locked) { $lock.ReleaseMutex() }
    $lock.Dispose()
  }
} catch {
  [Console]::Error.WriteLine('NIO: '+$_.Exception.Message)
  if ($Starten -and $env:OS -eq 'Windows_NT' -and -not $Hintergrund) {
    try { $null=(New-Object -ComObject WScript.Shell).Popup($_.Exception.Message,0,'NIO konnte nicht starten',16) } catch {}
  }
  exit 1
}
