/* Game nights and tournaments: who plays next, brackets, round robins.
   Pure functions, like logic.js, which is loaded first. */

/* The two pairs in a finished game with the winning side and the margin, or null
   when everyone played for themselves. */
function sidesOf(a){
  const f=a.final||[];
  if(a.g==="t") return {teams:seatsOf(a).map(t=>t.map(x=>x.key)),w:a.w,score:[f[0],f[1]],margin:Math.abs(f[0]-f[1])||0};
  if(a.g==="f"){ // Tarneeb 400: four scores, two teams
    const score=[f[0]+f[1],f[2]+f[3]]; // whoever got to 41 won, so the winners can have fewer points between them
    return {teams:seatsOf(a).map(t=>t.map(x=>x.key)),w:a.w,score,margin:score[a.w]-score[1-a.w]||0};
  }
  if(a.g==="x"&&(a.over||{}).partners){ // Trix: over.win is a list of seats, empty for a draw
    if(!a.over.win.length) return null;
    const k=seatsOf(a).map(x=>x.key), score=[f[0]+f[2],f[1]+f[3]];
    return {teams:[[k[0],k[2]],[k[1],k[3]]],w:a.over.win.includes(0)?0:1,score,margin:Math.abs(score[0]-score[1])||0};
  }
  if(a.g==="l"&&(a.over||{}).partners){
    const k=seatsOf(a).map(x=>x.key), score=[f[0]+f[2],f[1]+f[3]];
    return {teams:[[k[0],k[2]],[k[1],k[3]]],w:a.over.win,score,margin:Math.abs(score[0]-score[1])||0};
  }
  return null;
}
function pairKey(p){ return p.slice().sort().join("|"); }
/* A draw every screen agrees on: the same text always gives the same number. */
function drawNo(text){ let h=2166136261; for(const c of text){ h^=c.codePointAt(0); h=Math.imul(h,16777619); } h^=h>>>15; h=Math.imul(h,2246822507); h^=h>>>13; return h>>>0; }

/* ---------- Game night ---------- */
/* A night is {id, at, end, here:[{id, at}]}. It closes itself at 6 in the morning. */
function nightOn(n,now=Date.now()){ return !!n&&!n.end&&nightKey(n.at)===nightKey(now); }
function nightGames(n,arch){ return arch.filter(a=>a.at>=n.at&&nightKey(a.at)===nightKey(n.at)&&(!n.end||a.at<=n.end)).sort((x,y)=>x.at-y.at); }
/* Longest wait first. People who haven't played yet go before everyone who has;
   between people who got up from the same game, whoever has played less stays. */
function nightQueue(here,games,seed){
  const seen={};
  for(const a of games) for(const x of seatsOf(a).flat()) if(x.key){ const s=seen[x.key]||(seen[x.key]={g:0,last:0}); s.g++; s.last=Math.max(s.last,a.at); }
  return here.map(h=>{ const s=seen[h.id]; return {id:h.id,g:s?s.g:0,since:s?s.last:h.at,draw:drawNo(seed+games.length+h.id)}; })
    .sort((a,b)=>(a.g>0)-(b.g>0)||a.since-b.since||a.g-b.g||a.draw-b.draw);
}
/* The next four and how they pair up: new partners first, then the closest match by rating.
   busy = people playing at another table. */
function nightNext(here,games,busy,R,seed){
  const free=nightQueue(here.filter(h=>!busy.includes(h.id)),games,seed).map(x=>x.id);
  if(free.length<4) return null;
  const four=free.slice(0,4), val=k=>R[k]==null?1000:R[k], together={};
  for(const a of games){ const s=sidesOf(a); if(s) s.teams.forEach(t=>{const k=pairKey(t); together[k]=(together[k]||0)+1;}); }
  const ways=[[0,1,2,3],[0,2,1,3],[0,3,1,2]].map(w=>{
    const k=w.map(i=>four[i]), teams=[[k[0],k[1]],[k[2],k[3]]];
    return {teams,again:teams.reduce((n,t)=>n+(together[pairKey(t)]||0),0),gap:Math.abs(val(k[0])+val(k[1])-val(k[2])-val(k[3])),draw:drawNo(seed+games.length+pairKey(teams[0]))};
  }).sort((a,b)=>a.again-b.again||(Math.abs(a.gap-b.gap)>1e-6?a.gap-b.gap:a.draw-b.draw));
  return {teams:ways[0].teams,out:free.slice(4)};
}

/* ---------- Tournaments ----------
   A tournament is {id, at, end, g, kind:"ko"|"rr", s, teams:[{n, p:[id,id]}], walk:{match:team}}.
   Results are never stored: they are read from the finished games, which carry
   {cup:{id, m}}. So fixing a round or undoing one also corrects the bracket. */
const KO_MAX=16, RR_MAX=8;
/* Where each seed goes so that byes are spread out and the first two can only meet in the final. */
function seedOrder(size){ let o=[0]; while(o.length<size){ const n=o.length*2; o=o.flatMap(s=>[s,n-1-s]); } return o; }
/* Everyone against everyone once, in rounds where nobody plays twice. */
function rrRounds(n){
  const t=Array.from({length:n+n%2},(_,i)=>i<n?i:null), out=[];
  for(let r=0;r<t.length-1;r++){
    const round=[];
    for(let i=0;i<t.length/2;i++){ const a=t[i], b=t[t.length-1-i]; if(a!=null&&b!=null) round.push(r%2?[b,a]:[a,b]); }
    out.push(round); t.splice(1,0,t.pop());
  }
  return out;
}
function matchCount(kind,n){ return kind==="ko"?n-1:n*(n-1)/2; }
/* Fills in the matches: [{name, matches:[{id, a, b, w, score, walk, bye}]}] by round, a and b being
   team numbers (null = not known yet), plus the standings and the champions once it's decided. */
function cupBoard(c,arch){
  const keys=c.teams.map(t=>pairKey(t.p)), played={};
  for(const a of arch.filter(x=>x.cup&&x.cup.id===c.id).sort((x,y)=>x.at-y.at)) (played[a.cup.m]||(played[a.cup.m]=[])).push(a);
  const decide=m=>{
    if(m.a==null||m.b==null) return m;
    for(const g of played[m.id]||[]){ // the first finished game between these two pairs counts
      const s=sidesOf(g); if(!s) continue;
      const k=s.teams.map(pairKey), flip=k[0]===keys[m.b]&&k[1]===keys[m.a];
      if(!flip&&!(k[0]===keys[m.a]&&k[1]===keys[m.b])) continue;
      return {...m,w:(s.w===0)!==flip?m.a:m.b,score:flip?[s.score[1],s.score[0]]:s.score,margin:s.margin};
    }
    const w=(c.walk||{})[m.id];
    return w===m.a||w===m.b?{...m,w,walk:true}:m;
  };
  const blank=(r,i,a,b)=>({id:`r${r+1}m${i+1}`,a,b,w:null,score:null,margin:0});
  const n=c.teams.length;
  if(c.kind==="rr"){
    const rounds=rrRounds(n).map((ms,r)=>({name:"Round "+(r+1),matches:ms.map(([a,b],i)=>decide(blank(r,i,a,b)))}));
    const all=rounds.flatMap(r=>r.matches), table=c.teams.map((_,i)=>({i,g:0,w:0,diff:0}));
    for(const m of all) if(m.w!=null){ const l=m.w===m.a?m.b:m.a; table[m.w].g++; table[l].g++; table[m.w].w++; table[m.w].diff+=m.margin; table[l].diff-=m.margin; }
    // wins, then point difference, then the match between the two
    const h2h=(x,y)=>{ const m=all.find(q=>(q.a===x&&q.b===y)||(q.a===y&&q.b===x)); return m.w===x?-1:m.w===y?1:0; };
    table.sort((x,y)=>y.w-x.w||y.diff-x.diff||h2h(x.i,y.i)||x.i-y.i);
    return {rounds,table,champ:all.every(m=>m.w!=null)?table[0].i:null};
  }
  let size=2; while(size<n) size*=2;
  let slots=seedOrder(size).map(s=>s<n?s:null), first=true; const rounds=[];
  while(slots.length>1){
    const left=slots.length, matches=[];
    for(let i=0;i<left/2;i++){
      const a=slots[2*i], b=slots[2*i+1], m=blank(rounds.length,i,a,b);
      matches.push(first&&(a==null||b==null)?{...m,w:a==null?b:a,bye:true}:decide(m));
    }
    rounds.push({name:left===2?"Final":left===4?"Semi-finals":left===8?"Quarter-finals":"Round of "+left,matches});
    slots=matches.map(m=>m.w); first=false;
  }
  return {rounds,table:null,champ:slots[0]};
}
/* Strongest with weakest, so the pairs come out as even as they can. */
function fairPairs(ids,R){
  const val=k=>R[k]==null?1000:R[k], s=ids.slice().sort((a,b)=>val(b)-val(a));
  return Array.from({length:s.length/2},(_,i)=>[s[i],s[s.length-1-i]]);
}
