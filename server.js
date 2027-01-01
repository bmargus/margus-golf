'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {Game,NAMES,normalizeName,nameKey,validName,orderedNames}=require('./game');
const instance=require('node:crypto').randomUUID();
const game=new Game();
const clients=new Map(); // browser token -> selected seat
const streams=new Map(); // browser token -> response
let host=null,version=0;
const tokenValid=t=>typeof t==='string'&&/^[a-zA-Z0-9_-]{24,100}$/.test(t);
const nameOf=token=>clients.get(token)||null;
const online=name=>[...streams.keys()].some(t=>nameOf(t)===name);
const roster=()=>orderedNames([...new Set([...streams.keys()].map(nameOf).filter(Boolean))]);
const reserved=()=>game.players.map(p=>p.name);
const seats=()=>new Set([...reserved(),...roster()]);
const connected=()=>Object.fromEntries([...new Set([...NAMES,...reserved(),...roster()])].map(n=>[n,online(n)]));
function view(token){return {...game.view(nameOf(token)),you:nameOf(token),host,connected:connected(),version,instance};}
function sendState(token,res){res.write('data: '+JSON.stringify(view(token))+'\n\n');}
const participating=name=>game.players.some(p=>p.name===name);
function chooseHost(){
  const eligible=game.phase==='lobby'?roster():reserved();
  if(!eligible.includes(host)||!online(host))host=eligible.find(online)||null;
}
function broadcast(){chooseHost();version++;for(const [t,res] of streams)sendState(t,res);}
function json(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function requireRule(ok,msg){if(!ok)throw new Error(msg);}
function act(token,a){
  requireRule(streams.has(token),'Connection lost. Please wait for the game to reconnect.');
  const name=nameOf(token);
  if(a.type==='join'){
    let chosen=normalizeName(a.name);
    requireRule(validName(chosen),'Enter a name of 1–24 characters using letters, numbers, spaces, apostrophes, periods or hyphens.');
    const family=NAMES.find(n=>nameKey(n)===nameKey(chosen));
    requireRule(!family||!a.guest,'Please use the '+family+' button.');
    requireRule(family||a.guest===true,'Choose your name or use Guest.');
    chosen=family||reserved().find(n=>nameKey(n)===nameKey(chosen))||chosen;
    requireRule(game.phase==='lobby'||!name||name===chosen,'You cannot change players during a game.');
    requireRule(!roster().some(n=>nameKey(n)===nameKey(chosen)&&n!==name),'That player is already connected.');
    const occupied=new Set([...reserved(),...roster().filter(n=>n!==name),chosen]);
    requireRule(occupied.size<=3,'The table is full (maximum three players).');
    for(const [t,n] of clients)if(t!==token&&nameKey(n)===nameKey(chosen))clients.delete(t);
    clients.set(token,chosen);if(!host&&(game.phase==='lobby'||participating(chosen)))host=chosen;return;
  }
  requireRule(name,'Choose your name first.');
  if(a.type==='leave'){
    requireRule(game.phase==='lobby'||!participating(name),'You cannot change players during a game.');
    clients.delete(token);if(host===name)host=null;return;
  }
  if(a.type==='start'){
    requireRule(name===host,'Only the host can start.');
    requireRule(a.id===game.id,'The game has changed. Please try again.');
    const names=roster();
    requireRule(names.length>=2&&names.length<=3,'Two or three players must join first.');
    // Reject a stale Start button when someone joins or disconnects at the same moment.
    if(a.players!==undefined)requireRule(Array.isArray(a.players)&&a.players.length===names.length&&names.every(n=>a.players.includes(n)),'The connected players changed. Please review the lobby and start again.');
    game.start(a.rounds,names);return;
  }
  requireRule(participating(name),'You are waiting for the next game.');
  requireRule(a.id===game.id&&a.round===game.round,'The game has changed. Please try again.');
  // Opening choices are independent: all three cards flip atomically, without a global revision race.
  if(a.type==='flip'){game.flip(name,a.indices);return;}
  requireRule(a.rev===game.rev,'The game has changed. Please try again.');
  if(a.type==='draw')game.draw(name,a.source);
  else if(a.type==='place')game.place(name,a.index);
  else if(a.type==='discard')game.discardHeld(name);
  else if(a.type==='next'){requireRule(name===host,'Only the host can continue.');game.nextRound();}
  else if(a.type==='lobby'){
    requireRule(name===host,'Only the host can return to the lobby.');game.reset();
  }else throw new Error('Unknown action.');
}
const publicFiles={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/style.css':'style.css','/media/golf-cart.webp':'media/golf-cart.webp','/media/coastal-course.webp':'media/coastal-course.webp','/media/theme.mp3':'media/theme.mp3'};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.mp3':'audio/mpeg'};
const server=http.createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&url.pathname==='/events'){
    const token=url.searchParams.get('token');
    if(!tokenValid(token))return json(res,400,{error:'Invalid connection.'});
    const old=streams.get(token);
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
    const returning=nameOf(token);
    if(returning&&!old&&(!seats().has(returning)&&seats().size>=3||roster().some(n=>nameKey(n)===nameKey(returning))))clients.delete(token);
    streams.set(token,res);if(old)old.end();
    res.write('retry: 1000\n\n');
    req.on('close',()=>{if(streams.get(token)===res){streams.delete(token);broadcast();}});
    broadcast();return;
  }
  if(req.method==='POST'&&url.pathname==='/action'){
    let body='';
    try{
      for await(const chunk of req){body+=chunk;if(body.length>4096){json(res,413,{error:'Request too large.'});return;}}
      const {token,...a}=JSON.parse(body);
      requireRule(tokenValid(token),'Invalid connection.');
      act(token,a);broadcast();json(res,200,{state:view(token)});
    }catch(e){json(res,400,{error:e.message||'Invalid request.'});}
    return;
  }
  if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{ok:true});
  const cardFile=/^\/cards\/(family-jacks|colton-jack|cade-jack|(?:ace|[2-9]|10|jack|queen|king)_of_(?:clubs|diamonds|hearts|spades))\.webp$/.test(url.pathname)?url.pathname.slice(1):null;
  const staticFile=publicFiles[url.pathname]||cardFile;
  if((req.method==='GET'||req.method==='HEAD')&&staticFile){
    const file=path.join(__dirname,'public',staticFile);
    if(!fs.existsSync(file)){res.writeHead(404);res.end('Not found');return;}
    const size=fs.statSync(file).size;
    const isAudio=path.extname(file)==='.mp3';
    const headers={'Content-Type':types[path.extname(file)],'Cache-Control':cardFile||url.pathname.startsWith('/media/')?'public, max-age=86400':'no-cache','Content-Length':size};
    if(isAudio){
      headers['Accept-Ranges']='bytes';
      const range=req.headers.range;
      if(range){
        const match=range.match(/^bytes=(\d*)-(\d*)$/);
        let start=match?.[1]?Number(match[1]):match?.[2]?Math.max(0,size-Number(match[2])):NaN;
        let end=match?.[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start){
          res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return;
        }
        res.writeHead(206,{...headers,'Content-Length':end-start+1,'Content-Range':'bytes '+start+'-'+end+'/'+size});
        if(req.method==='HEAD')res.end();else fs.createReadStream(file,{start,end}).pipe(res);return;
      }
    }
    res.writeHead(200,headers);
    if(req.method==='HEAD')res.end();else fs.createReadStream(file).pipe(res);return;
  }
  res.writeHead(404);res.end('Not found');
});
const heartbeat=setInterval(()=>{for(const res of streams.values())res.write(': heartbeat\n\n');},15000);
heartbeat.unref();
server.listen(process.env.PORT||3000,()=>console.log('Margus Golf ready'));

