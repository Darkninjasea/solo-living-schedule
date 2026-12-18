// SOLO LIVING SCHEDULE — on-device storage.
// Same interface as the Claude edition's storage layer, but every record is kept in this
// browser's IndexedDB, so the app runs on its own from any static host, works offline and
// needs no account or server.
var e=`schedules.tasks.notifications.steplogs.transactions.bills.budgets.savings.recipes.foods.foodlogs.waterlogs.nutritiontargets.mealplans.shoppinglists.inventory.chores.chorelog.habits.habitlog.goals.goallog.sleeplogs.sleepgoal.sleepreminders.sleepimports.healthrecords.healthreadings.healthprofile.healthchecks.aistate.automationrules.automationlogs.weeklyreports.aiconversations.photoanalyses`.split(`.`);
function t(t){return Object.fromEntries(e.map(e=>[e,t()]))}
var n=class extends Error{kind;constructor(e,t){super(t),this.kind=e,this.name=`StorageError`}};

const DB_NAME=`solo-living-schedule`,STORE=`docs`,PROFILE=`profile`,BACKUP_FORMAT=`solo-living-schedule-backup`,BACKUP_VERSION=1;
const mem={profile:null,cols:t(()=>new Map)};
let dbPromise=null,handlers=null;
const chan=typeof BroadcastChannel==`function`?new BroadcastChannel(`sls-local-sync`):null;
const clone=v=>v==null?v:typeof structuredClone==`function`?structuredClone(v):JSON.parse(JSON.stringify(v));
const keyOf=(c,id)=>c===PROFILE?PROFILE:`${c}/${id}`;

function openDb(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((res,rej)=>{
    if(typeof indexedDB==`undefined`)return rej(Error(`IndexedDB is not available`));
    let r=indexedDB.open(DB_NAME,1);
    r.onupgradeneeded=()=>{let d=r.result;d.objectStoreNames.contains(STORE)||d.createObjectStore(STORE)};
    r.onsuccess=()=>{let d=r.result;d.onversionchange=()=>{d.close(),dbPromise=null};res(d)};
    r.onerror=()=>rej(r.error);
    r.onblocked=()=>rej(Error(`Storage is blocked by another window`));
  });
  dbPromise.catch(()=>{dbPromise=null});
  return dbPromise;
}
async function readEntries(keys){
  let d=await openDb();
  return new Promise((res,rej)=>{
    let tx=d.transaction(STORE,`readonly`),st=tx.objectStore(STORE),out=[];
    if(keys){for(let k of keys){let q=st.get(k);q.onsuccess=()=>out.push([k,q.result??null])}}
    else{let q=st.openCursor();q.onsuccess=()=>{let c=q.result;c&&(out.push([c.key,c.value]),c.continue())}}
    tx.oncomplete=()=>res(out);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error);
  });
}
async function persist(ops,clearFirst=!1){
  let d=await openDb();
  return new Promise((res,rej)=>{
    let tx=d.transaction(STORE,`readwrite`),st=tx.objectStore(STORE);
    clearFirst&&st.clear();
    for(let[k,v]of ops)v==null?st.delete(k):st.put(v,k);
    tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error||Error(`Save aborted`));
  });
}
function apply(k,v){
  if(k===PROFILE)return mem.profile=v??null,PROFILE;
  let i=k.indexOf(`/`);if(i<1)return null;
  let c=k.slice(0,i),id=k.slice(i+1),m=mem.cols[c];if(!m)return null;
  return v==null?m.delete(id):m.set(id,v),c;
}
function current(k){if(k===PROFILE)return mem.profile;let i=k.indexOf(`/`);return mem.cols[k.slice(0,i)]?.get(k.slice(i+1))??null}
async function loadAll(){mem.profile=null;for(let c of e)mem.cols[c].clear();for(let[k,v]of await readEntries())apply(k,v)}
function emit(c){if(!handlers)return;c===PROFILE?handlers.profile(clone(mem.profile),!0):mem.cols[c]&&handlers.collection(c,[...mem.cols[c].values()].map(clone),!0)}
function emitAll(){emit(PROFILE);for(let c of e)emit(c)}
function toError(x){
  let name=x?.name||``;
  return name===`QuotaExceededError`?new n(`quota`,`This device has no room left for the app's data. Delete old records or free up space, then try again.`):new n(`unavailable`,`Couldn't save on this device. Try again.`);
}
chan&&(chan.onmessage=async m=>{
  let d=m.data||{};
  if(d.type===`restore`){location.reload();return}
  if(d.type!==`changed`||!Array.isArray(d.keys))return;
  try{let seen=new Set;for(let[k,v]of await readEntries(d.keys)){let c=apply(k,v);c&&seen.add(c)}seen.forEach(emit)}catch{}
});

function queue(){let m=new Map;return(k,f)=>{let r=(m.get(k)??Promise.resolve()).catch(()=>void 0).then(f);return m.set(k,r),r.catch(()=>void 0).finally(()=>{m.get(k)===r&&m.delete(k)}),r}}

// Stand-in for the Claude host: downloads and app install work; Claude-only features
// (AI requests, Claude storage) report themselves as unavailable.
const host={async use(cap){
  if(cap===`downloads`)return{async save({filename:f,data:d}){saveFile(f,d)}};
  if(cap===`desktop`)return{install:installApi()};
  return null;
}};
function saveFile(name,data,type){
  let blob=data instanceof Blob?data:new Blob([data],{type:type||(name.endsWith(`.csv`)?`text/csv`:name.endsWith(`.json`)?`application/json`:`application/octet-stream`)});
  let url=URL.createObjectURL(blob),a=document.createElement(`a`);
  a.href=url,a.download=name,a.rel=`noopener`,document.body.appendChild(a),a.click(),a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),6e4);
}
function standalone(){return matchMedia?.(`(display-mode: standalone)`).matches||navigator.standalone===!0}
function installApi(){
  let w=window;
  return{
    async state(){return standalone()?`running`:w.__slsInstallPrompt?`available`:`unavailable`},
    async request(){let p=w.__slsInstallPrompt;if(!p)throw Error(`Install isn't offered here`);w.__slsInstallPrompt=null;await p.prompt();await p.userChoice},
  };
}
async function r(e=1e4){return host}

function s(){
  let q=queue();
  return{
    kind:`local`,
    async connect(){
      try{await openDb(),await loadAll()}catch{return null}
      try{navigator.storage?.persist?.()}catch{}
      return{id:`owner`,name:``};
    },
    listen(r){handlers=r;queueMicrotask(emitAll);return()=>{handlers===r&&(handlers=null)}},
    write(c,id,data){
      let k=keyOf(c,id);
      return q(k,async()=>{
        let prev=current(k),next=data==null?null:clone(data);
        apply(k,next);
        try{await persist([[k,next]])}catch(x){apply(k,prev);throw toError(x)}
        chan?.postMessage({type:`changed`,keys:[k]});
      });
    },
    merge(c,id,patch){
      let k=keyOf(c,id);
      return q(k,async()=>{
        let prev=current(k),next={...(prev||{})};
        for(let[f,v]of Object.entries(patch)){
          if(f===`items`&&v&&typeof v==`object`){
            let items={...(next.items||{})};
            for(let[i,row]of Object.entries(v))row==null?delete items[i]:items[i]=clone(row);
            next.items=items;
          }else v==null?delete next[f]:next[f]=clone(v);
        }
        apply(k,next);
        try{await persist([[k,next]])}catch(x){apply(k,prev);throw toError(x)}
        chan?.postMessage({type:`changed`,keys:[k]});
      });
    },
  };
}

// ---- Backup and restore (a single JSON file with every record) ----
async function exportData(){
  await openDb();await loadAll();
  let collections={};
  for(let c of e){let m=mem.cols[c];if(m.size)collections[c]=Object.fromEntries([...m].map(([k,v])=>[k,clone(v)]))}
  return{format:BACKUP_FORMAT,version:BACKUP_VERSION,app:`SOLO LIVING SCHEDULE`,exportedAt:new Date().toISOString(),profile:clone(mem.profile),collections};
}
function summarize(b){
  let total=0,parts=[];
  for(let[c,docs]of Object.entries(b.collections||{})){
    let n=Object.values(docs).reduce((a,d)=>a+(d&&typeof d==`object`&&d.items&&typeof d.items==`object`&&`month`in d?Object.keys(d.items).length:1),0);
    total+=n;
  }
  return{records:total,exportedAt:b.exportedAt||null,hasProfile:!!b.profile};
}
function parseBackup(text){
  let b;try{b=JSON.parse(text)}catch{throw new n(`invalid`,`That file isn't a SOLO LIVING SCHEDULE backup.`)}
  if(!b||b.format!==BACKUP_FORMAT||typeof b.collections!=`object`)throw new n(`invalid`,`That file isn't a SOLO LIVING SCHEDULE backup.`);
  if((b.version|0)>BACKUP_VERSION)throw new n(`invalid`,`That backup was made by a newer version of the app.`);
  for(let c of Object.keys(b.collections))if(!e.includes(c))throw new n(`invalid`,`That backup has records this app doesn't know (${c}).`);
  return b;
}
async function importData(b){
  let ops=[];
  b.profile&&ops.push([PROFILE,clone(b.profile)]);
  for(let[c,docs]of Object.entries(b.collections))for(let[id,v]of Object.entries(docs||{}))v&&typeof v==`object`&&ops.push([`${c}/${id}`,clone(v)]);
  try{await persist(ops,!0)}catch(x){throw toError(x)}
  chan?.postMessage({type:`restore`});
}
async function eraseData(){try{await persist([],!0)}catch(x){throw toError(x)}chan?.postMessage({type:`restore`})}

export{r as a,t as i,n,s as r,e as t,exportData as o,parseBackup as c,importData as l,summarize as u,saveFile as d,eraseData as f};
