const { Game, best7, handName } = require('../engine');
// hand eval sanity
const t=(c)=>handName(best7(c).score);
console.log(t(['As','Ks','Qs','Js','Ts','2d','3c']), t(['Ah','2s','3d','4c','5h','9d','Kc']), t(['Ah','Ad','Ac','Kc','Kh','2d','3s']), t(['2h','2d','3c','3h','4s','4d','Kc']));
let hands=0;
for(let trial=0;trial<300;trial++){
  const g=new Game({sb:5,bb:10,startChips:200+Math.floor(Math.random()*800)});
  const n=2+Math.floor(Math.random()*7);
  for(let i=0;i<n;i++){const s=g.addPlayer('p'+i,'P'+i); g.seats[s].chips=50+Math.floor(Math.random()*1000);}
  const total=()=>g.players.reduce((a,p)=>a+p.chips+p.bet,0)+g.pot;
  let T=total();
  for(let h=0;h<40;h++){
    g.stage='waiting';
    let st=g.startHand(); if(!st) break; hands++;
    let guard=0;
    while(st!=='end'){
      if(++guard>500) throw new Error('stall');
      if(st==='street'){ st=g.nextStreet(); continue; }
      const p=g.seats[g.toAct]; if(!g.canAct(p)) throw new Error('bad toAct');
      const r=Math.random(); let res;
      if(r<0.15) res=g.act(p.seat,'fold');
      else if(r<0.55) res=g.act(p.seat,'call');
      else if(r<0.65) res=g.act(p.seat,'allin');
      else res=g.act(p.seat,'raise',g.currentBet+g.minRaise+Math.floor(Math.random()*50));
      if(!res.ok){ res=g.act(p.seat,'call'); if(!res.ok) throw new Error(res.error);} 
      st=res.status;
      // 폴드한 사람이 핸드 도중 일어남 (칩은 들고 나감)
      if(p.folded && Math.random()<0.3){ T-=p.chips; g.removePlayer(p.seat); }
      if(total()!==T) throw new Error('chips mismatch mid '+total()+' '+T);
    }
    if(total()!==T) throw new Error('chips mismatch end');
  }
}
console.log('ok hands',hands);
