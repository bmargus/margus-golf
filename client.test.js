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

test('face-up cards use classic artwork and all four jacks have distinct family portraits',()=>{
  const app={className:'',innerHTML:''},controls={innerHTML:''},toast={hidden:true};
  const context=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast}[id]||null),addEventListener(){},activeElement:null,querySelectorAll:()=>[]},
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    crypto:webcrypto,EventSource:class {},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),context);
  const ranks=['A','2','3','4','5','6','7','8','9','10','J','Q','K'],suits=['♠','♥','♦','♣'];
  let custom=0,standard=0;
  for(const v of ranks)for(const s of suits){
    const contents=vm.runInContext('card('+JSON.stringify({v,s,up:true})+')',context);
    if(v==='J'){
      const family={'♠':['Quinn','portrait-left'],'♥':['Jarrett','portrait-right'],'♣':['Colton','portrait-colton'],'♦':['Cade','portrait-cade']};
      custom++;
      assert.match(contents,new RegExp('custom-name">'+family[s][0]+'<'));
      assert.match(contents,new RegExp(family[s][1]));
      assert.match(contents,/<b>J<\/b>/);
    }else{
      standard++;
      const asset=contents.match(/src="\/cards\/([^"]+\.webp)"/)[1];
      const f=path.join(__dirname,'public/cards',asset);assert.ok(fs.existsSync(f),asset+' missing');
      assert.ok(fs.statSync(f).size>1000);
    }
    const down=vm.runInContext('card('+JSON.stringify({v,s,up:false})+')',context);
    assert.doesNotMatch(down,/standard-face|custom-portrait|custom-name/);
  }
  assert.equal(standard,48);assert.equal(custom,4);
  for(const asset of ['family-jacks.webp','colton-jack.webp','cade-jack.webp'])assert.ok(fs.statSync(path.join(__dirname,'public/cards',asset)).size>1000);
});

test('theme plays during lobby and first opening only, supports manual pause, and fades into play',async()=>{
  const app={className:'',innerHTML:''},controls={innerHTML:''},toast={hidden:true};
  let playCalls=0,pauseCalls=0,blocked=true,clickTheme;
  const music={paused:true,volume:1,currentTime:0,addEventListener(){},play(){
    playCalls++;
    if(blocked)return Promise.reject(new Error('Blocked by autoplay policy'));
    this.paused=false;return Promise.resolve();
  },pause(){pauseCalls++;this.paused=true;}};
  const toggle={hidden:true,addEventListener(type,fn){clickTheme=fn;},setAttribute(){},textContent:''};
  const store=new Map(),timers=new Map();let timerId=0;
  const ctx=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast,'theme-song':music,'theme-toggle':toggle}[id]||null),addEventListener(){},activeElement:null,querySelectorAll:()=>[]},
    sessionStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    crypto:webcrypto,EventSource:class{},setTimeout:()=>1,clearTimeout(){},setInterval:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id;},clearInterval:id=>timers.delete(id),console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),ctx);
  const phase=(phase,round=0)=>vm.runInContext('syncTheme('+JSON.stringify({phase,round})+')',ctx);
  phase('lobby');await new Promise(setImmediate);
  assert.equal(playCalls,1);assert.equal(music.paused,true);assert.equal(toggle.hidden,false);assert.match(toggle.textContent,/Play theme/);
  blocked=false;clickTheme();await new Promise(setImmediate);assert.equal(music.paused,false);
  phase('opening',1);assert.equal(playCalls,2);assert.equal(music.paused,false);
  clickTheme();assert.equal(music.paused,true);assert.equal(store.get('margusGolfMusicMuted'),'yes');
  clickTheme();await new Promise(setImmediate);assert.equal(music.paused,false);assert.equal(store.get('margusGolfMusicMuted'),'no');
  phase('playing',1);assert.equal(toggle.hidden,true);
  const fade=[...timers.values()].find(x=>x.delay===80);assert.ok(fade);
  for(let i=0;i<5;i++)fade.fn();assert.ok(music.volume<.5);assert.equal(music.paused,false);
  for(let i=0;i<5;i++)fade.fn();assert.equal(music.paused,true);assert.equal(music.currentTime,0);
  phase('opening',2);assert.equal(music.paused,true);assert.equal(toggle.hidden,true);
  phase('lobby');assert.equal(music.paused,false);assert.equal(toggle.hidden,false);assert.equal(playCalls,4);
});
