'use strict';
const NAMES=['Brad','Jarrett','Quinn'];
const COLORS={Brad:'#87c4ff',Jarrett:'#ffadad',Quinn:'#a3e9a9'};
const app=document.getElementById('app'), controls=document.getElementById('header-controls');
const toast=document.getElementById('toast');
const theme=document.getElementById('theme-song'),themeToggle=document.getElementById('theme-toggle');
let themeWindow=false,themeMuted=sessionStorage.getItem('margusGolfMusicMuted')==='yes',themeFade=null;
const themeVolume=.75;
function updateThemeControl(){
  if(!themeToggle||!theme)return;
  themeToggle.hidden=!themeWindow;
  const playing=!theme.paused&&!themeMuted;
  themeToggle.textContent=playing?'♪ Pause theme':'♪ Play theme';
  themeToggle.setAttribute('aria-label',playing?'Pause opening theme music':'Play opening theme music');
}
function startTheme(){
  if(!theme||!themeWindow||themeMuted||!theme.paused)return;
  theme.volume=themeVolume;
  try{Promise.resolve(theme.play()).then(updateThemeControl).catch(updateThemeControl);}catch{updateThemeControl();}
}
function stopTheme(fade=true){
  if(!theme)return;
  if(themeFade!==null){clearInterval(themeFade);themeFade=null;}
  const finish=()=>{theme.pause();try{theme.currentTime=0;}catch{}theme.volume=themeVolume;updateThemeControl();};
  if(!fade||theme.paused){finish();return;}
  let step=0;const volume=theme.volume;
  themeFade=setInterval(()=>{
    step++;theme.volume=Math.max(0,volume*(1-step/10));
    if(step>=10){clearInterval(themeFade);themeFade=null;finish();}
  },80);
}
function syncTheme(s){
  const next=s.phase==='lobby'||(s.phase==='opening'&&s.round===1);
  if(next===themeWindow)return;
  themeWindow=next;
  if(next){if(themeFade!==null){clearInterval(themeFade);themeFade=null;}if(theme)theme.volume=themeVolume;startTheme();}
  else stopTheme();
  updateThemeControl();
}
if(theme&&themeToggle){
  for(const event of ['play','pause','ended'])theme.addEventListener(event,updateThemeControl);
  themeToggle.addEventListener('click',()=>{
    if(!themeWindow)return;
    themeMuted=!theme.paused&&!themeMuted;
    sessionStorage.setItem('margusGolfMusicMuted',themeMuted?'yes':'no');
    if(themeMuted)theme.pause();else startTheme();
    updateThemeControl();
  });
}
const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=sessionStorage.getItem('margusGolfToken');
if(!token){token=Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join('');sessionStorage.setItem('margusGolfToken',token);}
let state=null,live=false,pending=false,roundChoice=6,showFinalCards=false,toastTimer;
let guestOpen=false,guestDraft='';
let selectedOpening=[],openingKey='',celebrations={},celebrationTimer;
let effectsMuted=sessionStorage.getItem('margusGolfEffectsMuted')==='yes',audioContext=null;
let announcementTimer,roundAnnouncementKey='',activeFlights=[],showMotionBoard=false;
const motionAllowed=()=>!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function unlockEffects(){
  if(effectsMuted)return;
  try{
    const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!Audio)return;
    if(!audioContext)audioContext=new Audio();
    if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});
  }catch{}
}
function cardSound(delay=0,kind='slide'){
  const ctx=audioContext;if(effectsMuted||!ctx||ctx.state!=='running')return;
  try{
    const t=ctx.currentTime+delay,d=kind==='flip'?.085:.14;
    const buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*d),ctx.sampleRate);
    const samples=buffer.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1);
    const noise=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    noise.buffer=buffer;filter.type='bandpass';filter.frequency.setValueAtTime(kind==='flip'?2300:1600,t);
    filter.frequency.exponentialRampToValueAtTime(650,t+d);filter.Q.value=.65;
    gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(.18,t+.012);gain.gain.exponentialRampToValueAtTime(.001,t+d);
    noise.connect(filter).connect(gain).connect(ctx.destination);noise.start(t);noise.stop(t+d);
    const tap=ctx.createOscillator(),tapGain=ctx.createGain();
    tap.type='triangle';tap.frequency.setValueAtTime(220,t+d*.65);tap.frequency.exponentialRampToValueAtTime(90,t+d+.025);
    tapGain.gain.setValueAtTime(.045,t+d*.65);tapGain.gain.exponentialRampToValueAtTime(.001,t+d+.035);
    tap.connect(tapGain).connect(ctx.destination);tap.start(t+d*.65);tap.stop(t+d+.04);
  }catch{}
}
function chime(final=false){
  const ctx=audioContext;if(effectsMuted||!ctx||ctx.state!=='running')return;
  try{
    (final?[523.25,659.25,783.99,1046.5]:[523.25,659.25,783.99]).forEach((frequency,i)=>{
      const t=ctx.currentTime+i*.105,osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.type='sine';osc.frequency.value=frequency;gain.gain.setValueAtTime(.001,t);
      gain.gain.exponentialRampToValueAtTime(.12,t+.018);gain.gain.exponentialRampToValueAtTime(.001,t+.32);
      osc.connect(gain).connect(ctx.destination);osc.start(t);osc.stop(t+.33);
    });
  }catch{}
}
function announce(title,detail='',duration=2400){
  const el=document.getElementById('announcement');if(!el)return;
  clearTimeout(announcementTimer);
  el.innerHTML='<strong>'+esc(title)+'</strong>'+(detail?'<span>'+esc(detail)+'</span>':'');
  el.hidden=false;
  announcementTimer=setTimeout(()=>{el.hidden=true;},duration);
}
function finalTurnText(names){return names.length===1?names[0]+' has one final turn remaining.':names.join(' and ')+' each have one final turn.';}
function syncAnnouncements(previous,next){
  if(!next.players.some(p=>p.name===next.you)||next.phase==='lobby'){
    roundAnnouncementKey='';clearTimeout(announcementTimer);
    const el=document.getElementById('announcement');if(el)el.hidden=true;return;
  }
  const roundKey=next.id+':'+next.round;
  if(next.phase==='opening'&&roundAnnouncementKey!==roundKey){
    roundAnnouncementKey=roundKey;
    const final=next.round===next.rounds;
    announce(final?'Final round!':'Round '+next.round+'!',final?'Round '+next.round+' of '+next.rounds:'',2300);
    chime(final);cardSound(.12);cardSound(.22);cardSound(.32);
  }
  if(previous&&previous.id===next.id&&previous.round===next.round&&!previous.finisher&&next.finisher&&next.phase==='playing'){
    announce(next.finisher+' has revealed all nine cards!',finalTurnText(next.finalTurns),3600);chime(true);
  }
}
function motionElements(){return [...document.querySelectorAll('[data-card-id]')];}
function cardRects(){
  return Object.fromEntries(motionElements().filter(el=>el.getBoundingClientRect).map(el=>[el.dataset.cardId,el.getBoundingClientRect()]));
}
function maskFlightTargets(){
  const targets=new Set(activeFlights.map(f=>f.target));
  for(const el of motionElements())el.classList.toggle('flight-target',targets.has(el.dataset.cardId));
}
function clearFlights(){
  for(const f of activeFlights){f.animation?.cancel();f.el.remove();}
  activeFlights=[];
}
function flyCard(c,owner,from,to,target,delay=0){
  if(!from||!to||!from.width||!to.width||!motionAllowed()||!document.body||!document.createElement)return;
  const wrap=document.createElement('div');wrap.innerHTML=card(c,{owner});
  const el=wrap.firstElementChild;el.classList.add('flying-card');el.setAttribute('aria-hidden','true');el.tabIndex=-1;
  Object.assign(el.style,{left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px'});
  document.body.appendChild(el);
  if(!el.animate){el.remove();return;}
  const end={left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px',transform:'rotate(0deg)'};
  const mid={left:(from.left+to.left)/2+'px',top:(from.top+to.top)/2-12+'px',width:(from.width+to.width)/2+'px',height:(from.height+to.height)/2+'px',transform:'rotate(7deg)'};
  const animation=el.animate([{left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px',transform:'rotate(0deg)'},mid,end],{duration:360,delay,easing:'cubic-bezier(.2,.65,.25,1)',fill:'both'});
  const f={el,animation,target};activeFlights.push(f);
  animation.onfinish=()=>{
    el.remove();activeFlights=activeFlights.filter(x=>x!==f);maskFlightTargets();
    if(showMotionBoard&&!activeFlights.length){showMotionBoard=false;render();}
  };
}
function motionFor(previous,next,before){
  const m=next.lastMove;
  if(!previous||!previous.you||!next.players.some(p=>p.name===next.you)||previous.id!==next.id||previous.round!==next.round||next.rev!==previous.rev+1||!m)return;
  if(m.type==='flip'){
    m.indices.forEach((i,j)=>{
      cardSound(j*.045,'flip');
      if(!motionAllowed())return;
      const el=motionElements().find(el=>el.dataset.cardId===m.player+'-card-'+i);
      el?.animate?.([{transform:'rotateY(85deg)',opacity:.25},{transform:'rotateY(0deg)',opacity:1}],{duration:260,delay:j*45,easing:'ease-out',fill:'backwards'});
    });
    return;
  }
  if(!['draw','place','discard'].includes(m.type))return;
  const after=cardRects(),down={up:false};
  const rect=k=>after[k]||before[k];
  if(m.type==='draw'){
    cardSound();flyCard(down,'',before['pile-deck'],rect('pile-held'),'pile-held');
  }else if(m.type==='discard'){
    cardSound();const old=previous.held?.card;
    flyCard(old?{...old,up:true}:down,'',before['pile-held'],rect('pile-discard'),'pile-discard');
  }else{
    const slot=m.player+'-card-'+m.index,old=previous.players.find(p=>p.name===m.player)?.cards[m.index];
    const newCard=next.players.find(p=>p.name===m.player)?.cards[m.index];
    cardSound();cardSound(.12);
    // The replacement is now public. An unrevealed outgoing card remains face down until it lands.
    flyCard(old||down,m.player,before[slot],rect('pile-discard'),'pile-discard');
    flyCard(newCard||down,m.player,before['pile-'+m.source],rect(slot),slot,80);
  }
  maskFlightTargets();
}

const esc=escapeHTML;
const attrs=(action,arg,key,enabled=true)=>action&&enabled?
  'data-action="'+action+'" data-arg="'+esc(arg??'')+'" data-key="'+esc(key)+'"':
  'disabled aria-disabled="true"';
const button=(label,action,arg='',className='action',enabled=true,key=action)=>'<button class="'+className+'" '+attrs(action,arg,key,enabled&&!pending&&live)+'>'+label+'</button>';
const signed=x=>x<0?'−'+Math.abs(x):String(x);
const connectedNames=()=>Object.keys(state.connected).filter(n=>state.connected[n]);
const playerColor=name=>{
  if(Object.hasOwn(COLORS,name))return COLORS[name];
  const guests=(state.players.length?state.players.map(p=>p.name):connectedNames()).filter(n=>!NAMES.includes(n));
  return ['#f5d480','#d6b3ff','#7de3da'][Math.max(0,guests.indexOf(name))%3];
};
const nameStyle=name=>'style="color:'+playerColor(name)+'"';
function showError(msg){toast.textContent=msg;toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,4000);}
function syncOpening(s){
  const me=s.players.find(p=>p.name===s.you);
  const key=s.phase==='opening'&&me?.revealed===0?s.id+':'+s.round+':'+s.you:'';
  if(key===openingKey)return;
  openingKey=key;selectedOpening=[];
  if(key){
    try{
      const saved=JSON.parse(sessionStorage.getItem('margusGolfOpening')||'null');
      if(saved?.key===key&&Array.isArray(saved.indices)&&saved.indices.length<=3&&new Set(saved.indices).size===saved.indices.length&&saved.indices.every(i=>Number.isInteger(i)&&i>=0&&i<9))selectedOpening=saved.indices;
    }catch{}
  }else{sessionStorage.removeItem('margusGolfOpening');}
}
function toggleOpening(index){
  if(!openingKey||!Number.isInteger(index)||index<0||index>8)return;
  if(selectedOpening.includes(index))selectedOpening=selectedOpening.filter(i=>i!==index);
  else if(selectedOpening.length<3)selectedOpening=[...selectedOpening,index];
  sessionStorage.setItem('margusGolfOpening',JSON.stringify({key:openingKey,indices:selectedOpening}));render();
}
function celebrateNewMatches(previous,next){
  if(!previous||previous.id!==next.id||previous.round!==next.round){
    celebrations={};clearTimeout(celebrationTimer);return;
  }
  if(next.rev<=previous.rev||!next.players.length)return;
  const key=p=>p.type+':'+p.cells.join(',');
  const now=Date.now();
  for(const p of next.players){
    const old=previous.players.find(x=>x.name===p.name);
    const before=new Set((old?.visible.patterns||[]).map(key));
    const added=(p.visible.patterns||[]).filter(pattern=>!before.has(key(pattern)));
    if(!added.length)continue;
    const square=added.some(m=>m.type==='square'),first=added[0];
    const label=square?'Four-card square! −20':added.length>1?'Multiple matches! 0 points each':'Matching '+first.type+'! 0 points';
    celebrations[p.name]={label,square,cells:[...new Set(added.flatMap(m=>m.cells))],until:now+3200};
  }
  if(Object.keys(celebrations).length){
    clearTimeout(celebrationTimer);celebrationTimer=setTimeout(()=>{celebrations={};render();},3300);
  }
}
function receive(s){
  if(state&&s.instance===state.instance&&s.version<state.version)return;
  const previous=state,changed=!previous||s.id!==previous.id||s.rev!==previous.rev||s.round!==previous.round;
  const before=changed?cardRects():{};
  if(changed){clearFlights();showMotionBoard=false;}
  if(state&&s.id!==state.id)showFinalCards=false;
  if(changed&&previous?.phase==='playing'&&s.phase==='gameEnd'&&motionAllowed())showMotionBoard=true;
  celebrateNewMatches(previous,s);syncOpening(s);state=s;syncTheme(s);render();
  syncAnnouncements(previous,s);
  if(changed)motionFor(previous,s,before);
  if(showMotionBoard&&!activeFlights.length){showMotionBoard=false;render();}
}
const events=new EventSource('/events?token='+encodeURIComponent(token));
events.onmessage=e=>{live=true;receive(JSON.parse(e.data));};
events.onerror=()=>{live=false;render();};
async function send(type,arg,el){
  if(!live||pending||!state)return;
  const data={token,type,id:state.id,round:state.round,rev:state.rev};
  if(type==='join'||type==='joinGuest'){data.type='join';data.name=arg;if(type==='joinGuest')data.guest=true;}
  if(type==='start'){data.rounds=roundChoice;data.players=connectedNames();}
  if(type==='place')data.index=Number(arg);
  if(type==='flip'){if(selectedOpening.length!==3)return;data.indices=[...selectedOpening];}
  if(type==='draw')data.source=arg;
  if(type==='lobby'&&state.phase!=='gameEnd'&&!confirm('End this game and return everyone to the lobby?'))return;
  pending=true;if(el){el.classList.add('pending');el.setAttribute('aria-busy','true');}
  try{
    const r=await fetch('/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const response=await r.json();
    if(!r.ok)throw new Error(response.error||'Could not complete action.');
    if(type==='joinGuest'){guestOpen=false;guestDraft='';}
    receive(response.state);
  }catch(e){showError(e.message||'Connection lost. Please try again.');}
  finally{pending=false;render();}
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button[data-action]');if(!el||el.disabled||pending)return;
  const {action,arg}=el.dataset;
  if(themeWindow)startTheme();
  if(action==='sound'){effectsMuted=!effectsMuted;sessionStorage.setItem('margusGolfEffectsMuted',effectsMuted?'yes':'no');if(!effectsMuted){unlockEffects();cardSound();}render();return;}
  unlockEffects();
  if(action==='guest'){guestOpen=true;render();document.getElementById('guest-name')?.focus();return;}
  if(action==='cancelGuest'){guestOpen=false;guestDraft='';render();return;}
  if(action==='roundChoice'){roundChoice=Number(arg);render();return;}
  if(action==='selectOpening'){toggleOpening(Number(arg));return;}
  if(action==='finalCards'){showFinalCards=!showFinalCards;render();return;}
  send(action,arg,el);
});
document.addEventListener('input',e=>{if(e.target.id==='guest-name')guestDraft=e.target.value;});
document.addEventListener('submit',e=>{
  if(e.target.id!=='guest-form')return;
  e.preventDefault();
  const name=document.getElementById('guest-name')?.value.trim();
  if(name)send('joinGuest',name);else showError('Please enter your name.');
});
const SUIT_FILES={'♠':'spades','♥':'hearts','♦':'diamonds','♣':'clubs'};
const RANK_FILES={A:'ace',J:'jack',Q:'queen',K:'king'};
const FAMILY_JACKS={'♠':{name:'Quinn',position:'left'},'♥':{name:'Jarrett',position:'right'},'♣':{name:'Colton',position:'colton'},'♦':{name:'Cade',position:'cade'}};
function familyJack(c){return c?.v==='J'?FAMILY_JACKS[c.s]:null;}
function faceContent(c){
  const jack=familyJack(c);
  if(jack){
    const index='<span class="custom-index"><b>J</b><span>'+esc(c.s)+'</span></span>';
    return '<span class="custom-card-face" aria-hidden="true">'+index+'<span class="custom-portrait portrait-'+jack.position+'"></span><span class="custom-name">'+jack.name+'</span><span class="custom-index lower-index"><b>J</b><span>'+esc(c.s)+'</span></span></span>';
  }
  const rank=RANK_FILES[c.v]||c.v,suit=SUIT_FILES[c.s];
  return '<span class="face-fallback" aria-hidden="true">'+esc(c.v)+esc(c.s)+'</span><img class="standard-face" src="/cards/'+esc(rank)+'_of_'+esc(suit)+'.webp" alt="" draggable="false" decoding="async">';
}
function card(c,{action='',arg='',key='',line=false,square=false,label='',enabled=true,owner='',selected=false,openingChoice=false,celebrate=false,count=null,motionKey=''}={}){
  const active=!!action&&enabled&&!pending&&live,up=!!(c&&c.up&&c.v);
  const mark=owner?esc(Array.from(owner)[0].toUpperCase()):'◆';
  const content=count!==null?'<span class="deck-count" aria-hidden="true">'+count+'</span>':c?(up?faceContent(c):'<span class="backmark" aria-hidden="true">'+mark+'</span>'):'Empty';
  const classes='card'+(!c?' empty':up?(' face'+(['♥','♦'].includes(c.s)?' red':'')+(familyJack(c)?' family-jack':'')):' down'+(NAMES.includes(owner)?' back-'+owner.toLowerCase():owner?' back-guest':''))+(active?' available':'')+(square?' square':line?' line':'')+(openingChoice?' opening-choice':'')+(selected?' picked':'')+(celebrate?' combo-spark':'');
  const title=count!==null?label:label+(up?' '+c.v+' '+c.s+(familyJack(c)?' — '+familyJack(c).name:''):c?' face down':' empty')+(square?' — matching square':line?' — matching line':'')+(selected?' — selected':'');
  return '<button class="'+classes+'" '+(motionKey?'data-card-id="'+esc(motionKey)+'" ':'')+'aria-label="'+esc(title)+'" '+(openingChoice?'aria-pressed="'+selected+'" ':'')+attrs(action,arg,key,active)+'>'+content+(selected?'<span class="picked-check" aria-hidden="true">✓</span>':'')+(square?'<span class="match">−20</span>':line?'<span class="match">0</span>':'')+'</button>';
}
function lobbyArt(){
  return '<section class="club-hero"><div class="club-crest" aria-hidden="true"><span class="crest-club club-left"></span><span class="crest-club club-right"></span><span class="crest-ball"></span></div><h1 class="club-title">Margus <span>Golf</span></h1></section>'+
    '<div class="lobby-art"><div class="portrait-frame"><img src="/media/golf-cart.webp?v=golf-theme" alt="Cartoon of Jarrett and Quinn riding in a golf cart while Brad swings a golf club." width="900" height="600"></div></div>';
}
function lobby(){
  const me=state.you,host=me===state.host,activeGame=state.phase!=='lobby';
  const names=connectedNames(),count=names.length;
  const occupied=new Set([...names,...state.players.map(p=>p.name)]);
  if(activeGame&&me)return '<section class="lobby"><h2>Welcome, '+esc(me)+'</h2><p>'+esc(state.players.map(p=>p.name).join(' and '))+' are playing Margus Golf.</p><p>You’re connected and can join the next game when this one ends.</p>'+button('Change name','leave','','action quiet small')+'</section>';
  if(!me){
    const choices=NAMES.map(n=>button('<strong '+nameStyle(n)+'>'+n+'</strong>'+(state.connected[n]?'<span>Connected</span>':''),'join',n,'action choice',!state.connected[n]&&(occupied.size<3||occupied.has(n)),'join-'+n)).join('');
    const guestForm=guestOpen?'<form id="guest-form" class="guest-form"><label for="guest-name">Your name</label><input id="guest-name" data-key="guest-name" type="text" maxlength="24" autocomplete="given-name" value="'+esc(guestDraft)+'" required placeholder="Enter your name"><div><button type="submit" class="action primary" '+(!live||pending?'disabled':'')+'>Join game</button>'+button('Cancel','cancelGuest','','action quiet small').replace('<button ','<button type="button" ')+'</div></form>':'';
    return '<section class="lobby"><h2>Choose your name</h2><div class="choices name-choices">'+choices+button('<strong>Guest</strong><span>Enter your name</span>','guest','','action choice',occupied.size<3||state.players.some(p=>!NAMES.includes(p.name)&&!state.connected[p.name]))+'</div>'+guestForm+'<p>Each player joins from their own device. '+(occupied.size>=3?'The table is full unless you are rejoining a disconnected player.':activeGame?'Rejoin your seat or wait for the next game.':'Any two or three players can play.')+'</p></section>';
  }
  return '<section class="lobby"><h2>Welcome, '+esc(me)+'</h2><div class="choices">'+names.map(n=>'<div class="seat ready"><span '+nameStyle(n)+'>'+esc(n)+(n===me?' (you)':'')+'</span><small>✓ Connected'+(n===state.host?' · Host':'')+'</small></div>').join('')+Array.from({length:Math.max(0,3-count)},()=>'<div class="seat"><span>Open seat</span><small>Waiting to join</small></div>').join('')+'</div>'+

    (host?'<h3>Choose the number of rounds</h3><div class="choices two">'+[6,9].map(n=>'<button class="action choice '+(roundChoice===n?'selected':'')+'" aria-pressed="'+(roundChoice===n)+'" '+attrs('roundChoice',n,'rounds-'+n,live&&!pending)+'>'+n+' rounds<span>'+(roundChoice===n?'✓ Selected':'Select')+'</span></button>').join('')+'</div>'+button(count>=2?'Start '+count+'-Player Game':'Start Game','start','','action primary',count>=2)+(count<2?'<p>Waiting for at least one more player.</p>':count===2?'<p>Start with the two connected players, or wait for the third.</p>':'<p>All three players are ready.</p>'):'<p>Welcome! Waiting for '+esc(state.host||'the host')+' to start.</p>')+button('Change name','leave','','action quiet small')+'</section>';
}
function board(){
  const me=state.you,opening=state.phase==='opening',playing=state.phase==='playing',ended=!opening&&!playing,myTurn=playing&&state.turn===me;
  const mine=state.players.find(p=>p.name===me),held=state.held;
  const active=me&&myTurn&&!held, canPlace=me&&myTurn&&(held?.owner===me||(!held&&!!state.discard));
  let heading,instruction,note='';
  if(opening){
    heading=mine&&mine.revealed===0?selectedOpening.length+' of 3 selected':'Opening cards confirmed';
    instruction=mine&&mine.revealed===0?'Choose three cards. Click again to deselect, then click Flip.':(state.players.length===2?'Waiting for the other player to confirm their three cards.':'Waiting for the other players to confirm their three cards.');
  }else if(playing){
    heading=(myTurn?'Your turn':state.turn+'’s turn')+(state.finisher?' · Final turn':'');
    if(myTurn&&held)instruction='Click any card in your grid to replace it, or click the discard pile to discard the drawn card.';
    else instruction=myTurn?(state.discard?'Click any card in your grid to take the top discard, or click the draw pile to reveal a new card.':'Click the draw pile to reveal a new card.') : state.turn+' is '+(held?'deciding what to do with the drawn card.':'choosing a card.');
    if(!state.deckCount&&held)note='Last card drawn. The round ends after this turn.';
  }else{
    heading='Round '+state.round+' complete';
    instruction=state.log+' All cards have been revealed.';
  }
  const pile=(c,label,id,action,arg,enabled,extra='',ariaLabel=label,count=null)=>'<div class="pile '+extra+'">'+card(c,{label:ariaLabel,action,arg,key:'pile-'+id,motionKey:'pile-'+id,enabled,count})+'<span>'+esc(label)+(c?.up&&c.v?' · <b class="pile-value">'+esc(c.v+c.s)+'</b>':'')+'</span></div>';
  const finalNote=playing&&state.finisher?'<div class="final-notice" role="status">'+esc(state.finisher)+' has revealed all nine cards! <span>'+esc(finalTurnText(state.finalTurns))+'</span></div>':'';
  let toolbar='<div class="toolbar"><div class="instructions"><strong>'+esc(heading)+'</strong><p>'+esc(instruction)+'</p>'+finalNote+(note?'<p class="note">'+esc(note)+'</p>':'')+'<p id="reminder" class="note" hidden></p></div>';
  if(opening){
    if(mine&&mine.revealed===0)toolbar+='<div class="opening-controls">'+button('Flip','flip','','action primary flip-button',selectedOpening.length===3)+'</div>';
  }else{
    const drawCard=state.deckCount?{up:false}:null,heldCard=held?(held.card?{...held.card,up:true}:{up:false}):null;
    const canDiscard=!!(myTurn&&held?.owner===me);
    const heldLabel=held?(held.owner===me?'Your draw':held.owner+'’s draw'):'Drawn card';
    toolbar+='<div class="piles">'+pile(drawCard,'Draw','deck','draw','deck',!!active&&state.deckCount>0,'draw-pile','Draw pile, '+state.deckCount+' cards remaining',state.deckCount)+
      pile(heldCard,heldLabel,'held','','',false,'heldslot'+(held?' drawn':' vacant'),heldLabel)+
      pile(state.discard?{...state.discard,up:true}:null,canDiscard?'Discard here':'Discard','discard',canDiscard?'discard':'','discard',canDiscard,'discard-pile',canDiscard?'Discard drawn card onto pile':'Discard pile')+'</div>';
    if(ended)toolbar+='<div class="roundresults">'+(state.phase==='roundEnd'?(me===state.host?button('Next round','next','','action primary'):'<span class="waiting">Waiting for host</span>'):button('Results','finalCards','','action primary'))+'</div>';
  }
  toolbar+='<button class="action quiet small sfx-toggle" type="button" data-action="sound" data-key="sound" data-muted="'+effectsMuted+'" aria-label="'+(effectsMuted?'Enable card sound effects':'Mute card sound effects')+'">'+(effectsMuted?'Unmute sound':'Mute sound')+'</button>';
  toolbar+='</div>';
  const cards=state.players.map(p=>{
    const isMe=p.name===me,current=playing&&state.turn===p.name;
    let subtitle=opening?(p.revealed===3?'Ready · 3/3 revealed':isMe?selectedOpening.length+'/3 selected':'Choosing cards'):ended?'Final round score':current?'Current turn · '+p.revealed+'/9 face up':p.revealed+'/9 face up';
    if(!state.connected[p.name])subtitle+=' · Disconnected';
    if(playing&&state.finisher&&p.name===state.finisher)subtitle='Finished first';
    if(playing&&state.finisher&&p.name!==state.finisher&&!state.finalTurns.includes(p.name))subtitle='Final turn complete';
    const combo=celebrations[p.name]?.until>Date.now()?celebrations[p.name]:null;
    return '<section class="player '+(current?'current':'')+(combo?' celebrating':'')+(combo?.square?' square-celebration':'')+'" aria-label="'+esc(p.name)+'’s cards"><div class="playerhead"><h2 '+nameStyle(p.name)+'>'+esc(p.name)+(isMe?' <small>(you)</small>':'')+'</h2><div class="scores"><span class="score"><small>This round</small> '+signed(p.visible.points)+'</span><span class="score"><small>Total</small> '+signed(state.totals[p.name])+'</span></div></div><div class="playerstate '+(combo?'combo-message':'')+'" '+(combo?'role="status" title="'+esc(combo.label)+'"':'')+'>'+esc(combo?combo.label:subtitle)+'</div><div class="cards">'+p.cards.map((c,i)=>{
      const choosing=opening&&isMe&&p.revealed===0&&!c.up;
      const selected=choosing&&selectedOpening.includes(i);
      const reveal=choosing&&(selected||selectedOpening.length<3);
      const replace=!!canPlace&&isMe;
      return card(c,{action:reveal?'selectOpening':replace?'place':'',arg:i,key:p.name+'-card-'+i,motionKey:p.name+'-card-'+i,owner:p.name,openingChoice:choosing,selected,celebrate:!!combo&&combo.cells.includes(i),line:p.visible.lineCells.includes(i),square:p.visible.squareCells.includes(i),label:p.name+' row '+(Math.floor(i/3)+1)+' column '+(i%3+1)});
    }).join('')+'</div></section>';
  }).join('');
  return toolbar+'<div class="board players-'+state.players.length+'">'+cards+'</div><div class="footnote">Matching row, column or diagonal: 0 points · Matching adjacent 2 × 2 square: −20 · Lowest total wins</div>';
}
function scorecard(){
  const results=state.results,names=state.players.map(p=>p.name);
  return '<section class="resultpanel"><h3>Round-by-round scorecard</h3><table><thead><tr><th>Round</th>'+names.map(n=>'<th '+nameStyle(n)+'>'+esc(n)+'</th>').join('')+'</tr></thead><tbody>'+results.map(r=>{
    const low=Math.min(...r.players.map(p=>p.points));return '<tr><th>'+r.round+'</th>'+names.map(n=>{const s=r.players.find(p=>p.name===n).points;return '<td class="'+(s===low?'bestvalue':'')+'">'+signed(s)+'</td>';}).join('')+'</tr>';
  }).join('')+'</tbody><tfoot><tr><th>Total</th>'+names.map(n=>'<td>'+signed(state.totals[n])+'</td>').join('')+'</tr></tfoot></table><p>Green indicates the lowest score in each round, including ties.</p></section>';
}
function graph(){
  const names=state.players.map(p=>p.name);
  const series=Object.fromEntries(names.map(n=>[n,[0]]));
  for(const r of state.results)for(const p of r.players)series[p.name].push(series[p.name].at(-1)+p.points);
  const vals=Object.values(series).flat(),lo=Math.min(...vals),hi=Math.max(...vals);
  const step=Math.max(1,Math.ceil((hi-lo)/5/5)*5);
  const bottom=Math.floor(lo/step)*step,top=Math.max(bottom+step,Math.ceil(hi/step)*step);
  const W=640,H=275,L=48,R=24,T=15,B=34,x=i=>L+i*(W-L-R)/state.results.length,y=v=>T+(top-v)*(H-T-B)/(top-bottom);
  let svg='<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Line graph of participating players’ cumulative scores; exact values are in the scorecard">';
  for(let v=bottom;v<=top;v+=step){svg+='<line x1="'+L+'" y1="'+y(v)+'" x2="'+(W-R)+'" y2="'+y(v)+'" stroke="#668977" stroke-opacity=".5"/><text x="'+(L-8)+'" y="'+(y(v)+4)+'" text-anchor="end" fill="#c6d9cc" font-size="12">'+signed(v)+'</text>';}
  for(let i=0;i<=state.results.length;i++)svg+='<text x="'+x(i)+'" y="'+(H-13)+'" text-anchor="middle" fill="#c6d9cc" font-size="12">'+i+'</text>';
  for(const n of names){svg+='<polyline fill="none" stroke="'+playerColor(n)+'" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="'+series[n].map((v,i)=>x(i)+','+y(v)).join(' ')+'"/>'+series[n].map((v,i)=>'<circle cx="'+x(i)+'" cy="'+y(v)+'" r="3" fill="'+playerColor(n)+'"><title>'+esc(n)+', round '+i+': '+v+'</title></circle>').join('');}
  return '<section class="resultpanel"><h3>Cumulative score by round</h3>'+svg+'</svg><div class="legend">'+names.map(n=>'<span><i style="background:'+playerColor(n)+'"></i>'+esc(n)+'</span>').join('')+'</div><p>Lower scores are better.</p></section>';
}
function stats(){
  const names=state.players.map(p=>p.name);
  const rows=[['Rounds won','wins'],['Best round','best'],['Worst round','worst'],['Average round score','average','decimal'],['Matching horizontal rows','rows'],['Matching vertical columns','columns'],['Matching diagonals','diagonals'],['Four-card squares','squares'],['Net points saved by matches','saved'],['Rounds finished first','first'],['Average opening score','opening','decimal'],['Draws from discard pile','discardPct','percent'],['Largest deficit to leader','deficit']];
  const cell=(v,fmt)=>fmt==='decimal'?v.toFixed(1).replace('-','−'):fmt==='percent'?v.toFixed(0)+'%':signed(v);
  return '<section class="resultpanel"><h3>Comparative statistics</h3><table><thead><tr><th>Statistic</th>'+names.map(n=>'<th '+nameStyle(n)+'>'+esc(n)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(([label,key,fmt])=>'<tr><th>'+label+'</th>'+names.map(n=>'<td>'+cell(state.summary[n][key],fmt)+'</td>').join('')+'</tr>').join('')+'</tbody></table><p>Combinations are counted at final scoring; tied rounds count as a win for each tied player. Net points saved compares the raw card values with the actual scored total. Largest deficit is measured at the end of each round.</p></section>';
}
function results(){
  const sorted=state.players.map(p=>p.name).sort((a,b)=>state.totals[a]-state.totals[b]);
  const low=state.totals[sorted[0]],winners=sorted.filter(n=>state.totals[n]===low);
  const gap=state.totals[sorted[1]]-low;
  return '<section class="resultheading"><h2>'+winners.map(esc).join(' &amp; ')+(winners.length>1?' tie for first!':' wins!')+'</h2><p>'+signed(low)+' points over '+state.rounds+' rounds'+(winners.length===1?' · Margin: '+gap+' points':'')+'</p><div class="standings players-'+state.players.length+'">'+sorted.map(n=>'<div class="standing '+(winners.includes(n)?'winner':'')+'"><span '+nameStyle(n)+'>'+esc(n)+'</span><strong>'+signed(state.totals[n])+'</strong></div>').join('')+'</div></section>'+scorecard()+graph()+stats()+'<div class="resultsactions">'+button('View final cards','finalCards','','action')+(state.you===state.host?button('New game','lobby','','action primary'):'<span class="waiting">Waiting for host to start a new game.</span>')+'</div>';
}
function render(){
  const focused=document.activeElement?.dataset?.key;
  const caret=focused==='guest-name'?document.activeElement.selectionStart:null;
  if(!state){app.className='lobby-splash';app.innerHTML=lobbyArt()+'<section class="lobby"><h2>Connecting…</h2><p>Connecting to the shared game table.</p></section>';controls.innerHTML='';return;}
  controls.innerHTML=(state.you?'<span>'+esc(state.you)+'</span>':'')+(state.round?'<span>Round '+state.round+'/'+state.rounds+'</span>':'')+(!live?'<span>Reconnecting…</span>':'')+(state.you&&state.you===state.host&&state.phase!=='lobby'?button('Quit','lobby','','action danger small',true,'quit'):'');
  const gameEnd=state.phase==='gameEnd'&&!showFinalCards&&!showMotionBoard;
  if(state.phase==='lobby'||!state.players.some(p=>p.name===state.you)){app.className='lobby-splash';app.innerHTML=lobbyArt()+lobby();}
  else if(gameEnd){app.className='results';app.innerHTML=results();}
  else {app.className='game';app.innerHTML=board();}
  if(focused){const next=[...document.querySelectorAll('[data-key]')].find(el=>el.dataset.key===focused);if(next&&!next.disabled){next.focus({preventScroll:true});if(caret!==null)next.setSelectionRange?.(caret,caret);}}
  maskFlightTargets();updateReminder();
}
function updateReminder(){
  const t=document.getElementById('reminder');if(!t||!state)return;
  const show=state.phase==='playing'&&state.turnSince&&Date.now()-state.turnSince>=30000;
  t.hidden=!show;
  if(show)t.textContent=state.turn===state.you?(state.players.length===2?'The other player is waiting for your move.':'The other players are waiting for your move.'):'Waiting for '+state.turn+' to take their turn.';
}
setInterval(updateReminder,1000);
render();

