const express=require('express');
const http=require('http');
const {Server}=require('socket.io');
const app=express(),server=http.createServer(app),io=new Server(server);
app.use(express.static('public'));
const NAMES=['Brad','Jarrett','Quinn'];
let state={phase:'lobby',players:[],rounds:6,round:0,turn:0,deck:[],discard:[],held:null,finisher:null,finalTurns:[],log:'Welcome to Margus Golf!',scores:{Brad:[],Jarrett:[],Quinn:[]},host:null};
const sockets={};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a};
const makeDeck=()=>shuffle(Array.from({length:2},()=>['A','2','3','4','5','6','7','8','9','10','J','Q','K'].flatMap(v=>['♠','♥','♦','♣'].map(s=>({v,s})))).flat());
const value=c=>c.v==='A'?1:c.v==='K'?0:['J','Q'].includes(c.v)?10:Number(c.v);
function view(name){return {...state,deck:undefined,deckCount:state.deck.length,discard:state.discard.at(-1)||null,held:state.held?{source:state.held.source,card:state.held.owner===name?state.held.card:null}:null,players:state.players.map(p=>({...p,cards:p.cards?.map(c=>({up:c.up,v:c.up?c.v:undefined,s:c.up?c.s:undefined}))})),you:name,connected:!!sockets[name]};}
function send(){for(const s of io.sockets.sockets.values())s.emit('state',view(s.data.name));}
function note(s,msg){s.emit('errorMessage',msg)}
function active(s){return state.phase==='playing'&&state.players[state.turn]?.name===s.data.name}
function nextTurn(){if(state.finisher!==null){let name=state.players[state.turn].name;state.finalTurns=state.finalTurns.filter(n=>n!==name);if(!state.finalTurns.length){finishRound();return;}}state.turn=(state.turn+1)%state.players.length;while(state.finisher!==null&&!state.finalTurns.includes(state.players[state.turn].name))state.turn=(state.turn+1)%state.players.length;}
function startRound(){state.round++;state.phase='playing';state.deck=makeDeck();state.discard=[];state.held=null;state.finisher=null;state.finalTurns=[];for(const p of state.players){p.cards=Array.from({length:9},()=>({...state.deck.pop(),up:false}));p.cards[3].up=true;p.cards[5].up=true;}state.discard.push(state.deck.pop());state.turn=(state.round-1)%state.players.length;state.log=`Round ${state.round} of ${state.rounds}. ${state.players[state.turn].name} starts!`;send();}
function score(cards){let total=0;for(let col=0;col<3;col++){let group=[cards[col],cards[col+3],cards[col+6]];if(group.every(c=>c.v===group[0].v))continue;total+=group.reduce((a,c)=>a+value(c),0);}return total;}
function finishRound(){state.phase='roundEnd';state.held=null;for(const p of state.players){p.cards.forEach(c=>c.up=true);state.scores[p.name].push(score(p.cards));}state.log=`Round ${state.round} complete!`;if(state.round===state.rounds){state.phase='gameEnd';let totals=state.players.map(p=>({name:p.name,total:state.scores[p.name].reduce((a,b)=>a+b,0)}));let low=Math.min(...totals.map(x=>x.total));state.log=`🏆 ${totals.filter(x=>x.total===low).map(x=>x.name).join(' & ')} ${totals.filter(x=>x.total===low).length>1?'tie for the win!':'wins Margus Golf!'}`;}send();}
function reset(){state={phase:'lobby',players:[],rounds:6,round:0,turn:0,deck:[],discard:[],held:null,finisher:null,finalTurns:[],log:'Welcome to Margus Golf!',scores:{Brad:[],Jarrett:[],Quinn:[]},host:null};send()}
io.on('connection',socket=>{
 socket.emit('state',view(null));
 socket.on('join',name=>{if(!NAMES.includes(name))return note(socket,'Choose a family player.');if(sockets[name]&&sockets[name]!==socket.id){io.sockets.sockets.get(sockets[name])?.emit('replaced');}sockets[name]=socket.id;socket.data.name=name;if(!state.host)state.host=name;send();});
 socket.on('setup',({names,rounds})=>{if(state.phase!=='lobby')return;if(socket.data.name!==state.host)return note(socket,'Only the host can start.');if(!Array.isArray(names)||names.length<2||names.length>3||names.some(n=>!NAMES.includes(n))||new Set(names).size!==names.length||![6,9].includes(rounds))return;state.players=names.map(name=>({name,cards:[]}));state.rounds=rounds;state.scores={Brad:[],Jarrett:[],Quinn:[]};state.round=0;startRound();});
 socket.on('draw',source=>{if(!active(socket)||state.held)return;if(!['deck','discard'].includes(source))return;if(source==='discard'&&!state.discard.length)return;if(source==='deck'&&!state.deck.length){if(state.discard.length<=1)return note(socket,'No cards left to draw.');let top=state.discard.pop();state.deck=shuffle(state.discard);state.discard=[top];}state.held={owner:socket.data.name,source,card:source==='deck'?state.deck.pop():state.discard.pop()};send();});
 socket.on('place',index=>{if(!active(socket)||state.held?.owner!==socket.data.name)return;let p=state.players[state.turn];if(!Number.isInteger(index)||index<0||index>8)return;let old=p.cards[index];p.cards[index]={...state.held.card,up:true};state.discard.push({v:old.v,s:old.s});state.held=null;state.log=`${p.name} swaps a card.`;endTurn(p);});
 socket.on('discardHeld',()=>{if(!active(socket)||state.held?.owner!==socket.data.name||state.held.source!=='deck')return;state.discard.push(state.held.card);state.held=null;state.log=`${socket.data.name} discards and flips a card.`;send();});
 socket.on('flip',index=>{if(!active(socket)||state.held||!state.log.endsWith('discards and flips a card.'))return;let p=state.players[state.turn];if(!Number.isInteger(index)||index<0||index>8||p.cards[index].up)return; p.cards[index].up=true;state.log=`${p.name} flips a card.`;endTurn(p);});
 function endTurn(p){if(state.finisher===null&&p.cards.every(c=>c.up)){state.finisher=p.name;state.finalTurns=state.players.filter(x=>x.name!==p.name).map(x=>x.name);state.log=`🎉 ${p.name} is out! Everyone else gets one last turn.`;}nextTurn();send();}
 socket.on('nextRound',()=>{if(state.phase!=='roundEnd'||socket.data.name!==state.host)return;startRound();});
 socket.on('again',()=>{if(state.phase!=='gameEnd'||socket.data.name!==state.host)return;let names=state.players.map(p=>p.name),rounds=state.rounds;state.round=0;state.scores={Brad:[],Jarrett:[],Quinn:[]};state.players=names.map(name=>({name,cards:[]}));state.rounds=rounds;startRound();});
 socket.on('quit',()=>{if(socket.data.name!==state.host)return note(socket,'Only the host can end the game.');reset();});
 socket.on('disconnect',()=>{if(sockets[socket.data.name]===socket.id)delete sockets[socket.data.name];send();});
});
server.listen(process.env.PORT||3000,()=>console.log('Margus Golf ready'));
