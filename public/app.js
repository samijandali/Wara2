/* ---------- Copy: Ammo speaks Lebanese, in Arabizi ---------- */
const TEAM_NAMES=["Yalla Habibi FC","The Overbidders","Abu Kaboot & Sons","Team Inshallah","The Tarneeb Mafia","Za'atar Assassins","Teta's Favorites","Shawarma Superstars","Kaak Kings","Card Sharks of Beirut","Wallah Kenna Rab7anin","Team Ma Ba3ref","El Arguile Gang","Khalas Crew","Hummus Among Us","Allo? Kaboot?","Sare2in el Tricks","Set Again FC","Wara2 Ammo","Manou2che Mafia"];
const AWARDS=[
  {k:"kab",ar:"Malek el Kaboot",en:"Kaboot king",unit:n=>n+" kaboot"+(n===1?"":"s")},
  {k:"set",ar:"Magnet el SET",en:"Set magnet",unit:n=>"set "+n+" time"+(n===1?"":"s")},
  {k:"twr",ar:"Sayyed el Tarneeb",en:"Best Tarneeb record",unit:v=>Math.round(v*100)+"% of games won"},
  {k:"q",ar:"Akel el Queen",en:"Queen eater",unit:n=>n+" Queen"+(n===1?"":"s")+" of ♠ eaten"},
  {k:"lo",ar:"3le el Shay",en:"Owes the tea",unit:n=>"lost "+n+" Likha game"+(n===1?"":"s")},
  {k:"clean",ar:"El Bri2",en:"Cleanest Likha hands",unit:v=>v.toFixed(1)+" points a round"}
];

/* ---------- State ---------- */
const KEY="wara2-state-v1", PKEY="wara2-prefs-v1", AKEY="wara2-archive-v1", RKEY="wara2-players-v1", PENDKEY="wara2-pending-v1";
const pick=a=>a[Math.floor(Math.random()*a.length)];
const newId=()=>"g"+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function defaults(){
  return {
    v:2, rev:0, game:"tarneeb", fx:null, clock:null, clockDur:30,
    t:{gid:newId(),teams:["Yalla Habibi FC","The Overbidders"],players:[["",""],["",""]],rounds:[],s:{target:41,mode:"tricks",opp:true,kaboot:"normal"},wins:[0,0],e:{b:null,p:null,bid:null,tr:null},over:null},
    l:{gid:newId(),players:["","","",""],rounds:[],s:{target:101,partners:false,dir:"ccw"},wins:[0,0,0,0],losses:[0,0,0,0],e:{q:null,qd:false,d:null,dd:false,h:[0,0,0,0]},over:null}
  };
}
function merge(saved){
  const d=defaults();
  if(!saved||typeof saved!=="object"||!saved.t||!saved.l) return d;
  const out={...d,...saved,
    t:{...d.t,...saved.t,s:{...d.t.s,...(saved.t.s||{})},e:{...d.t.e,...(saved.t.e||{})}},
    l:{...d.l,...saved.l,s:{...d.l.s,...(saved.l.s||{})},e:{...d.l.e,...(saved.l.e||{})}}};
  if(!Array.isArray(out.t.players)||out.t.players.length!==2) out.t.players=d.t.players;
  if(!["tarneeb","likha"].includes(out.game)) out.game="tarneeb";
  delete out.sound;
  return out;
}
let S=defaults();
let P={sound:true,hview:"table",rtab:"entry",haptics:true,me:"",askedMe:false,table:"main"};
/* The table this screen is on, and what the others are up to. */
let TABLE="main", TABLES=[];
const stateKey=id=>id==="main"?KEY:KEY+":"+id;
const tableName=()=>(TABLES.find(t=>t.id===TABLE)||{}).name||"Table 1";
let localArchive=[];
let flash=null;
/* Per-screen view: every open lands on the start screen; the game itself is shared. */
let ui={screen:"start",pick:null}, draft=null;
const inProgress=()=>{const G=S.game==="likha"?S.l:S.t;return !G.over&&(G.rounds.length>0||Date.now()-(S.dealtAt||0)<6*3600e3)};
/* ---------- Players ----------
   The player list lives on the server. Games store player ids, so stats follow
   a person through renames and whoever they partner with. */
let ROSTER=[], HERE=new Set();
function loadRoster(){try{const r=localStorage.getItem(RKEY);ROSTER=r?JSON.parse(r):[]}catch(e){ROSTER=[]}}
function saveRoster(){try{localStorage.setItem(RKEY,JSON.stringify(ROSTER))}catch(e){}}
const playerById=id=>ROSTER.find(p=>p.id===id)||null;
function nameOf(x){ if(!x) return ""; const p=playerById(x); if(p) return p.name; return isPid(x)?"Someone":String(x); }
/* For stats: the current name, or "" so old games fall back to the name saved with them. */
const rosterName=id=>(playerById(id)||{}).name||"";
const visiblePlayers=()=>ROSTER.filter(p=>!p.hidden).slice().sort((a,b)=>a.name.localeCompare(b.name));
const meName=()=>P.me&&playerById(P.me)?playerById(P.me).name:"";
async function addPlayer(name){
  const {status,data}=await api("POST","/api/players",{name});
  if(status>=400||!data||!data.id) throw new Error((data&&data.error)||"Couldn't add that player");
  if(!playerById(data.id)){ROSTER.push(data);saveRoster()}
  return data;
}

function makeDraft(g){
  const keep=x=>{const p=playerById(x);return p&&!p.hidden?x:""};
  const T=S.t.players.map(p=>p.map(keep)), L=S.l.players.map(keep);
  // nobody has sat down for this game yet: start from the four who played the other one
  if(g==="tarneeb") return {g,teams:[...S.t.teams],players:T.flat().some(Boolean)?T:[[L[0],L[2]],[L[1],L[3]]],s:{...S.t.s}};
  return {g,players:L.some(Boolean)?L:[T[0][0],T[1][0],T[0][1],T[1][1]],s:{...S.l.s}};
}
/* Seats in the setup form: "tp-<team>-<n>" for Tarneeb, "l-<seat>" for Likha. */
const slotKeys=d=>d.g==="tarneeb"?["tp-0-0","tp-0-1","tp-1-0","tp-1-1"]:["l-0","l-1","l-2","l-3"];
function getSlot(d,k){const p=k.split("-");return (p[0]==="tp"?d.players[+p[1]][+p[2]]:d.players[+p[1]])||""}
function setSlot(d,k,v){const p=k.split("-");if(p[0]==="tp")d.players[+p[1]][+p[2]]=v;else d.players[+p[1]]=v}
const draftReady=d=>{const ids=slotKeys(d).map(k=>getSlot(d,k)).filter(Boolean);return ids.length===4&&new Set(ids).size===4};
const SLOT_LABEL=k=>{const p=k.split("-");if(p[0]==="tp")return "Team "+(+p[1]+1)+", player "+(+p[2]+1);const m=draft&&draft.s.dir==="cw"?["s","w","n","e"]:["s","e","n","w"];return SEAT_LABEL[m[+p[1]]]+" seat"};
function shuffleDraft(){
  const keys=slotKeys(draft), names=keys.map(k=>getSlot(draft,k));
  for(let i=names.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[names[i],names[j]]=[names[j],names[i]]}
  keys.forEach((k,i)=>setSlot(draft,k,names[i]));
}
/* Closest match from everyone's record. Likha partners sit across from each other. */
function fairDraft(){
  const isT=draft.g==="tarneeb", ids=slotKeys(draft).map(k=>getSlot(draft,k));
  const arch=archiveList(), R=ratings(arch,isT?"t":"l"), f=fairSplit(ids,R);
  if(isT) draft.players=f.teams.map(t=>[...t]);
  else draft.players=[f.teams[0][0],f.teams[1][0],f.teams[0][1],f.teams[1][1]];
  if(!ids.some(id=>R[id]!=null)) return "Nobody here has finished a game yet, so this one is a random draw.";
  const a=Math.round(f.chance*100), nm=t=>t.map(nameOf).join(" & ");
  return a===50?"An even match: 50/50 going by past games.":`Closest match: ${a>50?nm(f.teams[0]):nm(f.teams[1])} slightly ahead, ${Math.max(a,100-a)}% to win going by past games.`;
}
function startGame(){
  const d=draft; if(!d||!draftReady(d)) return;
  if(d.g==="tarneeb"){
    S.t.teams=d.teams.map((n,i)=>n.trim()||"Team "+(i+1)); S.t.players=d.players.map(p=>[...p]);
    Object.assign(S.t,{s:{...d.s}});
  } else {
    S.l.players=[...d.players];
    Object.assign(S.l,{s:{...d.s}});
  }
  S.game=d.g; S.fx=null; freshGame(); ui={screen:"game",pick:null}; draft=null;
  SFX.point(); save(); render(); scrollTo(0,0);
}
/* Empties the scores for whichever game is on. */
function freshGame(){
  const isT=S.game==="tarneeb", G=isT?S.t:S.l;
  Object.assign(G,{rounds:[],over:null,endedAt:null,gid:newId(),e:isT?{b:null,p:null,bid:null,tr:null}:{q:null,qd:false,d:null,dd:false,h:[0,0,0,0]}});
  S.dealtAt=Date.now(); P.rtab="entry"; savePrefs();
}
function save(){
  S.rev=Math.max((S.rev||0)+1,Date.now());
  try{localStorage.setItem(stateKey(TABLE),JSON.stringify(S))}catch(e){}
  queueRemote();
}
function loadLocal(){try{const r=localStorage.getItem(stateKey(TABLE));return r?JSON.parse(r):null}catch(e){return null}}
function savePrefs(){try{localStorage.setItem(PKEY,JSON.stringify(P))}catch(e){}}
function loadPrefs(){try{const r=localStorage.getItem(PKEY);if(r)P={...P,...JSON.parse(r)}}catch(e){}}
function saveLocalArchive(){try{localStorage.setItem(AKEY,JSON.stringify(localArchive))}catch(e){}}
function loadLocalArchive(){try{const r=localStorage.getItem(AKEY);localArchive=r?JSON.parse(r):[]}catch(e){localArchive=[]}}

/* ---------- Helpers ---------- */
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=n=>n<0?"−"+Math.abs(n):String(n);
const sgn=n=>n>0?"+"+n:n<0?"−"+Math.abs(n):"0";
const sum=a=>a.reduce((x,y)=>x+y,0);
const tname=i=>(S.t.teams[i]||"").trim()||"Team "+(i+1);
const tplayer=(i,j)=>nameOf(S.t.players[i][j]);
const tpair=i=>[tplayer(i,0),tplayer(i,1)].filter(Boolean).join(" & ");
const pname=i=>nameOf(S.l.players[i])||"Player "+(i+1);
const pairName=k=>pname(k)+" & "+pname(k+2);
const SEAT_LABEL={s:"Bottom",e:"Right",n:"Top",w:"Left"};
const seatMap=()=>S.l.s.dir==="cw"?["s","w","n","e"]:["s","e","n","w"];
const PCOL=["var(--saffron)","var(--ice)","var(--mint)","var(--pink)"];
const lcol=i=>S.l.s.partners?(i%2?"var(--ice)":"var(--saffron)"):PCOL[i];
const DIE='<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="8.5" r="1.6" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>';
function mode(){
  const h=(location.hash||"").replace("#","");
  if(h==="tv"||h==="remote"||h==="both") return h;
  return innerWidth<720?"remote":"both";
}

/* ---------- Effects (fire on every synced screen) ---------- */
let seenFx=null;
function fireFx(fx){
  seenFx=fx.id;
  flash={g:fx.g,d:fx.d};
  if(ui.screen!=="game") return;
  if(fx.kind==="win"){
    setTimeout(()=>showWin(fx.title,fx.sub),650);
  } else {
    if(fx.kind==="kaboot"){SFX.kaboot();confetti(60)}
    else if(fx.kind==="set") SFX.set();
    else if(fx.kind==="ouch") SFX.ouch();
    else SFX.point();
  }
}

/* ---------- Playing: rules live in logic.js ---------- */
const tTotals=()=>tSum(S.t.rounds), lTotals=()=>lSum(S.l.rounds);
const gameNow=()=>S.game==="likha"?S.l:S.t;
function tally(over,dir){
  const add=(arr,i)=>{arr[i]=Math.max(0,(arr[i]||0)+dir)};
  if(S.game==="tarneeb") return add(S.t.wins,over.w);
  const side=likhaSides(over); side.win.forEach(i=>add(S.l.wins,i)); side.lose.forEach(i=>add(S.l.losses,i));
}
/* Works out from the rounds whether the game is over, and keeps the games-won
   tally and the saved game in step. Used after a new, edited, deleted or undone
   round. Returns true when this change is what ended the game. */
function settle(){
  const isT=S.game==="tarneeb", G=gameNow(), was=G.over;
  const over=isT?tOutcome(G.rounds,G.s):lOutcome(G.rounds,G.s);
  if(was) tally(was,-1);
  G.over=over;
  if(over){
    tally(over,1); G.endedAt=G.endedAt||(was&&(archiveList().find(a=>a.id===G.gid)||{}).at)||Date.now();
    archiveAdd(isT
      ? {id:G.gid,g:"t",at:G.endedAt,teams:[tname(0),tname(1)],pids:G.players,players:G.players.map(p=>p.map(nameOf)),rounds:G.rounds,w:over.w,final:tTotals()}
      : {id:G.gid,g:"l",at:G.endedAt,pids:G.players,players:[0,1,2,3].map(pname),rounds:G.rounds,over,partners:G.s.partners,final:lTotals()});
  } else { G.endedAt=null; if(was) archiveRemove(G.gid); }
  return !!over&&!was;
}
function winText(){
  const o=gameNow().over;
  if(S.game==="tarneeb"){ const t=tTotals(); return {title:tname(o.w)+" wins",sub:tpair(o.w)+(tpair(o.w)?" · ":"")+t[o.w]+" to "+t[1-o.w]}; }
  if(o.partners) return {title:pairName(o.win)+" win",sub:o.tt[o.win]+" to "+o.tt[o.lose]};
  return {title:pname(o.win)+" wins",sub:pname(o.lose)+" crossed "+S.l.s.target+" with "+lTotals()[o.lose]};
}
function showChange(d,kind){
  const ended=settle();
  if(ended||kind){
    S.fx={id:newId(),g:S.game==="tarneeb"?"t":"l",d:d||[],kind:kind||"point",...(ended?{kind:"win",...winText()}:{})};
    fireFx(S.fx);
  }
  save(); render();
}
function tCommit(){
  const T=S.t, r=tRound(T.e,T.s); if(!r||T.over) return;
  T.rounds.push(r); T.e={b:null,p:null,bid:null,tr:null};
  showChange(r.d,r.tr<r.bid?"set":r.tr===13?"kaboot":"point");
}
function lCommit(){
  const L=S.l, r=lRound(L.e); if(!r||L.over) return;
  L.rounds.push(r); L.e={q:null,qd:false,d:null,dd:false,h:[0,0,0,0]};
  showChange(r.p,r.q===r.d||r.qd||r.dd?"ouch":"point");
}
/* Who won the bid: the player when it was recorded, otherwise the team. */
const bidder=r=>(r.p!=null&&tplayer(r.b,r.p))||tname(r.b);

/* ---------- Fixing an earlier round ---------- */
let edit=null; // {gid, k, was, e, sure}
function openEdit(k){
  const G=gameNow(), r=G.rounds[k]; if(!r) return;
  edit={gid:G.gid,k,was:JSON.stringify(r),e:S.game==="tarneeb"?tEntryOf(r):lEntryOf(r),sure:false};
  openModal(editHTML(),"edit");
}
function editHTML(){
  const isT=S.game==="tarneeb", f=isT?tFields(edit.e,true):lFields(edit.e,true);
  return `<h2>Fix round ${edit.k+1}</h2>${f.html}
    <button class="go" data-action="edit-save" ${f.ok?"":"disabled"}>Save round ${edit.k+1}</button>
    <div class="row spread"><button class="ghost danger ${edit.sure?"sure":""}" data-action="edit-delete">${edit.sure?"Tap again to delete":"Delete round"}</button><button class="ghost" data-action="close">Cancel</button></div>`;
}
function finishEdit(remove){
  const G=gameNow(), k=edit.k;
  if(G.gid!==edit.gid||JSON.stringify(G.rounds[k])!==edit.was){
    openModal(`<h2>That round just changed</h2><p class="hint">Someone changed it on another screen while you had it open. Nothing was saved. Take another look at History.</p><div class="row end"><button class="go" data-action="close">Ok</button></div>`,"note");
    return;
  }
  if(remove) G.rounds.splice(k,1);
  else { const r=S.game==="tarneeb"?tRound(edit.e,G.s):lRound(edit.e); if(!r) return; G.rounds[k]=r; }
  closeSheet(); SFX.tap(); showChange();
}

/* ---------- Archive + stats ---------- */
/* Finished games live on the server; localArchive is a copy for offline. Changes
   the server hasn't confirmed wait in PEND (null = delete) and are sent again on
   reconnect. Only those are ever uploaded, so a wipe on one phone stays wiped. */
let remoteArchive=[], archiveReady=false, PEND={};
function archiveList(){return archiveReady?remoteArchive:localArchive}
function setArchive(list){ if(archiveReady) remoteArchive=list; localArchive=list; saveLocalArchive(); }
function savePend(){try{localStorage.setItem(PENDKEY,JSON.stringify(PEND))}catch(e){}}
function loadPend(){try{PEND=JSON.parse(localStorage.getItem(PENDKEY))||{}}catch(e){PEND={}}}
function archiveAdd(rec){
  rec=JSON.parse(JSON.stringify(rec));
  setArchive(archiveList().filter(a=>a.id!==rec.id).concat(rec));
  PEND[rec.id]=rec; savePend(); sendPend();
}
function archiveRemove(id){
  setArchive(archiveList().filter(a=>a.id!==id));
  PEND[id]=null; savePend(); sendPend();
}
let sending=false;
async function sendPend(){
  if(sending) return; sending=true;
  try{
    for(let id; (id=Object.keys(PEND)[0]);){
      const rec=PEND[id], path="/api/archive/"+encodeURIComponent(id);
      if(rec) await api("PUT",path,rec); else await api("DELETE",path);
      if(PEND[id]===rec){ delete PEND[id]; savePend(); }
    }
  }catch(e){} // offline: tried again on reconnect
  sending=false;
}
async function archiveWipe(){
  try{ await api("DELETE","/api/archive"); PEND={}; savePend(); setArchive([]); render(); }
  catch(e){ openModal(`<h2>Couldn't wipe the stats</h2><p class="hint">The server didn't answer, so nothing was deleted. Try again when you're back online.</p><div class="row end"><button class="go" data-action="close">Ok</button></div>`,"note"); }
}
const getStats=arch=>computeStats(arch,rosterName);

/* Seasons: the Hall of Shame shows one month or all time. */
let SEASON=null;
const months=()=>[...new Set(archiveList().map(a=>monthKey(a.at)))].sort().reverse();
function season(){
  const ms=months(); if(SEASON==="all"||ms.includes(SEASON)) return SEASON;
  const now=monthKey(Date.now()); return ms.includes(now)?now:"all";
}
const seasonGames=()=>{const k=season(); return k==="all"?archiveList():archiveList().filter(a=>monthKey(a.at)===k)};
const keyDate=k=>{const [y,m,d]=k.split("-").map(Number); return new Date(y,m-1,d||1)};
const monthName=k=>keyDate(k).toLocaleDateString("en",{month:"long",...(k.slice(0,4)===monthKey(Date.now()).slice(0,4)?{}:{year:"numeric"})});
function seasonBar(){
  const ms=months(); if(!ms.length) return "";
  const cur=season(), b=(k,l)=>`<button class="${k===cur?"on":""}" data-action="season" data-k="${k}" aria-pressed="${k===cur}">${l}</button>`;
  return `<div class="season" role="group" aria-label="Which games to count">${b("all","All time")}${ms.map(k=>b(k,monthName(k))).join("")}</div>`;
}
function awardWinner(stats,k){
  let best=null,val=null;
  for(const p of stats){
    let v=null;
    if(k==="kab"&&p.t.kab>0) v=p.t.kab;
    if(k==="set"&&p.t.set>0) v=p.t.set;
    if(k==="twr"&&p.t.g>0) v=p.t.w/p.t.g + p.t.g*1e-4;
    if(k==="q"&&p.l.q>0) v=p.l.q;
    if(k==="lo"&&p.l.lo>0) v=p.l.lo;
    if(k==="clean"&&p.l.rounds>=3) v=-(p.l.pts/p.l.rounds);
    if(v!=null&&(val==null||v>val)){val=v;best=p}
  }
  if(!best) return null;
  const shown= k==="twr"? best.t.w/best.t.g : k==="clean"? -val : val;
  return {p:best,v:shown};
}

/* ---------- Views ---------- */
function floatEl(g,i){
  if(!flash||flash.g!==g||!flash.d[i]) return "";
  const v=flash.d[i], good=g==="t"?v>0:false;
  return `<span class="float ${good?"up":"down"}">${sgn(v)}</span>`;
}
function bump(g,i){return flash&&flash.g===g&&flash.d[i]?"bump":""}
function histHead(title){
  return `<div class="hist-head"><h3>${title}</h3><div class="mini-seg" role="group" aria-label="History view">
    <button class="${P.hview==="table"?"on":""}" data-action="hview" data-v2="table" aria-pressed="${P.hview==="table"}">Rounds</button>
    <button class="${P.hview==="chart"?"on":""}" data-action="hview" data-v2="chart" aria-pressed="${P.hview==="chart"}">Chart</button></div></div>`;
}

function tarneebView(){
  const T=S.t, tot=tTotals(), s=T.s;
  const lead=tot[0]===tot[1]?-1:(tot[0]>tot[1]?0:1);
  const card=i=>{
    const sc=tot[i], pct=Math.max(0,Math.min(100,sc/s.target*100));
    const sets=T.rounds.filter(r=>r.b===i&&r.tr<r.bid).length;
    const kab=T.rounds.filter(r=>r.b===i&&r.tr===13).length;
    const pills=[];
    if(T.e.b===i) pills.push(`<span class="pill">${T.e.p!=null&&tplayer(i,T.e.p)?esc(tplayer(i,T.e.p))+" bids":"Bidding"}${T.e.bid?" "+T.e.bid:""}</span>`);
    if(T.over&&T.over.w===i) pills.push(`<span class="pill cool">Winner</span>`);
    else if(lead===i&&T.rounds.length) pills.push(`<span class="pill">Leading</span>`);
    if(sc<0) pills.push(`<span class="pill hot">Below zero</span>`);
    return `<article class="card t${i} ${lead===i?"lead":""}">
      <div class="pills">${pills.join("")}</div>
      <div class="card-head">
        <input class="name" id="tname${i}" data-name="t-${i}" value="${esc(T.teams[i])}" maxlength="30" aria-label="Team ${i+1} name" spellcheck="false">
        <button class="icon" data-action="dice" data-v="${i}" title="Random team name" aria-label="Give team ${i+1} a random name">${DIE}</button>
      </div>
      ${tpair(i)?`<div class="who">${esc(tpair(i))}</div>`:""}
      <div class="score-wrap"><div class="score ${sc<0?"neg":""} ${bump("t",i)}">${fmt(sc)}</div>${floatEl("t",i)}</div>
      <div class="meter" aria-hidden="true"><span style="width:${pct}%"></span></div>
      <div class="meta"><span><b>${Math.max(0,s.target-sc)}</b> to go</span><span>Set <b>${sets}×</b></span><span>Kaboot <b>${kab}×</b></span><span>Games won <b>${T.wins[i]}</b></span></div>
    </article>`;
  };
  let hist=`<p class="hint">No rounds yet.</p>`;
  if(T.rounds.length&&P.hview==="chart") hist=`<div id="chart"></div>`;
  else if(T.rounds.length&&mode()==="remote") hist=tCards();
  else if(T.rounds.length){
    const run=[0,0];
    const rows=T.rounds.map((r,k)=>{
      run[0]+=r.d[0];run[1]+=r.d[1];
      const made=r.tr>=r.bid;
      const cell=j=>`<td class="${r.d[j]>0?"pos":r.d[j]<0?"negv":""}">${sgn(r.d[j])}<small>${fmt(run[j])}</small></td>`;
      return `<tr class="${made?"":"set"}" data-action="edit-round" data-v="${k}"><td>${k+1}</td><td><span class="dot t${r.b}"></span>${esc(bidder(r))}${made?"":" <em>SET</em>"}</td><td>${r.auto?"-":r.bid}</td><td>${r.tr}${r.tr===13?"<em>Kaboot</em>":""}</td>${cell(0)}${cell(1)}${editCell(k)}</tr>`;
    }).reverse().join("");
    hist=`<table><thead><tr><th>#</th><th>Bid by</th><th>Bid</th><th>Took</th><th>${esc(tname(0))}</th><th>${esc(tname(1))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  if(mode()==="remote") return phoneView(miniT(),tEntry(),"Rounds",hist,S.t.rounds.length+1,!!S.t.over);
  return `<section class="board" aria-label="Tarneeb scores">
    <div class="teams">${card(0)}<div class="vs"><strong>VS</strong><small>first to<br>${s.target}</small></div>${card(1)}</div>
    <div class="history">${histHead("Rounds")}<div class="hist-body">${hist}</div></div>
  </section>
  <aside class="entry" aria-label="Enter a round">${tEntry()}</aside>`;
}
const editCell=k=>`<td class="ed"><button class="linkish" data-action="edit-round" data-v="${k}" aria-label="Fix round ${k+1}">Fix</button></td>`;
/* Phone history: one tappable row a round, newest first. */
function tCards(){
  const run=[0,0];
  return `<div class="rounds">${S.t.rounds.map((r,k)=>{
    run[0]+=r.d[0];run[1]+=r.d[1]; const made=r.tr>=r.bid;
    return `<button class="rd" data-action="edit-round" data-v="${k}"><span class="rd-n">${k+1}</span>
      <span class="rd-t"><b class="c${r.b}">${esc(bidder(r))}</b>${made?"":" <em>SET</em>"}${r.tr===13?" <em>Kaboot</em>":""}<small>${r.auto?"":"bid "+r.bid+", "}took ${r.tr}</small></span>
      <span class="rd-d"><b><i class="c0">${sgn(r.d[0])}</i> <i class="c1">${sgn(r.d[1])}</i></b><small>${fmt(run[0])} to ${fmt(run[1])}</small></span></button>`;
  }).reverse().join("")}</div><p class="hint">Tap a round to fix or delete it.</p>`;
}
function lCards(){
  const run=[0,0,0,0];
  return `<div class="rounds">${S.l.rounds.map((r,k)=>{
    r.p.forEach((v,i)=>run[i]+=v);
    return `<button class="rd" data-action="edit-round" data-v="${k}"><span class="rd-n">${k+1}</span>
      <span class="rd-four">${r.p.map((v,i)=>`<span><small>${esc(pname(i))}</small><b style="color:${lcol(i)}">${v?"+"+v:"0"}</b>${r.q===i?`<span class="mk">♠Q${r.qd?"×2":""}</span>`:""}${r.d===i?`<span class="mk r">10♦${r.dd?"×2":""}</span>`:""}<small>${run[i]}</small></span>`).join("")}</span></button>`;
  }).reverse().join("")}</div><p class="hint">Tap a round to fix or delete it.</p>`;
}
function phoneView(mini,entry,histTitle,hist,n,over){
  const tab=P.rtab==="hist"?"hist":"entry";
  return `<aside class="entry phone" aria-label="Scores and round entry">${mini}
    <div class="rtabs" role="tablist" aria-label="Phone view">
      <button role="tab" aria-selected="${tab==="entry"}" data-action="rtab" data-v2="entry">${over?"Game over":"Round "+n}</button>
      <button role="tab" aria-selected="${tab==="hist"}" data-action="rtab" data-v2="hist">History</button>
    </div>
    ${tab==="hist"?`<div class="history r-hist">${histHead(histTitle)}<div class="hist-body">${hist}</div></div>`:entry}
  </aside>`;
}
function miniT(){
  const tot=tTotals(), lead=tot[0]===tot[1]?-1:(tot[0]>tot[1]?0:1);
  return `<div class="mini two">${[0,1].map(i=>`<div class="${lead===i?"lead":""}" style="--c:${i?"var(--ice)":"var(--saffron)"}"><span>${esc(tname(i))}</span><b>${fmt(tot[i])}</b></div>`).join("")}</div>`;
}
/* The Tarneeb round form, for the entry pad and for fixing a round (ed). */
function tFields(e,ed){
  const at=ed?' data-ed="1"':"", chip=(act,v,on,label,cls="",j=null)=>`<button class="chip ${cls} ${on?"on":""}" data-action="${act}" data-v="${v}"${j==null?"":` data-p="${j}"`}${at} aria-pressed="${on}">${label}</button>`;
  const named=[0,1].every(i=>[0,1].every(j=>tplayer(i,j)));
  const who=named
    ? `<div class="two">${[0,1].map(i=>`<div class="bidders t${i}"><small>${esc(tname(i))}</small>${[0,1].map(j=>chip("t-b",i,e.b===i&&e.p===j,esc(tplayer(i,j)),"wide t"+i,j)).join("")}</div>`).join("")}</div>`
    : `<div class="two">${[0,1].map(i=>chip("t-b",i,e.b===i,esc(tname(i)),"wide t"+i)).join("")}</div>`;
  const tricks=Array.from({length:14},(_,v)=>chip("t-tr",v,e.tr===v,v)).join("");
  const bids=[7,8,9,10,11,12,13].map(v=>chip("t-bid",v,e.bid===v,v+(v===13?"<sub>kaboot</sub>":""))).join("");
  const r=tRound(e,S.t.s);
  let prev=`<div class="preview wait">Pick who won the bid and how many tricks they took. Add the bid only if they got set.</div>`;
  if(e.b!=null&&e.tr!=null&&!r) prev=`<div class="preview bad"><b>That's a set</b><span>Under 7 tricks can't make any bid. Pick what they bid so the set is scored right.</span></div>`;
  else if(r){
    const made=r.tr>=r.bid;
    prev=`<div class="preview ${made?"good":"bad"}"><b>${made?(r.tr===13?"KABOOT!":"Made it!"):"SET!"}</b><span>${esc(tname(0))} ${sgn(r.d[0])} · ${esc(tname(1))} ${sgn(r.d[1])}</span>${r.auto?`<span class="hint">No bid entered, so it counts as made.</span>`:""}</div>`;
  }
  return {ok:!!r,html:`
    <div class="step"><div class="step-label"><span><span class="n">1</span>Who won the bid?</span>${ed&&named&&e.b!=null&&e.p==null?`<small class="hint">${esc(tname(e.b))}, player not saved</small>`:""}</div>${who}</div>
    <div class="step"><div class="step-label"><span><span class="n">2</span>Tricks they took</span></div><div class="chips">${tricks}</div></div>
    <div class="step"><div class="step-label"><span><span class="n">3</span>Their bid</span><small class="hint">only if they got set</small></div><div class="chips">${bids}</div></div>
    ${prev}`};
}
function tEntry(){
  const T=S.t;
  if(T.over) return overPanel(tname(T.over.w)+" won this one.");
  const f=tFields(T.e);
  return `<h2>Round ${T.rounds.length+1} <small>13 tricks per hand</small></h2>${f.html}
    <button class="go" data-action="t-commit" ${f.ok?"":"disabled"}>Lock it in</button>`;
}

function likhaView(){
  const L=S.l, tot=lTotals(), s=L.s, started=L.rounds.length>0;
  const mn=Math.min(...tot), dealer=L.rounds.length%4;
  const seats=seatMap();
  const card=i=>{
    const sc=tot[i], pct=Math.max(0,Math.min(100,sc/s.target*100));
    const qs=L.rounds.filter(r=>r.q===i).length, ds=L.rounds.filter(r=>r.d===i).length;
    const danger=sc>=s.target-20&&!L.over;
    const pills=[];
    if(dealer===i&&!L.over) pills.push(`<span class="pill deal">Deals</span>`);
    if(L.over&&!L.over.partners&&L.over.win===i) pills.push(`<span class="pill cool">Winner</span>`);
    else if(L.over&&!L.over.partners&&L.over.lose===i) pills.push(`<span class="pill hot">Owes tea</span>`);
    else if(started&&sc===mn&&!L.over) pills.push(`<span class="pill cool">Leading</span>`);
    if(danger) pills.push(`<span class="pill hot">Danger zone</span>`);
    return `<article class="card seat pos-${seats[i]} ${started&&sc===mn?"lead":""} ${danger?"danger":""}" style="--c:${lcol(i)}" ${dealer===i&&!L.over?'data-dealer="1"':""}>
      <div class="pills">${pills.join("")}</div>
      <div class="card-head"><span class="name">${esc(pname(i))}${L.players[i]&&L.players[i]===P.me?' <small class="you">you</small>':""}</span></div>
      <div class="seat-body">
        <div class="score-wrap"><div class="score ${bump("l",i)}">${sc}</div>${floatEl("l",i)}</div>
        <div class="meta col"><span><b>${Math.max(0,s.target-sc)}</b> left</span><span>♠Q <b>${qs}×</b> · 10♦ <b>${ds}×</b></span><span>W <b>${L.wins[i]}</b> · L <b>${L.losses[i]}</b></span></div>
      </div>
      <div class="meter heat" aria-hidden="true"><span style="clip-path:inset(0 ${100-pct}% 0 0)"></span></div>
    </article>`;
  };
  const rot={s:90,e:0,n:-90,w:180}[seats[dealer]];
  const ccw=s.dir!=="cw";
  const center=`<div class="center">
      ${L.over?`<b>Game over</b>`:`<div class="pointer" style="transform:rotate(${rot}deg)" aria-hidden="true"><svg viewBox="0 0 100 20" width="80" height="16"><line x1="50" y1="10" x2="88" y2="10" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M84 3 L97 10 L84 17 Z" fill="currentColor"/><circle cx="50" cy="10" r="6" fill="currentColor"/></svg></div>
      <b>${esc(pname(dealer))} deals</b>`}
      <small>Round ${L.rounds.length+(L.over?0:1)} · play goes ${ccw?"counter-clockwise ↺":"clockwise ↻"}</small>
      ${s.partners?`<div class="ptot"><span class="pa">${esc(pairName(0))} <b>${tot[0]+tot[2]}</b></span><span class="pb">${esc(pairName(1))} <b>${tot[1]+tot[3]}</b></span></div>`:""}
    </div>`;
  let hist=`<p class="hint">No rounds yet.</p>`;
  if(L.rounds.length&&P.hview==="chart") hist=`<div id="chart"></div>`;
  else if(L.rounds.length&&mode()==="remote") hist=lCards();
  else if(L.rounds.length){
    const run=[0,0,0,0];
    const rows=L.rounds.map((r,k)=>{
      r.p.forEach((v,i)=>run[i]+=v);
      const cells=r.p.map((v,i)=>`<td>${v?"+"+v:"0"}${r.q===i?`<span class="mk">♠Q${r.qd?"×2":""}</span>`:""}${r.d===i?`<span class="mk r">10♦${r.dd?"×2":""}</span>`:""}<small>${run[i]}</small></td>`).join("");
      return `<tr data-action="edit-round" data-v="${k}"><td>${k+1}</td>${cells}${editCell(k)}</tr>`;
    }).reverse().join("");
    hist=`<table><thead><tr><th>#</th>${[0,1,2,3].map(i=>`<th style="color:${lcol(i)}">${esc(pname(i))}</th>`).join("")}<th></th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  if(mode()==="remote") return phoneView(miniL(),lEntry(),"Rounds · game ends at "+s.target,hist,L.rounds.length+1,!!L.over);
  return `<section class="board" aria-label="Likha scores">
    <div class="table"><div class="felt" aria-hidden="true"></div>${center}${[0,1,2,3].map(card).join("")}</div>
    <div class="history">${histHead("Rounds · game ends at "+s.target+", lowest score wins")}<div class="hist-body">${hist}</div></div>
  </section>
  <aside class="entry" aria-label="Enter a round">${lEntry()}</aside>`;
}
function miniL(){
  const tot=lTotals(), mn=Math.min(...tot), seats=seatMap(), dealer=S.l.rounds.length%4, started=S.l.rounds.length>0;
  return `<div class="mini four">${[0,1,2,3].map(i=>`<div class="${started&&tot[i]===mn?"lead":""}" style="--c:${lcol(i)}"><span>${esc(pname(i))}<i>${SEAT_LABEL[seats[i]]}${dealer===i&&!S.l.over?" · deals":""}</i></span><b>${tot[i]}</b></div>`).join("")}</div>`;
}
/* The Likha round form, for the entry pad and for fixing a round (ed). */
function lFields(e,ed){
  const at=ed?' data-ed="1"':"", left=13-sum(e.h);
  const pb=(act,i,on)=>`<button class="chip wide ${on?"on":""}" data-action="${act}"${at} data-v="${i}" aria-pressed="${on}">${esc(pname(i))}</button>`;
  const hearts=[0,1,2,3].map(i=>`<div class="hrow"><span>${esc(pname(i))}</span>
      <button data-action="l-h"${at} data-v="${i}" data-d="-1" aria-label="One less heart for ${esc(pname(i))}">−</button>
      <b>${e.h[i]}</b>
      <button data-action="l-h"${at} data-v="${i}" data-d="1" aria-label="One more heart for ${esc(pname(i))}">+</button>
      <button class="rest" data-action="l-rest"${at} data-v="${i}" aria-label="Give the remaining hearts to ${esc(pname(i))}">Rest</button></div>`).join("");
  const ok=lValid(e);
  let prev;
  if(ok){
    const p=lPts(e);
    prev=`<div class="preview bad"><b>This round</b><span>${p.map((v,i)=>esc(pname(i))+" +"+v).join(" · ")}</span></div>`;
  } else {
    const need=[];
    if(e.q==null) need.push("who ate the Queen");
    if(e.d==null) need.push("who took the 10♦");
    if(left!==0) need.push(left>0?left+" more heart"+(left===1?"":"s"):"remove "+(-left)+" heart"+(left===-1?"":"s"));
    prev=`<div class="preview wait">Still need: ${need.join(", ")}.</div>`;
  }
  return {ok,html:`
    <div class="step"><div class="step-label"><span><span class="n">1</span>Who ate the Queen of <span class="suit">♠</span>?</span></div><div class="four">${[0,1,2,3].map(i=>pb("l-q",i,e.q===i)).join("")}</div>
      <button class="toggle ${e.qd?"on":""}" data-action="l-qd"${at} aria-pressed="${e.qd}">Doubled · 26 points</button></div>
    <div class="step"><div class="step-label"><span><span class="n">2</span>Who took the 10 of <span class="suit red">♦</span>?</span></div><div class="four">${[0,1,2,3].map(i=>pb("l-d",i,e.d===i)).join("")}</div>
      <button class="toggle ${e.dd?"on":""}" data-action="l-dd"${at} aria-pressed="${e.dd}">Doubled · 20 points</button></div>
    <div class="step"><div class="step-label"><span><span class="n">3</span>Hearts <span class="suit red">♥</span> taken</span><span class="left ${left===0?"ok":""}">${left===0?"All 13 placed":left>0?left+" left":(-left)+" too many"}</span></div>${hearts}</div>
    ${prev}`};
}
function lEntry(){
  const L=S.l;
  if(L.over) return overPanel(winText().title+".");
  const n=L.rounds.length, f=lFields(L.e);
  return `<h2>Round ${n+1} <small>${esc(pname(n%4))} deals</small></h2>${f.html}
    <button class="go" data-action="l-commit" ${f.ok?"":"disabled"}>Lock it in</button>`;
}
function overPanel(msg){
  return `<div class="over-panel"><h2>Game over</h2><p>${esc(msg)}</p>
    <button class="go" data-action="rematch">Rematch</button>
    <div class="two"><button class="ghost" data-action="new">New teams</button><button class="ghost" data-action="recap">Night recap</button></div>
    <p class="hint">Typo in a round? Fix it from History, or hit Undo and the game comes back.</p></div>`;
}

function hallView(){
  const arch=seasonGames(), stats=getStats(arch);
  const run=Object.fromEntries(getStats(archiveList()).map(p=>[p.key,streaks(p.recent).now]));
  const nT=arch.filter(a=>a.g==="t").length, nL=arch.filter(a=>a.g==="l").length;
  const awards=AWARDS.map(a=>{
    const w=awardWinner(stats,a.k);
    const inner=`<p class="aw-ar">${a.ar}</p><h3>${a.en}</h3>
      <b class="aw-name">${w?esc(w.p.name):"Nobody yet"}</b><span class="aw-stat">${w?esc(a.unit(w.v)):"Finish a game to claim it"}</span>`;
    return w?`<button class="award" data-action="profile" data-key="${esc(w.p.key)}">${inner}</button>`:`<article class="award empty">${inner}</article>`;
  }).join("");
  const tp=stats.filter(p=>p.t.g).sort((a,b)=>b.t.w-a.t.w||b.t.g-a.t.g);
  const lp=stats.filter(p=>p.l.g).sort((a,b)=>b.l.w-a.l.w||a.l.lo-b.l.lo);
  const people=stats.slice().sort((a,b)=>(b.t.w+b.l.w)-(a.t.w+a.l.w)||(b.t.g+b.l.g)-(a.t.g+a.l.g));
  const board=people.length?`<div class="lb">${people.map((p,i)=>`<button class="lb-row" data-action="profile" data-key="${esc(p.key)}">
      <span class="lb-rank">${i+1}</span>
      <span class="lb-name">${esc(p.name)}${p.pid&&p.pid===P.me?' <span class="you">you</span>':""}${run[p.key]>=2?` <span class="streak">${run[p.key]} in a row</span>`:""}</span>
      <span class="lb-meta">${p.t.g?`Tarneeb ${p.t.w}-${p.t.g-p.t.w}`:""}${p.t.g&&p.l.g?" · ":""}${p.l.g?`Likha ${p.l.w}-${p.l.g-p.l.w}`:""}</span>
      <span class="lb-chev" aria-hidden="true">›</span></button>`).join("")}</div>`:`<p class="hint">No finished games yet. Play one and everyone who sat down shows up here.</p>`;
  const tTable=tp.length?`<table><thead><tr><th>Player</th><th>Games</th><th>Won</th><th>Win %</th><th>Bids</th><th>Made</th><th>Set</th><th>Kaboots</th></tr></thead><tbody>${tp.map(p=>`<tr><td><button class="linkish" data-action="profile" data-key="${esc(p.key)}">${esc(p.name)}</button></td><td>${p.t.g}</td><td>${p.t.w}</td><td>${pct(p.t.w,p.t.g)}</td><td>${p.t.bids}</td><td>${p.t.made}</td><td class="${p.t.set?"negv":""}">${p.t.set}</td><td>${p.t.kab}</td></tr>`).join("")}</tbody></table>`:`<p class="hint">No finished Tarneeb games yet.</p>`;
  const lTable=lp.length?`<table><thead><tr><th>Player</th><th>Games</th><th>Won</th><th>Owes tea</th><th>♠Q</th><th>♠Q×2</th><th>10♦</th><th>Pts/round</th></tr></thead><tbody>${lp.map(p=>`<tr><td><button class="linkish" data-action="profile" data-key="${esc(p.key)}">${esc(p.name)}</button></td><td>${p.l.g}</td><td>${p.l.w}</td><td class="${p.l.lo?"negv":""}">${p.l.lo}</td><td>${p.l.q}</td><td>${p.l.qd}</td><td>${p.l.d}</td><td>${p.l.rounds?(p.l.pts/p.l.rounds).toFixed(1):"0"}</td></tr>`).join("")}</tbody></table>`:`<p class="hint">No finished Likha games yet.</p>`;
  return `<section class="hall" aria-label="Hall of shame">
    <div class="hall-head"><h2>Hall of Shame <span lang="ar">لوحة الفضايح</span></h2>
      <button class="ghost" data-action="back">${ui.prev&&ui.prev.screen==="game"?"Back to the game":"Back"}</button></div>
    ${seasonBar()}
    <p class="hint">${nT} Tarneeb and ${nL} Likha game${nL===1?"":"s"} ${season()==="all"?"on record":"in "+monthName(season())}. Tap anyone to see their stats and partners.</p>
    <div class="awards">${awards}</div>
    <h3 class="sec">Leaderboard</h3>
    ${board}
    ${people.length?`<details class="full-tables"><summary>Full stats tables</summary><div class="hall-tables"><section><h3>Tarneeb</h3>${tTable}</section><section><h3>Likha</h3>${lTable}</section></div></details>`:""}
    <div class="row end"><button class="ghost" data-action="recap" ${archiveList().length?"":"disabled"}>Night recap</button><button class="ghost" data-action="players">Manage players</button><button class="ghost danger" data-action="wipe-stats" ${archiveList().length?"":"disabled"}>Wipe all stats</button></div>
  </section>`;
}

/* ---------- Start screen ---------- */
/* One line saying which rules are on, so the full list can stay folded away. */
function rulesLine(d){
  const s=d.s;
  if(d.g==="tarneeb") return ["To "+s.target,s.mode==="tricks"?"makers score their tricks":"makers score their bid",s.opp?"others score on a set":"nothing for the others on a set",...(s.kaboot==="wins"?["kaboot wins the game"]:[])].join(" · ");
  return ["Ends at "+s.target,s.dir==="cw"?"clockwise":"counter-clockwise",s.partners?"partners":"everyone for themselves"].join(" · ");
}
function lineup(d){
  const n=k=>`<b>${esc(nameOf(getSlot(d,k)))}</b>`, k=slotKeys(d).map(n);
  if(d.g==="tarneeb") return `${k[0]} & ${k[1]} <i>vs</i> ${k[2]} & ${k[3]}`;
  return d.s.partners?`${k[0]} & ${k[2]} <i>vs</i> ${k[1]} & ${k[3]}`:k.join(", ");
}
function startView(){
  let cont="", quick="";
  const other=TABLES.length>1;
  if(inProgress()){
    const g=S.game, n=gameNow().rounds.length;
    const score=g==="tarneeb"?(()=>{const t=tTotals();return esc(tname(0))+" "+fmt(t[0])+" · "+esc(tname(1))+" "+fmt(t[1])})()
      :(()=>{const t=lTotals();return [0,1,2,3].map(i=>esc(pname(i))+" "+t[i]).join(" · ")})();
    cont=`<div class="cont"><p><b>${g==="tarneeb"?"Tarneeb":"Likha"} in progress, round ${n+1}</b>${score}</p><button class="go" data-action="continue">Continue</button></div>`;
  } else {
    const d=makeDraft(S.game);
    if(draftReady(d)) quick=`<div class="cont quick-deal"><p><small>Same crew as last time?</small><span class="lineup">${lineup(d)}</span><small>${d.g==="tarneeb"?"Tarneeb":"Likha"} · ${esc(rulesLine(d))}</small></p><button class="go" data-action="quick-deal">Deal</button></div>`;
  }
  if(!ui.pick){
    return `<section class="start ${mode()==="tv"?"with-join":""}" aria-label="Start a game"><div class="start-main">
      <div class="start-hero"><h2>Wara2 <span lang="ar">ورق</span></h2></div>
      ${cont}${quick}
      ${quick||cont?`<h3 class="sec">${quick?"Or set up a new game":"New game"}</h3>`:""}
      <div class="pick">
        <button class="game-card" data-action="pick" data-g="tarneeb"><span class="gc-ar" lang="ar">طرنيب</span><span class="gc-name">Tarneeb</span><span class="gc-desc">Two teams of two. Bid 7 to 13, make it or get set.</span><span class="gc-suit" aria-hidden="true">♠&#xFE0E;</span></button>
        <button class="game-card likha" data-action="pick" data-g="likha"><span class="gc-ar" lang="ar">ليخة</span><span class="gc-name">Likha</span><span class="gc-desc">Dodge the Queen of ♠ and the 10♦. Lowest score wins.</span><span class="gc-suit" aria-hidden="true">♥&#xFE0E;</span></button>
      </div>
      ${other?`<h3 class="sec">Tables</h3>${tableRows()}`:cont?`<p class="hint">Is another group playing too? <button class="linkish" data-action="table-new">Open a second table</button> so both games keep score.</p>`:""}
      </div>${mode()==="tv"?joinCard():""}
    </section>`;
  }
  const d=draft, isT=d.g==="tarneeb";
  const warn=inProgress()?`<p class="warnline">Dealing ends the ${S.game==="tarneeb"?"Tarneeb":"Likha"} game in progress${TABLES.length>1?" at "+esc(tableName()):""}, and it won't count in the stats. <button class="linkish" data-action="table-new">Use a second table instead</button></p>`:"";
  let who, rules;
  if(isT){
    who=`<div class="team-names">${[0,1].map(i=>`<fieldset class="t${i}"><legend>Team ${i+1}</legend>
        <div class="tn-row"><input id="d-t${i}" data-dname="t-${i}" value="${esc(d.teams[i])}" maxlength="30" aria-label="Team ${i+1} name"><button class="icon" data-action="ddice" data-v="${i}" aria-label="Random name for team ${i+1}" title="Random team name">${DIE}</button></div>
        ${seatBtn(d,`tp-${i}-0`,"Player 1")}${seatBtn(d,`tp-${i}-1`,"Player 2")}
      </fieldset>`).join("")}</div>`;
    rules=`<div class="rules">
      ${seg("Play to","target",[31,41,51,61].map(v=>[v,v]),d.s.target,"dset")}
      ${seg("Bidders who make it score","mode",[["tricks","Tricks they took"],["bid","Only their bid"]],d.s.mode,"dset")}
      ${seg("Set team's opponents score their tricks","opp",[[true,"Yes"],[false,"No"]],d.s.opp,"dset")}
      ${seg("Kaboot (bid 13, take 13)","kaboot",[["normal","Scores normally"],["wins","Wins the game"]],d.s.kaboot,"dset")}
    </div>`;
  } else {
    const m=d.s.dir==="cw"?["s","w","n","e"]:["s","e","n","w"];
    who=`<div class="seat-names">${[0,1,2,3].map(i=>`<div class="sn sn-${m[i]}">${seatBtn(d,`l-${i}`,SEAT_LABEL[m[i]])}</div>`).join("")}<div class="sn-mid" aria-hidden="true">Table</div></div>`;
    rules=`<div class="rules">
      ${seg("Game ends at","target",[61,101,151,201].map(v=>[v,v]),d.s.target,"dset")}
      ${seg("Direction of play","dir",[["ccw","Counter-clockwise ↺"],["cw","Clockwise ↻"]],d.s.dir,"dset")}
      ${seg("Partners (across the table)","partners",[[false,"No"],[true,"Yes"]],d.s.partners,"dset")}
    </div>`;
  }
  const filled=slotKeys(d).filter(k=>getSlot(d,k)).length, ready=draftReady(d);
  return `<section class="start" aria-label="Set up ${isT?"Tarneeb":"Likha"}">
    <div class="setup">
      <div class="setup-head"><h3>${isT?"Tarneeb":"Likha"} <span lang="ar">${isT?"طرنيب":"ليخة"}</span></h3><button class="ghost" data-action="unpick">Change game</button></div>
      <div class="step-label"><span class="setup-q">${isT?"Who's playing?":"Who sits where?"}</span><span class="row tight">${isT||d.s.partners?`<button class="quick" data-action="fair" ${ready?"":"disabled"}>Fair teams</button>`:""}<button class="quick" data-action="shuffle" ${filled<2?"disabled":""}>Shuffle</button></span></div>
      ${who}
      ${ui.fair?`<p class="fair" role="status">${esc(ui.fair)}</p>`:`<p class="hint">Tap a spot to pick who's there.${ROSTER.length?"":" Add everyone once and they're saved for next time."}</p>`}
      <div class="rules-line"><p><b>Rules</b> ${esc(rulesLine(d))}</p><button class="quick" data-action="toggle-rules" aria-expanded="${!!ui.rules}">${ui.rules?"Hide":"Change"}</button></div>
      ${ui.rules?rules:""}
      ${warn}
      <button class="go" data-action="deal" ${ready?"":"disabled"}>${ready?"Yalla, deal":`Pick ${4-filled} more player${4-filled===1?"":"s"}`}</button>
    </div>
  </section>`;
}
function seatBtn(d,k,label){
  const id=getSlot(d,k), name=id?nameOf(id):"";
  return `<button class="seat-btn ${id?"filled":""}" data-action="pickseat" data-k="${k}" aria-label="${esc(label)}: ${id?esc(name):"empty, tap to choose"}">
    <small>${esc(label)}</small><b>${id?esc(name)+(id===P.me?' <span class="you">you</span>':""):"Choose…"}</b></button>`;
}

const busyAt=pid=>(TABLES.find(t=>t.id!==TABLE&&t.active&&t.players.includes(pid))||{}).name||"";

/* ---------- Tables: several games at once ---------- */
function tableRows(){
  return `<div class="pick-list">${TABLES.map(t=>{
    const what=t.active?`${t.game==="likha"?"Likha":"Tarneeb"}, round ${t.rounds+1}`:"Free", who=t.active?t.players.map(nameOf).filter(Boolean).join(", "):"";
    return `<button class="pick-row ${t.id===TABLE?"on":""}" data-action="table-go" data-t="${esc(t.id)}"><span class="pr-name">${esc(t.name)}${t.id===TABLE?' <span class="you">this one</span>':""}${who?`<small>${esc(who)}</small>`:""}</span><span class="pr-meta">${what}</span></button>`;
  }).join("")}</div>`;
}
function tablesHTML(sure){
  return `<h2>Tables</h2><p class="hint">Each table keeps its own game, so two groups can play at once. Everyone's stats go to the same Hall of Shame.</p>
    ${tableRows()}
    <button class="go" data-action="table-new">Open another table</button>
    <div class="row spread">${TABLE!=="main"?`<button class="ghost danger ${sure?"sure":""}" data-action="table-close" data-sure="${sure?1:""}">${sure?"Tap again to close it":"Close "+esc(tableName())}</button>`:"<span></span>"}<button class="ghost" data-action="close">Done</button></div>`;
}
function switchTable(id,fresh){
  if(id===TABLE&&!fresh) return;
  clearTimeout(wTimer); if(dirty||wTimer) sendState(TABLE,S).catch(()=>{}); // don't lose the last tap
  wTimer=null; dirty=false;
  const rules=[{...S.t.s},{...S.l.s}];
  TABLE=P.table=id; savePrefs();
  S=merge(loadLocal());
  if(fresh){ S.t.s=rules[0]; S.l.s=rules[1]; S.t.teams=[pick(TEAM_NAMES),pick(TEAM_NAMES)]; }
  ui={screen:"start",pick:null}; draft=null; edit=null; stopLocalClock(); booted=false;
  render(); connectEvents(); scrollTo(0,0);
}
async function newTable(){
  try{ const {data}=await api("POST","/api/tables",{}); closeSheet(); if(!TABLES.some(t=>t.id===data.id)) TABLES.push({...data,active:false,players:[],rounds:0}); switchTable(data.id,true); }
  catch(e){ openModal(`<h2>Couldn't open a table</h2><p class="hint">${esc(e.status?e.message:"The server didn't answer. Check your connection and try again.")}</p><div class="row end"><button class="go" data-action="close">Ok</button></div>`,"note"); }
}

/* ---------- Joining by QR code ---------- */
const joinURL=()=>location.origin+"/?t="+TABLE;
function qrSVG(text){
  const q=qrcode(0,"M"); q.addData(text); q.make();
  const n=q.getModuleCount(), m=4; let d="";
  for(let r=0;r<n;r++) for(let c=0;c<n;c++) if(q.isDark(r,c)) d+=`M${c+m} ${r+m}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n+m*2} ${n+m*2}" role="img" aria-label="QR code for ${esc(text)}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
const joinCard=()=>`<aside class="join">${qrSVG(joinURL())}<h3>Scan to join</h3><p>Point your phone's camera here${TABLES.length>1?" for "+esc(tableName()):""}, sign in, and deal from your phone.</p><p class="join-url">${esc(location.host)}</p></aside>`;
const joinHTML=()=>`<div class="join plain">${qrSVG(joinURL())}<h2>Scan to join</h2><p class="hint">Opens ${TABLES.length>1?esc(tableName()):"this game"} on another phone. They'll need the password the first time.</p><p class="join-url">${esc(location.host)}</p></div><div class="row end"><button class="go" data-action="close">Done</button></div>`;

/* Bottom sheet listing everyone: people with the app open right now first. */
function pickerHTML(k){
  const d=draft, cur=getSlot(d,k);
  const where=id=>{const at=slotKeys(d).find(x=>x!==k&&getSlot(d,x)===id); return at?SLOT_LABEL(at):""};
  const row=p=>{const w=where(p.id);
    return `<button class="pick-row ${p.id===cur?"on":""}" data-action="choose" data-pid="${p.id}" data-k="${k}">
      <span class="pr-name">${esc(p.name)}${p.id===P.me?' <span class="you">you</span>':""}</span>
      <span class="pr-meta">${p.id===cur?"Here now":w?"Swap from "+esc(w):busyAt(p.id)?"at "+esc(busyAt(p.id)):HERE.has(p.id)?'<span class="online">● online</span>':""}</span></button>`};
  const all=visiblePlayers(), here=all.filter(p=>HERE.has(p.id)), rest=all.filter(p=>!HERE.has(p.id));
  return `<h2>${esc(SLOT_LABEL(k))}</h2>
    ${all.length?"":`<p class="hint">No players yet. Add your crew once and they're saved for every game.</p>`}
    ${here.length?`<h3>Online now</h3><div class="pick-list">${here.map(row).join("")}</div>`:""}
    ${rest.length?`${here.length?"<h3>Everyone else</h3>":""}<div class="pick-list">${rest.map(row).join("")}</div>`:""}
    <form id="add-player" class="add-row" data-k="${k}"><input id="new-player" maxlength="24" placeholder="New player's name" autocomplete="off" aria-label="New player's name"><button class="go" type="submit">Add</button></form>
    <div class="row end">${cur?`<button class="ghost" data-action="clearseat" data-k="${k}">Leave empty</button>`:""}<button class="ghost" data-action="close">Cancel</button></div>`;
}

/* ---------- Players page ---------- */
function playersView(){
  const shown=visiblePlayers(), hidden=ROSTER.filter(p=>p.hidden).sort((a,b)=>a.name.localeCompare(b.name));
  const row=p=>`<div class="pl-row ${p.hidden?"is-hidden":""}">
      <input value="${esc(p.name)}" data-pid="${p.id}" class="pl-name" maxlength="24" aria-label="Name for ${esc(p.name)}">
      ${HERE.has(p.id)?'<span class="online" title="Has the app open">●</span>':""}
      <button class="ghost sm" data-action="profile" data-key="${p.id}">Stats</button>
      <button class="ghost sm" data-action="${p.hidden?"unhide":"hide"}" data-pid="${p.id}">${p.hidden?"Bring back":"Hide"}</button>
    </div>`;
  return `<section class="hall players-page" aria-label="Players">
    <div class="hall-head"><h2>Players</h2><button class="ghost" data-action="back">Back</button></div>
    <p class="hint">Everyone who plays. Rename someone by editing their name. Hiding takes them out of the pickers but keeps their stats.</p>
    <form id="add-player" class="add-row"><input id="new-player" maxlength="24" placeholder="Add a player" autocomplete="off" aria-label="New player's name"><button class="go" type="submit">Add</button></form>
    <div class="pl-list">${shown.map(row).join("")||'<p class="hint">No players yet.</p>'}</div>
    ${hidden.length?`<details class="hidden-players"><summary>Hidden (${hidden.length})</summary><div class="pl-list">${hidden.map(row).join("")}</div></details>`:""}
  </section>`;
}

/* ---------- Player profile ---------- */
const pct=(a,b)=>b?Math.round(a/b*100)+"%":"-";
function profileView(){
  const stats=getStats(seasonGames()), st=stats.find(x=>x.key===ui.key);
  const ever=getStats(archiveList()).find(x=>x.key===ui.key), run=ever?streaks(ever.recent):null;
  const pl=playerById(ui.key), name=pl?pl.name:st?st.name:"Player";
  const back=`<button class="ghost" data-action="back">Back</button>`;
  const mine=ui.key===P.me;
  const head=`<div class="hall-head"><h2>${esc(name)}${mine?' <span class="you big">you</span>':""}</h2>${back}</div>
    ${isPid(ui.key)&&!mine?`<button class="quick" data-action="setme" data-pid="${ui.key}">This is me</button>`:""}
    ${ever?seasonBar():""}`;
  if(!st) return `<section class="hall profile" aria-label="${esc(name)}">${head}<p class="hint">${ever?"No finished games in "+monthName(season())+".":"No finished games yet. Stats show up here after "+esc(name)+"'s first game."}</p></section>`;
  const t=st.t, l=st.l;
  const partners=Object.values(t.partners).map(m=>({...m,name:(stats.find(x=>x.key===m.key)||{}).name||"?"})).sort((a,b)=>b.g-a.g||b.w-a.w);
  const best=partners.filter(m=>m.g>=2).sort((a,b)=>b.w/b.g-a.w/a.g||b.g-a.g)[0];
  /* Record against each person, most played first. */
  const versus=vs=>{ const rows=Object.values(vs).map(m=>({...m,name:nameIn(m.key)})).sort((a,b)=>b.g-a.g||b.w-a.w);
    return rows.length?`<h4>Against</h4>${recRows(rows)}`:""; };
  const nameIn=k=>(stats.find(x=>x.key===k)||{}).name||"?";
  const recRows=rows=>`<div class="pt-list">${rows.map(m=>`<div class="pt-row"><span>${esc(m.name)}</span><span>${m.w}-${m.g-m.w}</span><span class="pt-bar"><i style="width:${m.g?m.w/m.g*100:0}%"></i></span><span>${pct(m.w,m.g)}</span></div>`).join("")}</div>`;
  const tiles=(arr)=>`<div class="tiles">${arr.map(([v,k])=>`<div class="tile"><b>${v}</b><span>${k}</span></div>`).join("")}</div>`;
  const recent=st.recent.slice().sort((a,b)=>b.at-a.at).slice(0,10);
  const dateFmt=ts=>{try{return new Date(ts).toLocaleDateString(undefined,{month:"short",day:"numeric"})}catch(e){return ""}};
  return `<section class="hall profile" aria-label="${esc(name)}">${head}
    ${run&&run.best>1?`<p class="run">${run.now>1?`<b>${run.now} wins in a row</b> right now. `:""}Best run ever: <b>${run.best}</b>.</p>`:""}
    ${t.g?`<section class="pcard"><h3>Tarneeb <span lang="ar">طرنيب</span></h3>
      ${tiles([[t.g,"games"],[t.w,"won"],[pct(t.w,t.g),"win rate"],[pct(t.made,t.bids),"bids made"],[t.set,"times set"],[t.kab,"kaboots"]])}
      ${partners.length?`<h4>Partners</h4>${best?`<p class="hint">Best with <b>${esc(best.name)}</b>: won ${best.w} of ${best.g}.</p>`:""}
      ${recRows(partners)}`:""}
      ${versus(t.vs)}
    </section>`:""}
    ${l.g?`<section class="pcard"><h3>Likha <span lang="ar">ليخة</span></h3>
      ${tiles([[l.g,"games"],[l.w,"won"],[l.lo,"owed the tea"],[l.q,"Queens eaten"],[l.d,"10♦ taken"],[l.rounds?(l.pts/l.rounds).toFixed(1):"0","points a round"]])}
      ${versus(l.vs)}
    </section>`:""}
    <section class="pcard"><h3>Recent games</h3>
      <div class="recent">${recent.map(r=>`<div class="rc-row"><span class="rc-date">${dateFmt(r.at)}</span><span>${r.g==="t"?"Tarneeb":"Likha"}${r.g==="t"&&r.mate?` with ${esc((stats.find(x=>x.key===r.mate)||{}).name||"?")}`:""}</span><span class="rc-res ${r.won?"w":"l"}">${r.won?"Won":r.g==="l"&&!r.lost?"Played":"Lost"}${r.g==="t"&&r.score!=null?` ${fmt(r.score)} to ${fmt(r.other)}`:r.g==="l"&&r.score!=null?` · ${r.score} pts`:""}</span></div>`).join("")}</div>
    </section>
  </section>`;
}

/* ---------- Who are you? (once per device) ---------- */
function whoamiHTML(){
  const all=visiblePlayers();
  return `<h2>Who are you?</h2>
    <p class="hint">Pick yourself so this phone can show your stats and mark you as online when seats are picked. You can change it in the menu.</p>
    <div class="pick-list">${all.map(p=>`<button class="pick-row ${p.id===P.me?"on":""}" data-action="setme" data-pid="${p.id}"><span class="pr-name">${esc(p.name)}</span></button>`).join("")}</div>
    <form id="add-player" class="add-row" data-me="1"><input id="new-player" maxlength="24" placeholder="I'm not on the list: my name" autocomplete="off" aria-label="Your name"><button class="go" type="submit">Add me</button></form>
    <div class="row end"><button class="ghost" data-action="notme">Just watching</button></div>`;
}

/* ---------- Night recap: a picture for the group chat ---------- */
let recapFile=null, recapSeq=0;
function recapNights(){ const m=new Map(); for(const a of archiveList()){const k=nightKey(a.at); m.set(k,(m.get(k)||[]).concat(a))} return [...m.entries()].sort((a,b)=>b[0].localeCompare(a[0])); }
const nightName=k=>keyDate(k).toLocaleDateString("en",{weekday:"long",month:"long",day:"numeric"});
function recapView(){
  const nights=recapNights(), at=Math.max(0,nights.findIndex(n=>n[0]===ui.night));
  const nav=(i,l)=>`<button class="quick" data-action="recap-night" data-k="${nights[i]?nights[i][0]:""}" ${nights[i]?"":"disabled"}>${l}</button>`;
  return `<section class="hall recap" aria-label="Night recap">
    <div class="hall-head"><h2>Night recap</h2><button class="ghost" data-action="back">Back</button></div>
    ${nights.length?`<div class="recap-nav">${nav(at+1,"Earlier")}<b>${esc(nightName(nights[at][0]))}</b>${nav(at-1,"Later")}</div>
    <img id="recap-img" alt="" width="1080" height="1350">
    <button class="go" data-action="recap-share">${canShareFiles()?"Share it":"Save the picture"}</button><p class="hint" id="recap-note" role="status"></p>`
    :`<p class="hint">Finish a game and the night's recap shows up here.</p>`}
  </section>`;
}
function canShareFiles(){ try{return !!(navigator.canShare&&navigator.canShare({files:[new File(["x"],"x.png",{type:"image/png"})]}))}catch(e){return false} }
async function drawRecap(){
  const img=document.getElementById("recap-img"), nights=recapNights(); if(!img||!nights.length) return;
  const [key,games]=nights[Math.max(0,nights.findIndex(n=>n[0]===ui.night))], seq=++recapSeq, rc=nightRecap(games,rosterName);
  try{ await Promise.all([document.fonts.load("80px Lalezar","Aa0"),document.fonts.load("80px Lalezar","ورق"),document.fonts.load('700 30px "Baloo Bhaijaan 2"',"Aa0")]); }catch(e){}
  if(seq!==recapSeq) return;
  const cv=paintRecap(key,rc), show=document.getElementById("recap-img"); if(!show) return;
  show.src=cv.toDataURL("image/png");
  const top=rc.table[0];
  show.alt=`${nightName(key)}: ${rc.games} game${rc.games===1?"":"s"}. ${top.name} won ${top.w} of ${top.g}.`;
  cv.toBlob(b=>{ if(b&&seq===recapSeq) recapFile=new File([b],"wara2-"+key+".png",{type:"image/png"}); },"image/png");
}
function paintRecap(key,rc){
  const W=1080,H=1350,cv=document.createElement("canvas"); cv.width=W; cv.height=H;
  const c=cv.getContext("2d"), col={ink:"#0c2225",felt:"#123338",tile:"#19464c",line:"#2a5f66",cream:"#f6ead1",muted:"#a6c2bb",saffron:"#f4b23e",red:"#ff6047"};
  const D="Lalezar, Impact, sans-serif", B='"Baloo Bhaijaan 2", "Trebuchet MS", sans-serif';
  // shrinks text until it fits, and trims it if it still doesn't
  const put=(t,x,y,o)=>{ let z=o.size; const f=()=>{c.font=`${o.w||400} ${z}px ${o.f||D}`}; f();
    while(c.measureText(t).width>o.max&&z>o.size*.55){z-=2;f()}
    if(c.measureText(t).width>o.max){ while(t.length>1&&c.measureText(t+"…").width>o.max) t=t.slice(0,-1); t+="…"; }
    c.textAlign=o.align||"left"; if(o.shadow){c.fillStyle=o.shadow;c.fillText(t,x+5,y+5)} c.fillStyle=o.c||col.cream; c.fillText(t,x,y); };
  const box=(x,y,w,h,fill,stroke)=>{ c.beginPath(); c.roundRect(x,y,w,h,28); c.fillStyle=fill; c.fill(); if(stroke){c.strokeStyle=stroke;c.lineWidth=3;c.stroke()} };
  c.fillStyle=col.ink; c.fillRect(0,0,W,H);
  c.strokeStyle="rgba(246,234,209,.05)"; c.lineWidth=2;
  for(let y=42;y<H+42;y+=120) for(let x=0;x<W+60;x+=120){ c.strokeRect(x-26,y-26,52,52); c.save(); c.translate(x,y); c.rotate(Math.PI/4); c.strokeRect(-26,-26,52,52); c.restore(); }
  put("Wara2",70,130,{size:92,max:400,shadow:col.saffron}); put("ورق",W-70,126,{size:80,max:260,align:"right",c:col.saffron});
  put(nightName(key),70,190,{size:36,f:B,w:700,max:620,c:col.muted}); put(rc.games+" game"+(rc.games===1?"":"s"),W-70,190,{size:36,f:B,w:700,max:260,align:"right",c:col.muted});
  // winner of the night, ties included
  const t=rc.table, top=t[0], tied=t.filter(p=>p.w===top.w&&p.g===top.g);
  box(60,230,W-120,250,col.cream);
  put(tied.length>1?"Tied for the most wins":"Won the most",100,290,{size:34,f:B,w:700,max:860,c:"#4a5f5c"});
  put(tied.map(p=>p.name).join(" & "),100,395,{size:112,max:880,c:col.ink});
  put(`${top.w} of ${top.g} game${top.g===1?"":"s"}`,100,448,{size:38,f:B,w:700,max:880,c:"#4a5f5c"});
  const tiles=[rc.pair&&["Best pair",rc.pair.names.join(" & "),`won ${rc.pair.w} of ${rc.pair.g} together`],
    rc.worst&&["Worst set",rc.worst.who,`bid ${rc.worst.bid}, took ${rc.worst.tr}`],
    rc.kaboot&&["Kaboots",rc.kaboot.name,rc.kaboot.n+(rc.kaboot.n===1?" time":" times")],
    rc.queen&&["Ate the Queen",rc.queen.name,rc.queen.n+(rc.queen.n===1?" time":" times")],
    rc.tea&&["Owes the tea",rc.tea.name,`lost ${rc.tea.n} Likha game${rc.tea.n===1?"":"s"}`]].filter(Boolean).slice(0,4);
  const tw=(W-120-24)/2, th=176;
  tiles.forEach((x,i)=>{ const wide=tiles.length%2&&i===tiles.length-1, X=60+(i%2)*(tw+24), Y=506+Math.floor(i/2)*(th+22), w=wide?W-120:tw;
    box(X,Y,w,th,col.felt,col.line); put(x[0],X+32,Y+50,{size:30,f:B,w:700,max:w-64,c:x[0]==="Worst set"||x[0]==="Owes the tea"?col.red:col.saffron});
    put(x[1],X+32,Y+108,{size:56,max:w-64}); put(x[2],X+32,Y+148,{size:29,f:B,w:600,max:w-64,c:col.muted}); });
  const y0=506+Math.ceil(tiles.length/2)*(th+22)+40, room=Math.floor((H-y0-90)/62), rows=t.slice(0,room);
  rows.forEach((p,i)=>{ const y=y0+i*62+28;
    put(String(i+1),76,y,{size:44,max:60,c:col.saffron}); put(p.name,150,y,{size:38,f:B,w:700,max:560}); put(`won ${p.w} of ${p.g}`,W-76,y,{size:34,f:B,w:600,max:300,align:"right",c:col.muted});
    c.fillStyle="rgba(246,234,209,.1)"; c.fillRect(70,y+18,W-140,2); });
  put(location.host,W/2,H-38,{size:28,f:B,w:600,max:900,align:"center",c:col.muted});
  return cv;
}
async function shareRecap(){
  const note=document.getElementById("recap-note"), f=recapFile;
  if(!f){ note.textContent="The picture isn't ready yet. Try again in a second."; return; }
  if(canShareFiles()){ try{ await navigator.share({files:[f]}); return; }catch(e){ if(e.name==="AbortError") return; } }
  const a=document.createElement("a"), u=URL.createObjectURL(f); a.href=u; a.download=f.name; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),10000);
  note.textContent="Saved to your downloads. You can also press and hold the picture to save it.";
}

/* ---------- Chart ---------- */
function drawChart(){
  const box=document.getElementById("chart"); if(!box) return;
  const w=Math.max(260,box.clientWidth), h=Math.max(120,box.clientHeight);
  let series, target, n;
  if(S.game==="tarneeb"){
    const run=[[0],[0]]; S.t.rounds.forEach(r=>{run[0].push(run[0].at(-1)+r.d[0]);run[1].push(run[1].at(-1)+r.d[1])});
    series=[{name:tname(0),c:"var(--saffron)",pts:run[0]},{name:tname(1),c:"var(--ice)",pts:run[1]}];
    target=S.t.s.target; n=S.t.rounds.length;
  } else {
    const run=[[0],[0],[0],[0]]; S.l.rounds.forEach(r=>r.p.forEach((v,i)=>run[i].push(run[i].at(-1)+v)));
    if(S.l.s.partners) series=[0,1].map(k=>({name:pairName(k),c:k?"var(--ice)":"var(--saffron)",pts:run[k].map((v,j)=>v+run[k+2][j])}));
    else series=[0,1,2,3].map(i=>({name:pname(i),c:lcol(i),pts:run[i]}));
    target=S.l.s.target; n=S.l.rounds.length;
  }
  const all=series.flatMap(s=>s.pts), ymin=Math.min(0,...all), ymax=Math.max(target,...all);
  const pad={l:40,r:150,t:14,b:24};
  const X=i=>pad.l+(n?i/n:0)*(w-pad.l-pad.r), Y=v=>pad.t+(1-(v-ymin)/((ymax-ymin)||1))*(h-pad.t-pad.b);
  const raw=(ymax-ymin)/4, mag=Math.pow(10,Math.floor(Math.log10(raw||1))), step=[1,2,5,10].map(m=>m*mag).find(s=>s>=raw)||mag*10;
  let g="";
  for(let v=Math.ceil(ymin/step)*step; v<=ymax; v+=step){
    g+=`<line x1="${pad.l}" x2="${w-pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(246,234,209,${v===0?.3:.08})"/><text x="${pad.l-8}" y="${Y(v)+4}" text-anchor="end" font-size="12" fill="var(--muted)">${fmt(v)}</text>`;
  }
  g+=`<line x1="${pad.l}" x2="${w-pad.r}" y1="${Y(target)}" y2="${Y(target)}" stroke="var(--red)" stroke-dasharray="6 5" stroke-width="2"/><text x="${w-pad.r+8}" y="${Y(target)+4}" font-size="12" font-weight="700" fill="var(--red)">${S.game==="tarneeb"?"wins at":"loses at"} ${target}</text>`;
  const ticks=[...new Set([1,Math.ceil(n/2),n])].filter(x=>x>0);
  ticks.forEach(t=>{g+=`<text x="${X(t)}" y="${h-6}" text-anchor="middle" font-size="12" fill="var(--muted)">R${t}</text>`});
  const labels=series.map(s=>({s,y:Y(s.pts.at(-1))})).sort((a,b)=>a.y-b.y);
  for(let i=1;i<labels.length;i++) if(labels[i].y-labels[i-1].y<16) labels[i].y=labels[i-1].y+16;
  series.forEach(s=>{
    const d=s.pts.map((v,i)=>(i?"L":"M")+X(i).toFixed(1)+" "+Y(v).toFixed(1)).join(" ");
    g+=`<path d="${d}" fill="none" stroke="${s.c}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(n)}" cy="${Y(s.pts.at(-1))}" r="6" fill="${s.c}" stroke="var(--ink)" stroke-width="2"/>`;
  });
  labels.forEach(l=>{const nm=l.s.name.length>14?l.s.name.slice(0,13)+"…":l.s.name; g+=`<text x="${X(n)+12}" y="${l.y+4}" font-size="13" font-weight="800" fill="${l.s.c}">${esc(nm)} ${fmt(l.s.pts.at(-1))}</text>`});
  box.innerHTML=`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Running score by round" font-family="Baloo Bhaijaan 2, sans-serif">${g}</svg>`;
}

/* ---------- Render ---------- */
function render(){
  const g=S.game, m=mode(), inGame=ui.screen==="game";
  document.body.classList.toggle("m-tv",m==="tv"&&inGame);
  document.body.classList.toggle("m-remote",m==="remote"&&inGame);
  document.body.classList.toggle("at-start",!inGame);
  const app=document.getElementById("app"), pad=app.querySelector(".entry"), padTop=pad?pad.scrollTop:0;
  app.className=inGame?"":"solo";
  app.innerHTML= ui.screen==="hall"?hallView(): ui.screen==="players"?playersView(): ui.screen==="player"?profileView(): ui.screen==="recap"?recapView(): ui.screen==="start"?startView(): g==="tarneeb"?tarneebView():likhaView();
  const pad2=app.querySelector(".entry"); if(pad2) pad2.scrollTop=padTop;
  if(ui.screen==="recap") drawRecap();
  document.body.classList.toggle("many-tables",TABLES.length>1);
  document.getElementById("now").innerHTML=(TABLES.length>1?`<button class="table-tag" data-action="tables">${esc(tableName())}</button> `:"")+(inGame?(g==="tarneeb"?`<span class="gname">Tarneeb</span> <span class="ar" lang="ar">طرنيب</span>`:`<span class="gname">Likha</span> <span class="ar" lang="ar">ليخة</span>`):"");
  const G=g==="tarneeb"?S.t:S.l;
  document.getElementById("btn-undo").disabled=!G.rounds.length;
  document.getElementById("btn-hall").hidden=ui.screen==="hall";
  document.body.classList.toggle("in-game",inGame);

  renderSync();
  if(P.hview==="chart") requestAnimationFrame(drawChart);
  flash=null;
  syncWake();
}

/* ---------- Modal ---------- */
const modal=document.getElementById("modal");
function openModal(html,cls=""){
  const same=!modal.hidden&&modal.dataset.kind===cls, old=modal.firstElementChild, top=same&&old?old.scrollTop:0;
  modal.innerHTML=`<div class="sheet ${cls} ${same?"still":""}" role="dialog" aria-modal="true">${html}</div>`;
  modal.dataset.kind=cls; modal.hidden=false; modal.firstElementChild.scrollTop=top;
  const f=modal.querySelector("button.go:not(:disabled),button"); f&&f.focus({preventScroll:true});
}
function closeModal(){ if(modal.dataset.kind==="whoami"){P.askedMe=true;savePrefs()} modal.hidden=true;modal.innerHTML="";modal.dataset.kind="";ui.pickK=null;edit=null;render()}
function closeSheet(){ modal.hidden=true; modal.innerHTML=""; modal.dataset.kind=""; ui.pickK=null; edit=null; }
function go(screen,extra={}){ const prev={...ui}; ui={screen,pick:null,...extra,prev}; render(); scrollTo(0,0); }
function formError(anchor,msg){
  if(!anchor) return; let e=anchor.parentElement.querySelector(".form-err");
  if(!e){ e=document.createElement("p"); e.className="form-err"; e.setAttribute("role","alert"); anchor.insertAdjacentElement("afterend",e); }
  e.textContent=msg;
}
/* Adding a player from the seat picker, the players page or "who are you". */
document.addEventListener("submit",async ev=>{
  if(ev.target.id!=="add-player") return;
  ev.preventDefault();
  const f=ev.target, input=f.querySelector("#new-player"), name=input.value.trim(), btn=f.querySelector("button");
  if(!name) return;
  btn.disabled=true;
  try{
    const pl=await addPlayer(name);
    if(f.dataset.me){ setMe(pl.id); closeSheet(); }
    else if(f.dataset.k&&draft){
      const k=f.dataset.k, at=slotKeys(draft).find(x=>x!==k&&getSlot(draft,x)===pl.id);
      if(at) setSlot(draft,at,getSlot(draft,k));
      setSlot(draft,k,pl.id); closeSheet();
    } else input.value="";
    SFX.tap(); render();
  }catch(e){ btn.disabled=false; formError(f,e.message); }
});
function seg(label,key,opts,cur,action="set"){
  return `<div class="field"><span>${label}</span><div class="seg">${opts.map(([v,l])=>`<button data-action="${action}" data-key="${key}" data-val="${v}" class="${String(v)===String(cur)?"on":""}" aria-pressed="${String(v)===String(cur)}">${l}</button>`).join("")}</div></div>`;
}
function settingsHTML(){
  if(S.game==="tarneeb"){
    const s=S.t.s;
    return `<h2>Tarneeb rules</h2>
      ${seg("Play to","target",[31,41,51,61].map(v=>[v,v]),s.target)}
      ${seg("Bidders who make it score","mode",[["tricks","The tricks they took"],["bid","Only their bid"]],s.mode)}
      ${seg("When the bidders get set, the other team scores its tricks","opp",[[true,"Yes"],[false,"No"]],s.opp)}
      ${seg("Kaboot (bid 13 and take all 13)","kaboot",[["normal","Scores like any round"],["wins","Wins the game on the spot"]],s.kaboot)}
      <h3>Team names</h3>
      <div class="team-names">${[0,1].map(i=>`<fieldset class="t${i}"><legend>${esc(tpair(i)||"Team "+(i+1))}</legend>
        <input id="set-t${i}" data-name="t-${i}" value="${esc(S.t.teams[i])}" maxlength="30" aria-label="Team ${i+1} name">
      </fieldset>`).join("")}</div>
      <p class="hint">Rule changes apply from the next round. To change who's playing, start a new game from the menu.</p>
      <div class="row end"><button class="ghost" data-action="reset-tallies">Clear games-won tally</button><button class="go" data-action="close">Done</button></div>`;
  }
  const s=S.l.s;
  return `<h2>Likha rules</h2>
    ${seg("Game ends when someone reaches","target",[61,101,151,201].map(v=>[v,v]),s.target)}
    ${seg("Direction of play","dir",[["ccw","Counter-clockwise ↺"],["cw","Clockwise ↻"]],s.dir)}
    ${seg("Partners (players sitting across from each other)","partners",[[false,"Every player for themselves"],[true,"Partners"]],s.partners)}
    <h3>Who sits where</h3>
    <p class="hint">${(()=>{const m=seatMap();return [0,1,2,3].map(i=>SEAT_LABEL[m[i]]+": <b>"+esc(pname(i))+"</b>").join(" · ")})()}</p>
    <p class="hint">To change who's playing, start a new game from the menu. Each round is 36 points: 13 hearts, Queen of ♠ for 13, 10♦ for 10 (doubled: 26 and 20).</p>
    <div class="row end"><button class="ghost" data-action="reset-tallies">Clear wins and losses</button><button class="go" data-action="close">Done</button></div>`;
}
function screenHTML(){
  const m=mode();
  const st={live:["live","Synced. Rounds entered on any screen show up on all of them."],connecting:["connecting","Connecting to the server…"],slow:["slow","Reconnecting… Scores still save on this screen and catch up when it's back."],error:["error","Can't reach the server. Scores still save on this screen and sync when it's back."]}[syncStatus]||["",""];
  return `<h2>Screens</h2>
    ${seg("This screen shows","mode",[["both","Board and entry pad"],["tv","TV: board only"],["remote","Phone remote: entry pad only"]],m,"mode")}
    <div class="status"><span class="dot-sync ${st[0]}"></span><span>${st[1]}</span></div>
    <button class="ghost" data-action="join">Show the QR code to join</button>
    <h3>Phone as a remote</h3>
    <ol>
      <li>On the laptop plugged into the TV, open <b>${esc(location.host)}</b>, pick <b>TV: board only</b>, then Full screen.</li>
      <li>On your phone, scan the QR code on the TV and sign in. It starts as the remote on its own.</li>
      <li>Click once anywhere on the laptop page so the TV is allowed to play sounds.</li>
    </ol>
    <h3>Install on your phone</h3>
    <p class="hint">iPhone: in Safari tap Share, then Add to Home Screen. Android: in Chrome tap the menu, then Install app. It opens full screen like a normal app.</p>
    <p class="hint">Shortcuts on the laptop: U undo, C shot clock, F full screen.</p>
    <div class="row end"><button class="ghost" data-action="fullscreen">Full screen</button><button class="go" data-action="close">Done</button></div>`;
}
function menuHTML(){
  const inGame=ui.screen==="game";
  const items=[];
  if(inGame) items.push(["settings","Rules & team names"],["new","New game"]);
  if(ui.screen!=="hall") items.push(["hall","Hall of Shame"]);
  if(archiveList().length) items.push(["recap","Night recap"]);
  items.push(["tables","Tables"],["join","Invite with a QR code"]);
  if(P.me&&playerById(P.me)) items.push(["mystats","My stats"]);
  items.push(["players","Players"],["whoami",P.me&&playerById(P.me)?"Not "+meName()+"? Switch":"Who are you?"]);
  items.push(["sound",P.sound?"Turn sound off":"Turn sound on"]);
  if("vibrate" in navigator) items.push(["haptics",P.haptics?"Turn vibration off":"Turn vibration on"]);
  items.push(["screen","Screens & sync"],["logout","Sign out on this device"]);
  return `<h2>Menu</h2>${meName()?`<p class="hint">Signed in as a player: <b>${esc(meName())}</b></p>`:""}<div class="menu-list">${items.map(([a,l])=>`<button data-action="${a}">${a==="screen"?`<span class="dot-sync ${syncStatus==="local"?"":syncStatus}"></span>`:""}${l}</button>`).join("")}</div>
    <div class="row end"><button class="ghost" data-action="close">Close</button></div>`;
}
function clockHTML(){
  const names=S.game==="tarneeb"?[0,1].flatMap(i=>[tplayer(i,0),tplayer(i,1)]).filter(Boolean):[0,1,2,3].map(pname);
  return `<h2>Shot clock</h2><p class="hint">Who's taking forever?</p>
    <div class="four">${names.map(n=>`<button class="chip wide" data-action="clock-start" data-who="${esc(n)}">${esc(n)}</button>`).join("")}</div>
    ${seg("Seconds","clockDur",[[15,"15"],[30,"30"],[45,"45"],[60,"60"]],S.clockDur,"clockdur")}
    <div class="row end"><button class="ghost" data-action="close">Cancel</button></div>`;
}
function showWin(title,sub,line){
  openModal(`<p class="eyebrow">${S.game==="likha"?"Likha · ليخة":"Tarneeb · طرنيب"}</p>
    <h2>${esc(title)}</h2><p class="sub">${esc(sub)}</p>
    <div class="row"><button class="go" data-action="rematch">Rematch</button><button class="ghost" data-action="recap">Night recap</button><button class="ghost" data-action="close">Look at the board</button></div>`,"win");
  SFX.win(); confetti(220);
}

/* ---------- Shot clock (synced start/stop, counted locally) ---------- */
let seenClock=null, clockRun=null, clockTimer=null;
const clockEl=document.getElementById("clock");
function startLocalClock(c){
  clockRun={id:c.id,who:c.who,dur:c.dur,end:Date.now()+c.dur*1000,boom:false};
  clearInterval(clockTimer); clockTimer=setInterval(tickClock,200); tickClock();
}
function stopLocalClock(){clearInterval(clockTimer);clockTimer=null;clockRun=null;clockEl.hidden=true;clockEl.classList.remove("boom")}
function tickClock(){
  if(!clockRun) return;
  const left=Math.max(0,clockRun.end-Date.now()), secs=Math.ceil(left/1000);
  if(left<=0&&!clockRun.boom){
    clockRun.boom=true; SFX.buzz(); clockEl.classList.add("boom");
    setTimeout(()=>{ if(clockRun&&clockRun.boom) stopLocalClock(); },8000);
  }
  if(!clockRun.boom&&secs<=5&&secs>0&&clockRun.lastBeep!==secs){clockRun.lastBeep=secs;SFX.tick()}
  clockEl.hidden=false;
  clockEl.innerHTML=clockRun.boom
    ? `<div class="ring"><b>0</b></div><div class="clock-text"><span>Shot clock</span><strong>Time's up, ${esc(clockRun.who)}!</strong><button class="ghost" data-action="clock-stop">Dismiss</button></div>`
    : `<div class="ring" style="--p:${(left/(clockRun.dur*1000)*100).toFixed(1)}"><b>${secs}</b></div><div class="clock-text"><span>Shot clock</span><strong>${esc(clockRun.who)}</strong><button class="ghost" data-action="clock-stop">Played</button></div>`;
}
function applyClock(c,initial){
  if(!c){ if(clockRun) stopLocalClock(); return; }
  if(c.id!==seenClock){ seenClock=c.id; if(!initial&&c.state==="run") startLocalClock(c); return; }
  if(c.state==="stop"&&clockRun&&clockRun.id===c.id) stopLocalClock();
}

/* ---------- Sound ---------- */
let AC=null;
function ac(){if(!AC){try{AC=new (window.AudioContext||window.webkitAudioContext)()}catch(e){AC=null}}if(AC&&AC.state==="suspended")AC.resume().catch(()=>{});return AC}
function tone(f,t0,dur,type="triangle",vol=.16,f2){
  if(!P.sound) return; const a=ac(); if(!a) return;
  try{
    const o=a.createOscillator(),g=a.createGain(),t=a.currentTime+t0;
    o.type=type;o.frequency.setValueAtTime(f,t);if(f2)o.frequency.linearRampToValueAtTime(f2,t+dur);
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    o.connect(g).connect(a.destination);o.start(t);o.stop(t+dur+.05);
  }catch(e){}
}
const SFX={
  tap:()=>tone(700,0,.05,"square",.03),
  tick:()=>tone(1000,0,.06,"square",.06),
  point:()=>{tone(523,0,.12);tone(784,.1,.2)},
  set:()=>[392,370,349,311].forEach((f,i)=>tone(f,i*.34,i===3?1:.3,"sawtooth",.09,i===3?260:null)),
  ouch:()=>{tone(300,0,.15,"square",.08);tone(180,.14,.45,"sawtooth",.09,90)},
  buzz:()=>{tone(150,0,.9,"sawtooth",.2);tone(155,0,.9,"square",.1)},
  kaboot:()=>[523,659,784,1047,784,1047,1319].forEach((f,i)=>tone(f,i*.1,.16,"square",.07)),
  win:()=>[392,523,659,784,659,784,1047].forEach((f,i)=>tone(f,i*.14,i===6?.6:.22,"triangle",.18))
};

/* Vibration on phones that support it (Android; iPhones ignore it). */
const HAP={tap:8,tick:10,point:25,set:[60,50,60],ouch:[40,40,40],buzz:[200,100,200],kaboot:[30,30,30,30,120],win:[80,60,80,60,200]};
function hap(pat){ if(!P.haptics) return; try{navigator.vibrate&&navigator.vibrate(pat)}catch(e){} }
for(const k of Object.keys(SFX)){ const f=SFX[k]; SFX[k]=()=>{hap(HAP[k]);f()}; }

/* Keep the screen awake during a game. */
let wakeLock=null;
async function syncWake(){
  const want=ui.screen==="game"&&document.visibilityState==="visible";
  try{
    if(want&&!wakeLock&&navigator.wakeLock){ wakeLock=await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release",()=>{wakeLock=null}); }
    else if(!want&&wakeLock){ const w=wakeLock; wakeLock=null; await w.release(); }
  }catch(e){}
}
document.addEventListener("visibilitychange",syncWake);

/* ---------- Confetti (card suits) ---------- */
const fxc=document.getElementById("fx"),cx=fxc.getContext("2d");let parts=[],raf=null;
function confetti(n){
  if(matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  fxc.width=innerWidth;fxc.height=innerHeight;
  const gl=["♠","♥","♦","♣"],c=["#f6ead1","#ff6047","#ff6047","#f4b23e"];
  for(let i=0;i<n;i++)parts.push({x:Math.random()*fxc.width,y:-30-Math.random()*fxc.height*.6,vx:(Math.random()-.5)*3,vy:1.5+Math.random()*3.5,r:Math.random()*6.28,vr:(Math.random()-.5)*.15,g:gl[i%4],c:c[i%4],s:18+Math.random()*30});
  if(!raf) raf=requestAnimationFrame(loop);
}
function stopFx(){ parts=[]; }
function loop(){
  cx.clearRect(0,0,fxc.width,fxc.height);
  for(const p of parts){p.x+=p.vx;p.y+=p.vy;p.vy+=.035;p.r+=p.vr;cx.save();cx.translate(p.x,p.y);cx.rotate(p.r);cx.fillStyle=p.c;cx.font=p.s+"px serif";cx.fillText(p.g,0,0);cx.restore()}
  parts=parts.filter(p=>p.y<fxc.height+40);
  raf=parts.length?requestAnimationFrame(loop):(cx.clearRect(0,0,fxc.width,fxc.height),null);
}

/* ---------- Sync with the Wara2 server ---------- */
/* Every change is saved here first, then sent to the server, which pushes it to
   every other open screen over Server-Sent Events. The newest revision wins. */
let syncStatus="connecting", writing=false, dirty=false, wTimer=null, es=null, booted=false, backoff=1000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function toLogin(){ location.href="/login"; }
async function api(method,path,body){
  const r=await fetch(path,{method,cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  if(r.status===401){ toLogin(); throw Object.assign(new Error("Signed out"),{status:401}); }
  const data=(r.headers.get("content-type")||"").includes("json")?await r.json().catch(()=>null):null;
  if(!r.ok&&r.status!==409) throw Object.assign(new Error((data&&data.error)||"HTTP "+r.status),{status:r.status,data});
  return {status:r.status,data};
}
function renderSync(){
  for(const id of ["sync-dot","sync-dot2"]){const d=document.getElementById(id); if(d) d.className="dot-sync "+syncStatus;}
  const hint=document.getElementById("sound-hint");
  if(hint) hint.hidden=!(P.sound&&mode()==="tv"&&!(AC&&AC.state==="running"));
}
function setSync(s){ if(s===syncStatus) return; syncStatus=s; renderSync(); if(!modal.hidden&&modal.dataset.kind==="screen") openModal(screenHTML(),"screen"); }
const sendState=(id,state)=>api("PUT","/api/tables/"+encodeURIComponent(id)+"/state",{state});
function queueRemote(){ clearTimeout(wTimer); wTimer=setTimeout(()=>{wTimer=null;flush()},150); }
async function flush(){
  if(writing){dirty=true;return}
  writing=true; dirty=false; const at=TABLE;
  try{
    const {status,data}=await sendState(at,S);
    backoff=1000;
    // 409: another screen saved something newer first; take theirs.
    if(at===TABLE&&status===409&&data&&data.state&&(data.rev||0)>(S.rev||0)) applyRemote(data.state,false);
  }catch(e){
    if(e.status===404){ if(at===TABLE) tableGone(); }
    else if(e.status!==401&&at===TABLE){ dirty=true; setSync("error"); await sleep(backoff+Math.random()*500); backoff=Math.min(backoff*2,30000); }
  }
  writing=false;
  if(dirty) flush();
}
/* This table was closed somewhere else: back to Table 1. */
function tableGone(){
  if(TABLE==="main") return;
  try{localStorage.removeItem(stateKey(TABLE))}catch(e){}
  clearTimeout(wTimer); wTimer=null; dirty=false; closeSheet(); switchTable("main");
}
function applyRemote(data,initial){
  const keepGame=S.game, prevDeal=S.dealtAt;
  S=merge(data);
  // someone dealt a new game on another screen: follow them to the board
  if(!initial&&S.dealtAt&&S.dealtAt!==prevDeal&&ui.screen==="start"&&!ui.pick) ui={screen:"game",pick:null};
  // the TV is a display: it goes straight to a game that is already going
  if(mode()==="tv"&&ui.screen==="start"&&!ui.pick&&inProgress()) ui={screen:"game",pick:null};
  try{localStorage.setItem(stateKey(TABLE),JSON.stringify(S))}catch(e){}
  if(!initial&&S.fx&&S.fx.id!==seenFx) fireFx(S.fx);
  applyClock(S.clock,initial);
  // close a win screen everywhere once someone hits rematch
  if(!modal.hidden&&modal.dataset.kind==="win"){
    const G=S.game==="likha"?S.l:S.t;
    if(!G.over){modal.hidden=true;modal.innerHTML="";modal.dataset.kind=""}
  }
  if(document.activeElement&&document.activeElement.matches("input")&&keepGame===S.game&&modal.hidden) return; // don't yank a name being typed
  render();
}
async function loadArchive(){
  try{
    const {data}=await api("GET","/api/archive");
    // the server's list, plus this screen's changes it hasn't confirmed yet
    const list=(Array.isArray(data)?data:[]).filter(a=>!(a.id in PEND)).concat(Object.values(PEND).filter(Boolean));
    archiveReady=true; setArchive(list); sendPend();
    if(["hall","player","recap"].includes(ui.screen)) render();
  }catch(e){}
}
function connectEvents(){
  if(es) es.close();
  let first=true;
  es=new EventSource("/api/events?table="+encodeURIComponent(TABLE)+(P.me?"&me="+encodeURIComponent(P.me):""));
  es.addEventListener("players",ev=>{
    let list; try{list=JSON.parse(ev.data)}catch(e){return}
    if(!Array.isArray(list)) return;
    ROSTER=list; saveRoster();
    if(P.me&&!playerById(P.me)){P.me="";savePrefs()}
    maybeAskWho();
    if(document.activeElement&&document.activeElement.matches(".pl-name,#new-player")) return; // don't yank a name being typed
    if(!modal.hidden&&modal.dataset.kind==="picker"&&ui.pickK) openModal(pickerHTML(ui.pickK),"picker");
    render();
  });
  es.addEventListener("tables",ev=>{
    const had=TABLES.map(t=>t.id).join();
    try{TABLES=JSON.parse(ev.data)||[]}catch(e){return}
    if(!modal.hidden&&modal.dataset.kind==="tables") openModal(tablesHTML(),"tables");
    // this arrives after every round, so only redraw where it shows (a redraw cuts the score animation short)
    if((ui.screen==="start"||had!==TABLES.map(t=>t.id).join())&&!(document.activeElement&&document.activeElement.matches("input"))) render();
  });
  es.addEventListener("gone",()=>tableGone());
  es.addEventListener("presence",ev=>{
    try{HERE=new Set(JSON.parse(ev.data).ids||[])}catch(e){return}
    if(!modal.hidden&&modal.dataset.kind==="picker"&&ui.pickK&&!(document.activeElement&&document.activeElement.id==="new-player")) openModal(pickerHTML(ui.pickK),"picker");
    if(ui.screen==="players") render();
  });
  es.addEventListener("state",ev=>{
    let live; try{live=JSON.parse(ev.data)}catch(e){return}
    setSync("live"); backoff=1000;
    const data=live&&live.state;
    if(first){
      first=false;
      const initial=!booted; booted=true;
      if(!data){ if(!S.rev) S.rev=Date.now(); flush(); return; }   // brand-new server: give it our state
      if(initial){ seenFx=data.fx&&data.fx.id; seenClock=data.clock&&data.clock.id; }
      if((data.rev||0)>(S.rev||0)) applyRemote(data,initial);
      else if((data.rev||0)<(S.rev||0)) flush();   // this screen changed things while offline
      loadArchive();
      return;
    }
    if(data&&(data.rev||0)>(S.rev||0)) applyRemote(data,false);
  });
  es.addEventListener("archive",()=>loadArchive());
  es.onerror=()=>{
    if(es.readyState===EventSource.CLOSED){
      setSync("error");
      // The browser gave up (server down, or signed out). Check which, then retry.
      setTimeout(async()=>{ try{ await api("GET","/api/health"); await api("GET","/api/config"); connectEvents(); }catch(e){ if(e.status!==401) setTimeout(connectEvents,5000); } },3000);
    } else setSync("slow");
  };
}
async function initSync(){
  setSync("connecting");
  try{ await api("GET","/api/config"); }
  catch(e){ if(e.status===401) return; setSync("error"); setTimeout(initSync,5000); return; }
  connectEvents();
}
/* Ask once per device who's holding it (not on the TV). */
function maybeAskWho(){
  if(P.me||P.askedMe||mode()==="tv"||!ROSTER.some(p=>!p.hidden)) return;
  if(!modal.hidden) return;
  openModal(whoamiHTML(),"whoami");
}
function setMe(pid){
  P.me=pid||""; P.askedMe=true; savePrefs();
  connectEvents(); // tells the server who's online
}

/* ---------- Actions ---------- */
function undo(){
  const G=gameNow(); if(!G.rounds.length) return;
  G.rounds.pop(); SFX.tap(); showChange();
}
function rematch(){ freshGame(); S.fx=null; closeSheet(); save(); render(); }
function setSetting(key,raw){
  const G=S.game==="tarneeb"?S.t:S.l;
  let v=raw; if(key==="target") v=Number(raw); if(key==="opp"||key==="partners") v=raw==="true";
  G.s[key]=v; save(); openModal(settingsHTML(),"settings"); render();
}
function fullscreen(){
  try{
    if(document.fullscreenElement) document.exitFullscreen().catch(()=>{});
    else document.documentElement.requestFullscreen().catch(()=>{});
  }catch(e){}
}
function setMode(m){
  try{history.replaceState(null,"",m==="both"?location.pathname+location.search+"#both":"#"+m)}catch(e){location.hash=m}
  render(); openModal(screenHTML(),"screen");
}

document.addEventListener("click",ev=>{
  if(P.sound) {ac(); setTimeout(renderSync,300)}
  const el=ev.target.closest("[data-action]");
  if(!el){ if(ev.target===modal) closeModal(); return; }
  const a=el.dataset.action, v=el.dataset.v!=null?Number(el.dataset.v):null;
  // the same round form fills in the next round or, inside the sheet, fixes an old one
  const ed=el.dataset.ed&&edit, T=S.t, L=S.l, te=ed?edit.e:T.e, le=ed?edit.e:L.e;
  const filled=()=>{ SFX.tap(); if(ed){edit.sure=false;openModal(editHTML(),"edit")} else {save();render()} };
  if(modal.dataset.kind==="menu"&&modal.contains(el)&&a!=="close"){modal.hidden=true;modal.innerHTML="";modal.dataset.kind=""}
  switch(a){
    case "noop": break;
    case "menu": openModal(menuHTML(),"menu"); break;
    case "pick": ui.pick=el.dataset.g; draft=makeDraft(ui.pick); SFX.tap(); render(); scrollTo(0,0); break;
    case "shuffle": ui.fair=""; shuffleDraft(); SFX.tap(); render(); break;
    case "rtab": P.rtab=el.dataset.v2; savePrefs(); SFX.tap(); render(); scrollTo(0,0); break;
    case "haptics": P.haptics=!P.haptics; savePrefs(); hap(30); break;
    case "fair": ui.fair=fairDraft(); SFX.tap(); render(); break;
    case "toggle-rules": ui.rules=!ui.rules; SFX.tap(); render(); break;
    case "quick-deal": draft=makeDraft(S.game); startGame(); break;
    case "edit-round": openEdit(v); break;
    case "edit-save": finishEdit(false); break;
    case "edit-delete": if(edit.sure) finishEdit(true); else {edit.sure=true; openModal(editHTML(),"edit")} break;
    case "season": SEASON=el.dataset.k; SFX.tap(); { const x=document.querySelector(".season").scrollLeft; render(); const b=document.querySelector(".season"); if(b) b.scrollLeft=x; } break;
    case "tables": openModal(tablesHTML(),"tables"); break;
    case "table-go": closeSheet(); if(el.dataset.t===TABLE) render(); else switchTable(el.dataset.t); break;
    case "table-new": newTable(); break;
    case "table-close": {
      if(!el.dataset.sure){ openModal(tablesHTML(true),"tables"); break; }
      api("DELETE","/api/tables/"+encodeURIComponent(TABLE)).then(tableGone).catch(()=>{}); break;
    }
    case "join": openModal(joinHTML(),"joinsheet"); break;
    case "recap": closeSheet(); stopFx(); go("recap"); break;
    case "recap-night": ui.night=el.dataset.k; render(); scrollTo(0,0); break;
    case "recap-share": shareRecap(); break;
    case "unpick": ui.pick=null; draft=null; render(); break;
    case "dset": { let val=el.dataset.val, k=el.dataset.key; if(k==="target") val=Number(val); if(k==="opp"||k==="partners") val=val==="true"; draft.s[k]=val; SFX.tap(); render(); break; }
    case "ddice": { let n; do{n=pick(TEAM_NAMES)}while(n===draft.teams[1-v]||n===draft.teams[v]); draft.teams[v]=n; SFX.tap(); render(); break; }
    case "deal": startGame(); break;
    case "continue": ui={screen:"game",pick:null}; draft=null; SFX.tap(); render(); break;
    case "hall": go("hall"); break;
    case "hall-back": case "back": { const prev=ui.prev; ui=prev&&prev.screen?{...prev}:{screen:"start",pick:null}; render(); scrollTo(0,0); break; }
    case "players": closeSheet(); go("players"); break;
    case "profile": closeSheet(); go("player",{key:el.dataset.key}); break;
    case "mystats": go("player",{key:P.me}); break;
    case "whoami": openModal(whoamiHTML(),"whoami"); break;
    case "setme": setMe(el.dataset.pid); if(modal.dataset.kind==="whoami") closeSheet(); SFX.tap(); render(); break;
    case "notme": P.askedMe=true; savePrefs(); closeSheet(); break;
    case "pickseat": ui.pickK=el.dataset.k; openModal(pickerHTML(ui.pickK),"picker"); break;
    case "choose": {
      const k=el.dataset.k, pid=el.dataset.pid, cur=getSlot(draft,k);
      const at=slotKeys(draft).find(x=>x!==k&&getSlot(draft,x)===pid);
      if(at) setSlot(draft,at,cur); // swap seats
      ui.fair=""; setSlot(draft,k,pid); closeSheet(); SFX.tap(); render(); break;
    }
    case "clearseat": ui.fair=""; setSlot(draft,el.dataset.k,""); closeSheet(); render(); break;
    case "hide": case "unhide": {
      const pid=el.dataset.pid, hidden=a==="hide";
      api("PATCH","/api/players/"+encodeURIComponent(pid),{hidden}).then(()=>{const pl=playerById(pid); if(pl){pl.hidden=hidden;saveRoster()} render()}).catch(e=>formError(el.closest(".pl-row"),e.message));
      break;
    }
    case "logout":
      fetch("/logout",{method:"POST",credentials:"same-origin"}).catch(()=>{}).finally(async()=>{
        try{ if(window.caches){ for(const k of await caches.keys()) if(k.startsWith("wara2-")) await caches.delete(k); } }catch(e){}
        toLogin();
      });
      break;
    case "sound": P.sound=!P.sound; savePrefs(); render(); if(P.sound) SFX.point(); break;
    case "fullscreen": fullscreen(); break;
    case "screen": openModal(screenHTML(),"screen"); break;
    case "mode": setMode(el.dataset.val); break;
    case "settings": openModal(settingsHTML(),"settings"); break;
    case "close": closeModal(); break;
    case "set": setSetting(el.dataset.key,el.dataset.val); break;
    case "hview": P.hview=el.dataset.v2; savePrefs(); render(); break;
    case "reset-tallies":
      if(S.game==="tarneeb") T.wins=[0,0]; else {L.wins=[0,0,0,0];L.losses=[0,0,0,0]}
      save(); render(); break;
    case "new": ui={screen:"start",pick:null}; draft=null; closeSheet(); stopLocalClock(); render(); break;
    case "wipe-stats":
      openModal(`<h2>Wipe the Hall of Shame?</h2><p class="hint">Every finished game on record is deleted, on all synced screens. Current games are not touched. This can't be undone.</p>
        <div class="row end"><button class="ghost" data-action="close">Keep the shame</button><button class="go" data-action="wipe-confirm">Wipe it</button></div>`); break;
    case "wipe-confirm": modal.hidden=true; archiveWipe(); break;
    case "rematch": rematch(); break;
    case "undo": undo(); break;
    case "clock": openModal(clockHTML(),"clock"); break;
    case "clockdur": S.clockDur=Number(el.dataset.val); save(); openModal(clockHTML(),"clock"); break;
    case "clock-start": {
      const c={id:newId(),who:el.dataset.who,dur:S.clockDur||30,state:"run"};
      S.clock=c; seenClock=c.id; startLocalClock(c); modal.hidden=true; save(); break;
    }
    case "clock-stop":
      if(S.clock){S.clock={...S.clock,state:"stop"}; save()}
      stopLocalClock(); break;
    case "dice": {
      const other=T.teams[1-v]; let n; do{n=pick(TEAM_NAMES)}while(n===other||n===T.teams[v]);
      T.teams[v]=n; SFX.tap(); save(); render(); break;
    }
    case "t-b": te.b=v; te.p=el.dataset.p==null?null:Number(el.dataset.p); filled(); break;
    case "t-bid": te.bid=te.bid===v?null:v; filled(); break;
    case "t-tr": te.tr=v; filled(); break;
    case "t-commit": tCommit(); break;
    case "l-q": le.q=le.q===v?null:v; filled(); break;
    case "l-d": le.d=le.d===v?null:v; filled(); break;
    case "l-qd": le.qd=!le.qd; filled(); break;
    case "l-dd": le.dd=!le.dd; filled(); break;
    case "l-h": le.h[v]=Math.max(0,Math.min(13,le.h[v]+Number(el.dataset.d))); filled(); break;
    case "l-rest": { const left=13-sum(le.h); if(left>0) le.h[v]+=left; filled(); break; }
    case "l-commit": lCommit(); break;
  }
});
document.addEventListener("input",ev=>{
  const dn=ev.target.dataset&&ev.target.dataset.dname;
  if(dn&&draft){
    const p=dn.split("-");
    if(p[0]==="t") draft.teams[Number(p[1])]=ev.target.value;
    return;
  }
  const n=ev.target.dataset&&ev.target.dataset.name; if(!n) return;
  const parts=n.split("-");
  if(parts[0]==="t") S.t.teams[Number(parts[1])]=ev.target.value;
  save();
});
document.addEventListener("change",async ev=>{
  const el=ev.target;
  if(el.classList&&el.classList.contains("pl-name")){
    const pl=playerById(el.dataset.pid); if(!pl) return;
    const name=el.value.trim(); if(!name||name===pl.name){ el.value=pl.name; return; }
    try{ const {status,data}=await api("PATCH","/api/players/"+encodeURIComponent(pl.id),{name});
      if(status>=400) throw new Error(data&&data.error||"Couldn't rename");
      pl.name=data.name; saveRoster(); SFX.tap(); render();
    }catch(e){ el.value=pl.name; formError(el.closest(".pl-row"),e.message); }
    return;
  }
  if(ev.target.dataset&&ev.target.dataset.name&&modal.hidden) render();
});
document.addEventListener("keydown",ev=>{
  if(ev.key==="Escape"&&!modal.hidden){ closeModal(); return; }
  if(ev.target.matches("input")){ if(ev.key==="Enter") ev.target.blur(); return; }
  const k=ev.key.toLowerCase();
  if(k==="f") fullscreen();
  if(ui.screen!=="game") return;
  if(k==="u"&&modal.hidden) undo();
  if(k==="c"&&modal.hidden) openModal(clockHTML(),"clock");
});
addEventListener("hashchange",render);
let rz=null; addEventListener("resize",()=>{clearTimeout(rz);rz=setTimeout(()=>{if(P.hview==="chart")drawChart()},150)});

/* ---------- Boot ---------- */
loadPrefs(); loadLocalArchive(); loadPend(); loadRoster();
{ // a scanned code says which table: /?t=<id>
  const t=new URLSearchParams(location.search).get("t");
  if(t&&/^[A-Za-z0-9_-]{2,64}$/.test(t)){ P.table=t; savePrefs(); }
  if(location.search) history.replaceState(null,"",location.pathname+location.hash);
  TABLE=P.table||"main";
}
S=merge(loadLocal());
if(mode()==="tv"&&inProgress()) ui={screen:"game",pick:null};
render();
initSync();
if("serviceWorker" in navigator) addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
