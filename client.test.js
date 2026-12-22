'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const {Game}=require('./game');

test('opening UI: private reversible selections, exact Flip payload, confirmation, and combo feedback',async()=>{
  const game=new Game();game.start(6);
  for(const [i,slot] of [0,4,8].entries())game.players[0].cards[slot]={v:'7',s:['♠','♥','♦'][i],up:false};
  const app={className:'',innerHTML:''},controls={innerHTML:''},toast={hidden:true};
  const store=new Map(),calls=[];
  let listener,source,version=0;
  const snapshot=()=>({...game.view('Brad'),you:'Brad',host:'Brad',connected:{Brad:true,Jarrett:true,Quinn:true},instance:'test',version:++version});
  const context=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast}[id]||null),addEventListener:(type,fn)=>{if(type==='click')listener=fn;},activeElement:null,querySelectorAll:()=>[]},
    sessionStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    crypto:webcrypto,
    EventSource:class {constructor(){source=this;}},
    setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>1,
    fetch:async (url,options)=>{
      const request=JSON.parse(options.body);calls.push(request);
      game.flip('Brad',request.indices);return {ok:true,json:async()=>({state:snapshot()})};
    },
    confirm:()=>true,console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),context);
  const emit=()=>source.onmessage({data:JSON.stringify(snapshot())});
  const click=(action,arg='')=>listener({target:{closest:()=>({dataset:{action,arg},disabled:false,classList:{add(){}},setAttribute(){}})}});
  emit();
  assert.match(app.innerHTML,/0 of 3 selected/);assert.match(app.innerHTML,/flip-button" disabled/);
  for(const n of ['brad','jarrett','quinn'])assert.match(app.innerHTML,new RegExp('back-'+n));
  click('selectOpening','0');click('selectOpening','4');click('selectOpening','8');
  assert.match(app.innerHTML,/3 of 3 selected/);
  assert.equal((app.innerHTML.match(/aria-pressed="true"/g)||[]).length,3);
  assert.match(app.innerHTML,/data-action="flip"/);
  assert.equal(calls.length,0);assert.equal(game.view('Brad').players[0].revealed,0);
  assert.ok(game.view('Jarrett').players[0].cards.every(c=>!c.up));
  click('selectOpening','4');
  assert.match(app.innerHTML,/2 of 3 selected/);assert.match(app.innerHTML,/flip-button" disabled/);
  click('selectOpening','1');
  assert.match(app.innerHTML,/3 of 3 selected/);
  click('selectOpening','1');click('selectOpening','4');
  emit(); // A server broadcast does not clear local selections.
  assert.match(app.innerHTML,/3 of 3 selected/);
  assert.equal(calls.length,0);assert.ok(game.players[0].cards.every(c=>!c.up));
  click('flip');
  await new Promise(setImmediate);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].indices,[0,8,4]);
  assert.equal(game.view('Jarrett').players[0].revealed,3);
  assert.doesNotMatch(app.innerHTML,/flip-button/);
  assert.match(app.innerHTML,/Matching diagonal! 0 points/);
  assert.equal((app.innerHTML.match(/combo-spark/g)||[]).length,3);
  game.flip('Jarrett',[1,2,3]);game.flip('Quinn',[1,2,3]);emit();
  assert.equal(game.phase,'playing');assert.doesNotMatch(app.innerHTML,/flip-button/);
  assert.match(app.innerHTML,/Your turn/);
});
