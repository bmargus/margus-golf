'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const http=require('node:http');

test('three network clients: join, live synchronization, reconnect, six-round results', {timeout:30000}, async()=>{
  const port=18765,base='http://127.0.0.1:'+port;
  const server=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
  const clients=[];
  function connect(token=randomBytes(24).toString('hex')){
    const c={token,state:null,req:null,closed:false};clients.push(c);
    c.req=http.get(base+'/events?token='+token,res=>{
      let buf='';
      res.on('data',chunk=>{
        buf+=chunk;
        let end;
        while((end=buf.indexOf('\n\n'))!==-1){const packet=buf.slice(0,end);buf=buf.slice(end+2);if(packet.startsWith('data: '))c.state=JSON.parse(packet.slice(6));}
      });
    });
    c.req.on('error',e=>{if(!c.closed)console.error(e.message);});
    return c;
  }
  function close(c){c.closed=true;c.req.destroy();}
  async function wait(predicate){for(let i=0;i<500;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw new Error('Timed out waiting for clients');}
  async function action(c,type,extra={},expect=200){
    const r=await fetch(base+'/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:c.token,type,id:c.state.id,round:c.state.round,rev:c.state.rev,...extra})});
    const data=await r.json();assert.equal(r.status,expect,JSON.stringify(data));
    if(expect===200){assert.ok(data.state);await wait(()=>c.state.version>=data.state.version);}return data;
  }
  try{
    await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(String(d).includes('ready'))resolve();});server.once('exit',code=>reject(Error('Server exited '+code)));server.stderr.on('data',d=>console.error(String(d)));});
    for(const asset of ['ace_of_spades.webp','king_of_hearts.webp','family-jacks.webp','colton-jack.webp','cade-jack.webp']){
      const image=await fetch(base+'/cards/'+asset);
      assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/webp');
      const bytes=Buffer.from(await image.arrayBuffer());
      assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WEBP');
    }
    const theme=await fetch(base+'/media/theme.mp3');
    assert.equal(theme.status,200);assert.equal(theme.headers.get('content-type'),'audio/mpeg');
    assert.equal(theme.headers.get('accept-ranges'),'bytes');
    const audio=Buffer.from(await theme.arrayBuffer());assert.ok(audio.length>100000);
    assert.equal(audio.subarray(0,3).toString(),'ID3');
    const part=await fetch(base+'/media/theme.mp3',{headers:{Range:'bytes=0-127'}});
    assert.equal(part.status,206);assert.equal(part.headers.get('content-range'),'bytes 0-127/'+audio.length);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()),audio.subarray(0,128));
    assert.equal((await fetch(base+'/media/theme.mp3',{headers:{Range:'bytes=999999999-'}})).status,416);
    const background=await fetch(base+'/media/coastal-course.webp');
    assert.equal(background.status,200);assert.equal(background.headers.get('content-type'),'image/webp');
    const course=Buffer.from(await background.arrayBuffer());
    assert.equal(course.subarray(0,4).toString(),'RIFF');assert.equal(course.subarray(8,12).toString(),'WEBP');
    assert.ok(course.length>10000);
    const art=await fetch(base+'/media/golf-cart.webp');
    assert.equal(art.status,200);assert.equal(art.headers.get('content-type'),'image/webp');
    assert.equal(Buffer.from(await art.arrayBuffer()).subarray(8,12).toString(),'WEBP');
    assert.equal((await fetch(base+'/cards/jack_of_spades.webp')).status,404);
    assert.equal((await fetch(base+'/cards/IMG_2243.jpg')).status,404);
    const brad=connect(),jarrett=connect(),quinn=connect();
    await wait(()=>[brad,jarrett,quinn].every(c=>c.state));
    await action(brad,'join',{name:'Brad'});await action(jarrett,'join',{name:'Jarrett'});await action(quinn,'join',{name:'Quinn'});
    await wait(()=>Object.values(brad.state.connected).every(Boolean));
    assert.equal(brad.state.host,'Brad');await action(jarrett,'start',{rounds:6},400);
    const impostor=connect();await wait(()=>impostor.state);await action(impostor,'join',{name:'Brad'},400);close(impostor);
    await action(brad,'start',{rounds:6});
    await wait(()=>[brad,jarrett,quinn].every(c=>c.state.phase==='opening'));
    const names=['Brad','Jarrett','Quinn'];
    let playing=[brad,jarrett,quinn];
    for(let round=1;round<=6;round++){
      await wait(()=>playing.every(c=>c.state.phase==='opening'&&c.state.round===round));
      if(round===1){
        await action(brad,'flip',{indices:[0,0,1]},400);
        assert.equal(brad.state.players[0].revealed,0);
        await action(brad,'flip',{indices:[0,4,8]});
        await wait(()=>playing.every(c=>c.state.players[0].revealed===3));
        assert.ok(playing.every(c=>c.state.phase==='opening'));
        await action(brad,'flip',{indices:[1,2,3]},400);
        await Promise.all([action(jarrett,'flip',{indices:[0,4,8]}),action(playing[2],'flip',{indices:[0,4,8]})]);
      }else{
        await Promise.all(playing.map(c=>action(c,'flip',{indices:[0,4,8]})));
      }
      await wait(()=>playing.every(c=>c.state.phase==='playing'));
      for(const c of playing){assert.equal(c.state.players.length,3);assert.ok(c.state.players.every(p=>p.cards.length===9&&p.revealed===3));}
      if(round===1){
        await action(brad,'draw',{source:'deck'});
        await wait(()=>jarrett.state.held);
        assert.equal(jarrett.state.held.card,null);
        await action(brad,'discard');
        await wait(()=>jarrett.state.turn==='Jarrett');
        const top=jarrett.state.discard;
        await action(jarrett,'place',{index:1});
        assert.deepEqual(jarrett.state.players[1].cards[1],{...top,up:true});
        close(quinn);await wait(()=>!brad.state.connected.Quinn);
        const reconnect=connect(quinn.token);await wait(()=>reconnect.state?.you==='Quinn'&&reconnect.state.turn==='Quinn');
        playing=[brad,jarrett,reconnect];
      }
      let turns=0;
      while(brad.state.phase==='playing'){
        assert.ok(turns++<30);
        const c=playing[names.indexOf(brad.state.turn)];
        await wait(()=>c.state.rev===brad.state.rev);
        await action(c,'draw',{source:'deck'});
        const own=c.state.players.find(p=>p.name===c.state.you);
        const index=own.cards.findIndex(c=>!c.up);
        await action(c,index<0?'discard':'place',index<0?{}:{index});
        await wait(()=>brad.state.rev===c.state.rev);
      }
      assert.equal(brad.state.results.length,round);
      assert.ok(brad.state.players.every(p=>p.revealed===9));
      if(round<6)await action(brad,'next');
    }
    assert.equal(brad.state.phase,'gameEnd');assert.equal(brad.state.results.length,6);
    assert.ok(brad.state.summary.Brad.draws>0);
    await action(brad,'lobby');assert.equal(brad.state.phase,'lobby');
  }finally{clients.forEach(close);server.kill();}
});


test('network: all three pairs, late third player, reconnect, host handover, and next game roster', {timeout:60000}, async()=>{
  const base='http://127.0.0.1:18766';
  const server=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,PORT:'18766'},stdio:['ignore','pipe','pipe']});
  const clients=[];
  function connect(token=randomBytes(24).toString('hex')){
    const c={token,state:null,req:null,closed:false};clients.push(c);
    c.req=http.get(base+'/events?token='+token,res=>{
      let buf='';
      res.on('data',chunk=>{
        buf+=chunk;let end;
        while((end=buf.indexOf('\n\n'))!==-1){
          const packet=buf.slice(0,end);buf=buf.slice(end+2);
          if(packet.startsWith('data: '))c.state=JSON.parse(packet.slice(6));
        }
      });
    });
    c.req.on('error',e=>{if(!c.closed)console.error(e.message);});
    return c;
  }
  function close(c){c.closed=true;c.req.destroy();}
  async function wait(predicate){for(let i=0;i<500;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw new Error('Timed out waiting for clients');}
  async function action(c,type,extra={},expect=200){
    const r=await fetch(base+'/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:c.token,type,id:c.state.id,round:c.state.round,rev:c.state.rev,...extra})});
    const data=await r.json();assert.equal(r.status,expect,JSON.stringify(data));
    if(expect===200)await wait(()=>c.state.version>=data.state.version);return data;
  }
  try{
    await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(String(d).includes('ready'))resolve();});server.once('exit',code=>reject(Error('Server exited '+code)));server.stderr.on('data',d=>console.error(String(d)));});
    const all=['Brad','Jarrett','Quinn'];
    for(const names of [['Brad','Jarrett'],['Brad','Quinn'],['Jarrett','Quinn']]){
      const missing=all.find(n=>!names.includes(n));
      let a=connect(),b=connect(),third=connect();
      await wait(()=>[a,b,third].every(c=>c.state));
      await wait(()=>Object.values(a.state.connected).every(x=>!x));
      await action(a,'join',{name:names[0]});
      await action(a,'start',{rounds:6,players:names},400);
      await action(b,'join',{name:names[1]});
      await wait(()=>a.state.connected[names[1]]);
      await action(b,'start',{rounds:6,players:names},400);
      await action(a,'start',{rounds:6,players:all},400);
      await action(a,'start',{rounds:6,players:names});
      await wait(()=>[a,b,third].every(c=>c.state.phase==='opening'));
      assert.equal(a.state.deckCount,33);
      assert.deepEqual(b.state.players.map(p=>p.name),names);
      await action(third,'join',{name:missing});
      await action(third,'flip',{indices:[0,1,2]},400);
      await action(third,'lobby',{},400);
      assert.deepEqual(third.state.players.map(p=>p.name),names);
      await action(a,'flip',{indices:[0,4,8]});assert.equal(a.state.phase,'opening');
      await action(b,'flip',{indices:[0,4,8]});
      await wait(()=>a.state.phase==='playing');assert.equal(a.state.turn,names[0]);
      await action(a,'draw',{source:'deck'});
      await wait(()=>b.state.held&&third.state.held);
      assert.equal(b.state.held.card,null);assert.equal(third.state.held.card,null);
      assert.ok(a.state.held.card);
      close(a);
      await wait(()=>b.state.host===names[1]&&!b.state.connected[names[0]]);
      assert.equal(b.state.turn,names[0]);
      await action(b,'place',{index:1},400);
      const originalToken=a.token;a=connect(originalToken);
      await wait(()=>a.state?.you===names[0]&&a.state.held?.card);
      await action(a,'place',{index:1});
      await wait(()=>b.state.turn===names[1]);
      for(let round=1;round<=6;round++){
        if(round>1){
          await wait(()=>[a,b,third].every(c=>c.state.phase==='opening'&&c.state.round===round));
          assert.equal(b.state.turn,names[(round-1)%2]);
          await Promise.all([action(a,'flip',{indices:[0,4,8]}),action(b,'flip',{indices:[0,4,8]})]);
          await wait(()=>[a,b].every(c=>c.state.phase==='playing'));
        }
        let turns=0,finalCount=0;
        while(b.state.phase==='playing'){
          assert.ok(turns++<20);
          const player=b.state.turn===names[0]?a:b;
          await wait(()=>player.state.rev===b.state.rev);
          if(b.state.finisher){assert.equal(b.state.finalTurns.length,1);finalCount++;}
          const i=player.state.players.find(p=>p.name===player.state.you).cards.findIndex(c=>!c.up);
          await action(player,'place',{index:i<0?0:i});
          await wait(()=>b.state.rev===player.state.rev);
        }
        assert.equal(finalCount,1);
        assert.deepEqual(b.state.results.at(-1).players.map(p=>p.name),names);
        assert.deepEqual(Object.keys(b.state.totals),names);
        assert.deepEqual(Object.keys(b.state.summary),names);
        if(round<6)await action(b,'next');
      }
      assert.equal(b.state.phase,'gameEnd');
      await action(b,'lobby');
      await wait(()=>[a,b,third].every(c=>c.state.phase==='lobby'));
      await action(b,'start',{rounds:6,players:all});
      await wait(()=>[a,b,third].every(c=>c.state.phase==='opening'));
      assert.deepEqual(b.state.players.map(p=>p.name),all);
      assert.equal(b.state.deckCount,24);
      await action(b,'lobby');
      close(a);close(b);close(third);
    }
  }finally{clients.forEach(close);server.kill();}
});

test('guests: named seats, guest host, two and three player games, full table and reconnect', {timeout:20000}, async()=>{
  const base='http://127.0.0.1:18767';
  const server=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,PORT:'18767'},stdio:['ignore','pipe','pipe']});
  const clients=[];
  const wait=async predicate=>{for(let i=0;i<500;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('Timed out');};
  function connect(token=randomBytes(24).toString('hex')){
    const c={token,state:null};clients.push(c);
    c.req=http.get(base+'/events?token='+token,res=>{
      let buf='';res.on('data',d=>{
        buf+=d;let end;
        while((end=buf.indexOf('\n\n'))!==-1){const packet=buf.slice(0,end);buf=buf.slice(end+2);if(packet.startsWith('data: '))c.state=JSON.parse(packet.slice(6));}
      });
    });
    c.req.on('error',()=>{});return c;
  }
  async function action(c,type,extra={},expect=200){
    const r=await fetch(base+'/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:c.token,type,id:c.state.id,round:c.state.round,rev:c.state.rev,...extra})});
    const data=await r.json();assert.equal(r.status,expect,JSON.stringify(data));
    if(expect===200)await wait(()=>c.state.version>=data.state.version);
    return data;
  }
  try{
    await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(String(d).includes('ready'))resolve();});server.once('exit',code=>reject(Error('Server exited '+code)));});
    let a=connect();const b=connect(),c=connect(),d=connect();
    await wait(()=>[a,b,c,d].every(p=>p.state));
    for(const name of ['', 'Brad','<img src=x>','constructor'])await action(a,'join',{name,guest:true},400);
    await action(a,'join',{name:"  Alex O'Neil  ",guest:true});assert.equal(a.state.you,"Alex O'Neil");assert.equal(a.state.host,"Alex O'Neil");
    await action(b,'join',{name:"alex o'neil",guest:true},400);
    await action(a,'start',{rounds:6},400);
    await action(b,'join',{name:'Brad'});
    await action(a,'start',{rounds:6,players:['Brad',"Alex O'Neil"]});
    assert.deepEqual(a.state.players.map(p=>p.name),['Brad',"Alex O'Neil"]);
    await action(c,'join',{name:'Sam',guest:true});
    await action(d,'join',{name:'Quinn'},400);
    a.req.destroy();await wait(()=>!b.state.connected["Alex O'Neil"]);
    await action(d,'join',{name:'Quinn'},400);
    a=connect(a.token);await wait(()=>a.state?.you==="Alex O'Neil");
    await action(a,'flip',{indices:[0,1,2]});await action(b,'flip',{indices:[0,1,2]});
    await action(b,'lobby');
    await wait(()=>a.state.phase==='lobby');
    await action(b,'start',{rounds:6,players:['Brad',"Alex O'Neil",'Sam']});
    assert.deepEqual(b.state.players.map(p=>p.name),['Brad',"Alex O'Neil",'Sam']);
    await action(b,'lobby');
    c.req.destroy();await wait(()=>!b.state.connected.Sam);
    await action(d,'join',{name:'Quinn'});
    const stale=connect(c.token);await wait(()=>stale.state);
    assert.equal(stale.state.you,null);
    assert.equal(Object.values(stale.state.connected).filter(Boolean).length,3);
  }finally{clients.forEach(c=>c.req.destroy());server.kill();}
});
