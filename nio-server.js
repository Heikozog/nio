// NIO V3.1 – lokaler Server fuer Windows (nur dieser PC)
// Liefert Nio unter http://localhost:8770 aus und reicht Fragen an Ollama weiter.
// Bindet ausschliesslich an 127.0.0.1 – nichts wird im Netzwerk freigegeben.
// Keine Zusatzpakete, kein API-Schluessel, keine Cloud.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { createStore } = require('./nio-sync');
const VERSION = '3.1.0';
let syncStore;

const PORT = Number(process.env.NIO_PORT) || 8770;
const OLLAMA = { host: '127.0.0.1', port: 11434 };
// Bevorzugt das Modell ohne Denkmodus; sonst qwen3:4b (Denkteil wird abgeschnitten)
const MODELLE = (process.env.NIO_MODELL ? [process.env.NIO_MODELL] : []).concat(['qwen3:4b-instruct', 'qwen3:4b-instruct-2507', 'qwen3:4b']);
const VERLAUF_MAX = 12;          // letzte Nachrichten, die Nio mitbekommt
const ZEIT_MAX_MS = 180000;      // CPU-Antworten koennen dauern
const DIR = __dirname;

// Nur diese Dateien werden ausgeliefert
const DATEIEN = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/nio-sync-client.js': ['nio-sync-client.js', 'text/javascript; charset=utf-8']
};

const ERLAUBTE_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

// ---- Stimme: Azure-Zugang des DesktopKumpels mitnutzen (Schluessel bleibt in diesem Prozess) ----
function geheimFinden() {
  const kandidaten = [];
  if (process.env.NIO_GEHEIM) kandidaten.push(process.env.NIO_GEHEIM);
  kandidaten.push(path.join(DIR, 'geheim.json'));
  const kumpel = 'C:\\Tools\\DesktopKumpel';
  kandidaten.push(path.join(kumpel, 'App', 'geheim.json'));
  // Kumpel ggf. in Unterordner entpackt: bis 3 Ebenen tief nach App\geheim.json suchen
  (function suche(ordner, tiefe) {
    if (tiefe > 3) return;
    let eintraege = [];
    try { eintraege = fs.readdirSync(ordner, { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      if (!e.isDirectory() || e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const voll = path.join(ordner, e.name);
      if (e.name === 'App') kandidaten.push(path.join(voll, 'geheim.json'));
      suche(voll, tiefe + 1);
    }
  })(kumpel, 0);
  for (const k of kandidaten) {
    try {
      const j = JSON.parse(fs.readFileSync(k, 'utf8'));
      if (j && j.azureSchluessel) return j;
    } catch { /* naechster Kandidat */ }
  }
  return null;
}

function tempoText(t) {
  if (t === undefined || t === null || t === '') return '';
  const n = Number(t);
  if (Number.isFinite(n) && n > 0) { const p = Math.round((n - 1) * 100); return (p >= 0 ? '+' : '') + p + '%'; }
  const s = String(t).trim();
  return /^[+-]?\d+(\.\d+)?%$|^(x-slow|slow|medium|fast|x-fast|default)$/i.test(s) ? s : '';
}

function xml(s) { return String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c])); }

function stimmeInfo() {
  const g = geheimFinden();
  if (!g) return null;
  const voice = String(g.azureStimme || 'de-DE-ConradNeural');
  const kurz = (voice.match(/^[a-z]{2}-[A-Z]{2}-([A-Za-z]+?)(Multilingual)?Neural$/) || [null, voice])[1];
  return { name: kurz + ' (Azure)' };
}

async function azure(g, voice, text) {
  const tempo = tempoText(g.azureTempo);
  const lang = (voice.match(/^[a-z]{2}-[A-Z]{2}/) || ['de-DE'])[0];
  const inhalt = tempo ? `<prosody rate="${xml(tempo)}">${xml(text)}</prosody>` : xml(text);
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${xml(voice)}">${inhalt}</voice></speak>`;
  return fetch('https://' + encodeURIComponent(String(g.azureRegion || 'westeurope')) + '.tts.speech.microsoft.com/cognitiveservices/v1', {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': String(g.azureSchluessel),
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'NIO'
    },
    body: ssml,
    signal: AbortSignal.timeout(20000)
  });
}

async function sprechen(req, res) {
  let text = '';
  try { text = String(JSON.parse(await bodyLesen(req, 20000)).text || '').trim().slice(0, 2500); }
  catch { return senden(res, 400, { fehler: 'Ungültige Anfrage.' }); }
  if (!text) return senden(res, 400, { fehler: 'Kein Text.' });
  const g = geheimFinden();
  if (!g || typeof fetch !== 'function') return senden(res, 404, { fehler: 'Keine Azure-Stimme eingerichtet.' });
  try {
    let r = await azure(g, String(g.azureStimme || 'de-DE-ConradNeural'), text);
    if (!r.ok && g.azureStimmeErsatz) r = await azure(g, String(g.azureStimmeErsatz), text);
    if (!r.ok) return senden(res, 502, { fehler: 'Azure-Stimme meldet HTTP ' + r.status });
    const mp3 = Buffer.from(await r.arrayBuffer());
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'Content-Length': mp3.length });
    res.end(mp3);
  } catch {
    senden(res, 503, { fehler: 'Azure-Stimme nicht erreichbar.' });
  }
}

function persona() {
  try { return fs.readFileSync(path.join(DIR, 'nio-persona.md'), 'utf8').trim(); }
  catch { return 'Du bist Nio, ein ruhiger, neugieriger Sternenbegleiter. Antworte auf Deutsch.'; }
}

function senden(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function ollama(methode, pfad, daten, zeit) {
  return new Promise((ok, fehler) => {
    const body = daten ? Buffer.from(JSON.stringify(daten)) : null;
    const req = http.request({
      ...OLLAMA, method: methode, path: pfad,
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {}
    }, (r) => {
      const teile = [];
      r.on('data', (d) => teile.push(d));
      r.on('end', () => {
        const text = Buffer.concat(teile).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch { /* bleibt null */ }
        ok({ status: r.statusCode, json, text });
      });
    });
    req.setTimeout(zeit, () => req.destroy(new Error('Zeitueberschreitung')));
    req.on('error', fehler);
    if (body) req.write(body);
    req.end();
  });
}

function bodyLesen(req, max = 200000) {
  return new Promise((ok, fehler) => {
    let n = 0; const teile = [];
    req.on('data', (d) => { n += d.length; if (n > max) { fehler(new Error('zu gross')); req.destroy(); } else teile.push(d); });
    req.on('end', () => ok(Buffer.concat(teile).toString('utf8')));
    req.on('error', fehler);
  });
}

function sauber(text) {
  let t = String(text || '');
  // Denkteil entfernen – auch wenn nur das schliessende </think> kommt
  const ende = t.toLowerCase().lastIndexOf('</think>');
  if (ende >= 0) t = t.slice(ende + 8);
  return t.replace(/<\/?think>/gi, '').trim();
}

async function modellWaehlen() {
  const r = await ollama('GET', '/api/tags', null, 4000);
  const namen = (r.json && Array.isArray(r.json.models)) ? r.json.models.map((m) => m.name) : [];
  const da = (n) => namen.includes(n) || namen.includes(n + ':latest');
  return MODELLE.find(da) || null;
}

function nachrichtenPruefen(liste) {
  if (!Array.isArray(liste)) return [];
  return liste
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    .slice(-VERLAUF_MAX);
}

async function status(res) {
  try {
    const m = await modellWaehlen();
    senden(res, 200, { version: VERSION, ollama: true, modell: m || MODELLE[MODELLE.length - 1], modellDa: !!m, stimme: stimmeInfo() });
  } catch {
    senden(res, 200, { version: VERSION, ollama: false, modell: MODELLE[MODELLE.length - 1], modellDa: false, stimme: stimmeInfo() });
  }
}

async function chat(req, res) {
  let eingabe;
  try { eingabe = JSON.parse(await bodyLesen(req)); }
  catch { return senden(res, 400, { fehler: 'Ungültige Anfrage.' }); }

  const verlauf = nachrichtenPruefen(eingabe.messages);
  if (!verlauf.length || verlauf[verlauf.length - 1].role !== 'user') {
    return senden(res, 400, { fehler: 'Keine Frage übermittelt.' });
  }

  let system = persona();
  const sterne = Array.isArray(eingabe.erinnerungen) ? eingabe.erinnerungen.filter((s) => typeof s === 'string').slice(-10) : [];
  if (sterne.length) system += '\n\nGemeinsame Erinnerungen (vom Nutzer gespeichert):\n- ' + sterne.map((s) => s.slice(0, 200)).join('\n- ');
  const jetzt = new Date();
  system += `\n\nHeute ist ${jetzt.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr.`;

  let MODELL;
  try { MODELL = await modellWaehlen(); } catch { return senden(res, 503, { fehler: 'Keine Verbindung zu Ollama.' }); }
  if (!MODELL) return senden(res, 502, { fehler: 'Kein passendes Modell in Ollama gefunden (qwen3:4b).' });
  const denktImmer = !/instruct/i.test(MODELL);

  try {
    const r = await ollama('POST', '/api/chat', {
      model: MODELL,
      stream: false,
      think: false,
      keep_alive: '30m',
      options: denktImmer ? { temperature: 0.7, num_ctx: 4096 } : { temperature: 0.7, num_ctx: 4096, num_predict: 400 },
      messages: [{ role: 'system', content: system }, ...verlauf]
    }, ZEIT_MAX_MS);

    if (r.status !== 200 || !r.json) {
      const grund = (r.json && r.json.error) || r.text.slice(0, 200);
      const modellFehlt = /not found|pull/i.test(grund);
      return senden(res, 502, { fehler: modellFehlt ? `Das Modell ${MODELL} ist in Ollama nicht vorhanden.` : 'Ollama hat einen Fehler gemeldet.', detail: grund });
    }
    const antwort = sauber(r.json.message && r.json.message.content);
    if (!antwort) return senden(res, 502, { fehler: 'Ollama hat eine leere Antwort geliefert.' });
    senden(res, 200, { antwort, modell: MODELL });
  } catch (e) {
    const zeit = /Zeitueberschreitung/.test(e.message);
    senden(res, 503, { fehler: zeit ? 'Ollama hat zu lange gebraucht.' : 'Keine Verbindung zu Ollama.' });
  }
}

async function syncApi(req,res) {
  // A web page outside the local origin cannot attach this header without a CORS preflight.
  const allowed = 'http://' + req.headers.host.toLowerCase();
  if (req.headers['x-nio-sync'] !== '1' ||
      (req.headers.origin && req.headers.origin !== allowed) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    return senden(res,403,{fehler:'Nur aus dem lokalen NIO-Fenster erreichbar.'});
  }
  if (req.method !== 'GET' && req.method !== 'POST') return senden(res,405,{fehler:'Methode nicht erlaubt.'});
  if (req.method === 'POST' && (req.headers.origin !== allowed ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))) {
    return senden(res,403,{fehler:'Ungültige Herkunft oder Inhalt.'});
  }
  try {
    let changes;
    if (req.method === 'POST') {
      try { changes = JSON.parse(await bodyLesen(req,2*1024*1024)); }
      catch { return senden(res,400,{fehler:'Ungültige Änderung.'}); }
    }
    syncStore ||= createStore();
    if (req.method === 'POST') {
      if (changes?.action==='legacy') syncStore.migrate(changes.kind,changes.entries);
      else if (changes?.action==='edit') syncStore.apply(changes);
      else return senden(res,400,{fehler:'Unbekannte Aktion.'});
      return senden(res,200,{gespeichert:true});
    }
    return senden(res,200,syncStore.read());
  } catch {
    // Don't disclose filesystem locations, private data, or keys in errors.
    return senden(res,503,{fehler:'NIO-Datenspeicher vorübergehend nicht verfügbar.'});
  }
}

const server = http.createServer((req, res) => {
  // Schutz: nur Aufrufe ueber localhost (gegen DNS-Rebinding und fremde Seiten)
  if (!ERLAUBTE_HOSTS.has(String(req.headers.host || '').toLowerCase())) {
    res.writeHead(403); return res.end('Nur lokal erreichbar.');
  }
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/api/version' && req.method === 'GET') return senden(res,200,{version:VERSION});
  if (url.pathname === '/api/sync') return syncApi(req,res);
  if (url.pathname === '/api/status' && req.method === 'GET') return status(res);
  if (url.pathname === '/api/chat' || url.pathname === '/api/sprechen') {
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    const herkunft = req.headers.origin;
    if (herkunft && !['http://localhost:' + PORT, 'http://127.0.0.1:' + PORT].includes(herkunft)) {
      res.writeHead(403); return res.end('Fremde Herkunft.');
    }
    return url.pathname === '/api/chat' ? chat(req, res) : sprechen(req, res);
  }

  const eintrag = DATEIEN[url.pathname];
  if (!eintrag || req.method !== 'GET') { res.writeHead(404); return res.end('Nicht gefunden.'); }
  fs.readFile(path.join(DIR, eintrag[0]), (err, inhalt) => {
    if (err) { res.writeHead(404); return res.end('Nicht gefunden.'); }
    res.writeHead(200, { 'Content-Type': eintrag[1], 'Cache-Control': 'no-cache' });
    res.end(inhalt);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.log(`NIO laeuft bereits auf http://localhost:${PORT}`);
  else console.error('NIO-Server-Fehler:', e.message);
  process.exit(e.code === 'EADDRINUSE' ? 0 : 1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`NIO V3.1 laeuft lokal: http://localhost:${PORT}  (Ollama ${OLLAMA.host}:${OLLAMA.port}, Modell: ${MODELLE.join(' oder ')})`);
  console.log('Dieses Fenster offen lassen. Beenden: Fenster schliessen oder Nio-Beenden.bat');
});
