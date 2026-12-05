'use strict';
// Node 22 + PowerShell 7 on Linux; on Windows, it also exercises the CMD entry.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const pwsh = process.env.PWSH || 'pwsh';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nio-setup-test-'));
const script = path.join(tmp, 'Nio Setup (test).cmd');
const corrupted = path.join(tmp, 'beschaedigt.cmd');
const helper = path.join(tmp, 'functions.ps1');
const control = path.join(tmp, 'unchanged');
fs.mkdirSync(control);
fs.writeFileSync(path.join(control, 'sentinel'), 'nur synthetisch');
const environment = { ...process.env, NIO_SYNC_DIR: control, NIO_DATA_DIR: control };
function run(exe, args, env = environment) {
  const x = spawnSync(exe, args, { encoding: 'utf8', env, timeout: 25000 });
  if (x.error) throw x.error;
  return { code: x.status, output: x.stdout + x.stderr };
}
try {
  assert.equal(run(process.execPath, [path.join(__dirname, 'build-installer.cjs'), script]).code, 0);
  const pkg = fs.readFileSync(script, 'utf8');
  const marker = '\r\n:: NIO-POWERSHELL-START\r\n';
  const lines = pkg.split(marker);
  assert.equal(lines.length, 2);
  assert.equal(pkg.includes('\n') && !pkg.replaceAll('\r\n', '').includes('\n'), true);
  assert.equal(lines[0].includes('exit /b %NIO_SETUP_RC%'), true);
  const command = lines[0].split('\r\n').find(line => line.includes(' -Command ')).split(' -Command "')[1].slice(0, -1);
  assert.ok(command);
  assert.doesNotMatch(pkg, /(?:geheim\.json ="|DesktopKumpel\/App\/geheim\.json =")/);
  const good = run(pwsh, ['-NoLogo', '-NoProfile', '-Command', command], { ...environment, NIO_SETUP_SELF: script, NIO_SETUP_MODE: '-Pruefen' });
  assert.equal(good.code, 0, good.output);
  assert.match(good.output, /lokaler Serverstart geprueft/);
  assert.deepEqual(fs.readdirSync(control), ['sentinel']);
  assert.equal(fs.readFileSync(path.join(control,'sentinel'),'utf8'), 'nur synthetisch');
  console.log('OK: Original-Bootstrap, Paket-Hashes, JS, lokaler Versions-Endpunkt und getrennte Testdaten');
  fs.writeFileSync(corrupted, pkg.replace(/data = "([A-Za-z0-9])/, (_, a) => 'data = "' + (a === 'A' ? 'B' : 'A')));
  const bad = run(pwsh, ['-NoLogo', '-NoProfile', '-Command', command], { ...environment, NIO_SETUP_SELF: corrupted, NIO_SETUP_MODE: '-Pruefen' });
  assert.equal(bad.code, 1, bad.output);
  assert.match(bad.output, /Paketdatei ist beschaedigt/);
  console.log('OK: Veraendertes Paket wird abgelehnt');
  fs.writeFileSync(helper, lines[1]);
  const check = [
    '. $env:NIO_TEST_HELPER',
    '$f=Join-Path $env:NIO_TEST_DIR "active.json"',
    '$a=@{active="3.1.0";activeHash=("1"*64);previous="legacy";previousHash="";legacy="X"}',
    'Save-State $f $a',
    '$snapshot=Snapshot $f',
    '$a.active="3.1.1"',
    'Save-State $f $a',
    'if ((Read-State $f).active -ne "3.1.1") { throw "Versionswechsel nicht gespeichert" }',
    'Undo-Snapshot $snapshot',
    'if ((Read-State $f).active -ne "3.1.0") { throw "Versionszeiger nicht zurueckgesetzt" }',
    '$guarded=$false',
    'try { Check-Revision "../exit" "x" } catch { $guarded=$true }',
    'if (-not $guarded) { throw "Pfadpruefung fehlgeschlagen" }'
  ].join('; ');
  const p = run(pwsh, ['-NoLogo', '-NoProfile', '-Command', check], { ...environment, NIO_TEST_HELPER: helper, NIO_TEST_DIR: tmp });
  assert.equal(p.code, 0, p.output);
  console.log('OK: Versionszeiger atomar ersetzt und wiederhergestellt; ungueltiger Versionspfad abgelehnt');
  const transaction = run(pwsh, ['-NoLogo', '-NoProfile', '-File', path.join(__dirname, 'test-transaction.ps1'), helper]);
  assert.equal(transaction.code, 0, transaction.output);
  assert.match(transaction.output, /bewusster Rollback/);
  console.log(transaction.output.trim());
  if (process.platform === 'win32') {
    const win = run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'call', '"' + script + '"', '-Pruefen']);
    assert.equal(win.code, 0, win.output);
    assert.match(win.output, /lokaler Serverstart geprueft/);
    console.log('OK: Windows-CMD-Einstieg -Pruefen');
  }
} finally {
  fs.rmSync(tmp, {recursive:true,force:true});
}
