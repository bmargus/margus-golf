'use strict';
const {randomInt,randomUUID}=require('node:crypto');
const NAMES=['Brad','Jarrett','Quinn'];
const normalizeName=name=>typeof name==='string'?name.normalize('NFC').trim().replace(/\s+/g,' '):'';
const nameKey=name=>name.toLowerCase();
const validName=name=>typeof name==='string'&&name===normalizeName(name)&&name.length<=24&&/^\p{L}[\p{L}\p{M}\p{N} .’'-]*$/u.test(name)&&!Object.hasOwn(Object.prototype,name);
const orderedNames=names=>[...NAMES.filter(n=>names.includes(n)),...names.filter(n=>!NAMES.includes(n)).sort((a,b)=>a.localeCompare(b))];
const RANKS=['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const SUITS=['♠','♥','♦','♣'];
const ROWS=[[0,1,2],[3,4,5],[6,7,8]];
const COLS=[[0,3,6],[1,4,7],[2,5,8]];
const DIAGS=[[0,4,8],[2,4,6]];
const SQUARES=[[0,1,3,4],[1,2,4,5],[3,4,6,7],[4,5,7,8]];
const value=c=>c.v==='K'?0:c.v==='A'?1:c.v==='2'?-2:['Q','J'].includes(c.v)?10:Number(c.v);
function makeDeck(){
  const deck=RANKS.flatMap(v=>SUITS.map(s=>({v,s})));
  for(let i=deck.length-1;i>0;i--){const j=randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}
  return deck;
}
function score(cards){
  const matches=(groups)=>groups.filter(g=>g.every(i=>cards[i]?.up&&cards[i].v===cards[g[0]].v));
  const rows=matches(ROWS),columns=matches(COLS),diagonals=matches(DIAGS),squares=matches(SQUARES);
  const lines=[...rows,...columns,...diagonals],lineCells=new Set(lines.flat()),squareCells=new Set(squares.flat());
  const raw=cards.filter(c=>c.up).reduce((s,c)=>s+value(c),0);
  const points=cards.reduce((s,c,i)=>s+(c.up&&!lineCells.has(i)&&!squareCells.has(i)?value(c):0),0)-20*squares.length;
  const patterns=[...rows.map(cells=>({type:'row',cells})),...columns.map(cells=>({type:'column',cells})),...diagonals.map(cells=>({type:'diagonal',cells})),...squares.map(cells=>({type:'square',cells}))];
  return {points,raw,saved:raw-points,rows:rows.length,columns:columns.length,diagonals:diagonals.length,squares:squares.length,lineCells:[...lineCells],squareCells:[...squareCells],patterns};
}
const freshStats=()=>({draws:0,discardDraws:0,opening:null});
const requireRule=(ok,msg)=>{if(!ok)throw new Error(msg);};
class Game{
  constructor(deckFactory=makeDeck){this.deckFactory=deckFactory;this.reset();}
  reset(){
    this.id=randomUUID();this.rev=0;this.phase='lobby';this.rounds=6;this.round=0;
    this.players=[];this.deck=[];this.discard=[];this.held=null;this.turn=0;
    this.finisher=null;this.finalTurns=[];this.results=[];this.log='';this.turnSince=null;this.lastMove=null;
  }
  start(rounds,names=NAMES){
    requireRule(this.phase==='lobby','A game is already in progress.');
    requireRule([6,9].includes(rounds),'Choose six or nine rounds.');
    requireRule(Array.isArray(names)&&[2,3].includes(names.length)&&names.every(validName)&&new Set(names.map(nameKey)).size===names.length,'Choose two or three different players.');
    this.rounds=rounds;
    this.players=orderedNames(names).map(name=>({name,cards:[],stats:freshStats()}));
    this.startRound();
  }
  startRound(){
    this.round++;this.phase='opening';this.deck=this.deckFactory();this.discard=[];this.held=null;
    this.finisher=null;this.finalTurns=[];this.turn=(this.round-1)%this.players.length;this.turnSince=null;
    for(const p of this.players){p.cards=Array.from({length:9},()=>({...this.deck.pop(),up:false}));p.stats=freshStats();}
    this.discard.push(this.deck.pop());
    this.log='Everyone selects three cards and confirms with Flip.';this.lastMove={type:'deal'};this.rev++;
  }
  checkIndex(index){requireRule(Number.isInteger(index)&&index>=0&&index<9,'Choose a card in your grid.');}
  flip(name,indices){
    requireRule(this.phase==='opening','Opening flips are over.');
    requireRule(Array.isArray(indices)&&indices.length===3&&new Set(indices).size===3,'Select exactly three different cards.');
    indices.forEach(i=>this.checkIndex(i));
    const p=this.players.find(p=>p.name===name);
    requireRule(p&&p.stats.opening===null&&p.cards.every(c=>!c.up),'You have already flipped your opening cards.');
    for(const i of indices)p.cards[i].up=true;
    this.lastMove={type:'flip',player:name,indices:[...indices]};
    p.stats.opening=score(p.cards).points;
    if(this.players.every(p=>p.stats.opening!==null)){
      this.phase='playing';this.turnSince=Date.now();this.log=this.players[this.turn].name+' starts.';
    }
    this.rev++;
  }
  active(name){requireRule(this.phase==='playing'&&this.players[this.turn].name===name,'It is not your turn.');}
  draw(name,source){
    this.active(name);requireRule(!this.held,'You already drew a card.');
    requireRule(source==='deck','Click a card in your grid to take the top discard.');
    requireRule(this.deck.length>0,'The draw pile is empty.');
    this.held={owner:name,source:'deck',card:this.deck.pop()};
    const p=this.players[this.turn];p.stats.draws++;
    this.log=name+' drew from the deck.';
    this.lastMove={type:'draw',player:name};
    this.turnSince=Date.now();this.rev++;
  }
  place(name,index){
    this.active(name);this.checkIndex(index);
    const p=this.players[this.turn],old=p.cards[index];
    let replacement;
    const source=this.held?'held':'discard';
    if(this.held){
      requireRule(this.held.owner===name,'It is not your drawn card.');
      replacement=this.held.card;
      this.log=name+' replaced a card with the drawn card.';
    }else{
      requireRule(this.discard.length>0,'The discard pile is empty. Draw from the deck.');
      replacement=this.discard.pop();
      p.stats.draws++;p.stats.discardDraws++;
      this.log=name+' replaced a card with the top discard.';
    }
    this.lastMove={type:'place',player:name,index,source};
    p.cards[index]={...replacement,up:true};this.discard.push({v:old.v,s:old.s});this.held=null;
    this.endTurn(p);this.rev++;
  }
  discardHeld(name){
    this.active(name);requireRule(this.held?.owner===name&&this.held.source==='deck','A card taken from the discard pile must replace one of your cards.');
    this.discard.push(this.held.card);this.held=null;this.log=name+' discarded the drawn card.';
    this.lastMove={type:'discard',player:name};
    this.endTurn(this.players[this.turn]);this.rev++;
  }
  endTurn(p){
    const alreadyFinishing=this.finisher!==null;
    if(!alreadyFinishing&&p.cards.every(c=>c.up)){
      this.finisher=p.name;this.finalTurns=this.players.map(player=>player.name).filter(n=>n!==p.name);
    }else if(alreadyFinishing){
      this.finalTurns=this.finalTurns.filter(n=>n!==p.name);
    }
    // A last card drawn from the deck is resolved normally; no further turn starts.
    if(this.deck.length===0){this.finishRound('The draw pile ran out.');return;}
    if(alreadyFinishing&&!this.finalTurns.length){this.finishRound('All final turns are complete.');return;}
    this.turn=(this.turn+1)%this.players.length;this.turnSince=Date.now();
    if(!alreadyFinishing&&this.finisher)this.log=this.finisher+' revealed all nine cards. Everyone else has one final turn.';
  }
  finishRound(reason){
    this.held=null;this.turnSince=null;
    const players=this.players.map(p=>{
      p.cards.forEach(c=>c.up=true);
      return {name:p.name,...score(p.cards),...p.stats,first:p.name===this.finisher};
    });
    this.results.push({round:this.round,reason,players});
    this.phase=this.round===this.rounds?'gameEnd':'roundEnd';
    this.log=reason;
  }
  nextRound(){requireRule(this.phase==='roundEnd','The round is not complete.');this.startRound();}
  totals(){return Object.fromEntries(this.players.map(({name})=>[name,this.results.reduce((sum,r)=>sum+r.players.find(p=>p.name===name).points,0)]));}
  summary(){
    const names=this.players.map(p=>p.name);
    const cumulative=Object.fromEntries(names.map(n=>[n,0])),out=Object.fromEntries(names.map(n=>[n,{wins:0,best:Infinity,worst:-Infinity,average:0,rows:0,columns:0,diagonals:0,squares:0,saved:0,first:0,opening:0,draws:0,discardDraws:0,deficit:0}]));
    for(const r of this.results){
      const low=Math.min(...r.players.map(p=>p.points));
      for(const p of r.players){
        const s=out[p.name];cumulative[p.name]+=p.points;
        if(p.points===low)s.wins++;
        s.best=Math.min(s.best,p.points);s.worst=Math.max(s.worst,p.points);s.average+=p.points;
        for(const key of ['rows','columns','diagonals','squares','saved','opening','draws','discardDraws'])s[key]+=p[key];
        if(p.first)s.first++;
      }
      const leader=Math.min(...Object.values(cumulative));
      for(const n of names)out[n].deficit=Math.max(out[n].deficit,cumulative[n]-leader);
    }
    for(const s of Object.values(out)){s.average/=this.results.length||1;s.opening/=this.results.length||1;s.discardPct=s.draws?100*s.discardDraws/s.draws:0;}
    return out;
  }
  view(name){
    const ending=this.phase==='roundEnd'||this.phase==='gameEnd';
    return {id:this.id,rev:this.rev,phase:this.phase,round:this.round,rounds:this.rounds,turn:this.players[this.turn]?.name||null,finisher:this.finisher,finalTurns:[...this.finalTurns],turnSince:this.turnSince,
      deckCount:this.deck.length,discard:this.discard.at(-1)||null,lastMove:this.lastMove,
      held:this.held?{owner:this.held.owner,source:this.held.source,card:this.held.owner===name?this.held.card:null}:null,
      players:this.players.map(p=>({name:p.name,cards:p.cards.map(c=>c.up?{...c}:{up:false}),visible:score(p.cards),revealed:p.cards.filter(c=>c.up).length})),
      totals:this.totals(),results:this.results,summary:ending&&this.results.length?this.summary():null,log:this.log};
  }
}
module.exports={Game,NAMES,makeDeck,score,value,normalizeName,nameKey,validName,orderedNames};

