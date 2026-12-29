/* Game nights and tournaments: the pages, and saving them for every screen.
   The rules are in event-logic.js. Loaded before app.js, which calls in here. */

/* ---------- Shared with every screen ---------- */
const EVKEY="wara2-events-v1";
let EVENTS={night:{rev:0,data:null},cups:{rev:0,data:null}};
function loadEvents(){ try{ const e=JSON.parse(localStorage.getItem(EVKEY)); if(e&&e.night&&e.cups) EVENTS=e; }catch(e){} }
function takeEvents(e){
  if(!e||!e.night||!e.cups) return;
  EVENTS=e; try{localStorage.setItem(EVKEY,JSON.stringify(e))}catch(x){}
  redrawEvents();
}
/* Redraw where nights and tournaments show, unless someone is typing. */
function redrawEvents(){
  if(document.activeElement&&document.activeElement.matches("input")) return;
  if(!modal.hidden&&modal.dataset.kind==="match"&&ui.match) openMatch(ui.match);
  const after=document.getElementById("after-game"); if(after) after.innerHTML=afterGame();
  if(["start","night","cup"].includes(ui.screen)) render();
}
/* Changes a night or the tournaments: fn gets a copy and edits it, or returns false to leave it.
   If another screen saved first, fn runs again on theirs. One change at a time. */
let evChain=Promise.resolve();
function changeEvents(key,fn){
  return evChain=evChain.then(async()=>{
    try{
      for(let i=0;i<5;i++){
        const cur=EVENTS[key], data=JSON.parse(JSON.stringify(cur.data||{}));
        if(fn(data)===false) return false;
        const r=await api("PUT","/api/events-state/"+key,{base:cur.rev,data});
        if(r.status===409){ EVENTS[key]=r.data; continue; }
        if(r.data.rev>EVENTS[key].rev) EVENTS[key]={rev:r.data.rev,data};
        takeEvents(EVENTS); return true;
      }
      throw new Error("Other screens kept changing it. Try again.");
    }catch(e){ note("That wasn't saved",e.status?e.message:"The server didn't answer. Check your connection and try again."); return false; }
  });
}
const note=(title,text)=>openModal(`<h2>${esc(title)}</h2><p class="hint">${esc(text)}</p><div class="row end"><button class="go" data-action="close">Ok</button></div>`,"note");
const listNames=ids=>ids.map(nameOf).join(", ");
const pairNames=p=>p.map(nameOf).join(" & ");
const count=(n,one,many=one+"s")=>`${n} ${n===1?one:many}`;
/* What nights and tournaments need to know about each game, from GAMES in games.js.
   A new game also goes in sidesOf in event-logic.js. */
const pairGames=()=>Object.keys(GAMES);
const gameLabel=g=>GAMES[g].name;
const gameCode=g=>GAMES[g].k;
const gameRules=g=>S[GAMES[g].k].s;
const gameTargets=g=>GAMES[g].targets||[]; // Trix has none: it always takes 20 rounds
const gameEnds=g=>g==="likha"?"Match ends at":"Play to";
const pairFlag=g=>!GAMES[g].pairs;
/* Seats two pairs in a setup form: teams for Tarneeb, across the table for the rest. */
function seatPairs(d,teams){
  const keys=slotKeys(d), order=keys[0].startsWith("tp")?teams.flat():[teams[0][0],teams[1][0],teams[0][1],teams[1][1]];
  keys.forEach((k,i)=>setSlot(d,k,order[i]));
}
/* Tap people on or off. */
function choosePeople(on,action,label=()=>""){
  return peopleGrid(p=>{ const is=on.includes(p.id); return `<button class="person ${is?"on":""}" data-action="${action}" data-pid="${p.id}" aria-pressed="${is}"><b>${esc(p.name)}</b><small>${onlineDot(p.id)}${label(p,is)||(p.id===P.me?"You":HERE.has(p.id)?"Online":"")}</small></button>`; });
}
const addPersonForm=()=>`<form id="add-player" class="add-row" data-event="1"><input id="new-player" maxlength="24" placeholder="Someone new" autocomplete="off" aria-label="New player's name"><button class="ghost" type="submit">Add</button></form>`;
/* Someone new was added on one of these pages: count them in. */
function addedPerson(id){ if(ui.screen==="night"&&tonight()) nightToggle(id); else if(ui.sel&&!ui.sel.includes(id)) ui.sel.push(id); }

/* ---------- Game night ---------- */
const tonight=()=>nightOn(EVENTS.night.data)?EVENTS.night.data:null;
const tonightGames=n=>nightGames(n,archiveList());
/* Everyone at a table with a game on, this one included. */
function busyNow(){
  const ids=TABLES.filter(t=>t.id!==TABLE&&t.active).flatMap(t=>t.players);
  return inProgress()?ids.concat(gameNow().players.flat()):ids;
}
function nextUp(){
  const n=tonight(); if(!n) return null;
  return nightNext(n.here,tonightGames(n),busyNow(),ratings(archiveList(),gameCode(S.game)),n.id);
}
function nightCard(){
  const n=tonight(); if(!n) return "";
  const next=nextUp(), g=S.game;
  if(!next){
    const free=n.here.filter(h=>!busyNow().includes(h.id)).length;
    return `<div class="resume"><p class="hint">Game night, ${n.here.length} here</p><p>${n.here.length<4?"You need at least four people for the next game.":`${count(free,"person is","people are")} free. The next game needs four.`}</p><button class="ghost full" data-action="night">Who's here</button></div>`;
  }
  const d=makeDraft(g), on=inProgress(); seatPairs(d,next.teams);
  return `<div class="resume quick-deal"><p class="hint">Game night, next up</p><p class="lineup">${lineup(d)}</p>
    ${next.out.length?`<p class="hint">Sitting out: ${esc(listNames(next.out))}</p>`:""}
    <button class="go" data-action="night-deal">Deal ${on?"at another table":gameLabel(g)}</button>
    ${on?"":`<div class="two"><button class="ghost" data-action="pick" data-g="${g}">Change seats</button><button class="ghost" data-action="night">Who's here</button></div>`}</div>`;
}
/* Fills the setup form with the next four, when a night is on. */
function seatTonight(d){
  const next=nextUp(); if(!next) return;
  seatPairs(d,next.teams);
  ui.fair="Next up tonight."+(next.out.length?" Sitting out: "+listNames(next.out)+".":"");
}
/* Deals the next four. If a game is still on here, they play at a free table instead. */
async function nightDeal(){
  const g=S.game, rules={...gameRules(g)}, next=nextUp(); if(!next) return render();
  stopFx(); closeSheet();
  try{
    if(inProgress()){
      TABLES=(await api("GET","/api/tables")).data;
      const free=TABLES.find(t=>t.id!==TABLE&&!t.active);
      if(!await sitAt(free?free.id:await openTable())) return;
    }
  }catch(e){ return cantDeal(e); }
  draft=makeDraft(g); draft.s=rules; seatPairs(draft,next.teams); startGame();
}
function nightTally(n){
  const games=tonightGames(n), rows=games.length?nightRecap(games,rosterName).table:[];
  if(!rows.length) return `<p class="hint">Finish a game and tonight's wins show up here.</p>`;
  return `<div class="group">${rows.map((p,i)=>`<div class="line lb-row"><span class="lb-rank">${i+1}</span><span class="line-main"><b>${esc(p.name)}</b></span><span class="lb-wins"><b>${p.w}</b><small>of ${p.g}</small></span></div>`).join("")}</div>`;
}
function nightView(){
  const n=tonight();
  if(!n){
    const sel=ui.sel||(ui.sel=visiblePlayers().filter(p=>HERE.has(p.id)||p.id===P.me).map(p=>p.id));
    return `<section class="page setup" aria-label="Start a game night">${pageHead("Game night",{back:true})}
      <p class="hint">Tap everyone who's here. After each game the app picks the next four, starting with whoever sat out.</p>
      ${choosePeople(sel,"sel")}${addPersonForm()}
      <div class="dock"><button class="go" data-action="night-start" ${sel.length<4?"disabled":""}>${sel.length<4?`Pick ${4-sel.length} more`:`Start with ${sel.length} people`}</button></div></section>`;
  }
  const here=n.here.map(h=>h.id), games=tonightGames(n), busy=busyNow();
  const wait=Object.fromEntries(nightQueue(n.here,games,n.id).map(x=>[x.id,x.g]));
  return `<section class="page wide" aria-label="Game night">${pageHead("Game night",{back:true})}
    <div class="cols"><div>${inProgress()?`<button class="go" data-action="continue">Back to the game</button>`:""}${!inProgress()||nextUp()?nightCard():""}
      <div class="sec-head"><h3>Tonight's wins</h3><small>${count(games.length,"game")}</small></div>${nightTally(n)}</div>
    <div><div class="sec-head"><h3>Who's here</h3><small>${here.length} people</small></div>
      <p class="hint">Tap when someone arrives, leaves or takes a break.</p>
      ${choosePeople(here,"night-toggle",(p,is)=>is?(busy.includes(p.id)?"Playing now":"Played "+wait[p.id]):"")}${addPersonForm()}
      <button class="ghost danger ${ui.sure?"sure":""}" data-action="night-end">${ui.sure?"Tap again to end the night":"End the night"}</button></div></div></section>`;
}
function nightToggle(id){
  return changeEvents("night",n=>{
    if(!nightOn(n)) return false;
    if(n.here.some(h=>h.id===id)) n.here=n.here.filter(h=>h.id!==id); else n.here.push({id,at:Date.now()});
  });
}

/* ---------- Tournaments ---------- */
const cupList=()=>(EVENTS.cups.data||{}).list||[];
/* The one being played: not ended, and still shown on the night it was won. */
function cupNow(){
  const c=cupList().at(-1); if(!c||c.end) return null;
  const b=cupBoard(c,archiveList()); if(b.champ==null) return c;
  const last=Math.max(c.at,...archiveList().filter(a=>a.cup&&a.cup.id===c.id).map(a=>a.at));
  return nightKey(last)===nightKey(Date.now())?c:null;
}
const cupById=id=>cupList().find(c=>c.id===id)||null;
const KIND={ko:"Knockout",rr:"Round robin"};
const cupMatches=b=>b.rounds.flatMap(r=>r.matches.map(m=>({...m,round:r.name}))).filter(m=>!m.bye);
const liveAt=(c,m)=>TABLES.find(t=>t.active&&t.cup&&t.cup.id===c.id&&t.cup.m===m.id)||(S.cup&&S.cup.id===c.id&&S.cup.m===m.id&&inProgress()?{id:TABLE,name:tableName(),rounds:gameNow().rounds.length}:null);
const ready=m=>m.w==null&&m.a!=null&&m.b!=null;
/* The next match nobody is busy for. */
function nextMatch(c,b){
  const busy=busyNow();
  return cupMatches(b).find(m=>ready(m)&&!liveAt(c,m)&&![...c.teams[m.a].p,...c.teams[m.b].p].some(id=>busy.includes(id)))||null;
}
const versus=(c,m)=>`<p class="lineup"><span class="c0">${esc(pairNames(c.teams[m.a].p))}</span><span class="c1">${esc(pairNames(c.teams[m.b].p))}</span></p>`;
function cupCard(where){
  const c=cupNow(); if(!c) return "";
  const b=cupBoard(c,archiveList()), open=where==="start"?`<button class="ghost full" data-action="cup">See the tournament</button>`:"";
  if(b.champ!=null) return `<div class="resume champ"><p>Tournament winners</p><h2>${esc(pairNames(c.teams[b.champ].p))}</h2>${where==="start"?`<div class="two"><button class="ghost" data-action="cup">See results</button><button class="ghost" data-action="cup-done">Done</button></div>`:""}</div>`;
  const m=nextMatch(c,b);
  if(!m) return where==="start"?`<div class="resume"><p class="hint">Tournament</p><p>The next match is waiting for a game to finish.</p>${open}</div>`:"";
  return `<div class="resume quick-deal"><p class="hint">Tournament, ${esc(matchName(c,m))}</p>${versus(c,m)}<button class="go" data-action="match-next" data-m="${m.id}">Deal ${gameLabel(c.g)}</button>${open}</div>`;
}
const matchName=(c,m)=>c.kind==="rr"?m.round.toLowerCase():m.round==="Final"?"final":m.round.replace(/s$/,"").toLowerCase();
function matchCard(c,m){
  const live=liveAt(c,m), side=(t,i)=>`<span class="${m.w!=null?(m.w===t?"won":"lost"):""}"><b>${t==null?"To be decided":esc(pairNames(c.teams[t].p))}</b>${m.score?`<i>${fmt(m.score[i])}</i>`:""}</span>`;
  const state=m.walk?"Not played":live?`${esc(live.name)}, round ${live.rounds+1}`:ready(m)&&!c.end?"Ready to play":"";
  return `<button class="match ${live?"live":ready(m)&&!c.end?"ready":""}" data-action="match" data-m="${m.id}" ${m.a==null||m.b==null?"disabled":""}>${side(m.a,0)}${side(m.b,1)}${state?`<small>${state}</small>`:""}</button>`;
}
function cupView(){
  const c=ui.cupId?cupById(ui.cupId):cupNow(); if(!c) return cupSetup();
  const b=cupBoard(c,archiveList()), now=!ui.cupId&&!c.end, old=c.end||ui.cupId;
  const table=b.table?`<div class="group scroll"><table class="standings"><thead><tr><th>Team</th><th>Played</th><th>Won</th><th>Points</th></tr></thead><tbody>${b.table.map(r=>`<tr><td>${esc(pairNames(c.teams[r.i].p))}</td><td>${r.g}</td><td>${r.w}</td><td class="${r.diff>0?"pos":r.diff<0?"negv":""}">${sgn(r.diff)}</td></tr>`).join("")}</tbody></table></div><p class="hint small">Level on wins? The higher point difference goes first.</p>`:"";
  const rounds=`<div class="bracket ${c.kind}">${b.rounds.map(r=>{ const ms=r.matches.filter(m=>!m.bye), byes=r.matches.filter(m=>m.bye);
    return `<section><h3>${r.name}</h3><div class="b-col">${ms.map(m=>matchCard(c,m)).join("")}</div>${byes.length?`<p class="hint small">Straight to the next round: ${byes.map(m=>esc(pairNames(c.teams[m.w].p))).join(", ")}</p>`:""}</section>`; }).join("")}</div>`;
  const won=old?(b.champ!=null?`<div class="resume champ"><p>Tournament winners</p><h2>${esc(pairNames(c.teams[b.champ].p))}</h2></div>`:`<p class="hint">This one ended before there was a winner.</p>`):cupCard("cup");
  return `<section class="page wide cup" aria-label="Tournament">${pageHead("Tournament",{back:true})}
    <p class="hint">${KIND[c.kind]}, ${count(c.teams.length,"team")}, ${gameLabel(c.g)}${c.s.target?" to "+c.s.target:""}</p>
    ${won}${table}${rounds}
    ${!now?"":b.champ!=null?`<button class="ghost full" data-action="cup-done">Done</button>`:`<button class="ghost danger ${ui.sure?"sure":""}" data-action="cup-end">${ui.sure?"Tap again to end the tournament":"End the tournament early"}</button>`}</section>`;
}
/* Setting one up: who's in, then the pairs. */
function cupDraft(){
  if(!ui.cup){ const n=tonight(); ui.sel=n?n.here.map(h=>h.id):[]; ui.cup={kind:"ko",g:pairGames().includes(S.game)?S.game:"tarneeb",pairs:null}; ui.cup.target=gameRules(ui.cup.g).target; }
  return ui.cup;
}
function cupSetup(){
  const d=cupDraft(), n=ui.sel.length, t=n/2, max=d.kind==="ko"?KO_MAX:RR_MAX;
  if(d.pairs){
    return `<section class="page setup" aria-label="Pairs"><div class="page-head">${iconBtn("cup-unpair","back","Back to who's in")}<h2>Pairs</h2></div>
      <p class="hint">Tap two people to swap them.</p>
      <div class="pairs">${d.pairs.map(p=>`<div>${p.map(id=>`<button class="person ${ui.swap===id?"on":""}" data-action="cup-swap" data-pid="${id}" aria-pressed="${ui.swap===id}"><b>${esc(nameOf(id))}</b></button>`).join("")}</div>`).join("")}</div>
      <div class="two"><button class="ghost" data-action="cup-fair">Even pairs</button><button class="ghost" data-action="cup-shuffle">Shuffle</button></div>
      <div class="dock"><p class="msg">${KIND[d.kind]}, ${count(matchCount(d.kind,d.pairs.length),"game")}. The draw is random.</p><button class="go" data-action="cup-start">Start the tournament</button></div></section>`;
  }
  const say=n<6?`Pick at least six people`:n%2?"Teams are pairs, so add or remove one":t>max?`${max} teams at most`:"";
  const past=cupList().filter(c=>c!==cupNow()).slice().reverse();
  return `<section class="page setup" aria-label="Set up a tournament">${pageHead("Tournament",{back:true})}
    ${seg("Format","kind",[["ko","Knockout"],["rr","Round robin"]],d.kind,"cup-set")}
    <p class="hint">${d.kind==="ko"?"Lose once and you're out.":"Every team plays every other team once. Most wins takes it."}</p>
    ${seg("Game","g",pairGames().map(g=>[g,gameLabel(g)]),d.g,"cup-set")}
    ${gameTargets(d.g).length?seg(gameEnds(d.g),"target",gameTargets(d.g).map(v=>[v,v]),d.target,"cup-set"):`<p class="hint">A Trix match is 20 rounds.</p>`}
    <div class="sec-head"><h3>Who's in</h3><small>${count(n,"person","people")}</small></div>
    ${choosePeople(ui.sel,"sel")}${addPersonForm()}
    ${past.length?`<details><summary>Past tournaments (${past.length})</summary><div class="group">${past.map(c=>{const w=cupBoard(c,archiveList()).champ; return `<button class="line" data-action="cup-past" data-id="${esc(c.id)}"><span class="line-main"><b>${w!=null?esc(pairNames(c.teams[w].p)):"No winner"}</b><small>${esc(nightName(nightKey(c.at)))}, ${KIND[c.kind].toLowerCase()}, ${gameLabel(c.g)}</small></span><span class="line-end">${ICON.next}</span></button>`}).join("")}</div></details>`:""}
    <div class="dock"><button class="go" data-action="cup-pair" ${say?"disabled":""}>${say||`Make ${t} pairs`}</button></div></section>`;
}
const shuffled=a=>{ a=a.slice(); for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]} return a; };
const cupPairs=how=>how==="fair"?fairPairs(shuffled(ui.sel),ratings(archiveList(),gameCode(ui.cup.g))):(l=>Array.from({length:l.length/2},(_,i)=>[l[2*i],l[2*i+1]]))(shuffled(ui.sel));
async function cupStart(){
  const d=ui.cup, names=shuffled(TEAM_NAMES), s={...gameRules(d.g),target:d.target,...(pairFlag(d.g)?{partners:true}:{})};
  const cup={id:newId(),at:Date.now(),end:null,g:d.g,kind:d.kind,s,walk:{},teams:shuffled(d.pairs).map((p,i)=>({n:names[i%names.length],p}))};
  const ok=await changeEvents("cups",x=>{ x.list=(x.list||[]); const last=x.list.at(-1); if(last&&!last.end) last.end=Date.now(); x.list=x.list.concat(cup).slice(-40); });
  if(ok){ ui={screen:"cup",pick:null,prev:{screen:"start",pick:null}}; SFX.point(); render(); scrollTo(0,0); }
}
/* One match: deal it at a table, go and watch it, or give it to a team that got a no-show. */
function openMatch(id){
  const c=ui.cupId?cupById(ui.cupId):cupNow(); if(!c) return closeSheet();
  const m=cupMatches(cupBoard(c,archiveList())).find(x=>x.id===id); if(!m||m.a==null||m.b==null) return closeSheet();
  ui.match=id;
  const live=liveAt(c,m), playing=busyNow(), who=[...c.teams[m.a].p,...c.teams[m.b].p].filter(x=>playing.includes(x)), over=c.end||ui.cupId;
  const free=[...TABLES.filter(t=>t.id===TABLE?!inProgress():!t.active)].sort((a,b)=>(b.id===TABLE)-(a.id===TABLE));
  let body="";
  if(live) body=`<p class="hint">Being played at ${esc(live.name)}.</p><button class="go" data-action="match-go" data-t="${esc(live.id)}">Go to ${esc(live.name)}</button>`;
  else if(m.w!=null) body=`<p>${esc(pairNames(c.teams[m.w].p))} won${m.score?` ${fmt(m.score[m.w===m.a?0:1])} to ${fmt(m.score[m.w===m.a?1:0])}`:" without playing"}.</p>${m.walk&&!over?`<button class="ghost full" data-action="match-walk" data-m="${id}">Undo that</button>`:""}`;
  else if(!over) body=`${who.length?`<p class="warnline">Still playing: ${esc(listNames(who))}</p>`:`${free.map((t,i)=>`<button class="${i?"ghost full":"go"}" data-action="match-deal" data-m="${id}" data-t="${esc(t.id)}">Deal at ${esc(t.name)}</button>`).join("")}<button class="${free.length?"ghost full":"go"}" data-action="match-deal" data-m="${id}" data-t="">Open another table</button>`}
    <h4>Someone didn't show up?</h4>${[m.a,m.b].map(t=>`<button class="ghost full wrap" data-action="match-walk" data-m="${id}" data-w="${t}">${esc(pairNames(c.teams[t].p))} win the match</button>`).join("")}`;
  openModal(`<div class="sheet-head"><h2>${esc(m.round)}</h2><button class="ghost sm" data-action="close">Done</button></div>${versus(c,m)}${body}`,"match");
}
const cantDeal=e=>note("Couldn't deal",e.status?e.message:"The server didn't answer. Check your connection and try again.");
/* Opens another table and returns its id. */
async function openTable(){
  const {data}=await api("POST","/api/tables",{});
  if(!TABLES.some(t=>t.id===data.id)) TABLES.push({...data,active:false,players:[],rounds:0});
  return data.id;
}
/* Moves this screen to a table to deal there. False if a game has just started on it. */
async function sitAt(tid){
  if(tid!==TABLE) switchTable(tid);
  const {data}=await api("GET","/api/tables/"+encodeURIComponent(tid)+"/state");
  if(data&&data.state&&(data.rev||0)>(S.rev||0)) S=merge(data.state);
  if(!inProgress()) return true;
  note("That table is taken","A game just started there. Pick another table."); return false;
}
async function dealMatch(mid,tid){
  const c=cupNow(), m=c&&cupMatches(cupBoard(c,archiveList())).find(x=>x.id===mid); if(!m||!ready(m)) return;
  try{
    TABLES=(await api("GET","/api/tables")).data; // someone may have dealt it a second ago
    const on=liveAt(c,m); if(on) return note("Already being played","This match is on at "+on.name+".");
    if(!tid) tid=await openTable();
    closeSheet(); if(!await sitAt(tid)) return;
    draft=makeDraft(c.g); draft.s={...draft.s,...c.s}; seatPairs(draft,[c.teams[m.a].p,c.teams[m.b].p]);
    if(draft.teams) draft.teams=[c.teams[m.a].n,c.teams[m.b].n];
    draft.cup={id:c.id,m:mid}; startGame();
  }catch(e){ cantDeal(e); }
}

/* ---------- Where they show up elsewhere ---------- */
const eventCard=()=>cupCard("start")||nightCard();
/* Under "New game": the way in. */
function eventLines(){
  const n=tonight(), c=cupNow(), line=(a,l,sub)=>`<button class="line" data-action="${a}"><span class="line-main"><b>${l}</b><small>${sub}</small></span><span class="line-end">${ICON.next}</span></button>`;
  let sub="Pick who's here and take turns fairly";
  if(n){ const top=tonightGames(n).length?nightRecap(tonightGames(n),rosterName).table[0]:null; sub=`${n.here.length} here${top&&top.w?`, ${esc(top.name)} has won ${top.w}`:""}`; }
  return `<div class="group">${line("night","Game night",sub)}${line("cup","Tournament",c?`${KIND[c.kind]}, ${count(c.teams.length,"team")}`:"Knockout or round robin")}</div>`;
}
/* The buttons after a game. Outside a night or a tournament it's just the rematch. */
function afterGame(){
  const c=S.cup&&cupNow();
  if(c&&c.id===S.cup.id) return `<button class="go" data-action="cup">Back to the tournament</button>`;
  const next=nextUp();
  if(next) return `<p class="next-up"><b>Next up</b> ${esc(next.teams.map(pairNames).join(" vs "))}${next.out.length?`<br>Sitting out: ${esc(listNames(next.out))}`:""}</p>
    <button class="go" data-action="night-deal">Deal next game</button><div class="two"><button class="ghost" data-action="night-next">Change players</button><button class="ghost" data-action="rematch">Rematch</button></div>`;
  return `<button class="go" data-action="rematch">Rematch</button>`;
}
/* The TV leaves these pages when someone deals at its table, except a bracket that covers several tables. */
const followsDeal=()=>mode()==="tv"&&(ui.screen==="night"||(ui.screen==="cup"&&TABLES.length<2));
const eventMenu=()=>`<div class="group">${[["night","Game night"],["cup","Tournament"]].map(([a,l])=>`<button class="line" data-action="${a}"><span class="line-main"><b>${l}</b></span></button>`).join("")}</div>`;

function eventAction(a,el){
  const page=(s,x)=>{ closeSheet(); stopFx(); go(s,x); }, sure=()=>{ if(ui.sure) return true; ui.sure=true; render(); return false; };
  const id=el.dataset.pid, home=()=>{ closeSheet(); stopFx(); atBoard=false; ui={screen:"start",pick:null}; render(); scrollTo(0,0); };
  switch(a){
    case "night": if(ui.screen!=="night") page("night"); break;
    case "sel": { const i=ui.sel.indexOf(id); if(i<0) ui.sel.push(id); else ui.sel.splice(i,1); SFX.tap(); render(); break; }
    case "night-start": {
      const at=Date.now(), here=ui.sel.map(x=>({id:x,at}));
      changeEvents("night",n=>{ if(nightOn(n)) return false; for(const k of Object.keys(n)) delete n[k]; Object.assign(n,{id:newId(),at,end:null,here}); }).then(ok=>{ if(ok){ SFX.point(); home(); } });
      break;
    }
    case "night-toggle": SFX.tap(); nightToggle(id); break;
    case "night-end": if(sure()) changeEvents("night",n=>{ n.end=Date.now(); }).then(ok=>{ if(ok){ if(archiveList().length) go("recap",{prev:null}); else home(); } }); break;
    case "night-next": home(); break;
    case "night-deal": nightDeal(); break;
    case "cup": if(!inProgress()) atBoard=false; page("cup"); break;
    case "cup-past": page("cup",{cupId:el.dataset.id}); break;
    case "cup-set": {
      const k=el.dataset.key, v=el.dataset.val; ui.cup[k]=k==="target"?Number(v):v;
      if(k==="g"&&!gameTargets(v).includes(ui.cup.target)) ui.cup.target=gameRules(v).target;
      SFX.tap(); render(); break;
    }
    case "cup-pair": case "cup-fair": case "cup-shuffle": ui.cup.pairs=cupPairs(a==="cup-shuffle"?"":"fair"); ui.swap=null; SFX.tap(); render(); if(a==="cup-pair") scrollTo(0,0); break;
    case "cup-unpair": ui.cup.pairs=null; render(); break;
    case "cup-swap":
      if(ui.swap&&ui.swap!==id) { const s=ui.swap; ui.cup.pairs=ui.cup.pairs.map(p=>p.map(x=>x===s?id:x===id?s:x)); ui.swap=null; }
      else ui.swap=ui.swap===id?null:id;
      SFX.tap(); render(); break;
    case "cup-start": el.disabled=true; cupStart(); break;
    case "cup-end": if(!sure()) break; // falls through
    case "cup-done": { const c=cupNow(); if(c) changeEvents("cups",x=>{ const y=(x.list||[]).find(q=>q.id===c.id); if(!y||y.end) return false; y.end=Date.now(); }).then(ok=>{ if(ok) home(); }); break; }
    case "match": openMatch(el.dataset.m); break;
    case "match-next": if(inProgress()||TABLES.length>1) openMatch(el.dataset.m); else dealMatch(el.dataset.m,TABLE); break;
    case "match-deal": el.disabled=true; dealMatch(el.dataset.m,el.dataset.t); break;
    case "match-go": closeSheet(); if(el.dataset.t!==TABLE) switchTable(el.dataset.t); ui={screen:"game",pick:null}; render(); scrollTo(0,0); break;
    case "match-walk": {
      const c=cupNow(), m=el.dataset.m, w=el.dataset.w; if(!c) break;
      closeSheet(); changeEvents("cups",x=>{ const y=(x.list||[]).find(q=>q.id===c.id); if(!y) return false; y.walk=y.walk||{}; if(w==null) delete y.walk[m]; else y.walk[m]=Number(w); }); break;
    }
  }
}
