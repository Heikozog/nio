'use strict';
window.nioSync = (() => {
  if (location.protocol!=='http:' || !['localhost','127.0.0.1'].includes(location.hostname)) return null;
  const prefix='nio31-pending-', cache='nio31-view', migrated='nio31-migrated';
  const empty=()=>({memory:[],chat:[]});
  let state=empty(), update=()=>{}, status=()=>{}, flight, ready=false;
  try { const c=JSON.parse(localStorage.getItem(cache)); if (Array.isArray(c?.memory)&&Array.isArray(c?.chat)) { state=c; ready=true; } } catch {}
  function pending() {
    const list=[];
    for (let i=0;i<localStorage.length;i++) {
      const key=localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try { const op=JSON.parse(localStorage.getItem(key)); if (op) list.push([key,op]); } catch {}
    }
    return list;
  }
  function show() {
    const merged={memory:new Map(state.memory.map(v=>[v.id,v])),chat:new Map(state.chat.map(v=>[v.id,v]))};
    const removes={memory:new Set(),chat:new Set()};
    try {
      for (const [,op] of pending()) {
        for (const row of op.add) merged[op.kind].set(row.id,row);
        for (const id of op.remove) removes[op.kind].add(id);
      }
    } catch { status('Browser-Speicher nicht verfügbar.'); }
    for (const kind of Object.keys(merged)) for (const id of removes[kind]) merged[kind].delete(id);
    update(...['memory','chat'].map(k=>[...merged[k].values()].sort((a,b)=>a.at-b.at || a.id.localeCompare(b.id))));
  }
  async function api(op) {
    const r=await fetch('/api/sync',{
      method:op?'POST':'GET',headers:{'X-NIO-Sync':'1',...(op?{'Content-Type':'application/json'}:{})},
      body:op?JSON.stringify(op):undefined,cache:'no-store',signal:AbortSignal.timeout(12000)
    });
    if (!r.ok) throw Error();
    return r.json();
  }
  function old(key) { const j=JSON.parse(localStorage.getItem(key)||'[]'); if (!Array.isArray(j)) throw Error(); return j; }
  async function run() {
    if (flight) return flight;
    flight=(async()=>{
      try {
        if (!localStorage.getItem(migrated)) {
          for (const [kind,key] of [['memory','nio-memory'],['chat','nio-chat']]) {
            const entries=old(key);
            if (entries.length) await api({action:'legacy',kind,entries});
          }
          localStorage.setItem(migrated,'1');
        }
        const sent=[];
        for (const [key,op] of pending()) { await api(op); sent.push(key); }
        state=await api();
        for (const key of sent) localStorage.removeItem(key);
        ready=true;
        try {
          // A reading cache only, not the authoritative store or backup.
          localStorage.setItem(cache,JSON.stringify({memory:state.memory,chat:state.chat.slice(-60)}));
        } catch { /* Server's durable journal is authoritative. */ }
        show();
        let label=state.drive==='folder'?'Im OneDrive-Ordner gespeichert. Den Upload übernimmt OneDrive.':
          state.drive==='unavailable'?'OneDrive-Ordner nicht erreichbar. Lokal gespeichert.':'Lokal gespeichert. Kein privater OneDrive-Ordner erkannt.';
        if (state.warning) label+=' Mindestens eine Journaldatei konnte nicht gelesen werden; sie bleibt erhalten.';
        if (state.backupError) label+=' Tageskopie derzeit nicht möglich.';
        status(label);
      } catch {
        if (ready) show();
        status('Datenspeicher nicht erreichbar. Vorgemerkte Änderungen bleiben in diesem Browser.');
      }
      return ready;
    })().finally(()=>{flight=null;});
    return flight;
  }
  async function edit(kind,add,remove) {
    if (!ready && !(await run())) return false;
    try {
      if (!add.length && !remove.length) return true;
      localStorage.setItem(prefix+crypto.randomUUID(),JSON.stringify({action:'edit',kind,add,remove}));
    } catch { status('Änderung nicht gespeichert: Browser-Speicher nicht verfügbar.'); return false; }
    show();
    // If a poll is already running and missed the new command, flush again afterwards.
    if (flight) void flight.then(()=>run());
    else void run();
    return true;
  }
  return {
    connect(onUpdate,onStatus) {
      update=onUpdate; status=onStatus;
      if (ready) show();
      void run();
      setInterval(run,15000);
      window.addEventListener('focus',run);
      window.addEventListener('storage',e=>{if(e.key?.startsWith(prefix)) void run();});
    },
    add(kind,value) { return edit(kind,[{id:crypto.randomUUID(),at:Date.now(),value}],[]); },
    remove(kind,ids) { return edit(kind,[],ids); }
  };
})();
