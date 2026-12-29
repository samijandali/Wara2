/* The games Wara2 can score, and the screens for Tarneeb 400 and Trix.
   Loaded before app.js: functions here use app.js helpers, but only once called.

   Each entry in GAMES has: k (its letter in the saved state and in finished games),
   its names, pairs (true when seats are stored by team), and what app.js needs to
   score, show and set up the game. */

const SUITS=["♠","♥","♦","♣"], suitTxt=i=>SUITS[i]+"&#xFE0E;";
const dirRule=(d,seg,a)=>seg("Direction of play","dir",[["ccw","Counter-clockwise ↺"],["cw","Clockwise ↻"]],d.dir,a);

const GAMES={
  tarneeb:{k:"t",name:"Tarneeb",ar:"طرنيب",pairs:true,targets:[31,41,51,61],sub:()=>"First to "+S.t.s.target,now:()=>"first to "+S.t.s.target,
    blank:()=>({b:null,p:null,bid:null,tr:null}),
    round:(e,G)=>tRound(e,G.s),entryOf:tEntryOf,outcome:tOutcome,sum:tSum,
    fields:(e,ed)=>tFields(e,ed),view:()=>tarneebView(),
    names:()=>[tname(0),tname(1)],col:i=>PCOL[i],who:()=>[0,1].flatMap(i=>[tplayer(i,0),tplayer(i,1)]).filter(Boolean),
    kind:r=>r.tr<r.bid?"set":r.tr===13?"kaboot":"point",
    winText:o=>{ const t=tTotals(); return {title:tname(o.w)+" wins",sub:tpair(o.w)+(tpair(o.w)?" · ":"")+fmt(t[o.w])+" to "+fmt(t[1-o.w])}; },
    record:(G,over)=>({teams:[tname(0),tname(1)],players:G.players.map(p=>p.map(nameOf)),w:over.w}),
    sides:o=>({win:[o.w],lose:[]}),
    series:()=>({target:S.t.s.target,label:"wins at",list:[0,1].map(i=>({name:tname(i),c:PCOL[i],pts:runOf(S.t.rounds.map(r=>r.d[i]))}))})},

  likha:{k:"l",name:"Likha",ar:"ليخة",targets:[61,101,151,201],sub:()=>"Ends at "+S.l.s.target,now:()=>"ends at "+S.l.s.target+", lowest wins",
    blank:()=>({q:null,qd:false,d:null,dd:false,h:[0,0,0,0]}),
    round:e=>lRound(e),entryOf:lEntryOf,outcome:lOutcome,sum:lSum,
    fields:(e,ed)=>lFields(e,ed),view:()=>likhaView(),
    names:()=>[0,1,2,3].map(pname),col:i=>lcol(i),who:()=>[0,1,2,3].map(pname),
    kind:r=>r.q===r.d||r.qd||r.dd?"ouch":"point",
    winText:o=>o.partners?{title:pairName(o.win)+" win",sub:o.tt[o.win]+" to "+o.tt[o.lose]}:{title:pname(o.win)+" wins",sub:pname(o.lose)+" crossed "+S.l.s.target+" with "+lTotals()[o.lose]},
    record:(G,over)=>({players:[0,1,2,3].map(pname),over,partners:G.s.partners}),
    sides:likhaSides,
    series:()=>({target:S.l.s.target,label:"loses at",list:fourSeries(S.l,pname,lcol)})},

  tarneeb400:{k:"f",name:"Tarneeb 400",ar:"أربعمية",pairs:true,targets:[31,41,51,61],sub:()=>"Bid for yourself",now:()=>"first to "+S.f.s.target,
    blank:()=>({b:[null,null,null,null],m:[true,true,true,true]}),
    round:(e,G,k)=>fRound(e,G.s,fSum(G.rounds.slice(0,k))),entryOf:fEntryOf,outcome:fOutcome,sum:fSum,replay:fReplay,
    fields:(e,ed)=>fFields(e,ed),view:()=>f400View(),
    names:()=>[0,1,2,3].map(fname),col:i=>fcol(i),who:()=>[0,1,2,3].map(fname),
    kind:r=>r.m.includes(false)?"set":r.b.some(v=>v>=9)?"kaboot":"point",
    winText:o=>{ const t=fSum(S.f.rounds), i=o.w*2; return {title:fpair(o.w)+" win",sub:`${fname(i)} ${fmt(t[i])}, ${fname(i+1)} ${fmt(t[i+1])}`}; },
    record:(G,over)=>({teams:[fpair(0),fpair(1)],players:G.players.map(p=>p.map(nameOf)),w:over.w}),
    sides:o=>({win:[o.w],lose:[]}),
    series:()=>({target:S.f.s.target,label:"wins at",list:[0,1,2,3].map(i=>({name:fname(i),c:fcol(i),dash:i%2,pts:runOf(S.f.rounds.map(r=>r.d[i]))}))}),
    line:s=>["To "+s.target,"partner above 0",s.miss==="bid"?"a missed bid loses the bid":"a missed bid loses what it's worth"].join(" · "),
    rules:(s,a)=>`${seg("Play to","target",[31,41,51,61].map(v=>[v,v]),s.target,a)}
      ${seg("A missed bid loses","miss",[["worth","What it's worth"],["bid","Only the bid"]],s.miss,a)}`,
    hint:"Hearts are always trump. Bids of 2 to 4 are worth the bid, 5 to 8 double, 9 is worth 27, and 10 or more is worth 40. From 30 points, a 5 or 6 counts single. The four bids have to add up to 11, or 12, 13 and 14 once someone has 30, 40 and 50."},

  trix:{k:"x",name:"Trix",ar:"تركس",sub:()=>"4 kingdoms, 20 rounds",now:()=>"20 rounds, highest wins",
    blank:xBlank,
    round:e=>xRound(e),entryOf:xEntryOf,outcome:xOutcome,sum:xSum,
    // a new first king moves every kingdom along with it
    put:(rounds,k,r)=>{ const by=r.k-rounds[k].k; rounds[k]=r; if(by) rounds.forEach((x,i)=>{ if(i!==k) x.k=(x.k+by+4)%4; }); },
    fields:(e,ed)=>xFields(e,ed),view:()=>trixView(),
    names:()=>[0,1,2,3].map(xname),col:i=>xcol(i),who:()=>[0,1,2,3].map(xname),
    kind:r=>(r.kb!=null&&r.kb!==r.kt)||(r.qb||[]).some((v,i)=>v!=null&&v!==r.qt[i])?"ouch":"point",
    winText:o=>{ const t=xSum(S.x.rounds);
      if(!o.win.length) return {title:"It's a draw",sub:o.tt[0]+" each"};
      if(o.partners) return {title:xpair(o.win[0])+" win",sub:fmt(o.tt[o.win[0]])+" to "+fmt(o.tt[1-o.win[0]])};
      return {title:o.win.map(xname).join(" & ")+(o.win.length>1?" win":" wins"),sub:"with "+fmt(t[o.win[0]])+" points"}; },
    record:(G,over)=>({players:[0,1,2,3].map(xname),over,partners:G.s.partners}),
    sides:o=>o,
    series:()=>({list:fourSeries(S.x,xname,xcol)}),
    line:s=>["Highest score wins",s.dbl?"doubling on":"no doubling",s.partners?"partners":"everyone for themselves",s.dir==="cw"?"clockwise":"counter-clockwise"].join(" · "),
    rules:(s,a)=>`${seg("King of ♥ and Queens can be doubled","dbl",[[true,"Yes"],[false,"No"]],s.dbl,a)}
      ${seg("Partners (across the table)","partners",[[false,"No"],[true,"Yes"]],s.partners,a)}${dirRule(s,seg,a)}`,
    hint:"King of ♥ −75, each Queen −25, each diamond −10, each trick −15. Trix pays 200, 150, 100 and 50 in the order people finish. A doubled card costs whoever takes it twice as much, and the player who showed it gets its plain value."}
};
const gameOf=k=>Object.values(GAMES).find(g=>g.k===k)||{name:"Game"};
const def=()=>GAMES[S.game];
const runOf=a=>a.reduce((r,v)=>(r.push(r.at(-1)+v),r),[0]);
function fourSeries(G,name,col){
  const run=[0,1,2,3].map(i=>runOf(G.rounds.map(r=>r.p[i])));
  return G.s.partners?[0,1].map(k=>({name:name(k)+" & "+name(k+2),c:PCOL[k],pts:run[k].map((v,j)=>v+run[k+2][j])})):[0,1,2,3].map(i=>({name:name(i),c:col(i),pts:run[i]}));
}
/* A rule tapped on a settings page, back from text to its real type. */
const ruleVal=(k,v)=>k==="target"?Number(v):["opp","partners","dbl"].includes(k)?v==="true":v;

/* ---------- Tarneeb 400 ---------- */
const fname=i=>nameOf(S.f.players[i>>1][i%2])||"Player "+(i+1);
const fpair=t=>fname(t*2)+" & "+fname(t*2+1);
const fcol=i=>PCOL[i>>1];
/* Someone is there but can't win until their partner is above zero. */
function fWaiting(t){
  const i=[0,1,2,3].find(i=>t[i]>=S.f.s.target&&t[i^1]<=0);
  return S.f.over||i==null?"":`${esc(fname(i))} has ${t[i]}, but ${esc(fname(i^1))} has to be above 0 to win.`;
}
function f400View(){
  const F=S.f, t=fSum(F.rounds), n=F.rounds.length, hi=Math.max(...t);
  const lead=i=>F.over?F.over.w===i>>1:n>0&&t[i]===hi;
  if(mode()==="remote") return phoneView(`<div class="quad">${[0,1,2,3].map(i=>`<article class="${lead(i)?"lead":""}" style="--c:${fcol(i)}"><h3>${esc(fname(i))}</h3><b class="${t[i]<0?"neg":""} ${bump("f",i)}">${fmt(t[i])}</b></article>`).join("")}</div>`,fEntry(),fCards(),n,!!F.over);
  const one=i=>`<div><h4>${esc(fname(i))}</h4><div class="tm-score"><b class="${t[i]<0?"neg":""} ${bump("f",i)}">${fmt(t[i])}</b>${floatEl("f",i)}</div>
      <p class="tm-meta"><span>Made <b>${F.rounds.filter(r=>r.m[i]).length}</b> of ${n}</span></p></div>`;
  const wait=fWaiting(t), team=k=>{ const on=F.over?F.over.w===k:n>0&&Math.max(t[k*2],t[k*2+1])===hi&&Math.max(t[2-k*2],t[3-k*2])<hi;
    return `<article class="team t${k} ${on?"lead":""}"><div class="duo">${one(k*2)}${one(k*2+1)}</div>
      <p class="tm-meta"><span>${F.over?(on?"Winners":""):`<b>${Math.max(0,F.s.target-Math.max(t[k*2],t[k*2+1]))}</b> to go`}</span><span>Games won <b>${F.wins[k]}</b></span></p></article>`; };
  const run=[0,0,0,0];
  const rows=F.rounds.map((r,k)=>`<tr data-action="edit-round" data-v="${k}"><td>${k+1}</td>${r.d.map((v,i)=>{run[i]+=v; return `<td class="${v<0?"negv":""}">${sgn(v)}<small>${fmt(run[i])}</small><small>bid ${r.b[i]}</small></td>`}).join("")}${editCell(k)}</tr>`).reverse().join("");
  return boardView("Tarneeb 400 scores",`<div><div class="teams">${team(0)}${team(1)}</div>${wait?`<p class="waiting">${wait}</p>`:""}</div>`,fEntry(),
    `<table><thead><tr><th>#</th>${[0,1,2,3].map(i=>`<th style="color:${fcol(i)}">${esc(fname(i))}</th>`).join("")}<th></th></tr></thead><tbody>${rows}</tbody></table>`,n);
}
function fCards(){
  const run=[0,0,0,0];
  return `<div class="rounds">${S.f.rounds.map((r,k)=>`<button class="rd" data-action="edit-round" data-v="${k}"><span class="rd-n">${k+1}</span>
      <span class="rd-four">${r.d.map((v,i)=>{run[i]+=v; return `<span style="--c:${fcol(i)}"><small>${esc(fname(i))}</small><b class="${v<0?"negv":""}">${sgn(v)}</b><small>Bid ${r.b[i]}</small><small>${fmt(run[i])}</small></span>`}).join("")}</span></button>`).reverse().join("")}</div><p class="hint">Tap a round to fix or delete it.</p>`;
}
/* One row a player: their bid, and a button for the ones who missed. */
function fFields(e,ed){
  const at=ed?' data-ed="1"':"", F=S.f, sc=fSum(F.rounds.slice(0,ed?edit.k:F.rounds.length)), b=fBids(e,sc), total=sum(b), need=fNeed(sc), bad=fProblem(e,sc);
  const row=i=>{ const nm=esc(fname(i)), d=fDelta({b,m:e.m,miss:F.s.miss},sc)[i];
    return `<div class="lp" style="--c:${fcol(i)}"><div class="lp-top"><b>${nm}</b><span class="${d<0?"negv":""}">${sgn(d)}</span></div>
      <div class="lp-btns bid"><div class="stepper"><button data-action="f-b"${at} data-v="${i}" data-d="-1" aria-label="Lower ${nm}'s bid" ${b[i]>fMin(sc[i])?"":"disabled"}>−</button><b aria-label="${nm} bid ${b[i]}">${b[i]}</b><button data-action="f-b"${at} data-v="${i}" data-d="1" aria-label="Raise ${nm}'s bid" ${b[i]<13?"":"disabled"}>+</button></div>
        <button class="miss ${e.m[i]?"":"on"}" data-action="f-m"${at} data-v="${i}" aria-pressed="${!e.m[i]}" aria-label="${nm} missed the bid">Missed</button></div></div>`; };
  const why={low:`Bids add up to ${total}. They need at least ${need}.`,many:"Made bids add up to more than 13 tricks. Who missed?",none:"They can't all have missed. Who made it?"}[bad];
  return {ok:!bad,idle:e.b.every(v=>v==null)&&e.m.every(Boolean),msg:bad?`<p class="msg" role="status">${why}</p>`:`<p class="msg good" role="status"><b>Bids add up to ${total}</b></p>`,
    html:`<div class="step"><div class="step-label"><span>What did everyone bid?</span><small>${total} bid, ${need} needed</small></div><div class="lps">${[0,1,2,3].map(row).join("")}</div></div>`};
}
function fEntry(){
  const F=S.f; if(F.over) return overPanel();
  const f=fFields(F.e), l=F.rounds.at(-1), wait=fWaiting(fSum(F.rounds));
  return `<h2 class="pad-title">Round ${F.rounds.length+1}</h2>${wait?`<p class="waiting">${wait}</p>`:""}${f.html}${dock(f.idle&&l?lastRound(l.d.map(sgn).join(" / ")):f.msg,"g-commit",f.ok,"Save round")}`;
}

/* ---------- Trix ---------- */
const X_CON={k:{l:"King",full:"King of ♥",i:"♥"},q:{l:"Queens",full:"Queens",i:"Q"},d:{l:"Diam.",full:"Diamonds",i:"♦"},t:{l:"Tricks",full:"Tricks",i:"13"},x:{l:"Trix",full:"Trix",i:"J"}};
const xname=i=>nameOf(S.x.players[i])||"Player "+(i+1);
const xpair=k=>xname(k)+" & "+xname(k+2);
const xcol=i=>S.x.s.partners?PCOL[i%2]:PCOL[i];
const PLACE=["1st","2nd","3rd","4th"];
/* The king and contract are filled in when there's only one possible. */
function xEntry_(e,ed){
  if(ed) return e;
  const nx=xNext(S.x.rounds), c=nx.left.includes(e.c)?e.c:nx.left.length===1?nx.left[0]:null;
  return {...e,k:nx.k==null?e.k:nx.k,c};
}
function trixView(){
  const X=S.x, t=xSum(X.rounds), s=X.s, n=X.rounds.length, hi=Math.max(...t), pair=[t[0]+t[2],t[1]+t[3]], nx=xNext(X.rounds);
  const lead=i=>X.over?X.over.win.includes(i):n>0&&(s.partners?pair[0]!==pair[1]&&pair[i%2]===Math.max(...pair):t[i]===hi);
  if(mode()==="remote"){
    const strip=s.partners
      ? `<div class="teams">${[0,1].map(k=>`<article class="team t${k} ${lead(k)?"lead":""}"><h3 class="tm-name">${esc(xpair(k))}</h3><p class="tm-who">${fmt(t[k])} and ${fmt(t[k+2])}</p><div class="tm-score"><b>${fmt(pair[k])}</b></div></article>`).join("")}</div>`
      : `<div class="quad long">${[0,1,2,3].map(i=>`<article class="${lead(i)?"lead":""}" style="--c:${xcol(i)}"><h3>${esc(xname(i))}</h3><b class="${bump("x",i)}">${fmt(t[i])}</b></article>`).join("")}</div>`;
    return phoneView(strip,xEntry(),xCards(),n,!!X.over);
  }
  const pos=s.dir==="cw"?["s","w","n","e"]:["s","e","n","w"];
  const card=i=>`<article class="team seat pos-${pos[i]} ${lead(i)?"lead":""}" style="--c:${xcol(i)}">
      <h3 class="tm-name">${esc(xname(i))}${YOU(X.players[i])}</h3>
      <div class="tm-score"><b class="${bump("x",i)}">${fmt(t[i])}</b>${floatEl("x",i)}<span class="tm-state">${X.over?(lead(i)?"Winner":""):nx.k===i?"King":""}</span></div>
      <p class="tm-meta"><span>Won <b>${X.wins[i]}</b> Last <b>${X.losses[i]}</b></span></p></article>`;
  const center=`<div class="center">${X.over?"<b>Game over</b>":nx.k==null?"<b>First kingdom</b><small>Whoever has the 7 of ♥ starts</small>"
      :`<b>${esc(xname(nx.k))}'s kingdom</b><div class="left">${X_ALL.map(c=>`<span class="${nx.left.includes(c)?"":"done"}">${X_CON[c].full}</span>`).join("")}</div>`}
      <small>Round ${Math.min(20,n+1)} of 20</small>
      ${s.partners?`<div class="ptot">${[0,1].map(k=>`<span class="t${k}">${esc(xpair(k))} <b>${fmt(pair[k])}</b></span>`).join("")}</div>`:""}</div>`;
  const run=[0,0,0,0];
  const rows=X.rounds.map((r,k)=>`<tr data-action="edit-round" data-v="${k}"><td>${k+1}</td><td>${X_CON[r.c].full}<small>${esc(xname(r.k))}</small></td>${r.p.map((v,i)=>{run[i]+=v; return `<td class="${v>0?"pos":v<0?"negv":""}">${sgn(v)}<small>${fmt(run[i])}</small></td>`}).join("")}${editCell(k)}</tr>`).reverse().join("");
  return boardView("Trix scores",`<div class="table"><div class="felt" aria-hidden="true"></div>${center}${[0,1,2,3].map(card).join("")}</div>`,xEntry(),
    `<table><thead><tr><th>#</th><th>Contract</th>${[0,1,2,3].map(i=>`<th style="color:${xcol(i)}">${esc(xname(i))}</th>`).join("")}<th></th></tr></thead><tbody>${rows}</tbody></table>`,n);
}
function xCards(){
  const run=[0,0,0,0];
  return `<div class="rounds">${S.x.rounds.map((r,k)=>`<button class="rd" data-action="edit-round" data-v="${k}"><span class="rd-n">${k+1}</span>
      <span class="rd-wrap"><span><b>${X_CON[r.c].full}</b> <small>${esc(xname(r.k))}'s kingdom</small></span><span class="rd-four">${r.p.map((v,i)=>{run[i]+=v; return `<span style="--c:${xcol(i)}"><small>${esc(xname(i))}</small><b>${sgn(v)}</b><small>${fmt(run[i])}</small></span>`}).join("")}</span></span></button>`).reverse().join("")}</div><p class="hint">Tap a round to fix or delete it.</p>`;
}
function xFields(raw,ed){
  const e=xEntry_(raw,ed), at=ed?' data-ed="1"':"", s=S.x.s, rounds=S.x.rounds, k0=ed?edit.k===0:!rounds.length, four=[0,1,2,3];
  // fixing a round: any contract this king hasn't used in another round
  const free=ed?X_ALL.filter(c=>c===rounds[edit.k].c||!rounds.some((r,i)=>i!==edit.k&&r.k===rounds[edit.k].k&&r.c===c)):xNext(rounds).left;
  const names=(act,sel,j,off,label)=>`<div class="names" role="group" aria-label="${label}">${four.map(i=>`<button class="chip nm ${sel===i?"on":""}" style="--c:${xcol(i)}" data-action="${act}"${at} data-v="${i}"${j==null?"":` data-j="${j}"`} aria-pressed="${sel===i}" ${off===i?"disabled":""}>${esc(xname(i))}</button>`).join("")}</div>`;
  const step=(l,sm,body)=>`<div class="step"><div class="step-label"><span>${l}</span>${sm?`<small>${sm}</small>`:""}</div>${body}</div>`;
  const king=k0?step("Who has the 7 of ♥?","They're king first",names("x-king",e.k,null,null,"First king")):"";
  const pickC=step(!k0&&e.k!=null?esc(xname(e.k))+"'s kingdom":"Contract",ed?"":`Round ${rounds.length+1} of 20`,`<div class="cons">${X_ALL.map(c=>`<button class="con ${c==="k"||c==="d"?"red":""} ${e.c===c?"on":""}" data-action="x-c"${at} data-c="${c}" aria-pressed="${e.c===c}" aria-label="${X_CON[c].full}" ${free.includes(c)?"":"disabled"}><b>${X_CON[c].i}&#xFE0E;</b><small>${X_CON[c].l}</small></button>`).join("")}</div>`);
  let body="", need="";
  if(e.c==="k"){
    body=step("Who took the King of ♥?","−75",names("x-kt",e.kt,null,null,"Who took the King"))
      +(s.dbl||e.kb!=null?step("Who doubled it?","Only if someone showed it",names("x-kb",e.kb,null,e.kt,"Who doubled the King")):"");
    if(e.kt==null) need="who took the King";
  } else if(e.c==="q"){
    const left=e.qt.filter(v=>v==null).length;
    body=step("Who took each Queen?","−25 each",`<div class="grid4 heads">${four.map(i=>`<small style="color:${xcol(i)}">${esc(xname(i))}</small>`).join("")}</div>${SUITS.map((_,j)=>`<div class="grid4">${four.map(i=>`<button class="chip ${j===1||j===2?"red":""} ${e.qt[j]===i?"on":""}" data-action="x-qt"${at} data-v="${i}" data-j="${j}" aria-pressed="${e.qt[j]===i}" aria-label="${esc(xname(i))} took the Queen of ${SUITS[j]}">Q<i>${suitTxt(j)}</i></button>`).join("")}</div>`).join("")}`)
      +(s.dbl||e.qb.some(v=>v!=null)?step("Any doubled?","",`<div class="grid4">${SUITS.map((_,j)=>`<button class="toggle ${e.qb[j]!=null?"on":""}" data-action="x-qd"${at} data-j="${j}" aria-pressed="${e.qb[j]!=null}" aria-label="Queen of ${SUITS[j]} doubled">Q<i>${suitTxt(j)}</i> ×2</button>`).join("")}</div>`):"")
      +SUITS.map((_,j)=>e.qb[j]==null?"":step(`Who showed Q${suitTxt(j)}?`,"",names("x-qb",e.qb[j],j,e.qt[j],"Who showed the Queen of "+SUITS[j]))).join("");
    need=left?left+" Queen"+(left===1?"":"s"):e.qb.includes(-1)?"who showed the doubled Queen":"";
  } else if(e.c==="x"){
    body=step("Tap them in the order they finished","",`<div class="two">${four.map(i=>{ const p=e.o.indexOf(i); return `<button class="chip wide place ${p>=0?"on":""}" style="--c:${xcol(i)}" data-action="x-o"${at} data-v="${i}" aria-pressed="${p>=0}"><span>${esc(xname(i))}</span>${p>=0?`<small>${PLACE[p]}, +${X_PLACE[p]}</small>`:""}</button>`}).join("")}</div>`);
    if(e.o.length<4) need=PLACE[e.o.length]+" place";
  } else if(e.c){
    const left=13-sum(e.n), one=e.c==="d"?["diamond","diamonds",10]:["trick","tricks",15];
    body=step(`Who took how many ${one[1]}?`,left?left+" left":"All 13 placed",`<div class="lps">${four.map(i=>{ const nm=esc(xname(i)); return `<div class="lp slim" style="--c:${xcol(i)}"><div class="lp-top"><b>${nm}</b><span>${e.n[i]?fmt(-e.n[i]*one[2]):"0"}</span></div>
      <div class="lp-btns count"><div class="stepper"><button data-action="x-n"${at} data-v="${i}" data-d="-1" aria-label="One less ${one[0]} for ${nm}" ${e.n[i]?"":"disabled"}>−</button><b>${e.n[i]}</b><button data-action="x-n"${at} data-v="${i}" data-d="1" aria-label="One more ${one[0]} for ${nm}" ${left>0?"":"disabled"}>+</button></div>
      <button class="rest" data-action="x-rest"${at} data-v="${i}" aria-label="Give the remaining ${one[1]} to ${nm}" ${left>0?"":"disabled"}>Rest</button></div></div>`; }).join("")}</div>`);
    if(left) need=left+" "+(left===1?one[0]:one[1]);
  }
  const r=xRound(e), miss=[e.k==null?"the first king":"",e.c==null?"the contract":need].filter(Boolean).join(" and ");
  const hit=r?four.filter(i=>r.p[i]):[];
  return {ok:!!r,idle:raw.c==null&&(e.c==null||need!==""&&!e.o.length&&!sum(e.n)&&e.kt==null&&e.qt.every(v=>v==null))&&(e.k==null||!k0),html:king+pickC+body,
    msg:r?`<p class="msg good" role="status"><b>Ready</b><span>${hit.length<3?hit.map(i=>`<i style="font-style:normal;color:${xcol(i)}">${esc(xname(i))} ${sgn(r.p[i])}</i>`).join(""):fmt(sum(r.p))+" points in all"}</span></p>`:`<p class="msg" role="status">Still needed: ${miss}</p>`};
}
function xEntry(){
  const X=S.x; if(X.over) return overPanel();
  const f=xFields(X.e), l=X.rounds.at(-1);
  return `<h2 class="pad-title">Round ${X.rounds.length+1}</h2>${f.html}${dock(f.idle&&l?lastRound(`${X_CON[l.c].full}, ${l.p.map(sgn).join(" / ")}`):f.msg,"g-commit",f.ok,"Save round")}`;
}

/* Taps in the two round forms. e is the round being filled in or fixed; returns false for other actions. */
function moreTaps(a,el,v,e,ed){
  const j=el.dataset.j!=null?Number(el.dataset.j):null, d=Number(el.dataset.d);
  switch(a){
    case "f-b": { const F=S.f, sc=fSum(F.rounds.slice(0,ed?edit.k:F.rounds.length)), now=fBids(e,sc)[v]; e.b[v]=Math.max(fMin(sc[v]),Math.min(13,now+d)); return true; }
    case "f-m": e.m[v]=!e.m[v]; return true;
    case "x-king": e.k=v; return true;
    case "x-c": Object.assign(e,{...xBlank(),k:e.k,c:!ed&&e.c===el.dataset.c?null:el.dataset.c}); return true;
    case "x-kt": e.kt=v; if(e.kb===v) e.kb=null; return true;
    case "x-kb": e.kb=e.kb===v?null:v; return true;
    case "x-qt": e.qt[j]=v; if(e.qb[j]===v) e.qb[j]=-1; return true;
    case "x-qd": e.qb[j]=e.qb[j]==null?-1:null; return true;
    case "x-qb": e.qb[j]=v; return true;
    case "x-o": { const at=e.o.indexOf(v); if(at>=0) e.o=e.o.slice(0,at); else e.o.push(v); if(e.o.length===3) e.o.push([0,1,2,3].find(i=>!e.o.includes(i))); return true; }
    case "x-n": e.n[v]=Math.max(0,Math.min(13,e.n[v]+d)); return true;
    case "x-rest": e.n[v]+=Math.max(0,13-sum(e.n)); return true;
  }
  return false;
}

/* ---------- Stats for these two ---------- */
const moreRec=(p,rec)=>[rec("400",p.f),rec("Trix",p.x)];
function moreTables(stats,who){
  const f=stats.filter(p=>p.f.g).sort((a,b)=>b.f.w-a.f.w||a.f.g-b.f.g), x=stats.filter(p=>p.x.g).sort((a,b)=>b.x.w-a.x.w||a.x.g-b.x.g);
  const table=(name,heads,rows)=>rows.length?`<h4>${name}</h4><div class="scroll"><table><thead><tr><th>Player</th>${heads.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(([p,c])=>`<tr>${who(p)}${c.map(v=>`<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:"";
  return table("Tarneeb 400",["Games","Won","Win %","Bids made","Best bid"],f.map(p=>[p,[p.f.g,p.f.w,pct(p.f.w,p.f.g),pct(p.f.made,p.f.bids),p.f.best||"-"]]))
    +table("Trix",["Games","Won","Last","Pts/game","K♥","Queens","1st in Trix"],x.map(p=>[p,[p.x.g,p.x.w,p.x.lo,fmt(Math.round(p.x.pts/p.x.g)),p.x.k,p.x.q,p.x.first]]));
}
function moreProfile(st,tiles,recRows,list,rated){
  const f=st.f, x=st.x;
  return (f.g?`<section class="pcard"><div class="pc-head"><h3>Tarneeb 400</h3>${rated("f")}</div>${tiles([[pct(f.w,f.g),"games won"],[pct(f.made,f.bids),"bids made"],[f.best||"-","best bid made"],[f.g,"games"],[f.bids,"bids"],[f.bids-f.made,"missed"]])}${recRows("With",list(f.partners))}${recRows("Against",list(f.vs))}</section>`:"")
    +(x.g?`<section class="pcard"><div class="pc-head"><h3>Trix</h3>${rated("x")}</div>${tiles([[pct(x.w,x.g),"games won"],[fmt(Math.round(x.pts/x.g)),"points a game"],[x.g,"games"],[x.k,"Kings of ♥"],[x.q,"Queens taken"],[x.first,"1st in Trix"]])}${recRows("Against",list(x.vs))}</section>`:"");
}

/* ---------- Pictures on the game cards ----------
   Each one shows what its game is about, drawn from the same small playing card. */
const PIP=[
  "M12 2C9 7 3 10 3 15a4.5 4.5 0 0 0 7.600 3.300C10.500 20 9.800 21.300 8.500 22h7c-1.300-.7-2-2-2.100-3.700A4.500 4.500 0 0 0 21 15c0-5-6-8-9-13Z",
  "M12 21.500C7 17 2.500 13.200 2.500 8.600A5 5 0 0 1 12 6.200a5 5 0 0 1 9.500 2.400c0 4.600-4.500 8.400-9.500 12.900Z",
  "M12 1.500 20 12l-8 10.500L4 12Z",
  "M12 2a4.600 4.600 0 0 0-4.200 6.500A4.700 4.700 0 1 0 10.700 16.500c0 2.500-.7 4.500-2.200 5.500h7c-1.500-1-2.200-3-2.200-5.500a4.700 4.700 0 1 0 2.900-8A4.600 4.600 0 0 0 12 2Z"
];
const pip=(s,x,y,z,c)=>`<path d="${PIP[s]}" transform="translate(${x} ${y}) scale(${z/24})" fill="${c||(s===1||s===2?"#c8321c":"#0c2225")}"/>`;
/* A playing card centred on x,y. */
const pcardSVG=(r,s,x,y,rot=0,{w=34,edge="#cbbd9c",fill="#fffaf0"}={})=>{ const h=w*1.4, red=s===1||s===2;
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="${w*.12}" fill="${fill}" stroke="${edge}" stroke-width="${edge==="#cbbd9c"?1:2.5}"/>
    <text x="${-w/2+w*.09}" y="${-h/2+w*.42}" font-family="Lalezar,Impact,sans-serif" font-size="${w*.46}" fill="${red?"#c8321c":"#0c2225"}">${r}</text>${pip(s,-w*.2,-w*.12,w*.56)}</g>`; };
const ART={
  // the smallest trump beats an ace and a king
  tarneeb:()=>`${pcardSVG("A",1,40,62,-14,{w:42})}${pcardSVG("K",2,120,62,14,{w:42})}${pcardSVG("2",0,80,66,0,{w:48,edge:"#f4b23e"})}
    <path d="M62 24V6l9 8 9-11 9 11 9-8v18Z" fill="#f4b23e" stroke="#1a4a3d" stroke-width="2" stroke-linejoin="round"/>`,
  // the hand nobody wants: the Queen of spades, the ten of diamonds and hearts
  likha:()=>`${pip(1,10,16,20)}${pip(1,128,12,22)}${pip(1,4,68,16)}${pip(1,138,70,17)}${pcardSVG("10",2,100,58,14,{w:46})}${pcardSVG("Q",0,62,56,-10,{w:50,edge:"#ff6047"})}`,
  // four players, four bids of their own, hearts always trump
  tarneeb400:()=>{ const b=(x,y,n,c)=>`<circle cx="${x}" cy="${y}" r="15" fill="${c}"/><text x="${x}" y="${y+7.500}" text-anchor="middle" font-family="Lalezar,Impact,sans-serif" font-size="21" fill="#0c2225">${n}</text>`;
    return `${pcardSVG("A",1,80,55,0,{w:46,edge:"#f4b23e"})}${b(30,29,5,"#f4b23e")}${b(130,81,2,"#f4b23e")}${b(130,29,4,"#8fdcff")}${b(30,81,3,"#8fdcff")}`; },
  // the layout: every suit is built up and down from its Jack
  trix:()=>[0,1,2,3].map(s=>{ const x=25+s*36.7, up=[["K","Q"],["Q"],[],["Q"]][s], down=[["10"],["9","10"],["10"],[]][s], at=(l,i)=>(l.length-i)*15.5;
    return up.map((r,i)=>pcardSVG(r,s,x,55-at(up,i),0,{w:31})).join("")+down.map((r,i)=>pcardSVG(r,s,x,55+at(down,i),180,{w:31})).join("")+pcardSVG("J",s,x,55,0,{w:31,edge:"#f4b23e"}); }).join("")
};
const gameArt=g=>`<svg class="art" viewBox="0 0 160 110" aria-hidden="true">${ART[g]()}</svg>`;
