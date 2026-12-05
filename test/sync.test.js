'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {createStore}=require('../nio-sync');
function fixture(t) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nio31-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const root=path.join(temp,'OneDrive');fs.mkdirSync(root);
  const a=path.join(temp,'pc-a'), b=path.join(temp,'pc-b'), shared=path.join(root,'NIO-Daten');
  const get=(data)=>createStore({data,shared});
  const restart=(data)=>get(data).read();
  return {temp,root,a,b,shared,get,restart};
}
const row=value=>({id:randomUUID(),at:Date.now(),value});
const op=(value,kind='memory')=>({kind,add:[row(value)],remove:[]});
const values=(read,kind='memory')=>read[kind].map(r=>r.value);

test('Two PCs: offline additions converge, concurrent edits and reminders survive',t=>{
  const {root,a,b,get,restart}=fixture(t);
  const chat=[{role:'user',content:'synthetische Frage'},{role:'assistant',content:'synthetische Antwort'}];
  const sa=get(a), sb=get(b);
  sa.apply(op('Stern Anfang'));
  assert.deepEqual(values(restart(b)),['Stern Anfang']);
  fs.renameSync(root,root+'-offline');
  sa.apply(op('Offline A')); sb.apply(op('Offline B')); sb.apply(op(chat,'chat'));
  assert.equal(sa.read().drive,'unavailable');
  fs.renameSync(root+'-offline',root);
  restart(a); restart(b);
  for(const pc of [a,b]) {
    const s=restart(pc);
    assert.deepEqual(values(s).sort(),['Offline A','Offline B','Stern Anfang']);
    assert.deepEqual(values(s,'chat'),[chat]); assert.equal(s.drive,'folder');
  }
});
test('Clear does not delete concurrent unseen turns; deleted entries stay deleted on late upload',t=>{
  const {a,b,get,restart}=fixture(t);
  const one=op([{role:'user',content:'Alt'}],'chat');
  const two=op([{role:'user',content:'Parallel'}],'chat');
  get(a).apply(one);
  get(b).apply(two);
  get(a).apply({kind:'chat',add:[],remove:one.add.map(e=>e.id)});
  get(b).apply(one); // a former copy comes back
  assert.deepEqual(values(restart(a),'chat'),[[{role:'user',content:'Parallel'}]]);
});
test('Idempotent legacy import; deletes prevent reappearance; duplicate text on same PC preserved',t=>{
  const {a,b,get,restart}=fixture(t);
  const sa=get(a); const old=['Stern Doppelt','Stern Doppelt','Stern Einzeln'];
  sa.migrate('memory',old);
  const gone=sa.read().memory[0].id;
  sa.apply({kind:'memory',add:[],remove:[gone]});
  get(b).migrate('memory',old);
  const got=restart(a).memory;
  assert.equal(got.length,2); assert.ok(!got.some(x=>x.id===gone));
  get(b).migrate('chat',[{role:'user',content:'Q'},{role:'assistant',content:'A'}]);
  assert.equal(restart(a).chat.length,1);
});
test('Conflict-copy filename merges safely; an invalid cloud file remains untouched',t=>{
  const {a,b,shared,get,restart}=fixture(t);
  get(a).apply(op('Synthetischer Stern'));
  const d=path.join(shared,'journal-v1');
  const f=fs.readdirSync(d).find(n=>n.endsWith('.json'));
  fs.renameSync(path.join(d,f),path.join(d,f.replace('.json','-PC2.json')));
  const bad=path.join(d,'f'.repeat(64)+'.json');
  fs.writeFileSync(bad,'incomplete');
  const r=restart(b);
  assert.deepEqual(values(r),['Synthetischer Stern']); assert.equal(r.warning,true);
  assert.equal(fs.readFileSync(bad,'utf8'),'incomplete');
});
test('Local backup can recover on a new, offline profile; invalid restore does not change it',t=>{
  const {temp,a,root,get}=fixture(t);
  get(a).apply(op('Test Backup'));
  const folder=path.join(a,'Sicherungen');
  const dump=JSON.parse(fs.readFileSync(path.join(folder,fs.readdirSync(folder)[0]),'utf8'));
  fs.renameSync(root,root+'-offline');
  const s=createStore({data:path.join(temp,'restored'),shared:''});
  assert.throws(()=>s.restore({...dump,events:[...dump.events,{}]}));
  assert.deepEqual(values(s.read()),[]);
  s.restore(dump); assert.deepEqual(values(s.read()),['Test Backup']);
});
test('Same-day backup includes later edits rather than only the first entry',t=>{
  const {a,get}=fixture(t);
  const s=get(a); s.apply(op('Erste Änderung')); s.apply(op('Zweite Änderung'));
  const d=path.join(a,'Sicherungen'), files=fs.readdirSync(d);
  assert.equal(files.length,1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d,files[0]),'utf8')).events.length,2);
});
