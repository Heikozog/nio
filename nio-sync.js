'use strict';
// Append-only operation journal; only NIO text records, never config or credentials.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID, createHash} = require('node:crypto');
const SCHEMA = 1, LIMIT = 2 * 1024 * 1024, RETAIN = 14;
const ID = /^[a-f0-9]{64}$|^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = data => createHash('sha256').update(data).digest('hex');
const isEntry = e => /^[a-f0-9]{64}(?:[ ._()-].*)?\.json$/i.test(e);
const text = (v, max) => typeof v === 'string' && v.trim() && v.length <= max;
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = t => Number.isSafeInteger(t) && t >= 0 && t <= 8640000000000000;
const message = m => plain(m) && ['user','assistant'].includes(m.role) && text(m.content, 32000);
function item(kind, row) {
  if (!plain(row) || !ID.test(row.id || '') || !time(row.at)) throw new Error('Ungültiger Eintrag');
  if (kind === 'memory' && text(row.value, 4000)) return {id:row.id, at:row.at, value:row.value};
  if (kind === 'chat' && Array.isArray(row.value) && row.value.length >= 1 && row.value.length <= 2 && row.value.every(message))
    return {id:row.id, at:row.at, value:row.value.map(({role,content}) => ({role,content}))};
  throw new Error('Ungültiger Inhalt');
}
function event(raw) {
  if (!plain(raw) || raw.schema !== SCHEMA || !['chat','memory'].includes(raw.kind)) throw new Error('Unbekanntes Format');
  const {kind} = raw;
  if (!Array.isArray(raw.add) || !Array.isArray(raw.remove) || raw.add.length > 2000 ||
      raw.remove.length > 16000 || raw.remove.some(id => !ID.test(id))) throw new Error('Ungültige Änderung');
  const add = raw.add.map(e => item(kind,e));
  if (new Set(add.map(e=>e.id)).size !== add.length || (!add.length && !raw.remove.length)) throw new Error('Leere oder doppelte Änderung');
  return {schema:SCHEMA,kind,add,remove:[...new Set(raw.remove)].sort()};
}
function snapshot(events) {
  const values = {memory:new Map(),chat:new Map()}, deleted = {memory:new Set(),chat:new Set()};
  // Deterministic if an ID occurs in more than one file. Normal independent edits use new UUIDs.
  for (const [,e] of [...events].sort(([a],[b]) => a.localeCompare(b))) {
    for (const row of e.add) if (!values[e.kind].has(row.id)) values[e.kind].set(row.id,row);
    for (const id of e.remove) deleted[e.kind].add(id);
  }
  return Object.fromEntries(['memory','chat'].map(k => [k,[...values[k].values()].filter(e => !deleted[k].has(e.id))
    .sort((a,b) => a.at-b.at || a.id.localeCompare(b.id))]));
}
function atomic(name,value,{replace=false}={}) {
  const tmp = path.join(path.dirname(name), '.'+randomUUID()+'.tmp');
  let fd;
  try {
    fd = fs.openSync(tmp,'wx',0o600);
    fs.writeFileSync(fd,value); fs.fsyncSync(fd); fs.closeSync(fd); fd=undefined;
    if (replace || !fs.existsSync(name)) fs.renameSync(tmp,name);
  } finally { if (fd !== undefined) fs.closeSync(fd); try { fs.unlinkSync(tmp); } catch {} }
}
function createStore(opts={}) {
  const root = opts.data ?? process.env.NIO_DATA_DIR ?? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),'.local','share'),'NIO','data');
  // Never pick a work/school tenant or a generic sync root implicitly.
  const consumer = process.env.OneDriveConsumer;
  let privateRoot = consumer;
  if (!privateRoot && process.platform === 'win32') {
    // The launcher can supply a private root, otherwise use the registered personal account.
    try {
      const out = require('node:child_process').execFileSync('reg.exe',['query','HKCU\\Software\\Microsoft\\OneDrive\\Accounts\\Personal','/v','UserFolder'],{encoding:'utf8',windowsHide:true,timeout:2500});
      privateRoot = out.match(/^\s*UserFolder\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/im)?.[1];
    } catch {}
  }
  const shared = opts.shared ?? process.env.NIO_SYNC_DIR ?? (privateRoot && fs.existsSync(privateRoot) ? path.join(privateRoot,'NIO-Daten') : '');
  const local = path.join(root,'journal-v1'), remote = shared ? path.join(shared,'journal-v1') : '';
  const backups = path.join(root,'Sicherungen'), events = new Map(), raw = new Map(), known = new Map();
  fs.mkdirSync(local,{recursive:true,mode:0o700});
  let drive='local', warning=false, lastBackup='', backedUpCount=-1, nextScan=0, nextBackupRetry=0, backupError=false;
  function keep(e) {
    const data=JSON.stringify(e), digest=hash(data);
    if (Buffer.byteLength(data)>LIMIT) throw new Error('Datei ist zu groß');
    // Keep an independent durable local copy before publishing or accepting cloud data.
    const dest=path.join(local,digest+'.json');
    if (fs.existsSync(dest)) {
      if (fs.readFileSync(dest,'utf8')!==data) throw new Error('Lokales Journal beschädigt');
    } else atomic(dest,data);
    events.set(digest,e); raw.set(digest,data);
    return digest;
  }
  function scan(dir) {
    for (const ent of fs.readdirSync(dir,{withFileTypes:true})) {
      if (!ent.isFile() || !isEntry(ent.name)) continue;
      const name=path.join(dir,ent.name);
      try {
        const stat=fs.statSync(name);
        if (stat.size > LIMIT) throw Error();
        const sig=stat.mtimeMs+':'+stat.size;
        if (known.get(name)===sig) continue;
        const data=fs.readFileSync(name,'utf8'), e=event(JSON.parse(data)), actual=hash(JSON.stringify(e));
        if (actual!==ent.name.slice(0,64).toLowerCase()) throw Error();
        keep(e); known.set(name,sig);
      } catch { warning=true; }
    }
  }
  function backup(now) {
    const day = new Date(now).toISOString().slice(0,10);
    if (!events.size || (day === lastBackup && events.size === backedUpCount) || now < nextBackupRetry) return;
    try {
      fs.mkdirSync(backups,{recursive:true,mode:0o700});
      const name=path.join(backups,'nio-'+day+'.json');
      atomic(name,JSON.stringify({schema:SCHEMA,events:[...events.values()]}),{replace:true});
      const names=fs.readdirSync(backups).filter(n=>/^nio-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
      for (const old of names.slice(0,-RETAIN)) fs.unlinkSync(path.join(backups,old));
      lastBackup=day; backedUpCount=events.size; backupError=false;
    } catch { backupError=true; nextBackupRetry=now+60000; }
  }
  function reconcile(force=false) {
    const now=Date.now();
    if (!force && now < nextScan) return;
    nextScan=now+15000; warning=false; drive=remote?'unavailable':'local';
    scan(local);
    if (remote) {
      try {
        // Do not create a replacement OneDrive root if it disappeared.
        if (!fs.statSync(path.dirname(shared)).isDirectory()) throw Error();
        fs.mkdirSync(remote,{recursive:true,mode:0o700}); scan(remote);
        for (const [digest,data] of raw) {
          const dest=path.join(remote,digest+'.json');
          if (!fs.existsSync(dest)) atomic(dest,data);
        }
        drive='folder';
      } catch { drive='unavailable'; }
    }
    backup(now);
  }
  return {
    read() { reconcile(); return {...snapshot(events),drive,warning,backupError}; },
    apply(input) {
      if (!plain(input) || !['chat','memory'].includes(input.kind) ||
          !Array.isArray(input.add) || !Array.isArray(input.remove)) throw Error('Ungültige Änderung');
      // Client commands are observed-remove operations; no global or timestamp-based truncation.
      if (input.add.length > 1 || input.remove.length > 16000 || input.add.some(a=>!uuid.test(a?.id || '')))
        throw Error('Ungültige Änderung');
      keep(event({schema:SCHEMA,kind:input.kind,add:input.add,remove:input.remove}));
      reconcile(true);
    },
    migrate(kind, legacy) {
      if (!['memory','chat'].includes(kind) || !Array.isArray(legacy) || legacy.length>2000) throw Error('Ungültige Altbestände');
      let rows=legacy;
      if (kind==='chat') {
        rows=[];
        for (let i=0;i<legacy.length;i++) {
          const m=legacy[i]; if (!message(m)) continue;
          if (m.role==='user' && legacy[i+1]?.role==='assistant' && message(legacy[i+1])) {
            rows.push([m,legacy[++i]].map(({role,content})=>({role,content})));
          } else rows.push([{role:m.role,content:m.content}]);
        }
      } else rows=rows.filter(v=>text(v,4000));
      const seen=new Map();
      for (const [i,value] of rows.entries()) {
        const k=JSON.stringify(value), n=(seen.get(k)||0)+1; seen.set(k,n);
        const id=hash(JSON.stringify([kind,k,n]));
        // A common legacy entry can appear on both PCs. Use a canonical ID; deltas still merge.
        keep(event({schema:SCHEMA,kind,add:[{id,at:i,value}],remove:[]}));
      }
      reconcile(true);
    },
    restore(payload) {
      if (!plain(payload) || payload.schema!==SCHEMA || !Array.isArray(payload.events)) throw Error('Ungültiges Sicherungsformat');
      const valid=payload.events.map(event); // Validate the entire input before writing.
      for (const e of valid) keep(e);
      reconcile(true);
    }
  };
}
module.exports={ createStore };
if (require.main===module) {
  if (process.argv.length!==4 || process.argv[2]!=='--restore') {
    console.error('Aufruf: node nio-sync.js --restore <Sicherung.json>');
    process.exitCode=2;
  } else {
    try {
      createStore().restore(JSON.parse(fs.readFileSync(process.argv[3],'utf8')));
      console.log('Sicherung eingelesen. Vorhandene Änderungen und Löschmarkierungen bleiben erhalten.');
    } catch { console.error('Sicherung konnte nicht vollständig eingelesen werden.'); process.exitCode=1; }
  }
}
