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
  for(const n of NAMES)for(const i of [0,4,8])g.reveal(n,i);
  assert.equal(g.phase,'playing');assert.equal(g.view('Brad').players[0].revealed,3);
}
test('three independently chosen opening reveals; fourth reveal and draw before opening reject',()=>{
  const g=new Game();g.start(9);assert.throws(()=>g.draw('Brad','deck'));g.reveal('Brad',0);
  assert.throws(()=>g.reveal('Brad',0));g.reveal('Brad',4);g.reveal('Brad',8);assert.throws(()=>g.reveal('Brad',1));
  for(const n of ['Jarrett','Quinn'])for(const i of [1,2,3])g.reveal(n,i);
  assert.equal(g.phase,'playing');assert.equal(g.players[0].cards.filter(c=>c.up).length,3);
  assert.equal(g.view('Brad').players[1].cards[0].v,undefined);
});
test('draw/discard without flip advances, only deck draw can be discarded, held deck card is private',()=>{
  const g=new Game();opening(g);assert.throws(()=>g.place('Brad',1));assert.throws(()=>g.draw('Jarrett','deck'));
  g.draw('Brad','deck');assert.equal(g.view('Jarrett').held.card,null);assert.ok(g.view('Brad').held.card);
  g.discardHeld('Brad');assert.equal(g.view('Brad').turn,'Jarrett');assert.equal(g.players[0].cards.filter(c=>c.up).length,3);
  g.draw('Jarrett','discard');assert.throws(()=>g.discardHeld('Jarrett'));g.place('Jarrett',1);
  assert.equal(g.players[1].cards.filter(c=>c.up).length,4);assert.equal(g.view('Brad').turn,'Quinn');
});
test('one finisher gives each other player exactly one final turn',()=>{
  const g=new Game();opening(g);
  g.players[0].cards.forEach((c,i)=>{c.up=i!==1;});
  g.draw('Brad','discard');g.place('Brad',1);assert.equal(g.finisher,'Brad');assert.deepEqual(g.finalTurns,['Jarrett','Quinn']);
  g.draw('Jarrett','deck');g.discardHeld('Jarrett');assert.equal(g.phase,'playing');assert.deepEqual(g.finalTurns,['Quinn']);
  g.draw('Quinn','discard');g.place('Quinn',3);assert.equal(g.phase,'roundEnd');assert.ok(g.players.every(p=>p.cards.every(c=>c.up)));assert.equal(g.results.length,1);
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
    for(const n of NAMES)for(let i=0;i<3;i++)g.reveal(n,i);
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
