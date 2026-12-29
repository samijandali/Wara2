/* Wara2 rules and stats. Pure functions only: no page, no storage, no network.
   Loaded before app.js, and by test/logic.test.mjs. */

/* ---------- Tarneeb ---------- */
/* No bid entered means they made it, so the tricks they took count as the bid.
   Under 7 tricks can't make any bid: that's a set, and it needs the real bid. */
function effBid(e){ return e.bid!=null?e.bid:(e.tr!=null&&e.tr>=7?e.tr:null); }
function tDelta(r,s){
  const d=[0,0], o=1-r.b;
  if(r.tr>=r.bid) d[r.b]= s.mode==="tricks"? r.tr : r.bid;
  else { d[r.b]=-r.bid; if(s.opp) d[o]=13-r.tr; }
  return d;
}
/* Turns what was tapped in (team b, player p, bid, tricks) into a scored round, or null if it isn't complete. */
function tRound(e,s){
  const bid=effBid(e);
  if(e.b==null||e.tr==null||bid==null) return null;
  const r={b:e.b,p:e.p==null?null:e.p,bid,tr:e.tr};
  if(e.bid==null) r.auto=true;
  if(s.kaboot==="wins"&&e.bid===13&&e.tr===13) r.kw=true; // this round wins the game outright
  r.d=tDelta(r,s);
  return r;
}
function tEntryOf(r){ return {b:r.b,p:r.p==null?null:r.p,bid:r.auto?null:r.bid,tr:r.tr}; }
function tSum(rounds){ const t=[0,0]; for(const r of rounds){t[0]+=r.d[0];t[1]+=r.d[1]} return t; }
function tOutcome(rounds,s){
  if(!rounds.length) return null;
  const k=rounds.find(r=>r.kw); if(k) return {w:k.b};
  const tot=tSum(rounds), over=[0,1].filter(i=>tot[i]>=s.target);
  if(!over.length) return null;
  if(over.length===1) return {w:over[0]};
  return {w: tot[0]===tot[1]? rounds[rounds.length-1].b : (tot[0]>tot[1]?0:1)};
}

/* ---------- Likha ---------- */
function lPts(e){return [0,1,2,3].map(i=>e.h[i]+(e.q===i?(e.qd?26:13):0)+(e.d===i?(e.dd?20:10):0))}
function lValid(e){return e.q!=null&&e.d!=null&&e.h.reduce((a,b)=>a+b,0)===13}
function lRound(e){ return lValid(e)?{p:lPts(e),q:e.q,qd:!!e.qd,d:e.d,dd:!!e.dd}:null; }
function lEntryOf(r){
  const e={q:r.q,qd:!!r.qd,d:r.d,dd:!!r.dd,h:[0,0,0,0]};
  const extra=lPts(e); e.h=r.p.map((v,i)=>v-extra[i]);
  return e;
}
function lSum(rounds){ const t=[0,0,0,0]; for(const r of rounds) r.p.forEach((v,i)=>t[i]+=v); return t; }
function lOutcome(rounds,s){
  const tot=lSum(rounds);
  if(s.partners){
    const tt=[tot[0]+tot[2],tot[1]+tot[3]];
    if(Math.max(...tt)<s.target) return null;
    const lose=tt[0]>=tt[1]?0:1; return {partners:true,lose,win:1-lose,tt};
  }
  if(Math.max(...tot)<s.target) return null;
  return {lose:tot.indexOf(Math.max(...tot)),win:tot.indexOf(Math.min(...tot))};
}

/* ---------- Tarneeb 400 ----------
   Hearts are always trump. Everyone bids for themselves; seats 0 and 1 are
   partners, 2 and 3 are partners. A missed bid loses what it would have earned. */
function fWorth(bid,score){ return bid>=10?40:bid===9?27:bid>=7?bid*2:bid>=5?(score>=30?bid:bid*2):bid; }
/* The lowest bid for a player on this score, and what the four bids have to add up to. */
const fStep=score=>score>=50?3:score>=40?2:score>=30?1:0;
function fMin(score){ return 2+fStep(score); }
function fNeed(scores){ return 11+fStep(Math.max(...scores)); }
/* A bid nobody touched is the lowest one allowed. */
function fBids(e,scores){ return scores.map((v,i)=>e.b[i]==null?fMin(v):e.b[i]); }
/* What stops the round from being saved: "low" bids, "many" made bids for 13 tricks, or "none" made. */
function fProblem(e,scores){
  const b=fBids(e,scores), all=b.reduce((x,y)=>x+y,0), made=b.reduce((x,v,i)=>x+(e.m[i]?v:0),0);
  if(all<fNeed(scores)) return "low";
  if(made>13) return "many";
  if(!e.m.some(Boolean)&&all-4<13) return "none";
  return null;
}
function fDelta(r,scores){ return r.b.map((v,i)=>{ const n=!r.m[i]&&r.miss==="bid"?v:fWorth(v,scores[i]); return r.m[i]?n:-n; }); }
function fRound(e,s,scores){
  if(fProblem(e,scores)) return null;
  const r={b:fBids(e,scores),m:e.m.map(Boolean),miss:s.miss}; r.d=fDelta(r,scores); return r;
}
function fEntryOf(r){ return {b:[...r.b],m:[...r.m]}; }
function fSum(rounds){ const t=[0,0,0,0]; for(const r of rounds) r.d.forEach((v,i)=>t[i]+=v); return t; }
/* What a bid is worth depends on the score it was made at, so a fixed round changes the ones after it. */
function fReplay(rounds){ const t=[0,0,0,0]; return rounds.map(r=>{ const d=fDelta(r,t); d.forEach((v,i)=>t[i]+=v); return {...r,d}; }); }
/* A team wins when one of them reaches the target and the other is above zero.
   If both teams get there together, it goes on to ten more. */
function fOutcome(rounds,s){
  if(!rounds.length) return null;
  const t=fSum(rounds), there=n=>[0,1].filter(k=>{ const a=t[k*2],b=t[k*2+1]; return Math.max(a,b)>=n&&Math.min(a,b)>0; });
  let w=there(s.target); if(w.length===2) w=there(s.target+10);
  if(w.length===1) return {w:w[0]};
  if(w.length===2){ const a=t[0]+t[1], b=t[2]+t[3]; return a===b?null:{w:a>b?0:1}; }
  return null;
}

/* ---------- Trix ----------
   Four kingdoms of five deals. Each king plays every contract once, then the
   kingdom passes to the next seat. Highest score wins. */
const X_ALL=["k","q","d","t","x"], X_PLACE=[200,150,100,50];
function xBlank(){ return {k:null,c:null,kt:null,kb:null,qt:[null,null,null,null],qb:[null,null,null,null],n:[0,0,0,0],o:[]}; }
/* Whose kingdom the next deal is, and which contracts that king has left. */
function xNext(rounds){
  if(!rounds.length) return {k:null,left:X_ALL};
  for(let j=0;j<4;j++){
    const k=(rounds[0].k+j)%4, left=X_ALL.filter(c=>!rounds.some(r=>r.k===k&&r.c===c));
    if(left.length) return {k,left};
  }
  return {k:null,left:[]};
}
/* Doubled: whoever takes the card loses twice as much and the one who showed it
   gets the plain value. Taking your own doubled card costs the plain value. */
function xCard(p,val,took,by){ if(by==null||by===took) p[took]-=val; else { p[took]-=val*2; p[by]+=val; } }
function xRound(e){
  const p=[0,0,0,0], r={k:e.k,c:e.c};
  if(e.k==null||e.c==null) return null;
  if(e.c==="k"){
    if(e.kt==null||e.kb===-1) return null;
    xCard(p,75,e.kt,e.kb); Object.assign(r,{kt:e.kt,kb:e.kb});
  } else if(e.c==="q"){
    if(e.qt.some(v=>v==null)||e.qb.includes(-1)) return null;
    e.qt.forEach((v,i)=>xCard(p,25,v,e.qb[i])); Object.assign(r,{qt:[...e.qt],qb:[...e.qb]});
  } else if(e.c==="x"){
    if(new Set(e.o).size!==4) return null;
    e.o.forEach((v,i)=>p[v]+=X_PLACE[i]); r.o=[...e.o];
  } else {
    if(e.n.reduce((a,b)=>a+b,0)!==13) return null;
    e.n.forEach((v,i)=>{ if(v) p[i]-=v*(e.c==="d"?10:15); }); r.n=[...e.n];
  }
  r.p=p; return r;
}
function xEntryOf(r){ return JSON.parse(JSON.stringify({...xBlank(),...r,p:undefined})); }
function xSum(rounds){ return lSum(rounds); }
/* Ties for first share the win. Partners on the same total draw. */
function xOutcome(rounds,s){
  if(rounds.length<20) return null;
  const t=xSum(rounds), all=[0,1,2,3];
  if(s.partners){
    const tt=[t[0]+t[2],t[1]+t[3]], w=tt[0]===tt[1]?null:tt[0]>tt[1]?0:1;
    return {partners:true,tt,win:w==null?[]:[w,w+2],lose:w==null?[]:[1-w,3-w]};
  }
  const hi=Math.max(...t), lo=Math.min(...t);
  return {win:all.filter(i=>t[i]===hi),lose:hi===lo?[]:all.filter(i=>t[i]===lo)};
}

/* ---------- Dates: a night runs until 6 in the morning ---------- */
function nightKey(at){ const d=new Date(at-6*3600e3), z=n=>String(n).padStart(2,"0"); return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate()); }
function monthKey(at){ return nightKey(at).slice(0,7); }

/* ---------- People ---------- */
function isPid(x){ return typeof x==="string"&&x.startsWith("p_"); }
function personKey(pid,snap){ return isPid(pid)?pid:String(snap||"").trim().toLowerCase(); }
/* The people in a finished game: Tarneeb and 400 [[a,b],[c,d]] by team, Likha and Trix [a,b,c,d] by seat. */
function seatsOf(a){
  const ids=a.pids||[], names=a.players||[], one=(pid,snap)=>({key:personKey(pid,snap),pid:isPid(pid)?pid:null,snap:String(snap||"").trim()});
  if(a.g==="t"||a.g==="f") return [0,1].map(t=>[0,1].map(j=>one((ids[t]||[])[j],(names[t]||[])[j])));
  return [0,1,2,3].map(i=>one(ids[i],names[i]));
}
function likhaSides(o){ return {win:o.partners?[o.win,o.win+2]:[o.win],lose:o.partners?[o.lose,o.lose+2]:[o.lose]}; }

/* Games and wins over every kind of game. */
function played(p){ return ["t","l","f","x"].reduce((a,g)=>({g:a.g+p[g].g,w:a.w+p[g].w}),{g:0,w:0}); }

/* nameFor(pid) gives the current name, or "" when that person isn't on the list. */
function computeStats(arch,nameFor){
  const all={};
  const get=x=>{
    if(!x.key) return null;
    return all[x.key]||(all[x.key]={key:x.key,pid:x.pid,name:(x.pid&&nameFor(x.pid))||x.snap||"Someone",
      t:{g:0,w:0,bids:0,made:0,set:0,kab:0,partners:{},vs:{}},l:{g:0,w:0,lo:0,q:0,qd:0,d:0,pts:0,rounds:0,vs:{}},
      f:{g:0,w:0,bids:0,made:0,best:0,partners:{},vs:{}},x:{g:0,w:0,lo:0,pts:0,k:0,q:0,first:0,vs:{}},recent:[]});
  };
  const mark=(map,key,won)=>{ if(!key) return; const m=map[key]||(map[key]={key,g:0,w:0}); m.g++; if(won) m.w++; };
  for(const a of arch.slice().sort((x,y)=>(x.at||0)-(y.at||0))){
    const seats=seatsOf(a);
    if(a.g==="t"){
      [0,1].forEach(ti=>[0,1].forEach(j=>{
        const p=get(seats[ti][j]); if(!p) return;
        const won=a.w===ti, mate=seats[ti][1-j];
        p.t.g++; if(won) p.t.w++;
        mark(p.t.partners,mate.key,won);
        seats[1-ti].forEach(o=>mark(p.t.vs,o.key,won));
        let kab=0, bid13=0;
        (a.rounds||[]).forEach(r=>{
          // rounds from before bidders were tracked (p missing) count for both partners
          if(r.b!==ti||(r.p!=null&&r.p!==j)) return;
          p.t.bids++; if(r.tr>=r.bid) p.t.made++; else p.t.set++; if(r.tr===13){ p.t.kab++; kab++; if(r.bid===13&&!r.auto&&r.p===j) bid13++; }
        });
        p.recent.push({id:a.id,at:a.at,g:"t",kab,bid13,won,lost:!won,mate:mate.key||null,score:(a.final||[])[ti],other:(a.final||[])[1-ti]});
      }));
    } else if(a.g==="l"){
      const side=likhaSides(a.over||{}), f=a.final||[], ptn=(a.over||{}).partners;
      seats.forEach((x,i)=>{
        const p=get(x); if(!p) return;
        const won=side.win.includes(i), lost=side.lose.includes(i);
        p.l.g++; if(won) p.l.w++; if(lost) p.l.lo++;
        // head to head: in partners the pair's result, otherwise whoever finished lower
        seats.forEach((o,k)=>{ if(k===i||(ptn&&k%2===i%2)) return; if(ptn) mark(p.l.vs,o.key,won); else if(f[i]!==f[k]) mark(p.l.vs,o.key,f[i]<f[k]); });
        (a.rounds||[]).forEach(r=>{ p.l.rounds++; p.l.pts+=r.p[i]||0; if(r.q===i){p.l.q++; if(r.qd) p.l.qd++} if(r.d===i) p.l.d++; });
        p.recent.push({id:a.id,at:a.at,g:"l",won,lost,score:f[i]});
      });
    } else if(a.g==="f"){
      [0,1].forEach(ti=>[0,1].forEach(j=>{
        const p=get(seats[ti][j]); if(!p) return;
        const won=a.w===ti, mate=seats[ti][1-j], i=ti*2+j;
        p.f.g++; if(won) p.f.w++;
        mark(p.f.partners,mate.key,won);
        seats[1-ti].forEach(o=>mark(p.f.vs,o.key,won));
        (a.rounds||[]).forEach(r=>{ p.f.bids++; if(r.m[i]){ p.f.made++; p.f.best=Math.max(p.f.best,r.b[i]); } });
        p.recent.push({id:a.id,at:a.at,g:"f",won,lost:!won,mate:mate.key||null,score:(a.final||[])[i]});
      }));
    } else if(a.g==="x"){
      const o=a.over||{}, win=o.win||[], lose=o.lose||[], f=a.final||[];
      seats.forEach((x,i)=>{
        const p=get(x); if(!p) return;
        const won=win.includes(i), lost=lose.includes(i);
        p.x.g++; if(won) p.x.w++; if(lost) p.x.lo++; p.x.pts+=f[i]||0;
        seats.forEach((y,k)=>{ if(k===i||(o.partners&&k%2===i%2)) return; if(o.partners){ if(win.length) mark(p.x.vs,y.key,won); } else if(f[i]!==f[k]) mark(p.x.vs,y.key,f[i]>f[k]); });
        (a.rounds||[]).forEach(r=>{ if(r.kt===i) p.x.k++; if(r.qt) p.x.q+=r.qt.filter(v=>v===i).length; if(r.o&&r.o[0]===i) p.x.first++; });
        p.recent.push({id:a.id,at:a.at,g:"x",won,lost,score:f[i]});
      });
    }
  }
  return Object.values(all);
}
/* Wins in a row right now, and the longest run ever. recent is oldest first. */
function streaks(recent){
  let now=0,best=0; for(const r of recent){ now=r.won?now+1:0; if(now>best) best=now; }
  return {now,best};
}

/* ---------- Ratings ----------
   Everyone starts at 1000 and trades points after each game: more for beating a
   stronger side, fewer for beating a weaker one. A pair plays at the average of
   its two ratings. The first games count double, so a rating finds its level
   quickly and then settles. Each kind of game has its own ratings. */
const RATED_AFTER=5; // games before a rating is worth ranking
function ratingTable(arch,g){
  const R={}, val=k=>R[k]?R[k].r:1000, exp=(a,b)=>1/(1+Math.pow(10,(b-a)/400));
  const K=k=>R[k]&&R[k].g>=15?20:40;
  for(const a of arch.filter(x=>x.g===g).sort((x,y)=>(x.at||0)-(y.at||0))){
    const seats=seatsOf(a), over=a.over||{}, d=[]; // [key, share won minus share expected]
    const teams=Array.isArray(seats[0])?seats:over.partners?[[seats[0],seats[2]],[seats[1],seats[3]]]:null;
    if(over.partners&&Array.isArray(over.win)&&!over.win.length) continue; // a draw
    if(teams){
      const w=over.partners?[].concat(over.win)[0]%2:a.w, mean=t=>(val(t[0].key)+val(t[1].key))/2;
      const miss=1-exp(mean(teams[w]),mean(teams[1-w]));
      teams.forEach((t,i)=>t.forEach(x=>d.push([x.key,i===w?miss:-miss])));
    } else {
      // everyone against everyone: in Likha the lower score wins
      const f=(a.final||[]).map(v=>g==="l"?-v:v);
      seats.forEach((x,i)=>d.push([x.key,seats.reduce((s,o,k)=>k===i?s:s+(f[i]===f[k]?.5:f[i]>f[k]?1:0)-exp(val(x.key),val(o.key)),0)/3]));
    }
    d.map(([k,v])=>[k,K(k)*v]).forEach(([k,v])=>{ if(k) R[k]={r:val(k)+v,g:(R[k]?R[k].g:0)+1,last:v}; });
  }
  return R;
}
function ratings(arch,g){ return Object.fromEntries(Object.entries(ratingTable(arch,g)).map(([k,x])=>[k,x.r])); }

/* ---------- Fair teams ---------- */
/* Four people, three ways to pair them up: the closest match. Ties are drawn at random. */
function fairSplit(keys,R,rnd=Math.random){
  const val=k=>R[k]==null?1000:R[k];
  const ways=[[0,1,2,3],[0,2,1,3],[0,3,1,2]].map(w=>{
    const k=w.map(i=>keys[i]), diff=(val(k[0])+val(k[1])-val(k[2])-val(k[3]))/2;
    return {teams:[[k[0],k[1]],[k[2],k[3]]],chance:1/(1+Math.pow(10,-diff/400)),gap:Math.abs(diff)};
  });
  const min=Math.min(...ways.map(w=>w.gap)), best=ways.filter(w=>w.gap-min<1e-6);
  return best[Math.floor(rnd()*best.length)];
}

/* ---------- Bidding ----------
   Only Tarneeb rounds that say which player bid. Entering the bid is optional
   when they made it, so the average, and the tricks to spare, use only the
   rounds where a bid was entered. A set always has its bid. */
const STYLE_AFTER=10; // bids before calling anyone's bidding high or safe
function bidding(arch,nameFor){
  const all={}, avg=(sum,n)=>n?sum/n:null;
  for(const a of arch) if(a.g==="t"){
    const seats=seatsOf(a);
    for(const r of a.rounds||[]) seats[r.b].forEach((x,j)=>{
      if(!x.key||(r.p!=null&&r.p!==j)) return;
      const p=all[x.key]||(all[x.key]={key:x.key,pid:x.pid,name:(x.pid&&nameFor(x.pid))||x.snap||"Someone",n:0,made:0,entered:0,bid:0,over:0,overN:0,under:0,unnamed:0});
      if(r.p==null){ p.unnamed++; return; }
      const made=r.tr>=r.bid; p.n++; if(made) p.made++; else p.under+=r.bid-r.tr;
      if(!r.auto){ p.entered++; p.bid+=r.bid; if(made){p.overN++; p.over+=r.tr-r.bid} }
    });
  }
  return Object.values(all).filter(p=>p.n).map(p=>{
    const set=p.n-p.made, spare=avg(p.over,p.overN), rate=set/p.n;
    // high: set 4 times in 10 or more. safe: hardly ever set, with 2 tricks or more to spare.
    const style=p.n<STYLE_AFTER?null:rate>=.4?"high":rate>.15?"right":p.overN<3?"unsure":spare>=2?"safe":"right";
    return {key:p.key,pid:p.pid,name:p.name,n:p.n,made:p.made,set,entered:p.entered,avg:avg(p.bid,p.entered),spare,short:avg(p.under,set),unnamed:p.unnamed,style};
  });
}

/* ---------- Milestones ----------
   Worked out from the finished games, so fixing a round fixes these too.
   Takes one person from computeStats, over all their games. */
const MILESTONES=[
  {k:"wins",steps:[1,10,50,100,250,500],name:n=>n===1?"First win":n+" wins"},
  {k:"games",steps:[10,50,100,250,500],name:n=>n+" games played"},
  {k:"streak",steps:[5,10,15],name:n=>n+" wins in a row"},
  {k:"kaboots",steps:[1,10,25,50],name:n=>n===1?"First kaboot":n+" kaboots"},
  {k:"bid13",steps:[1,5,10],name:n=>n===1?"Bid 13 and made it":"Made a bid of 13, "+n+" times"},
  {k:"partners",steps:[3,5,10],name:n=>"Won with "+n+" partners"}
];
function milestoneName(k,n){ return MILESTONES.find(m=>m.k===k).name(n); }
function milestones(p){
  const have={wins:0,games:0,streak:0,kaboots:0,bid13:0,partners:0}, mates=new Set(), got={}; let run=0;
  for(const r of p.recent){
    have.games++; run=r.won?run+1:0; if(r.won){ have.wins++; if(r.mate) mates.add(r.mate); }
    have.streak=Math.max(have.streak,run); have.partners=mates.size; have.kaboots+=r.kab||0; have.bid13+=r.bid13||0;
    for(const m of MILESTONES) for(const n of m.steps) if(have[m.k]>=n&&!(got[m.k]||[]).some(x=>x.n===n)) (got[m.k]=got[m.k]||[]).push({n,id:r.id,at:r.at});
  }
  return MILESTONES.map(m=>({k:m.k,have:have[m.k],got:got[m.k]||[],next:m.steps.find(n=>n>have[m.k])||null}));
}
/* What each player reached in one game, for the win screen. */
function newMilestones(arch,id,nameFor){
  return computeStats(arch,nameFor).map(p=>({key:p.key,name:p.name,labels:milestones(p).flatMap(m=>m.got.filter(x=>x.id===id).map(x=>milestoneName(m.k,x.n)))})).filter(x=>x.labels.length);
}

/* ---------- Night recap ---------- */
function nightRecap(games,nameFor){
  const stats=computeStats(games,nameFor), name=k=>(stats.find(x=>x.key===k)||{}).name||"Someone";
  const table=stats.map(p=>({key:p.key,name:p.name,...played(p)})).sort((a,b)=>b.w-a.w||a.g-b.g||a.name.localeCompare(b.name));
  const pairs={}; let worst=null;
  for(const a of games.filter(x=>x.g==="t"||x.g==="f")){
    const seats=seatsOf(a);
    [0,1].forEach(t=>{ const ks=seats[t].map(x=>x.key).filter(Boolean).sort(); if(ks.length<2) return; const id=ks.join("|"); const p=pairs[id]||(pairs[id]={keys:ks,g:0,w:0}); p.g++; if(a.w===t) p.w++; });
    if(a.g==="t") (a.rounds||[]).forEach(r=>{
      if(r.tr>=r.bid) return;
      const miss=r.bid-r.tr; if(worst&&(worst.miss>miss||(worst.miss===miss&&worst.bid>=r.bid))) return;
      const who=(r.p!=null?[seats[r.b][r.p]]:seats[r.b]).filter(x=>x.key).map(x=>name(x.key)).join(" & ");
      worst={who,bid:r.bid,tr:r.tr,miss};
    });
  }
  const pair=Object.values(pairs).filter(p=>p.w).sort((a,b)=>b.w-a.w||a.g-b.g)[0]||null;
  const top=f=>{ const m=stats.map(p=>({name:p.name,n:f(p)})).sort((a,b)=>b.n-a.n)[0]; return m&&m.n?m:null; };
  return {games:games.length,table,worst,
    pair:pair&&{names:pair.keys.map(name),w:pair.w,g:pair.g},
    kaboot:top(p=>p.t.kab),queen:top(p=>p.l.q),tea:top(p=>p.l.lo)};
}
