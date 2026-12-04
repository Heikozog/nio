// Optionaler WLAN-Zugang. Originalserver und Ollama bleiben auf Loopback.
'use strict';
const http=require('http'), crypto=require('crypto'), net=require('net'), os=require('os');
const [ip,phone]=process.argv.slice(2);
const privateIP=s=>net.isIPv4(s)&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s);
if(!privateIP(ip)||!privateIP(phone)||!Object.values(os.networkInterfaces()).flat().some(x=>x&&x.address===ip)||ip===phone){console.error('Aufruf: node nio-wlan.js PC-WLAN-IP HANDY-WLAN-IP');process.exit(1)}
const port=8771, host=ip+':'+port, origin='http://'+host;
const password=crypto.randomBytes(18).toString('base64url');
const auth='Basic '+Buffer.from('nio:'+password).toString('base64');
const equal=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const routes=new Set(['/','/index.html','/icon-192.png','/icon-512.png','/manifest.webmanifest','/api/status','/api/chat','/api/sprechen']);
let active=false, calls=[];
const server=http.createServer(async(req,res)=>{
 const end=(n,s)=>{res.writeHead(n,{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'});res.end(s)};
 if(req.socket.remoteAddress!==phone||req.headers.host!==host)return end(403,'Nicht zugelassen');
 if(!equal(req.headers.authorization,auth)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="NIO WLAN"','Cache-Control':'no-store'});return res.end('Anmeldung erforderlich')}
 const p=req.url;
 if(!routes.has(p))return end(404,'Nicht gefunden');
 const post=p==='/api/chat'||p==='/api/sprechen';
 if(req.method!==(post?'POST':'GET'))return end(405,'Methode nicht erlaubt');
 if(req.headers.origin&&req.headers.origin!==origin)return end(403,'Fremde Herkunft');
 if(post&&(req.headers.origin!==origin||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')))return end(403,'Fremde Anfrage');
 if(post){calls=calls.filter(t=>Date.now()-t<60000);if(active||calls.length>=8)return end(429,'Bitte warten');active=true;calls.push(Date.now())}
 try{
 const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>200000)return end(413,'Anfrage zu gross');chunks.push(c)}
 const r=await fetch('http://127.0.0.1:8770'+p,{method:req.method,headers:post?{'Content-Type':'application/json','Origin':'http://127.0.0.1:8770'}:{},body:post?Buffer.concat(chunks):undefined,signal:AbortSignal.timeout(200000)});
 let data=Buffer.from(await r.arrayBuffer());
 if((p==='/'||p==='/index.html')&&r.ok){let h=data.toString('utf8');const old="const KI_OK=location.protocol==='http:'&&/^(localhost|127\\.0\\.0\\.1)$/.test(location.hostname);";if(!h.includes(old))return end(502,'NIO-Version nicht kompatibel');h=h.replace(old,'const KI_OK=true;');data=Buffer.from(h)}
 res.writeHead(r.status,{'Content-Type':r.headers.get('content-type')||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});res.end(data)
 }catch{return end(502,'NIO am PC starten und erneut versuchen')}finally{if(post)active=false}
});
server.on('error',e=>{console.error(e.message);process.exitCode=1});
server.listen(port,ip,()=>console.log('NIO WLAN: '+origin+'\nBenutzer: nio\nEinmaliges Sitzungskennwort: '+password+'\nNur Handy '+phone+' zugelassen. HTTP unverschluesselt; nur vertrauenswuerdiges WLAN. Beenden: Strg+C.'));
