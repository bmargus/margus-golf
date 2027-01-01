'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Game,NAMES,makeDeck,score,value}=require('./game');
const card=(v,s='♠',up=true)=>({v,s,up});
const fill=()=>Array.from({length:9},()=>card('K','♠',false));
const combo=(cells,v='7')=>{const cards=fill();cells.forEach((i,j)=>cards[i]=card(v,['♠','♥','♦','♣'][j]));return cards;};
test('one deck: unique 52 standard cards, no jokers, correct rank values',()=>{
  const d=makeDeck();assert.equal(d.length,52);assert.equal(new Set(d.map(c=>c.v+c.s)).size,52);
  assert.deepEqual(['A','2','3','4','5','6','7','8','9','10','J','Q','K'].map(v=>value(card(v))),[1,-2,3,4,5,6,7,8,9,10,10,10,0]);
});
test('all 8 lines score zero, 4 adjacent squares score -20; outer corners do not',()=>{
  for(const cells of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]){
    const s=score(combo(cells));assert.equal(s.points,0);assert.equal(s.rows+s.columns+s.diagonals,1);assert.equal(s.saved,21);
  }
  for(const cells of [[0,1,3,4],[1,2,4,5],[3,4,6,7],[4,5,7,8]]){
    const s=score(combo(cells));assert.equal(s.points,-20);assert.equal(s.squares,1);assert.equal(s.saved,48);
  }
  assert.equal(score(combo([0,2,6,8])).points,28);
  assert.equal(score(combo([0,1,2],'2')).points,0);
});
test('hidden matching ranks do not count and unrelated cards retain points',()=>{
  const c=combo([0,1,2]);c[1].up=false;c[8]=card('2');assert.equal(score(c).points,12);assert.equal(score(c).rows,0);
  c[1].up=true;assert.equal(score(c).points,-2);
});
function opening(g){
  g.start(6);assert.equal(g.deck.length,24);assert.equal(g.phase,'opening');
  assert.ok(g.players.every(p=>p.cards.every(c=>!c.up)));
  for(const n of NAMES)g.flip(n,[0,4,8]);
  assert.equal(g.phase,'playing');assert.equal(g.view('Brad').players[0].revealed,3);
}
test('opening flip is all-or-nothing, three distinct indices, private until confirmed',()=>{
  const g=new Game();g.start(9);
  assert.throws(()=>g.draw('Brad','deck'));
  for(const invalid of [null,[],[0,1],[0,0,1],[0,1,2,3],[0,1,9],[0,1,'2']]){
    assert.throws(()=>g.flip('Brad',invalid));assert.ok(g.players[0].cards.every(c=>!c.up));
  }
  assert.ok(g.view('Brad').players.every(p=>p.cards.every(c=>c.v===undefined)));
  g.flip('Brad',[0,4,8]);
  assert.equal(g.view('Quinn').players[0].revealed,3);
  assert.equal(g.phase,'opening');
  assert.throws(()=>g.flip('Brad',[1,2,3]));
  g.flip('Quinn',[1,2,3]);assert.equal(g.phase,'opening');
  g.flip('Jarrett',[1,2,3]);assert.equal(g.phase,'playing');
  assert.equal(g.players[0].cards.filter(c=>c.up).length,3);
  assert.equal(g.view('Brad').players[1].cards[0].v,undefined);
  assert.throws(()=>g.flip('Brad',[0,1,2]));
});
test('visible combo descriptors identify precisely which matching cards should celebrate',()=>{
  const line=score(combo([0,4,8]));assert.deepEqual(line.patterns,[{type:'diagonal',cells:[0,4,8]}]);
  const square=score(combo([4,5,7,8]));assert.deepEqual(square.patterns,[{type:'square',cells:[4,5,7,8]}]);
  const c=combo([0,4,8]);c[0].up=false;assert.deepEqual(score(c).patterns,[]);
});
test('grid click immediately swaps top discard for any own card, including face-up cards',()=>{
  const g=new Game();opening(g);
  assert.throws(()=>g.place('Jarrett',1));
  assert.throws(()=>g.draw('Brad','discard'));
  assert.throws(()=>g.discardHeld('Brad'));
  const count=g.deck.length,top={...g.discard.at(-1)},old={...g.players[0].cards[1]};
  g.place('Brad',1);
  assert.deepEqual(g.players[0].cards[1],{...top,up:true});
  assert.deepEqual(g.discard.at(-1),{v:old.v,s:old.s});
  assert.equal(g.deck.length,count);assert.equal(g.held,null);assert.equal(g.turn,1);
  assert.equal(g.players[0].stats.draws,1);assert.equal(g.players[0].stats.discardDraws,1);
  const known={...g.players[1].cards[0]};
  assert.ok(known.up);
  g.place('Jarrett',0);
  assert.deepEqual(g.players[1].cards[0],{v:old.v,s:old.s,up:true});
  assert.deepEqual(g.discard.at(-1),{v:known.v,s:known.s});
  assert.equal(g.players[1].cards.filter(c=>c.up).length,3);assert.equal(g.turn,2);
});
test('deck draw is private; discard it without flipping or place it instead of taking the top discard',()=>{
  const g=new Game();opening(g);assert.throws(()=>g.draw('Jarrett','deck'));
  g.draw('Brad','deck');assert.equal(g.view('Jarrett').held.card,null);assert.ok(g.view('Brad').held.card);
  assert.deepEqual(g.view('Jarrett').lastMove,{type:'draw',player:'Brad'});
  const drawn={...g.held.card};assert.throws(()=>g.draw('Brad','deck'));
  g.discardHeld('Brad');assert.equal(g.view('Brad').turn,'Jarrett');
  assert.deepEqual(g.view('Quinn').lastMove,{type:'discard',player:'Brad'});
  assert.deepEqual(g.discard.at(-1),drawn);assert.equal(g.players[0].cards.filter(c=>c.up).length,3);
  g.draw('Jarrett','deck');const replacement={...g.held.card};const old={...g.players[1].cards[1]};
  g.place('Jarrett',1);assert.deepEqual(g.players[1].cards[1],{...replacement,up:true});
  assert.deepEqual(g.discard.at(-1),{v:old.v,s:old.s});
  assert.deepEqual(g.view('Quinn').lastMove,{type:'place',player:'Jarrett',index:1,source:'held'});
  assert.equal(g.players[1].cards.filter(c=>c.up).length,4);assert.equal(g.view('Brad').turn,'Quinn');
});
test('one finisher gives each other player exactly one final turn',()=>{
  const g=new Game();opening(g);
  g.players[0].cards.forEach((c,i)=>{c.up=i!==1;});
  g.place('Brad',1);assert.equal(g.finisher,'Brad');assert.deepEqual(g.finalTurns,['Jarrett','Quinn']);
  g.draw('Jarrett','deck');g.discardHeld('Jarrett');assert.equal(g.phase,'playing');assert.deepEqual(g.finalTurns,['Quinn']);
  g.place('Quinn',3);assert.equal(g.phase,'roundEnd');assert.ok(g.players.every(p=>p.cards.every(c=>c.up)));assert.equal(g.results.length,1);
  g.nextRound();assert.equal(g.phase,'opening');assert.equal(g.view('Brad').turn,'Jarrett');
});
test('last deck card can be resolved, then round scores without recycling discards',()=>{
  const g=new Game();opening(g);
  for(let i=0;i<24;i++){const n=g.view(null).turn;g.draw(n,'deck');if(i===23)assert.equal(g.phase,'playing');g.discardHeld(n);}
  assert.equal(g.phase,'roundEnd');assert.equal(g.deck.length,0);assert.equal(g.discard.length,25);
  assert.ok(g.players.every(p=>p.cards.every(c=>c.up)));assert.equal(g.results[0].reason,'The draw pile ran out.');
  assert.equal(g.summary().Brad.draws,8);
});
for(const rounds of [6,9])test('complete '+rounds+'-round games with card conservation and stats',()=>{
  const g=new Game();g.start(rounds);
  for(let r=1;r<=rounds;r++){
    for(const n of NAMES)g.flip(n,[0,1,2]);
    let turns=0;
    while(g.phase==='playing'){
      assert.ok(turns++<100);
      const p=g.players[g.turn];g.draw(p.name,'deck');
      const hidden=p.cards.findIndex(c=>!c.up);
      if(hidden>=0)g.place(p.name,hidden);else g.discardHeld(p.name);
    }
    const cards=[...g.players.flatMap(p=>p.cards),...g.deck,...g.discard];
    assert.equal(cards.length,52);assert.equal(new Set(cards.map(c=>c.v+c.s)).size,52);
    assert.equal(g.results.length,r);
    if(r<rounds)g.nextRound();
  }
  assert.equal(g.phase,'gameEnd');
  for(const n of NAMES){assert.equal(g.totals()[n],g.results.reduce((s,r)=>s+r.players.find(p=>p.name===n).points,0));assert.ok(Number.isFinite(g.summary()[n].opening));}
});

const pairs=[['Brad','Jarrett'],['Brad','Quinn'],['Jarrett','Quinn'],['Brad','Vicki'],['Alex','Sam']];
test('roster must contain two or three distinct valid names',()=>{
  for(const roster of [[],['Brad'],['Brad','Brad'],['Brad','brad'],['Brad','<script>'],['Brad','constructor'],NAMES.concat('Brad'),null]){
    const g=new Game();assert.throws(()=>g.start(6,roster));assert.equal(g.phase,'lobby');
  }
});
for(const names of pairs){
  const absent=NAMES.find(n=>!names.includes(n));
  for(const rounds of [6,9])test('complete '+rounds+'-round game: '+names.join(' / '),()=>{
    const g=new Game();g.start(rounds,names);
    for(let r=1;r<=rounds;r++){
      assert.equal(g.deck.length,33);assert.equal(g.view(names[0]).turn,names[(r-1)%2]);
      assert.deepEqual(g.players.map(p=>p.name),names);
      assert.throws(()=>g.flip(absent,[0,1,2]));
      g.flip(names[0],[0,1,2]);assert.equal(g.phase,'opening');
      g.flip(names[1],[0,1,2]);assert.equal(g.phase,'playing');
      const starter=names[(r-1)%2],other=names[r%2];
      assert.throws(()=>g.draw(absent,'deck'));
      g.draw(starter,'deck');assert.equal(g.view(other).held.card,null);assert.equal(g.view(absent).held.card,null);
      assert.ok(g.view(starter).held.card);
      g.discardHeld(starter);assert.equal(g.view(other).turn,other);
      g.place(other,0);assert.equal(g.view(starter).turn,starter);
      if(r===1){
        for(let i=0;i<32;i++){const n=g.view(null).turn;g.draw(n,'deck');g.discardHeld(n);}
        assert.equal(g.results.at(-1).reason,'The draw pile ran out.');
      }else{
        let turns=0;
        while(g.phase==='playing'){
          assert.ok(turns++<20);
          const p=g.players[g.turn],hidden=p.cards.findIndex(c=>!c.up);
          g.place(p.name,hidden<0?0:hidden);
          if(g.phase==='playing'&&g.finisher){
            assert.deepEqual(g.finalTurns,names.filter(n=>n!==g.finisher));
            assert.equal(g.view(null).turn,g.finalTurns[0]);
          }
        }
        assert.equal(g.results.at(-1).reason,'All final turns are complete.');
      }
      assert.deepEqual(g.results.at(-1).players.map(p=>p.name),names);
      const cards=[...g.players.flatMap(p=>p.cards),...g.deck,...g.discard];
      assert.equal(cards.length,52);assert.equal(new Set(cards.map(c=>c.v+c.s)).size,52);
      assert.ok(g.players.every(p=>p.cards.every(c=>c.up)));
      if(r<rounds)g.nextRound();
    }
    assert.equal(g.phase,'gameEnd');
    assert.deepEqual(Object.keys(g.totals()),names);assert.deepEqual(Object.keys(g.summary()),names);
    for(const name of names){
      assert.equal(g.totals()[name],g.results.reduce((s,r)=>s+r.players.find(p=>p.name===name).points,0));
      assert.ok(Object.values(g.summary()[name]).every(Number.isFinite));
    }
  });
}
