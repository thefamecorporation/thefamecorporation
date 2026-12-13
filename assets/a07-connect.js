/* a07-connect.js — connecteur A07 hyper-connecte, staging 2026-12-12.
   PWA installable, session Createur existante (fame-creator-direct.js),
   notifications sur geste seulement, sync honnete. Aucun secret. */
(function(){'use strict';
 var API='https://fame-server.thastevefame.workers.dev', deferred=null, reg=null;
 var slug=(location.pathname.replace(/^\/+|\/+$/g,'').split('/')[0]||'web');
 function standalone(){return matchMedia('(display-mode: standalone)').matches||navigator.standalone===true}
 function emit(name,detail){document.dispatchEvent(new CustomEvent(name,{detail:detail||{}}))}
 if('serviceWorker' in navigator){navigator.serviceWorker.register('service-worker.js',{scope:'./'}).then(function(r){reg=r;emit('fame-a07-ready',{slug:slug})}).catch(function(){})}
 addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;showInstall()});
 addEventListener('appinstalled',function(){deferred=null;hideInstall();emit('fame-a07-installed',{slug:slug})});
 function dismissed(){try{return Date.now()-Number(localStorage.getItem('fame-a07-install-dismissed')||0)<7*864e5}catch(e){return false}}
 function showInstall(){if(standalone()||dismissed()||document.getElementById('fame-a07-install'))return;
  var b=document.createElement('button');b.id='fame-a07-install';b.type='button';b.textContent='Installer sur mon A07';
  b.setAttribute('aria-label','Installer cette application sur mon A07');
  b.style.cssText='position:fixed;right:14px;bottom:14px;z-index:99999;background:#000;color:#d4af37;border:2px solid #d4af37;border-radius:999px;padding:12px 16px;font:700 15px system-ui;box-shadow:0 4px 18px rgba(0,0,0,.45)';
  b.onclick=function(){window.FameA07.install()};document.body.appendChild(b)}
 function hideInstall(){var b=document.getElementById('fame-a07-install');if(b)b.remove()}
 function heartbeat(){try{localStorage.setItem('fame-a07-heartbeat',JSON.stringify({slug:slug,at:Date.now(),online:navigator.onLine}))}catch(e){}
  try{new BroadcastChannel('fame-a07').postMessage({slug:slug,at:Date.now()})}catch(e){}}
 addEventListener('online',function(){heartbeat();emit('fame-a07-online',{slug:slug})});
 addEventListener('offline',function(){heartbeat();emit('fame-a07-offline',{slug:slug})});
 heartbeat();
 window.FameA07={
  slug:slug,
  status:function(){return{slug:slug,standalone:standalone(),installable:!!deferred,online:navigator.onLine,
   serviceWorker:!!reg,notifications:('Notification'in window)?Notification.permission:'unsupported',
   pushReady:!!window.FAME_VAPID_PUBLIC_KEY,creatorDirect:!!window.FameCreatorDirect}},
  install:function(){if(!deferred)return Promise.resolve({installed:false,reason:'prompt_unavailable'});
   deferred.prompt();return deferred.userChoice.then(function(c){var ok=c.outcome==='accepted';
    if(!ok){try{localStorage.setItem('fame-a07-install-dismissed',String(Date.now()))}catch(e){}}
    deferred=null;hideInstall();return{installed:ok}})},
  enableNotifications:function(){if(!('Notification'in window))return Promise.resolve('unsupported');
   return Notification.requestPermission()},
  notify:function(title,body){if(!reg||Notification.permission!=='granted')return Promise.resolve(false);
   return reg.showNotification(title,{body:body||'',icon:'assets/icon-192.png',badge:'assets/icon-192.png'}).then(function(){return true})},
  subscribePush:function(){ /* Push reel seulement si cle VAPID publique pose par Steve/serveur. */
   if(!reg||!window.FAME_VAPID_PUBLIC_KEY)return Promise.resolve({subscribed:false,reason:'vapid_not_configured'});
   var key=window.FAME_VAPID_PUBLIC_KEY.replace(/-/g,'+').replace(/_/g,'/');
   var raw=atob(key+'='.repeat((4-key.length%4)%4));var arr=new Uint8Array(raw.length);
   for(var i=0;i<raw.length;i++)arr[i]=raw.charCodeAt(i);
   return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:arr})
    .then(function(s){return{subscribed:true,subscription:s.toJSON()}})},
  syncNow:function(){heartbeat();
   if(reg&&'sync'in reg)reg.sync.register('fame-a07-sync').catch(function(){});
   return fetch(API+'/api/health').then(function(r){return r.json()}).then(function(d){emit('fame-a07-sync',{slug:slug,server:d.version});return d})
    .catch(function(){return{status:'offline'}})}
 };
})();
