@echo off
setlocal DisableDelayedExpansion
set "NIO_SETUP_SELF=%~f0"
set "NIO_SETUP_MODE=%~1"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $p=$null; try { $opts=@{}; switch -CaseSensitive ($env:NIO_SETUP_MODE) { '-Pruefen' { $opts.Pruefen=$true } '-Zurueck' { $opts.Zurueck=$true } '' {} default { throw 'Erlaubte Optionen: -Pruefen oder -Zurueck.' } }; $self=[IO.File]::ReadAllText($env:NIO_SETUP_SELF); $nl=[string][char]13+[char]10; $mark=$nl+':: NIO-POWERSHELL-START'+$nl; $i=$self.IndexOf($mark,[StringComparison]::Ordinal); if ($i -lt 0) { throw 'Unvollstaendige Setup-Datei.' }; $p=[IO.Path]::Combine([IO.Path]::GetTempPath(),('nio-setup-'+[Guid]::NewGuid().ToString('N')+'.ps1')); try { [IO.File]::WriteAllText($p,$self.Substring($i+$mark.Length),[Text.UTF8Encoding]::new($true)); & $p @opts; $rc=$LASTEXITCODE } finally { if ($p -and [IO.File]::Exists($p)) { [IO.File]::Delete($p) } }; exit $rc } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }"
set "NIO_SETUP_RC=%ERRORLEVEL%"
if "%NIO_SETUP_RC%"=="0" exit /b 0
echo.
echo Die Installation wurde nicht abgeschlossen. Siehe Meldung oben.
if not defined NIO_SETUP_MODE pause
exit /b %NIO_SETUP_RC%
:: NIO-POWERSHELL-START
