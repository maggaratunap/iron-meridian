'use strict';

// The room carries one host-simulated co-op encounter or a server-scored duel.
const ROOM_SERVER_HOST='iron-meridian-rooms.onrender.com';
const linked={socket:null,room:'',playing:false,seat:0,kind:'',epoch:0,peer:null,untilSend:0,
  result:'',notice:'',soloLevel:'base',peerHP:100};
const element=id=>document.getElementById(id);
const lobby=element('roomDialog');
const roomStatus=s=>{linked.notice=s;element('roomStatus').textContent=s};
function relay(packet){
  if(linked.socket?.readyState===WebSocket.OPEN)
    linked.socket.send(JSON.stringify({...packet,epoch:linked.epoch}));
}
function showLobby(){
  release();
  if(!lobby.open)lobby.showModal();
}
function lobbyButtons(){
  const busy=!!linked.socket;
  element('newRoom').hidden=busy;
  element('inviteBox').hidden=!linked.room;
  element('leaveRoom').hidden=!busy;
  element('roomClose').textContent=linked.playing?'Return to cockpit':'Close';
  element('roomCode').textContent=linked.room;
  element('level').disabled=busy;
  element('multi').textContent=linked.room?'Room '+linked.room:'Multiplayer';
}
function disconnect(note,notify=true){
  const ws=linked.socket,restore=linked.playing;
  Object.assign(linked,{socket:null,room:'',playing:false,peer:null,epoch:0,result:''});
  if(ws && ws.readyState<2)ws.close();
  if(restore){
    changeLevel(linked.soloLevel,true);
    if(!isSpace())setWeapon(0);
  }
  lobbyButtons();roomStatus(note);
  if(!restore && !linked.socket && mode==='win')scheduleCampaignReturn();
  if(notify){
    if(session)tell(note);
    else showLobby();
  }
}
function connectRoom(packet){
  if(linked.socket)return;
  clearTimeout(returnTimer);linked.soloLevel=currentLevel;
  const url=new URL('/rooms',location.href);
  url.protocol=location.protocol==='https:'?'wss:':'ws:';
  if(location.hostname==='iron-meridian-ypbf.onrender.com')url.host=ROOM_SERVER_HOST;
  const ws=new WebSocket(url);
  linked.socket=ws;lobbyButtons();roomStatus('Connecting to the room server…');
  ws.onopen=()=>{if(ws===linked.socket)ws.send(JSON.stringify(packet))};
  ws.onmessage=event=>{if(ws===linked.socket)receiveRoom(JSON.parse(event.data))};
  ws.onclose=()=>{if(ws===linked.socket)disconnect('Connection closed. Create or join a room to reconnect.')};
}
function guestSpawn(){
  const origin=levels[currentLevel].spawn;
  const distances=linked.kind==='vs'?[65,52,38,25,16]:[12,9,16];
  for(const distance of distances){
    for(const angle of [0,Math.PI/2,-Math.PI/2,Math.PI]){
      const pos=add(origin,[distance*Math.sin(angle),0,-distance*Math.cos(angle)]);
      if(!blocked(pos,3) && clearPath(add(origin,[0,5,0]),add(pos,[0,5,0])))return pos;
    }
  }
  return add(origin,[0,15,0]);
}
function beginRound(m){
  Object.assign(linked,{playing:true,epoch:m.epoch,peer:null,peerHP:100,untilSend:0,result:''});
  changeLevel(m.level,true);chooser.open=false;vrLobby.page='';chooser.waitForLift=true;
  if(!isSpace())setWeapon(0);
  const otherSpawn=guestSpawn();
  if(linked.seat===1)p.pos=otherSpawn;
  if(linked.kind==='vs'){
    enemies=[];carrierReserve=0;
    const facing=sub(linked.seat===1?levels[currentLevel].spawn:otherSpawn,p.pos);
    p.yaw=Math.atan2(-facing[0],-facing[2]);
  }
  active=true;
  $('progress').textContent=(linked.kind==='coop'?'CO-OP':'VERSUS')+' · '+linked.room;
  lobby.close();lobbyButtons();roomStatus('Both pilots connected.');
  sendPose();
  tell(linked.kind==='coop'?'WINGMAN ONLINE':'DUEL START');
}
function finishRound(m){
  const win=linked.kind==='coop'?m.win:m.winner===linked.seat;
  mode=win?'win':'lose';clearLocks();missiles=[];bolts=[];threat='';
  if(linked.kind==='coop'){
    if(win)recordMissionClear();else p.hp=0;
  }
  linked.result=linked.kind==='coop'?(win?'MISSION COMPLETE':'TEAM DISABLED'):(win?'DUEL WON':'DUEL LOST');
  $('nextMission').hidden=linked.seat!==0;
  $('nextMission').textContent=linked.kind==='coop'&&win?nextStageLabel():'Rematch';
  if(linked.kind==='coop' && win)scheduleCampaignReturn();
  $('progress').textContent=linked.result+' · '+linked.room;
  lastRefresh=-1;lastAlert='';
}
function receiveRoom(m){
  if(m.type==='error'||m.type==='end'){disconnect(m.message);return}
  if(m.type==='room'){
    Object.assign(linked,{room:m.code,seat:m.seat,kind:m.kind});
    lobbyButtons();roomStatus('Waiting for the second pilot. Share the room code or invite link.');return;
  }
  if(m.type==='start'){beginRound(m);return}
  if(!linked.playing||m.epoch!==linked.epoch)return;
  if(m.type==='pose'){
    if(!linked.peer){
      linked.peer={id:-1,pos:m.pos.slice(),vel:m.vel,maxHP:100,hp:linked.peerHP,gait:0,lock:0,
        yaw:m.yaw+Math.PI,bank:m.bank};
      if(linked.kind==='vs')enemies=[linked.peer];
    }
    Object.assign(linked.peer,{goal:m.pos,vel:m.vel,heading:m.yaw+Math.PI,bank:m.bank,eye:m.eye,home:isSpace()||m.pos[1]>4?1:0});
  }else if(m.type==='world' && linked.seat===1){
    const old=new Map(enemies.map(e=>[e.id,e]));
    enemies=m.contacts.map(row=>{
      const e=old.get(row.id)||{...row};
      if(e.hp>0 && row.hp<=0)burst(target(e),true,false,e.ship?3:1);
      const pos=e.pos;
      Object.assign(e,row,{pos,goal:row.pos});
      return e;
    });
    missiles=m.missiles;shockwaves=m.waves;carrierReserve=m.reserve;
    if(m.armor<p.hp)sound('strike',null,.5);
    p.hp=m.armor;
    threat=typeof m.warning==='string'?m.warning.slice(0,32):'';
  }else if(m.type==='impact' && linked.kind==='coop' && linked.seat===0 && mode==='play'){
    const e=enemies.find(c=>c.id===m.id),weapon=weapons.find(w=>w.id===m.weapon);
    if(e&&weapon&&e.hp>0)hurt(e,m.splash && weapon.id==='pulse'?1:weapon.damage,m.at,weapon);
  }else if(m.type==='fx'){
    beams.push({a:m.a,b:m.b,life:.15,tint:m.pulse?'ffc577':'9fffe7'});
    sound('beam',m.a,.5);
  }else if(m.type==='hulls'){
    if(m.hp[linked.seat]<p.hp){burst(eyePos(),false,true);tell('HULL IMPACT')}
    p.hp=m.hp[linked.seat];linked.peerHP=m.hp[1-linked.seat];
    if(linked.peer)linked.peer.hp=linked.peerHP;
  }else if(m.type==='result')finishRound(m);
}
function transmitShot(a,b,pulse){
  if(linked.playing)relay({type:'fx',a,b,pulse});
}
function sendPose(){
  relay({type:'pose',pos:p.pos,vel:p.vel,yaw:p.yaw,bank:p.bank,eye:session?seatHeight:6});
}
function sendWorld(){
  const contacts=enemies.map(e=>({
    id:e.id,pos:e.pos,vel:e.vel,yaw:e.yaw,pitch:e.pitch||0,bank:e.bank,gait:e.gait,
    hp:e.hp,maxHP:e.maxHP,home:e.home,lock:e.lock,windup:e.windup,
    titan:!!e.titan,drone:!!e.drone,ship:!!e.ship,phase:e.phase
  }));
  relay({type:'world',contacts,missiles:missiles.map(m=>({pos:m.pos,dir:m.dir})),
    waves:shockwaves.map(w=>({pos:w.pos,radius:w.radius})),reserve:carrierReserve,
    armor:p.hp,warning:threat});
}
function updateLink(dt){
  if(!linked.playing)return;
  const blend=1-Math.exp(-18*dt),peer=linked.peer;
  if(peer){
    peer.pos=mix(peer.pos,peer.goal,blend);
    peer.yaw+=Math.atan2(Math.sin(peer.heading-peer.yaw),Math.cos(peer.heading-peer.yaw))*blend;
    peer.gait=(peer.gait+dt*len(peer.vel)*.35)%(2*Math.PI);
  }
  if(linked.kind==='coop' && linked.seat===1){
    for(const e of enemies)if(e.goal)e.pos=mix(e.pos,e.goal,blend);
  }
  if(mode!=='play')return;
  const now=performance.now();
  if(now<linked.untilSend || linked.socket.bufferedAmount>65536)return;
  linked.untilSend=now+85;
  sendPose();
  if(linked.kind==='coop' && linked.seat===0)sendWorld();
}
function bindLobby(){
  element('multi').onclick=()=>{element('roomMap').value=currentLevel;showLobby()};
  element('roomClose').onclick=()=>lobby.close();
  element('leaveRoom').onclick=()=>disconnect('You left the room.');
  element('createRoom').onclick=()=>connectRoom({type:'create',kind:element('roomKind').value,level:element('roomMap').value});
  element('joinForm').onsubmit=e=>{
    e.preventDefault();
    connectRoom({type:'join',code:element('joinCode').value.trim().toUpperCase()});
  };
  element('copyInvite').onclick=async()=>{
    const url=new URL(location.href);url.searchParams.set('room',linked.room);
    try{await navigator.clipboard.writeText(url.href);roomStatus('Invite link copied.')}
    catch{roomStatus('Share room code '+linked.room+' with the other pilot.')}
  };
  const code=new URLSearchParams(location.search).get('room');
  if(code && /^[A-Z2-9]{6}$/i.test(code)){
    element('joinCode').value=code.toUpperCase();showLobby();
    roomStatus('Select Join to enter the invited room.');
  }
  lobbyButtons();
}
