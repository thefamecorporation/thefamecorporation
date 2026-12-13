/* fame-a07 service worker — staging, ordre Steve 2026-12-12. Aucun cache API/auth. */
const CACHE='fame-a07-thefamecorporation-v1';
const SHELL=['./','./manifest.webmanifest','./assets/a07-connect.js','./assets/fame-creator-direct.js','./assets/icon-192.png','./assets/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(SHELL.map(u=>c.add(u)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('fame-a07-thefamecorporation-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request; if(r.method!=='GET')return;
 const u=new URL(r.url);
 if(u.origin!==location.origin||u.pathname.includes('/api/'))return; // fame-server/auth: reseau seulement
 if(r.mode==='navigate'){e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put('./',c));return res}).catch(()=>caches.match('./')));return}
 e.respondWith(caches.match(r).then(hit=>{const net=fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}return res}).catch(()=>hit);return hit||net}));
});
self.addEventListener('sync',e=>{if(e.tag==='fame-a07-sync')e.waitUntil(fetch('https://fame-server.thastevefame.workers.dev/api/health').catch(()=>null))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if('focus'in c)return c.focus()}return clients.openWindow('./')}))});
