'use strict';
// Optional browser integration test (PLAYWRIGHT Chromium or NIO_CHROMIUM).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function start(t,env) {
  const marker=http.createServer().listen(0,'127.0.0.1');
  await new Promise(r=>marker.once('listening',r));
  const port=marker.address().port;
  await new Promise(r=>marker.close(r));
  const child=spawn(process.execPath,['nio-server.js'],{env:{...process.env,...env,NIO_PORT:String(port)},stdio:'ignore'});
  t.after(()=>child.kill());
  const url='http://localhost:'+port;
  for(let i=0;i<60;i++) {
    try { if((await fetch(url+'/api/version')).ok) return url; } catch {}
    await wait(100);
  }
  throw Error('NIO-Server nicht gestartet');
}
test('Browser start, legacy import, reminders and chat via stub, mirrored display and local route guards',{timeout:55000},async t=>{
  const {chromium}=require('playwright');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nio31-browser-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const stub=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/api/tags')res.end(JSON.stringify({models:[{name:'qwen3:4b-instruct'}]}));
    else if(req.url==='/api/chat')res.end(JSON.stringify({message:{content:'Testantwort'}}));
    else {res.statusCode=404;res.end('{}');}
  });
  await new Promise((ok,fail)=>{stub.on('error',fail);stub.listen(11434,'127.0.0.1',ok)});
  t.after(()=>stub.close());
  const syncDir=path.join(temp,'OneDrive','NIO-Daten');
  fs.mkdirSync(path.dirname(syncDir));
  const a=await start(t,{NIO_DATA_DIR:path.join(temp,'a'),NIO_SYNC_DIR:syncDir});
  const b=await start(t,{NIO_DATA_DIR:path.join(temp,'b'),NIO_SYNC_DIR:syncDir});
  assert.equal((await fetch(a+'/api/sync')).status,403);
  assert.equal((await fetch(a+'/api/sync',{headers:{'X-NIO-Sync':'1',Origin:'https://example.test'}})).status,403);
  assert.equal((await fetch(a+'/api/sync',{method:'POST',headers:{'X-NIO-Sync':'1','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal((await fetch(a+'/nio-sync.js')).status,404);
  const localPost=()=>fetch(a+'/api/sync',{method:'POST',headers:{'X-NIO-Sync':'1','Content-Type':'application/json',Origin:a},body:'{"action":"bogus"}'});
  assert.equal((await localPost()).status,400);
  const browser=await chromium.launch({executablePath:process.env.NIO_CHROMIUM||undefined,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const ca=await browser.newContext(), cb=await browser.newContext();
  const pa=await ca.newPage(), pb=await cb.newPage(), errors=[];
  for(const p of [pa,pb]){p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>void d.accept());}
  // Seed the real V3.0.3 localStorage on the same origin exactly once.
  await ca.addInitScript(()=>{ if(!localStorage.getItem('test-seed')) {localStorage.setItem('test-seed','1');localStorage.setItem('nio-memory','["Altdaten-Test"]');localStorage.setItem('nio-chat','[{"role":"user","content":"Altfrage"},{"role":"assistant","content":"Altantwort"}]');}});
  await pa.goto(a);
  await pa.locator('#sync-status').getByText(/OneDrive-Ordner/).waitFor();
  await pa.locator('#stars').getByText(/Altdaten-Test/).waitFor();
  await pa.locator('#memory').fill('Neuer Teststern');
  await pa.locator('#save').click();
  await pa.locator('#autovoice').uncheck();
  await pa.locator('#question').fill('Testfrage');
  await pa.locator('#ask').click();
  await pa.locator('#answer').getByText('Testantwort').waitFor();
  await pa.waitForFunction(()=>![...Object.keys(localStorage)].some(x=>x.startsWith('nio31-pending-')));
  await pb.goto(b);
  await pb.locator('#stars').getByText(/Neuer Teststern/).waitFor();
  await pb.locator('summary').click();
  await pb.locator('#verlauf').getByText('Nio: Testantwort').waitFor();
  await pb.locator('#vergessen').click();
  await pa.waitForFunction(()=>document.querySelector('#verlauf').textContent==='',{},{timeout:32000});
  assert.equal(await pa.locator('#stars li').count(),2);
  assert.deepEqual(errors,[]);
});
