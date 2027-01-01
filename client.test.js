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
  assert.equal((app.innerHTML.match(/opening-choice picked[^>]*aria-pressed="true"/g)||[]).length,3);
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

test('drawn slot is separate, private, and round/finisher announcements are once per transition',()=>{
  const game=new Game();game.start(6);
  const app={className:'',innerHTML:''},controls={innerHTML:''},toast={hidden:true},announcement={hidden:true,innerHTML:''};
  let source,version=0;
  const store=new Map();
  const context=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast,announcement}[id]||null),addEventListener(){},activeElement:null,querySelectorAll:()=>[]},
    sessionStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    crypto:webcrypto,EventSource:class {constructor(){source=this;}},
    setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),context);
  const emit=(name='Brad')=>source.onmessage({data:JSON.stringify({...game.view(name),you:name,host:'Brad',connected:{Brad:true,Jarrett:true,Quinn:true},instance:'test',version:++version})});
  const slot=id=>app.innerHTML.match(new RegExp('<button[^>]+data-card-id="pile-'+id+'"[^>]*>.*?</button>'))[0];
  emit();assert.match(announcement.innerHTML,/Round 1!/);
  announcement.hidden=true;emit();assert.equal(announcement.hidden,true);
  for(const name of ['Brad','Jarrett','Quinn']){game.flip(name,[0,4,8]);emit();}
  assert.match(slot('deck'),/deck-count[^>]*>24</);
  assert.match(slot('held'),/class="card empty/);
  assert.equal((app.innerHTML.match(/This round/g)||[]).length,3);
  game.draw('Brad','deck');emit();
  assert.match(slot('deck'),/deck-count[^>]*>23</);
  assert.match(slot('held'),/class="card face/);
  assert.match(slot('deck'),/class="card down/);
  emit('Jarrett');assert.match(slot('held'),/class="card down/);
  assert.doesNotMatch(slot('held'),/standard-face|custom-portrait/);
  assert.match(app.innerHTML,/Brad’s draw/);
  assert.equal(game.view('Jarrett').held.card,null);
  game.players[0].cards.forEach((c,i)=>{c.up=i!==1;});
  game.place('Brad',1);emit('Jarrett');
  assert.match(announcement.innerHTML,/Brad has revealed all nine cards!/);
  assert.match(announcement.innerHTML,/Jarrett and Quinn each have one final turn/);
  assert.match(app.innerHTML,/final-notice/);
  assert.match(slot('held'),/class="card empty/);
  game.place('Jarrett',1);emit('Jarrett');assert.match(app.innerHTML,/Quinn has one final turn remaining/);
  game.place('Quinn',1);emit('Jarrett');assert.equal(game.phase,'roundEnd');
  game.round=5;game.nextRound();emit('Jarrett');
  assert.match(announcement.innerHTML,/Final round!/);
  assert.match(announcement.innerHTML,/Round 6 of 6/);
});

test('motion uses private card backs, public transfers, correct destinations, and respects reduced motion',()=>{
  const app={className:'',innerHTML:''},controls={innerHTML:''},toast={hidden:true};
  const ghosts=[],sounds=[];
  let reduced=false;
  const rect=(left,top)=>({left,top,width:76,height:100});
  const positions={'pile-deck':rect(0,0),'pile-held':rect(90,0),'pile-discard':rect(180,0),'Brad-card-1':rect(210,180)};
  const elements=Object.entries(positions).map(([cardId,r])=>({dataset:{cardId},getBoundingClientRect:()=>r,classList:{toggle(){}}}));
  const context=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast}[id]||null),addEventListener(){},activeElement:null,querySelectorAll:()=>elements,
      body:{appendChild(el){ghosts.push(el);}},createElement(){
        const el={style:{},classList:{add(){}},setAttribute(){},remove(){this.removed=true;},animate(frames,opts){this.frames=frames;this.options=opts;return {cancel(){}};}};
        return {set innerHTML(html){el.html=html;},firstElementChild:el};
      }},
    matchMedia:()=>({matches:reduced}),
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    crypto:webcrypto,EventSource:class{},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,console,sounds
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),context);
  vm.runInContext('cardSound=(delay,kind)=>sounds.push({delay,kind})',context);
  const game=new Game();game.start(6);for(const name of ['Brad','Jarrett','Quinn'])game.flip(name,[0,4,8]);
  const snapshot=()=>({...game.view('Jarrett'),you:'Jarrett'});
  const transition=(a,b)=>vm.runInContext('motionFor('+JSON.stringify(a)+','+JSON.stringify(b)+',cardRects())',context);
  let previous=snapshot();game.draw('Brad','deck');transition(previous,snapshot());
  assert.equal(ghosts.length,1);assert.match(ghosts[0].html,/class="card down/);assert.doesNotMatch(ghosts[0].html,/standard-face|custom-portrait/);
  assert.equal(ghosts[0].frames.at(-1).left,'90px');assert.equal(sounds.length,1);
  previous=snapshot();game.place('Brad',1);transition(previous,snapshot());
  assert.equal(ghosts.length,3);assert.match(ghosts[1].html,/class="card down/);
  assert.equal(ghosts[1].frames.at(-1).left,'180px');
  assert.match(ghosts[2].html,/class="card face/);assert.equal(ghosts[2].frames.at(-1).top,'180px');assert.equal(sounds.length,3);
  reduced=true;previous=snapshot();game.draw('Jarrett','deck');transition(previous,snapshot());assert.equal(ghosts.length,3);assert.equal(sounds.length,4);
});


test('two-player lobby, waiting third seat, board and results show only the active pair',async()=>{
  const game=new Game(),names=['Jarrett','Quinn'];
  const app={className:'',innerHTML:''},controls={innerHTML:''},toast={hidden:true},announcement={hidden:true,innerHTML:''};
  let source,listener,version=0;
  const calls=[],connected={Brad:false,Jarrett:true,Quinn:false};
  const snapshot=(name='Jarrett')=>({...game.view(name),you:name,host:'Jarrett',connected,instance:'test',version:++version});
  const context=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast,announcement}[id]||null),addEventListener:(type,fn)=>{if(type==='click')listener=fn;},activeElement:null,querySelectorAll:()=>[]},
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    crypto:webcrypto,EventSource:class{constructor(){source=this;}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,
    fetch:async(url,options)=>{
      const request=JSON.parse(options.body);calls.push(request);
      game.start(request.rounds,request.players);
      return {ok:true,json:async()=>({state:snapshot()})};
    },confirm:()=>true,console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),context);
  const emit=(name='Jarrett')=>source.onmessage({data:JSON.stringify(snapshot(name))});
  emit();assert.match(app.innerHTML,/primary" disabled[^>]*>Start Game/);
  assert.match(app.innerHTML,/club-crest/);assert.match(app.innerHTML,/Margus <span>Golf/);assert.match(app.innerHTML,/portrait-frame/);
  connected.Quinn=true;emit();assert.match(app.innerHTML,/data-action="start"[^>]*>Start 2-Player Game/);
  connected.Brad=true;emit();assert.match(app.innerHTML,/Start 3-Player Game/);
  connected.Brad=false;emit();
  listener({target:{closest:()=>({dataset:{action:'start',arg:''},disabled:false,classList:{add(){}},setAttribute(){}})}});
  await new Promise(setImmediate);assert.deepEqual(calls[0].players,names);
  assert.match(app.innerHTML,/board players-2/);assert.doesNotMatch(app.innerHTML,/Brad’s cards|club-crest|portrait-frame/);
  connected.Brad=true;emit('Brad');assert.match(app.innerHTML,/join the next game/);assert.doesNotMatch(app.innerHTML,/data-action="flip"|class="board/);assert.doesNotMatch(controls.innerHTML,/data-action="lobby"/);
  game.flip('Jarrett',[0,4,8]);game.flip('Quinn',[0,4,8]);emit();
  assert.match(app.innerHTML,/33<\/span>/);
  game.players[0].cards.forEach((c,i)=>{c.up=i!==1;});game.place('Jarrett',1);emit('Quinn');
  assert.match(announcement.innerHTML,/Quinn has one final turn remaining/);
  assert.match(app.innerHTML,/Quinn has one final turn remaining/);
  assert.doesNotMatch(app.innerHTML,/undefined|Quinn each/);
  game.place('Quinn',1);emit();
  for(let round=2;round<=6;round++){
    game.nextRound();for(const n of names)game.flip(n,[0,4,8]);
    while(game.phase==='playing'){const p=game.players[game.turn],i=p.cards.findIndex(c=>!c.up);game.place(p.name,i<0?0:i);}
  }
  emit();assert.match(app.innerHTML,/standings players-2/);
  assert.match(app.innerHTML,/Round-by-round scorecard/);assert.match(app.innerHTML,/Comparative statistics/);
  assert.equal((app.innerHTML.match(/<polyline/g)||[]).length,2);
  assert.doesNotMatch(app.innerHTML,/Brad|undefined|NaN/);
  emit('Brad');assert.match(app.innerHTML,/join the next game/);assert.doesNotMatch(app.innerHTML,/Comparative statistics/);
});

test('guest selection submits a named guest and shows guest colors on board and results',async()=>{
  const game=new Game(),app={innerHTML:''},controls={innerHTML:''},toast={hidden:true},input={id:'guest-name',value:"Alex O'Neil",focus(){}};
  const handlers={},calls=[];let source,version=0,you=null;
  const connected={Brad:true,Jarrett:false,Quinn:false};
  const snapshot=()=>({...game.view(you),you,host:'Brad',connected,instance:'guest',version:++version});
  const ctx=vm.createContext({
    document:{getElementById:id=>({app,'header-controls':controls,toast,'guest-name':input}[id]||null),addEventListener:(type,fn)=>{handlers[type]=fn;},activeElement:null,querySelectorAll:()=>[]},
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    crypto:webcrypto,EventSource:class{constructor(){source=this;}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,
    fetch:async(url,options)=>{const request=JSON.parse(options.body);calls.push(request);you=request.name;connected[you]=true;return {ok:true,json:async()=>({state:snapshot()})};},
    confirm:()=>true,console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),ctx);
  const emit=()=>source.onmessage({data:JSON.stringify(snapshot())});
  emit();assert.match(app.innerHTML,/data-action="guest"/);
  handlers.click({target:{closest:()=>({dataset:{action:'guest'},disabled:false})}});
  assert.match(app.innerHTML,/id="guest-form"/);
  handlers.input({target:input});emit();assert.match(app.innerHTML,/Alex O&#39;Neil/);
  handlers.submit({target:{id:'guest-form'},preventDefault(){}});
  await new Promise(setImmediate);
  assert.equal(calls[0].type,'join');assert.equal(calls[0].guest,true);assert.equal(calls[0].name,"Alex O'Neil");
  assert.match(app.innerHTML,/Welcome, Alex O&#39;Neil/);
  game.start(6,['Brad',you]);emit();
  assert.match(app.innerHTML,/color:#f5d480">Alex O&#39;Neil/);
  assert.match(app.innerHTML,/aria-label="Alex O&#39;Neil’s cards"/);
  for(let r=1;r<=6;r++){
    for(const p of game.players)game.flip(p.name,[0,1,2]);
    while(game.phase==='playing'){const p=game.players[game.turn];game.place(p.name,Math.max(0,p.cards.findIndex(c=>!c.up)));}
    if(r<6)game.nextRound();
  }
  emit();assert.match(app.innerHTML,/Comparative statistics/);assert.match(app.innerHTML,/stroke="#f5d480"/);assert.doesNotMatch(app.innerHTML,/undefined|NaN/);
});
