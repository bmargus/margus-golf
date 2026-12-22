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
