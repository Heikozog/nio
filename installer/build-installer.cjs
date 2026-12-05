'use strict';
// Build the single, offline Windows installer from an explicit runtime allowlist.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const version = '3.1.1';
const names = [
  'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'sw.js',
  'nio-server.js', 'nio-persona.md', 'nio-sync.js', 'nio-sync-client.js', 'nio.ico'
];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const bundle = Object.fromEntries(names.map(name => {
  const stat = fs.lstatSync(path.join(root, name));
  if (!stat.isFile() || stat.size === 0 || stat.size > 2 * 1024 * 1024)
    throw Error('Ungültige Laufzeitdatei: ' + name);
  const bytes = fs.readFileSync(path.join(root, name));
  return [name, { data: bytes.toString('base64'), sha256: sha(bytes) }];
}));
const template = fs.readFileSync(path.join(__dirname, 'installer-template.ps1'), 'utf8');
const orderedHashes = names.map(name => name + ':' + bundle[name].sha256).join(String.fromCharCode(10));
const payload = Object.entries(bundle).map(([name, item]) =>
  '  "' + name + '" = @{ sha256 = "' + item.sha256 + '"; data = "' + item.data + '" }').join(String.fromCharCode(10));
const target = path.resolve(process.argv[2] || path.join(root, 'Nio-V3.1-Installieren.cmd'));
const bake = inline => inline.replace('@NIO_VERSION@', version).replace('@NIO_BUNDLE_SHA@', sha(orderedHashes));
const wrapper = fs.readFileSync(path.join(__dirname, 'setup-wrapper.cmd'), 'utf8');
if (!target.toLowerCase().endsWith('.cmd')) throw Error('Ausgabedatei muss auf .cmd enden.');
fs.writeFileSync(target, (wrapper + bake(template).replace('@NIO_PAYLOAD@', payload)).split(String.fromCharCode(10)).map(line => line.replace(String.fromCharCode(13), '')).join(String.fromCharCode(13,10)));
console.log(sha(fs.readFileSync(target)) + '  ' + target);
