'use strict';
const $=id=>document.getElementById(id), canvas=$('view'), gl=canvas.getContext('webgl',{alpha:false,antialias:true,xrCompatible:true});
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), pi=Math.PI,tau=pi*2, add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(v,s)=>v.map(x=>x*s),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),len=v=>Math.hypot(...v),unit=v=>mul(v,1/(len(v)||1)),mix=(a,b,t)=>add(a,mul(sub(b,a),t)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],id=()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
function mat(a,b){let m=[];for(let i=0;i<16;i++){let j=i&3,k=i&12;m[i]=a[j]*b[k]+a[4+j]*b[k+1]+a[8+j]*b[k+2]+a[12+j]*b[k+3]}return m}
function trans(v){let m=id();m.splice(12,3,...v);return m}
function rot(a,axis){let c=Math.cos(a),s=Math.sin(a);return axis==='y'?[c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]:axis==='z'?[c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]:[1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]}
function point(m,v,w=1){return [0,1,2].map(i=>m[i]*v[0]+m[i+4]*v[1]+m[i+8]*v[2]+m[i+12]*w)}
function inv(m){let r=[m[0],m[4],m[8],0,m[1],m[5],m[9],0,m[2],m[6],m[10],0,0,0,0,1];r.splice(12,3,...mul(point(r,m.slice(12,15),0),-1));return r}
function scale(s){let m=id();m[0]=m[5]=m[10]=s;return m}
function explain(msg){$('panel').hidden=false;$('note').textContent=msg}
if(!gl){explain('WebGL is unavailable. Open the game in Meta Quest Browser.');throw Error('WebGL unavailable')}
const vs='attribute vec3 pos,nor,col;attribute float style;uniform mat4 vp;uniform vec3 eye;varying vec3 c,w,n;varying float t,f;void main(){w=pos;n=nor;c=col;t=style;f=length(pos-eye);gl_Position=vp*vec4(pos,1.);}',fs=`precision highp float;
varying vec3 c,w,n;
varying float t,f;
uniform vec3 eye;
void main(){
  vec3 view=normalize(eye-w),lightDir=normalize(vec3(-.57,.79,.33));
  if(t>3.5){
    vec3 dir=normalize(n);
    float glow=max(dot(dir,normalize(vec3(-.31,.19,-1.))),0.);
    vec3 sky=mix(vec3(1.,.78,.57),vec3(.21,.50,.72),smoothstep(.0,.61,dir.y));
    sky+=vec3(.38,.24,.13)*pow(glow,31.)+vec3(.5,.48,.35)*smoothstep(.9991,.9995,glow);
    gl_FragColor=vec4(sky,1.);
    return;
  }
  if(t>2.5){gl_FragColor=vec4(c,1.);return;}
  float sun=max(dot(n,lightDir),0.);
  vec3 base=c;
  if(t>1.5){
    float side=abs(n.x)>.5?w.z:w.x;
    float row=w.y*.26;
    float band=fract(row);
    float frame=fract(side*.35);
    float pane=step(.16,band)*step(band,.97)*step(.055,frame);
    float room=fract(sin(dot(floor(vec2(side*.35,row)),vec2(12.3,7.1)))*341.31);
    vec3 glass=mix(vec3(.16,.31,.40),vec3(.63,.80,.85),smoothstep(-.1,.78,-view.y+room*.08));
    glass=mix(glass,vec3(1.,.78,.43),step(.935,room));
    base=mix(base,glass,pane);
    base*=.81+.19*step(.12,band);
  }
  vec3 tint=base*(vec3(.49,.56,.65)+sun*vec3(.65,.54,.38)+n.y*.10);
  if(t>.5&&t<1.5){
    float spec=max(dot(n,normalize(view+lightDir)),0.);
    float rim=pow(1.-clamp(dot(n,view),0.,1.),3.);
    tint+=vec3(.32,.30,.26)*pow(spec,22.)+vec3(.10,.16,.21)*rim;
  }
  gl_FragColor=vec4(mix(tint,vec3(.77,.71,.67),smoothstep(30.,430.,length(eye-w))*.85),1.);
}
`;
const program=gl.createProgram();for(let [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){let s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(program,s)}gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
const att=['pos','nor','col','style'].map(k=>gl.getAttribLocation(program,k)),vp=gl.getUniformLocation(program,'vp'),eye=gl.getUniformLocation(program,'eye');let mesh=[],cache=new Map();
function color(c){if(!cache.has(c)){let v=parseInt(c,16);cache.set(c,[(v>>16)/255,((v>>8)&255)/255,(v&255)/255])}return cache.get(c)}
function tri(a,b,c,t,s=0,n){let normal=n||unit(cross(sub(b,a),sub(c,a)));for(let p of [a,b,c])mesh.push(...p,...normal,...color(t),s)}
function quad(a,b,c,d,t,s){tri(a,b,c,t,s);tri(a,c,d,t,s)}
function box(x,y,z,w,h,d,t,s=0){let A=x-w/2,B=x+w/2,C=z-d/2,D=z+d/2,Y=y+h;quad([A,y,C],[A,Y,C],[B,Y,C],[B,y,C],t,s);quad([B,y,D],[B,Y,D],[A,Y,D],[A,y,D],t,s);quad([A,y,D],[A,Y,D],[A,Y,C],[A,y,C],t,s);quad([B,y,C],[B,Y,C],[B,Y,D],[B,y,D],t,s);quad([A,Y,C],[A,Y,D],[B,Y,D],[B,Y,C],t);quad([A,y,D],[A,y,C],[B,y,C],[B,y,D],t)}
function rod(a,b,r,c,s=0,r2=r,N=7){let axis=unit(sub(b,a)),u=unit(cross(axis,Math.abs(axis[1])>.85?[1,0,0]:[0,1,0])),v=cross(axis,u);let offset=i=>add(mul(u,Math.cos(i*tau/N)),mul(v,Math.sin(i*tau/N)));for(let i=0;i<N;i++){let k=offset(i),l=offset(i+1),A=add(a,mul(k,r)),B=add(a,mul(l,r)),C=add(b,mul(l,r2)),D=add(b,mul(k,r2));quad(A,B,C,D,c,s);tri(b,D,C,c,s);tri(a,B,A,c,s)}}
function ball(p,r,c,s=0){for(let j=0;j<5;j++){let a=-pi/2+j*pi/5,b=a+pi/5;rod(add(p,[0,r*Math.sin(a),0]),add(p,[0,r*Math.sin(b),0]),r*Math.cos(a),c,s,r*Math.cos(b),10)}}
function upload(usage){let b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),usage);let res=[b,mesh.length/10];mesh=[];return res}
function draw(batch,m,e){gl.uniformMatrix4fv(vp,false,m);gl.uniform3fv(eye,e);gl.bindBuffer(gl.ARRAY_BUFFER,batch[0]);att.forEach((a,i)=>{gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,i===3?1:3,gl.FLOAT,false,40,i*12)});gl.drawArrays(gl.TRIANGLES,0,batch[1])}
let seed=189;function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
function shadow(x,y,z,w,d,color){
  for(let i=0;i<10;i++){
    let a=i*tau/10,b=a+tau/10;
    tri([x,y,z],[x+w*Math.cos(b),y,z+d*Math.sin(b)],[x+w*Math.cos(a),y,z+d*Math.sin(a)],color);
  }
}
function parkTree(x,z,r,k){
  let height=4.8+r*3;
  let leaf=['4c7855','78934d','537d64','628c56'][k%4];
  shadow(x+1,.33,z-.7,3.7,2.7,'526447');
  rod([x,.24,z],[x,height*.7,z],.34,'634c3c',0,.15,5);
  for(let i=-1;i<=1;i++){
    let a=x+i*1.39,b=z+Math.sin(i*3.8+k)*1.1;
    let base=height*(i===0?.57:.4),radius=(1.54+r*.74)*(i===0?1.13:1);
    const center=[a,base+1.56,b];
    const low=[a,base,b], high=[a+.23,base+3.4,b];
    const ring=(p,r,j)=>add(p,[Math.sin(j*pi/3)*r,0,Math.cos(j*pi/3)*r]);
    for(let j=0;j<6;j++){
      let u=ring(center,radius,j),v=ring(center,radius,j+1);
      quad(ring(low,radius*.47,j),ring(low,radius*.47,j+1),v,u,leaf);
      quad(u,v,ring(high,radius*.4,j+1),ring(high,radius*.4,j),leaf);
      tri(high,ring(high,radius*.4,j),ring(high,radius*.4,j+1),leaf);
      tri(low,ring(low,radius*.47,j+1),ring(low,radius*.47,j),leaf);
    }
  }
}
function tower(x,z,w,d,h){
  // Concrete pylons, sheltered ground-floor entries, roof mechanical equipment.
  for(let k of [-1,1]){
    box(x+k*(w*.5-.33),.22,z,.81,h,d+.31,'acaca3');
    box(x,h+.51,z+k*d*.41,w*.81,.39,.27,'a4aaab');
  }
  box(x,3.47,z,w+.6,.53,d+.6,'465965');
  box(x,.19,z,w+.32,3.27,d+.32,'334855');
  for(let i=-1;i<=1;i++)box(x+i*w*.25,.22,z,.37,3.18,d+.61,'979b96');
  if(h>37){
    box(x,h*.68,z,w+.32,.69,d+.32,'798b97');
    box(x,h+2,z,w*.29,1.45,d*.3,'4e606a');
    rod([x,h+3,z],[x,h+8,z],.12,'94a4aa',0,.052);
  }
}

const buildings=[],cars=[];box(0,-1,0,1400,1,1400,'525f6a');
for(let i=-3;i<3;i++)for(let j=-3;j<3;j++){let x=i*64+32,z=j*64+32;box(x,0,z,50,.18,50,'96948c');if((i===0&&j===-1)||(i===-1&&j===0)||(i-j+10)%5===0){box(x,.18,z,47,.1,47,'85996c');box(x,.28,z,3,.04,46,'c8b694');box(x,.28,z,46,.04,3,'c8b694');for(let k=0;k<12;k++){let a=x+(rand()-.5)*43,b=z+(rand()-.5)*43;parkTree(a,b,rand(),k)}continue}
for(let a of [-12,12])for(let b of [-12,12]){let X=x+a,Z=z+b,h=13+rand()*49,w=13+rand()*6,d=14+rand()*5;buildings.push([X,Z,w,d,h+2]);box(X,.18,Z,w,h,d,['85979e','9d9d90','7e9298','acaa9c'][Math.floor(rand()*4)],2);tower(X,Z,w,d,h);box(X,h,Z,w+.5,.6,d+.5,'b9bbaf');box(X,h+.6,Z,w*.55,1.4,d*.62,'798788');if(h>47)box(X,h+2,Z,.28,5,.28,'8c9997')}}
for(let i=-3;i<=3;i++){for(let k=-19;k<=19;k++){box(i*64,.01,k*10,.22,.02,4,'dac594');box(k*10,.01,i*64,4,.02,.22,'dac594')}for(let j=-3;j<=3;j++){let x=i*64,z=j*64;for(let k=-3;k<=3;k++){box(x+k*1.4,.04,z+8,.65,.02,2.4,'dad8c6');box(x+8,.04,z+k*1.4,2.4,.02,.65,'dad8c6')}box(x+8,0,z+10,.32,7,.32,'52636a');box(x+7,7,z+10,2.3,.25,.4,'91a29b')}}
for(let ring=0;ring<2;ring++){let prev=[],N=96;for(let i=0;i<N;i++){let a=i*tau/N,r=340+ring*130,h=34+ring*32+25*Math.sin(5*a)+16*Math.sin(13*a)+rand()*19;prev.push([[Math.cos(a)*(r-55),-1,Math.sin(a)*(r-55)],[Math.cos(a)*r,h,Math.sin(a)*r]])}for(let i=0;i<N;i++){let [a,b]=prev[i],[c,d]=prev[(i+1)%N];quad(a,b,d,c,ring?'a69fa2':'82928b')}}
const city=upload(gl.STATIC_DRAW);for(let i=0;i<25;i++)cars.push({road:(i%7-3)*64,pos:rand()*380-190,axis:i%2,dir:i%4<2?1:-1});
for(let i=0;i<64;i++)for(let j=0;j<12;j++){let v=(i,j)=>[Math.cos(j*pi/12-pi/2)*Math.cos(i*tau/64),Math.sin(j*pi/12-pi/2),Math.cos(j*pi/12-pi/2)*Math.sin(i*tau/64)],a=v(i,j),b=v(i+1,j),c=v(i+1,j+1),d=v(i,j+1);for(let q of [a,b,c,a,c,d])mesh.push(...mul(q,650),...q,1,1,1,4)}const sky=upload(gl.STATIC_DRAW);
// Relative to the seated eye position, in metres. Grabs and rendering share these centres.
const homes = {left: [-.20, -.20, -.29], right: [.20, -.20, -.29]};
const sides = ['left', 'right'];
// Each section describes a chamfered armor cross-section from bottom to top.
// Shifting the centres makes the plates sweep around the frame.
function armor(tint, rows, bevel=.19, material=1) {
  let last;
  for (let [x,y,z,width,depth] of rows) {
    const w=width/2, d=depth/2, cut=Math.min(width,depth)*bevel;
    const ring=[[-w+cut,-d],[w-cut,-d],[w,-d+cut],[w,d-cut],
                [w-cut,d],[-w+cut,d],[-w,d-cut],[-w,-d+cut]]
                .map(([u,v])=>[x+u,y,z+v]);
    for(let k=0;k<8;k++){
      let next=(k+1)%8;
      if(last)quad(last[k],ring[k],ring[next],last[next],tint,material);
      else tri([x,y,z],ring[k],ring[next],tint,material);
    }
    last=ring;
  }
  for(let i=1;i<7;i++)tri(last[0],last[i+1],last[i],tint,material);
}
function plate(x,y,z,w,h,d,tint){
  const lip=Math.min(h*.24,w*.12,d*.12);
  armor(tint,[[x,y,z,w-lip,d-lip],[x,y+lip,z,w,d],
              [x,y+h-lip,z,w,d],[x,y+h,z,w-lip,d-lip]]);
}
const graphite='1b2837', gunmetal='384959', piston='95a8b0', ivory='e0e3d9', safety='f0a744';
// Canopy hoops and instrument coaming are fixed to the seat.
function collar(a,b,at,width,radius,tint,material=1){
  let half=width/len(sub(a,b))*.5;
  rod(mix(a,b,at-half),mix(a,b,at+half),radius,tint,material,radius,10);
}
for(let s of [-1,1]){
  const bottom=[s*.68,-.45,-.71],pivot=[s*.87,.35,-1.02],top=[s*.51,.69,-1.22];
  for(let [a,b] of [[bottom,pivot],[pivot,top],[top,[0,.69,-1.22]],[pivot,[s*.62,.46,.46]]]){
    rod(a,b,.042,graphite,1,.042,8);
    rod(add(a,[-s*.032,0,.017]),add(b,[-s*.032,0,.017]),.013,piston,1,.013,6);
    for(let u of [.08,.88])collar(a,b,u,.055,.051,gunmetal);
    collar(a,b,.16,.016,.044,safety);
  }
  for(let i=0;i<3;i++)collar(bottom,pivot,.49+i*.04,.019,.044,'85e6d9',3);
  rod([s*.66,-.5,-.62],[s*.34,-.304,-.77],.054,gunmetal,1);
  plate(s*.53,-.58,-.13,.15,.16,.86,graphite);
  plate(s*.385,-.49,-.37,.28,.095,.32,gunmetal);
  for(let j=0;j<6;j++)box(s*.46,-.39,-.46+j*.034,.06,.012,.017,j<2?safety:'537286',1);
  let root=[s*.27,-.40,-.32],orb=homes[s<0?'left':'right'];
  rod(root,mix(root,orb,.79),.028,graphite,1,.014);
  collar(root,orb,.23,.044,.036,gunmetal);
  collar(root,orb,.58,.017,.021,piston);
  // Two raised dash pods with toggles and guarded indicator lamps.
  plate(s*.301,-.459,-.785,.18,.169,.18,graphite);
  for(let j=0;j<6;j++){
    box(s*(.24+j*.023),-.323,-.684,.013,.021,.012,j<4?'77e7ca':'fbab56',3);
    box(s*(.24+j*.023),-.369,-.68,.012,.026,.018,gunmetal,1);
  }
  for(let j=0;j<3;j++){
    let x=s*(.248+j*.05);
    rod([x,-.41,-.704],[x,-.41,-.675],.018,piston,1,.016,10);
    rod([x,-.41,-.67],[x,-.396,-.655],.006,graphite,1);
  }
  for(let j=0;j<6;j++)box(s*(.245+j*.022),-.29,-.79,.013,.005,.112,'111e29');
}
plate(0,-.462,-.79,.48,.206,.171,gunmetal);
plate(0,-.452,-.70,.461,.181,.045,graphite);
plate(0,-.272,-.775,.46,.025,.164,'263942');
for(let k=-5;k<=5;k++)box(k*.028,-.246,-.786,.017,.0025,.086,'101c25');
for(let k of [-1,1]){
  box(k*.194,-.27,-.69,.037,.008,.006,safety,3);
  for(let j of [-.42,-.3])rod([k*.21,j,-.68],[k*.21,j,-.67],.006,piston,1,.006,6);
}
box(0,-.78,-.32,1.2,.08,1.18,'253a40');
plate(0,-.64,.20,.48,.14,.46,gunmetal);
plate(0,-.58,.39,.48,.65,.09,'384951');
const shell=upload(gl.STATIC_DRAW);

function orbModel(accent){
  ball([0,0,0],.04,'244755',1);
  for(let k of [-1,1]){
    rod([0,.021*k,0],[0,.026*k,0],.035,accent,3,.031,20);
    rod([0,.025*k,0],[0,.036*k,0],.033,gunmetal,1,.023,20);
    rod([0,.035*k,0],[0,.041*k,0],.024,accent,3,.012,20);
  }
  for(let i=0;i<20;i++){
    const rim=(k,y)=>[Math.cos(k*pi/10)*.042,y,Math.sin(k*pi/10)*.042];
    quad(rim(i,-.004),rim(i,.004),rim(i+.92,.004),rim(i+.92,-.004),accent,3);
  }
  return upload(gl.STATIC_DRAW);
}
const spheres=[orbModel('6af6d2'),orbModel('6ac6ff'),orbModel('ffc060')];
function drawOrbs(cm){
  for(let [index,s] of sides.entries()){
    const hand=hands[s],offset=hand.held?mul(hand.disp,.35):[0,0,0];
    const pos=add(homes[s],offset),model=mat(trans(pos),rot(hand.tilt,'z'));
    draw(spheres[hand.held?2:index],mat(cm,model),point(inv(model),[0,0,0]));
  }
}
let audio;function wake(){try{audio||=new AudioContext();audio.resume().catch(()=>{})}catch{}}
function beep(f,end,dur=.12,delay=0,vol=.065){if(!audio||audio.state!=='running')return;let o=audio.createOscillator(),g=audio.createGain(),now=audio.currentTime+delay;o.frequency.setValueAtTime(f,now);o.frequency.exponentialRampToValueAtTime(end,now+dur);g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(vol,now+.012);g.gain.exponentialRampToValueAtTime(.0001,now+dur);o.connect(g);g.connect(audio.destination);o.start(now);o.stop(now+dur+.01)}
let p,enemies,missiles,beams,t,active,mode,fireCD,meleeCD,alertClock,threat,flatHover,rollTimer,rollSide,flatPunch,msg='',msgUntil=0,keys={},stick=[0,0],drag=null,session=null,ref=null,layer=null,seat=null,last=0,calibrated=false,paused=false;
function freshHand(){return {held:false,j:null,disp:[0,0,0],tilt:0,gun:0,prev:null,resetPinch:false,prevArm:null}}
let hands={left:freshHand(),right:freshHand()};
function release(){hands={left:freshHand(),right:freshHand()};keys={};stick=[0,0];drag=null;$('knob').style.transform=''}
function reset(){p={pos:[0,0,36],vel:[0,0,0],yaw:0,pitch:0,bank:0,hp:100};enemies=[[0,-12,0],[2,-72,30],[64,-55,0],[-64,-3,0],[2,-138,50],[-63,-125,36]].map(([x,z,y],i)=>({pos:[x,y,z],home:y,hp:3,cd:3+i,lock:0,id:i}));missiles=[];beams=[];t=0;active=false;mode='play';fireCD=0;meleeCD={left:0,right:0};threat='';alertClock=0;flatHover=false;rollTimer=flatPunch=0;rollSide=1;msgUntil=0;release()}
function tell(s){msg=s;msgUntil=t+1.5}
function blocked(v,r=0){return buildings.some(([x,z,w,d,h])=>Math.abs(v[0]-x)<w/2+r&&Math.abs(v[2]-z)<d/2+r&&v[1]<h-.05)}
function ground(){let h=0;for(let [x,z,w,d,H] of buildings)if(Math.abs(p.pos[0]-x)<w/2+1.2&&Math.abs(p.pos[2]-z)<d/2+1.2&&p.pos[1]>=H-.07)h=Math.max(h,H);return h}
function rayBox(o,d,b,limit){let [x,z,w,dep,h]=b,lo=0,hi=limit;for(let [i,mn,mx] of [[0,x-w/2,x+w/2],[1,0,h],[2,z-dep/2,z+dep/2]]){if(Math.abs(d[i])<.00001){if(o[i]<mn||o[i]>mx)return Infinity;continue}let a=(mn-o[i])/d[i],c=(mx-o[i])/d[i];lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c));if(lo>hi)return Infinity}return lo}
function cover(o,d,dist){let min=dist;for(let b of buildings)min=Math.min(min,rayBox(o,d,b,min));return min}
const target=e=>add(e.pos,[0,4.8,0]),eyePos=()=>add(p.pos,[0,6,0]),basis=()=>mat(rot(p.yaw,'y'),rot(p.bank,'z')),world=(v)=>add(eyePos(),point(basis(),mul(v,9),0));
function hurt(e,n){e.hp-=n;tell(e.hp<=0?'CONTACT DOWN':'HIT');if(enemies.every(a=>a.hp<=0)){mode='win';missiles=[];tell('DISTRICT SECURED')}}
function shoot(o,d){if(fireCD>0||mode!=='play')return;d=unit(d);let best=cover(o,d,220),victim=null;for(let e of enemies){if(e.hp<=0)continue;let b=target(e),v=sub(b,o),u=dot(d,v),closest=sub(v,mul(d,u)),rad=2.8;if(u<=0||len(closest)>rad)continue;let dist=Math.max(0,u-Math.sqrt(rad*rad-dot(closest,closest)));if(dist<best){best=dist;victim=e}}if(victim)hurt(victim,1);beams.push({a:o,b:add(o,mul(d,best)),life:.12});fireCD=.28;beep(340,83,.10,0,.029)}
function sweep(a,b,e){let d=sub(b,a),v=sub(target(e),a),k=clamp(dot(v,d)/(dot(d,d)||1),0,1);return len(sub(v,mul(d,k)))<3.65}
function melee(side,a,b){if(meleeCD[side]>0)return;for(let e of enemies){if(e.hp<=0||!sweep(a,b,e))continue;let d=sub(target(e),a);if(cover(a,unit(d),len(d))<len(d)-.1)continue;hurt(e,3);meleeCD[side]=.55;beep(105,39,.17);return}}
function jointData(frame,src,m){let j={};for(let [name,space] of src.hand){let q=frame.getJointPose(space,ref);if(!q)return null;let v=q.transform.position;j[name]=point(m,[v.x,v.y,v.z]);}return j}
const tip=f=>f==='thumb'?'thumb-tip':f+'-finger-tip',base=f=>f+'-finger-phalanx-proximal',mid=f=>f+'-finger-phalanx-intermediate';
function straight(j,f){return dot(unit(sub(j[mid(f)],j[base(f)])),unit(sub(j[tip(f)],j[mid(f)])))}
// Project across the knuckles in the pilot's view. Keep X signed so a
// counterclockwise twist always banks left, even with the palm on edge.
function palmAngle(joints) {
  const [x, y] = sub(joints[base('index')], joints[base('pinky')]);
  return Math.hypot(x, y) < .018 ? null : Math.atan2(y, x);
}
function orbTilt(hand, joints) {
  if (!hand.held) return 0;
  const angle = palmAngle(joints);
  if (angle === null) return hand.tilt;
  if (hand.angle === null) hand.angle = angle;
  const delta = angle - hand.angle;
  // Crossing the ±180° boundary should produce a small change.
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  const deadZone = 3 * pi / 180;
  return Math.sign(turn) * clamp(Math.abs(turn) - deadZone, 0, .8);
}
function readHands(frame,dt){if(!seat)return;let seen=new Set(),m=inv(seat);for(let src of session.inputSources){let s=src.handedness;if(!src.hand||!hands[s])continue;let j=jointData(frame,src,m);if(!j)continue;seen.add(s);let h=hands[s],pin=mix(j['thumb-tip'],j[tip('index')],.5),gap=len(sub(j['thumb-tip'],j[tip('index')])),orb=homes[s];h.j=j;let palm=len(sub(j.wrist,j[base('middle')]))||.09;
if(gap>palm*.48)h.resetPinch=false;
if(!h.held&&!h.resetPinch&&gap<palm*.32&&len(sub(pin,orb))<.095){h.held=true;h.origin=pin;h.angle=palmAngle(j);h.gun=0;h.prevArm=null;active=true;beep(s==='left'?320:410,510,.065,0,.025)}
if(h.held&&gap>palm*.49){h.held=false;h.prevArm=null;h.resetPinch=true}
h.disp=h.held?sub(pin,h.origin):[0,0,0];h.tilt=orbTilt(h,j);
let fingerGun=s==='right'&&!h.held&&straight(j,'index')>.82&&['middle','ring','pinky'].every(f=>straight(j,f)<.52)&&len(sub(j['thumb-tip'],j[base('index')]))>palm*.55;
h.gun=fingerGun?h.gun+dt:0;if(h.gun>.13){active=true;let d=unit(sub(j[tip('index')],j[base('index')]));shoot(world(add(j[tip('index')],mul(d,.07))),point(basis(),d,0))}
}
for(let s of sides)if(!seen.has(s)){hands[s]=freshHand();hands[s].resetPinch=true}}
function armEnd(s){let h=hands[s],k=s==='left'?-1:1;if(!session||!h.j||h.held)return [k*.445,-.282,-.80-(s==='left'?flatPunch:0)];let j=h.j;return add([k*.51,-.30,-.73],mul(sub(j[base('middle')],[k*.24,-.20,-.34]),1.8))}
function handMelee(dt){for(let s of sides){let h=hands[s];if(!h.j||h.held){h.prevArm=null;continue}let end=world(armEnd(s)),closed=['index','middle','ring'].every(f=>straight(h.j,f)<.55);if(h.prevArm&&closed&&len(sub(end,h.prevArm))<3&&len(sub(end,h.prevArm))/dt>5){active=true;melee(s,h.prevArm,end)}h.prevArm=end}}
function controlAxis(n){return Math.sign(n)*clamp((Math.abs(n)-.014)/.09,0,1)}
function tick(dt){if(paused||mode!=='play')return;t+=dt;fireCD-=dt;for(let s of sides)meleeCD[s]-=dt;flatPunch=Math.max(0,flatPunch-dt*1.5);rollTimer=Math.max(0,rollTimer-dt);
let l=hands.left,r=hands.right,strafe=session?controlAxis(l.disp[0]):stick[0]+(+!!keys.KeyD)-(+!!keys.KeyA),forward=session?-controlAxis(l.disp[2]):stick[1]+(+!!keys.KeyW)-(+!!keys.KeyS);
let turn=session?controlAxis(r.disp[0]):(+!!keys.ArrowRight)-(+!!keys.ArrowLeft);p.yaw-=turn*1.45*dt;if(!session)p.pitch=clamp(p.pitch+dt*((+!!keys.ArrowUp)-(+!!keys.ArrowDown)),-1.15,1.15);
let desiredBank=session?r.tilt*.68:rollTimer>0?rollSide*Math.sin(pi*rollTimer/.68)*.70:0;if(!session&&rollTimer>0&&p.airRoll){let q=1-rollTimer/.68;p.bank=rollSide*tau*q*q*(3-2*q)}else{p.bank=Math.atan2(Math.sin(p.bank),Math.cos(p.bank));p.bank+=(desiredBank-p.bank)*(1-Math.exp(-7*dt))}
let v=point(rot(p.yaw,'y'),[strafe,0,-forward],0),speed=19/Math.max(1,len(v)),input=Math.abs(strafe)+Math.abs(forward)>.01;
for(let i of [0,2]){let want=v[i]*speed;if(!session&&rollTimer>0)want+=point(rot(p.yaw,'y'),[-rollSide*24,0,0],0)[i];p.vel[i]+=(want-p.vel[i])*(1-Math.exp(-(input?2.7:1.05)*dt));let next=p.pos.slice();next[i]=clamp(next[i]+p.vel[i]*dt,-194,194);if(!blocked(next,1.2))p.pos=next;else p.vel[i]=0}
let min=ground();if(session||flatHover){let climb=session?controlAxis(r.disp[1]):keys.Space?1:0;p.vel[1]+=(climb*15-p.vel[1])*(1-Math.exp(-3.1*dt))}else p.vel[1]-=30*dt;
p.pos[1]=clamp(p.pos[1]+p.vel[1]*dt,min,100);if(p.pos[1]===min&&p.vel[1]<0)p.vel[1]=0;
if(session)handMelee(dt);else if(keys.KeyF)shoot(eyePos(),point(mat(rot(p.yaw,'y'),rot(p.pitch,'x')),[0,0,-1],0));
beams=beams.filter(b=>(b.life-=dt)>0);for(let c of cars)c.pos=((c.pos+192+c.dir*dt*8+384)%384)-192;
if(!active)return;let locking=false;for(let e of enemies){if(e.hp<=0)continue;if(e.home)e.pos[1]=e.home+Math.sin(t+e.id)*1.8;let delta=sub(p.pos,e.pos),horizontal=unit([delta[0],0,delta[2]]);if(len(delta)>(e.home?34:8)){let next=add(e.pos,mul(horizontal,dt*(e.home?3:2.6)));if(!blocked(next,2))e.pos=next}
let o=target(e),aim=sub(eyePos(),o),d=len(aim),dir=unit(aim);e.cd-=dt;if(e.cd>0)continue;if(d>110||cover(o,dir,d)<d-.25){e.lock=0;continue}e.lock+=dt;locking=true;if(e.lock>2.25){missiles.push({pos:o,dir,life:5.5,guide:2.4});e.lock=0;e.cd=6+e.id*.51}}
missiles=missiles.filter(m=>{let aim=sub(eyePos(),m.pos);if((m.guide-=dt)>0)m.dir=unit(mix(m.dir,unit(aim),1-Math.exp(-1.2*dt)));let step=dt*23;if(cover(m.pos,m.dir,step)<step)return false;m.pos=add(m.pos,mul(m.dir,step));if(len(sub(eyePos(),m.pos))<2.3){p.hp=Math.max(0,p.hp-12);tell('HULL IMPACT');if(!p.hp)mode='lose';return false}return (m.life-=dt)>0});
let warning=missiles.length?'MISSILE INBOUND':locking?'ENEMY LOCK':'';if(warning!==threat)alertClock=0;threat=warning;alertClock-=dt;if(threat&&alertClock<=0){if(missiles.length){beep(1140,930,.075);beep(720,710,.07,.10);alertClock=.34}else{beep(485,665,.18);alertClock=.82}}}
function dynamicBatch(b){gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),gl.DYNAMIC_DRAW);let n=mesh.length/10;mesh=[];return [b,n]}
const dyn=gl.createBuffer(),cab=gl.createBuffer();
function robotShape(air,phase){
  const paint=air?'39669a':'bd3924', highlight=air?'6298bb':'f56538';
  const light=air?'65fcff':'ffca51';
  const swing=Math.sin(phase), lift=Math.cos(phase);
  const body=air?0:Math.abs(swing)*.115;
  const torso=mesh.length;
  // Spine, floating breastplate, neck and recessed optics.
  plate(0,3.9,0,2.12,.81,1.44,gunmetal);
  rod([0,4.45,0],[0,5.65,0],.77,graphite,1,.92,10);
  for(let i=0;i<3;i++)box(0,4.63+i*.25,.75,1.15,.11,.14,piston);
  armor(graphite,[[0,5.13,0,1.9,1.45],[0,6.53,0,3.44,1.96],[0,7.24,-.1,2.65,1.7]]);
  armor(paint,[[0,5.23,.78,.48,.58],[0,6.44,.89,1.27,1.35],[0,7.05,.58,1.52,1.03]]);
  plate(0,6.21,1.54,.57,.38,.12,graphite);
  box(0,6.29,1.616,.35,.16,.02,light,3);
  rod([0,7,0],[0,7.58,0],.44,piston,1);
  armor(graphite,[[0,7.31,.22,.76,.68],[0,7.91,.16,1.37,1.32],[0,8.4,.05,1.27,1.12]]);
  armor(air?ivory:paint,[[0,8.03,.14,1.65,1.58],[0,8.49,0,1.24,1.3],[0,8.64,-.04,.68,1.02]]);
  box(0,7.86,.864,1.15,.135,.096,light,3);
  plate(0,7.44,.76,.55,.32,.28,gunmetal);
  for(let s of [-1,1]){
    armor(ivory,[[s*.49,7.44,.36,.27,.68],[s*.71,8.14,.11,.33,1.12]]);
    rod([s*.65,8.06,.02],[s*.99,8.96,-.27],.085,graphite,1,.026);
    armor(paint,[[s*.84,5.61,.44,.7,.89],[s*1.19,6.56,.56,1.34,1.48],[s*1.21,7.07,.22,1.18,1.22]]);
    for(let i=0;i<3;i++)box(s*1.13,6.15+i*.15,1.32,.78,.082,.09,'15212a');
    plate(s*2.09,6.1,0,1.23,1.25,1.36,gunmetal);
    armor(paint,[[s*2.83,6.23,0,1.86,1.82],[s*2.62,7.37,-.14,2.23,2.03],[s*2.48,7.86,-.27,1.55,1.46]]);
    armor(highlight,[[s*2.75,7.12,.89,1.87,.15],[s*2.64,7.41,.87,1.83,.19]]);
    plate(s*2.78,6.43,.95,1.36,.54,.22,graphite);
    for(let k=-1;k<=1;k++)rod([s*2.78+k*.38,6.71,1.05],[s*2.78+k*.38,6.71,1.11],.12,piston,1,.09,6);
    rod([s*2.44,6.48,0],[s*2.76,5.37,.23],.48,graphite,1);
    rod([s*2.11,5.35,.2],[s*3.36,5.35,.2],.47,piston,1,.47,10);
    rod([s*3.36,5.35,.2],[s*3.44,5.35,.2],.31,graphite,1);
    armor(air?ivory:paint,[[s*2.79,3.88,.96,.88,1.03],[s*2.81,4.99,.52,1.43,1.46],[s*2.8,5.36,.34,1.09,1.16]]);
    plate(s*2.8,3.42,1.07,.93,.71,.87,graphite);
    for(let k=-1;k<=1;k++)box(s*2.8+.24*k,3.52,1.49,.18,.4,.17,gunmetal);
    armor(paint,[[s*1.37,3.64,.21,1.26,1.87],[s*1.14,4.68,-.07,.81,1.3]]);
    if(air){
      // Outboard lift engines sit under a double swept spar.
      armor(gunmetal,[[s*1.47,5.76,-1.23,1.61,1.25],[s*3.5,7.65,-1.89,3.46,1.04],[s*5.84,10.28,-3,.29,.27]]);
      armor(ivory,[[s*3.33,7.59,-1.25,2.76,.42],[s*5.84,10.3,-2.93,.29,.28]]);
      armor(paint,[[s*3.85,4.94,-1.75,1.31,1.41],[s*3.85,7.82,-1.75,1.46,1.71],[s*3.85,8.52,-1.92,.72,.8]]);
      rod([s*3.85,5,-1.75],[s*3.85,4.36,-1.75],.48,graphite,1,.67);
      rod([s*3.85,4.38,-1.75],[s*3.85,2.64,-1.75],.5,light,3,.05);
    }else{
      plate(s*1.44,6.97,-1.17,.88,1.46,.9,gunmetal);
      for(let k=0;k<3;k++)box(s*1.44,7.83+k*.16,-.706,.61,.08,.08,graphite);
    }
  }
  if(!air){
    plate(2.82,3.26,1.94,1.32,1.23,2.43,gunmetal);
    rod([2.82,3.92,2.75],[2.82,3.92,4.09],.47,graphite,1,.46,10);
    rod([2.82,3.92,3.5],[2.82,3.92,3.84],.49,safety,1,.49,10);
    rod([2.82,3.92,4.1],[2.82,3.92,4.12],.24,light,3);
  }
  for(let i=torso+1;i<mesh.length;i+=10)mesh[i]+=body;
  for(let s of [-1,1]){
    let stride=air?-.58:s*swing*.64,up=air?.26:Math.max(0,s*lift)*.36;
    let x=s*(air?.87:1.28),knee=[x,2.69+up,.38+stride*.45];
    rod([s*.88,4.31,0],knee,.58,gunmetal,1,.44);
    rod([x-.61,knee[1],knee[2]],[x+.61,knee[1],knee[2]],.49,graphite,1,.49,10);
    armor(air?ivory:paint,[[x,.67+up,stride,1.14,1.22],[x,2.07+up,stride*.48,1.54,1.76],[x,2.52+up,stride*.44,1.21,1.22]]);
    armor(gunmetal,[[x,1.09+up,stride+.72,.42,.25],[x,2.23+up,stride*.48+.82,.84,.46]]);
    plate(x,knee[1]-.34,knee[2]+.4,1.08,.87,.79,ivory);
    plate(x,up+.035,stride+.21,1.52,.39,2.52,graphite);
    armor(gunmetal,[[x,up+.37,stride+.32,1.5,2.31],[x,up+.79,stride-.02,1.08,1.33]]);
    box(x,up+.27,stride+1.47,.79,.095,.045,light,3);
    if(air)rod([x,up,stride],[x,-1.18,stride],.37,light,3,.035);
  }
  return upload(gl.STATIC_DRAW);
}
const walkers=Array.from({length:16},(_,i)=>robotShape(false,i*tau/16)),flyer=robotShape(true,0);
function drawRobots(wm){for(let e of enemies){if(e.hp<=0)continue;let a=Math.atan2(p.pos[0]-e.pos[0],p.pos[2]-e.pos[2]);
  let model=mat(trans(e.pos),rot(a,'y'));
  const phase=active&&len(sub(p.pos,e.pos))>8?Math.floor((t*7.64+e.id*2.55)%16):4;
  draw(e.home?flyer:walkers[phase],mat(wm,model),point(inv(model),eyePos()))}}
function movingWorld(){
for(let e of enemies)if(e.hp>0&&!e.home)shadow(e.pos[0],.11,e.pos[2],2.9,1.89,'323d43');
for(let c of cars){let x=c.axis?c.pos:c.road+3*c.dir,z=c.axis?c.road+3*c.dir:c.pos;shadow(x,.105,z,c.axis?2.7:1.4,c.axis?1.4:2.7,'364146');box(x,.25,z,c.axis?4.3:1.85,.85,c.axis?1.85:4.3,c.dir>0?'b78a64':'7997a1');box(x,1.1,z,c.axis?2.3:1.55,.59,c.axis?1.55:2.3,'304652');
for(let side of [-1,1]){
  box(x+(c.axis?2.15*c.dir:.62*side),.69,z+(c.axis?.62*side:2.15*c.dir),.26,.21,.26,'ffe5a8',3);
  for(let axle of [-1,1]){
    box(x+(c.axis?1.29*axle:.91*side),.09,z+(c.axis?.91*side:1.29*axle),c.axis?.73:.17,.59,c.axis?.17:.73,'202935');
  }
}}
for(let b of beams)rod(b.a,b.b,.09,'aaffea',3,.035);
for(let m of missiles){
  const along=d=>add(m.pos,mul(m.dir,d));
  const tail=along(-1.6),side=unit(cross(m.dir,Math.abs(m.dir[1])<.9?[0,1,0]:[1,0,0]));
  rod(tail,along(-.4),.2,ivory,1,.22,8);
  rod(along(-.4),m.pos,.22,'df4b2c',1,.034,8);
  rod(along(-1.44),along(-1.25),.22,graphite,1,.22,8);
  for(let v of [side,cross(side,m.dir)])for(let k of [-1,1]){
    const normal=mul(v,k);
    quad(along(-.87),add(tail,mul(normal,.55)),add(along(-1.73),mul(normal,.51)),tail,gunmetal,1);
  }
  rod(tail,along(-2.94),.18,'ff9a48',3,.02);
}
return dynamicBatch(dyn)}
function gauntlet(s){
  const k=s==='left'?-1:1,h=hands[s],free=h.j&&!h.held;
  const root=[k*.68,-.48,-.52],b=armEnd(s),elbow=add(mix(root,b,.32),[k*.08,-.019,.026]);
  rod(root,elbow,.106,graphite,1,.086,8);
  rod(elbow,b,.093,gunmetal,1,.065,10);
  collar(elbow,b,.22,.083,.106,'607685');
  collar(elbow,b,.42,.012,.098,safety);
  collar(elbow,b,.68,.046,.083,graphite);
  collar(elbow,b,.82,.016,.076,piston);
  for(let i of [-1,1]){
    let off=[i*.042,.071,0];
    rod(add(mix(elbow,b,.25),off),add(mix(elbow,b,.76),off),.012,piston,1,.008,6);
  }
  const wrist=free?unit(sub(h.j[base('middle')],h.j.wrist)):[-k*.18,.07,-.98];
  const end=add(b,mul(wrist,.13));
  rod(b,end,.082,graphite,1,.089,8);
  collar(b,end,.11,.017,.087,'90efdb',3);
  if(free){
    const j=h.j;
    for(let f of ['thumb','index','middle','ring','pinky']){
      let a=f==='thumb'?'thumb-phalanx-proximal':base(f),m=f==='thumb'?'thumb-phalanx-distal':mid(f);
      let q=add(end,mul(sub(j[a],j[base('middle')]),1.98));
      let bend=add(q,mul(sub(j[m],j[a]),1.86)),tipPoint=add(bend,mul(sub(j[tip(f)],j[m]),1.86));
      rod(q,bend,.021,piston,1,.017,6);
      rod(bend,tipPoint,.017,gunmetal,1,.014,6);
    }
  }else{
    plate(end[0],end[1]+.042,end[2]+.053,.164,.045,.121,'8298a2');
    box(end[0],end[1]+.089,end[2]+.05,.057,.002,.022,'324e5a');
    for(let i=0;i<4;i++){
      let x=end[0]+(i-1.5)*.041,y=end[1]+.011-.005*Math.abs(i-1.5);
      plate(x,y,end[2]-.029,.039,.071,.062,ivory);
      box(x,y+.013,end[2]+.003,.021,.016,.004,graphite);
      plate(x,y-.037,end[2]-.046,.038,.043,.045,gunmetal);
    }
    plate(end[0]-k*.086,end[1]-.008,end[2]+.01,.05,.065,.089,piston);
  }
}
let restingArms;
function cockpit(){
  if(!hands.left.j&&!hands.right.j&&!flatPunch){
    if(!restingArms){
      for(let side of sides)gauntlet(side);
      restingArms=upload(gl.STATIC_DRAW);
    }
    return restingArms;
  }
  for(let s of sides){
    const h=hands[s];
    gauntlet(s);
if(h.j){let j=h.j;for(let f of ['thumb','index','middle','ring','pinky']){let a=j[f==='thumb'?'thumb-phalanx-proximal':base(f)],b=j[f==='thumb'?'thumb-phalanx-distal':mid(f)],c=j[tip(f)],col=h.held?'ffd499':'9ad7d0';rod(j.wrist,a,.006,col,3,.005,4);rod(a,b,.006,col,3,.005,4);rod(b,c,.005,col,3,.003,4)}if(h.gun>.1){let start=j[tip('index')],d=unit(sub(start,j[base('index')]));rod(start,add(start,mul(d,1.7)),.0017,'aeffda',3,.001,4)}}}
return dynamicBatch(cab)}
// The readout is rendered on a physical panel so both eyes see it at the correct depth.
const display=document.createElement('canvas');display.width=768;display.height=176;const ink=display.getContext('2d'),tex=gl.createTexture(),tp=gl.createProgram();
for(let [k,src] of [[gl.VERTEX_SHADER,'attribute vec3 pos;attribute vec2 uv;uniform mat4 vp;varying vec2 v;void main(){v=uv;gl_Position=vp*vec4(pos,1.);}'],[gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 v;uniform sampler2D tex;void main(){gl_FragColor=texture2D(tex,v);}']]){let s=gl.createShader(k);gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(tp,s)}gl.linkProgram(tp);
const screenBuf=gl.createBuffer(),pa=gl.getAttribLocation(tp,'pos'),ua=gl.getAttribLocation(tp,'uv'),tm=gl.getUniformLocation(tp,'vp');gl.bindBuffer(gl.ARRAY_BUFFER,screenBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.194,-.286,-.674,0,0,-.194,-.416,-.674,0,1,.194,-.416,-.674,1,1,-.194,-.286,-.674,0,0,.194,-.416,-.674,1,1,.194,-.286,-.674,1,0]),gl.STATIC_DRAW);
let oldText='';function instrument(){let count=enemies.filter(e=>e.hp>0).length,main=mode==='win'?'DISTRICT SECURED':mode==='lose'?'HULL DISABLED':threat||(msgUntil>t?msg:'CENTRAL AVENUE'),line='HULL '+p.hp+'%   ALT '+Math.round(p.pos[1])+'m   CONTACTS '+count,help=mode!=='play'?(session?'PINCH BOTH ORBS TO REDEPLOY':'PRESS ENTER TO REDEPLOY'):session?(hands.left.j||hands.right.j?'L / DRIVE     R / STEER + LIFT':'SHOW HANDS  /  PINCH ORBS TO PILOT'):'M-07   /   SUNDOWN PATROL';let hash=main+line+help;if(hash===oldText)return;oldText=hash;$('status').textContent=line+' · '+main;ink.fillStyle='#122a32';ink.fillRect(0,0,768,176);ink.textAlign='center';ink.fillStyle=threat?'#ffc879':'#c0f1d8';ink.font='bold 46px monospace';ink.fillText(main,384,60);ink.fillStyle='#d6e6d8';ink.font='bold 32px monospace';ink.fillText(line,384,112);ink.font='25px monospace';ink.fillStyle='#9db7b2';ink.fillText(help,384,155);gl.bindTexture(gl.TEXTURE_2D,tex);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);for(let a of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,a,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,display)}
function panelDraw(m){att.forEach(a=>gl.disableVertexAttribArray(a));gl.useProgram(tp);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniformMatrix4fv(tm,false,m);gl.bindBuffer(gl.ARRAY_BUFFER,screenBuf);for(let [i,n,k] of [[pa,3,0],[ua,2,12]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,20,k)}gl.drawArrays(gl.TRIANGLES,0,6);gl.disableVertexAttribArray(pa);gl.disableVertexAttribArray(ua);gl.useProgram(program)}
function render(projection,eyeView,worldBatch,cockpitBatch){let cm=mat(projection,eyeView),wm=mat(cm,mat(scale(1/9),inv(mat(trans(eyePos()),basis()))));gl.useProgram(program);gl.disable(gl.DEPTH_TEST);gl.depthMask(false);draw(sky,mat(wm,trans(eyePos())),[0,0,0]);gl.depthMask(true);gl.enable(gl.DEPTH_TEST);draw(city,wm,eyePos());drawRobots(wm);draw(worldBatch,wm,eyePos());draw(shell,cm,[0,0,0]);drawOrbs(cm);draw(cockpitBatch,cm,[0,0,0]);panelDraw(cm)}
function perspective(aspect){let f=1.48;return [f/aspect,0,0,0,0,f,0,0,0,0,-1.0002,-1,0,0,-.026,0]}
function flatFrame(now){requestAnimationFrame(flatFrame);if(session)return;document.body.classList.toggle("looking",Math.abs(p.pitch)>.05);let dt=clamp((now-last)/1000,.001,.045);last=now;tick(dt);let d=Math.min(devicePixelRatio||1,1.4),w=Math.max(1,Math.round(canvas.clientWidth*d)),h=Math.max(1,Math.round(canvas.clientHeight*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);gl.clear(gl.DEPTH_BUFFER_BIT);instrument();render(perspective(w/h),rot(-p.pitch,'x'),movingWorld(),cockpit())}
let restarting=false;function xrFrame(now,frame){let s=frame.session;if(s!==session)return;s.requestAnimationFrame(xrFrame);let dt=clamp((now-last)/1000,.001,.04);last=now;let pose=frame.getViewerPose(ref);if(!pose||s.visibilityState!=='visible'){release();return}if(!calibrated){let m=pose.transform.matrix;seat=mat(trans([m[12],m[13],m[14]]),rot(Math.atan2(m[8],m[10]),'y'));calibrated=true}
readHands(frame,dt);if(mode!=='play'&&hands.left.held&&hands.right.held&&!restarting){reset();restarting=true}else if(!hands.left.held&&!hands.right.held)restarting=false;tick(dt);gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);gl.clear(gl.DEPTH_BUFFER_BIT);instrument();let worldBatch=movingWorld(),cockpitBatch=cockpit();for(let v of pose.views){let r=layer.getViewport(v);gl.viewport(r.x,r.y,r.width,r.height);render(v.projectionMatrix,mat(v.transform.inverse.matrix,seat),worldBatch,cockpitBatch)}}
async function enter(){wake();if(session)return;$('enter').disabled=true;let s;try{if(!navigator.xr||!await navigator.xr.isSessionSupported('immersive-vr'))throw Error('Open this link directly in Meta Quest Browser on your headset to enter immersive VR.');s=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['hand-tracking'],optionalFeatures:['local-floor']});await gl.makeXRCompatible();layer=new XRWebGLLayer(s,gl,{alpha:false,framebufferScaleFactor:.86});s.updateRenderState({baseLayer:layer,depthNear:.025,depthFar:130});ref=await s.requestReferenceSpace('local');ref.onreset=()=>{calibrated=false;release()};session=s;seat=null;calibrated=false;paused=false;release();$('panel').hidden=true;last=performance.now();s.addEventListener('end',()=>{session=null;ref=seat=layer=null;release();paused=true;explain('VR session ended. Return to the cockpit or enter VR again.');last=performance.now()},{once:true});s.requestAnimationFrame(xrFrame)}catch(e){if(s&&s!==session)await s.end().catch(()=>{});explain(e.name==='NotSupportedError'?'Hand tracking is required. Enable it in Quest settings, put the controllers down, and try again.':e.message)}finally{$('enter').disabled=false}}
$('enter').onclick=enter;$('help').onclick=()=>{paused=true;release();explain('')};$('close').onclick=()=>{paused=false;$('panel').hidden=true;wake();if(mode!=='play')reset()};
function key(k,on){if(session||paused)return;if(on){active=true;wake();if(!keys[k]){if(k==='KeyH')flatHover=!flatHover;if(k==='Space'&&!flatHover&&p.pos[1]<=ground()+.12)p.vel[1]=19;if(k==='KeyQ'||k==='KeyR'){p.airRoll=flatHover||p.pos[1]>ground()+.8;rollTimer=.68;rollSide=k==='KeyQ'?1:-1}if(k==='KeyE'&&flatPunch<=0){flatPunch=.6;melee('left',world([-.22,-.1,-.3]),world([-.15,-.12,-1.6]))}if(k==='Enter'&&mode!=='play')reset()}}keys[k]=on}
onkeydown=e=>{if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(!e.repeat)key(e.code,true)};onkeyup=e=>key(e.code,false);onblur=()=>{if(!session)release()};
document.querySelectorAll('[data-key]').forEach(b=>{b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);key(b.dataset.key,true)};b.onlostpointercapture=()=>key(b.dataset.key,false)});
let joyId=null;function joystick(e){let r=$('pad').getBoundingClientRect(),s=r.width*.34,x=(e.clientX-r.left-r.width/2)/s,y=(e.clientY-r.top-r.height/2)/s,n=Math.max(1,Math.hypot(x,y));stick=[x/n,-y/n];$('knob').style.transform='translate('+stick[0]*s+'px,'+-stick[1]*s+'px)'}
$('pad').onpointerdown=e=>{active=true;wake();joyId=e.pointerId;$('pad').setPointerCapture(joyId);joystick(e)};$('pad').onpointermove=e=>{if(e.pointerId===joyId)joystick(e)};$('pad').onlostpointercapture=()=>{joyId=null;stick=[0,0];$('knob').style.transform=''};
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];active=true;wake();canvas.setPointerCapture(e.pointerId)};canvas.onpointermove=e=>{if(drag){p.yaw-=(e.clientX-drag[0])*.005;p.pitch=clamp(p.pitch-(e.clientY-drag[1])*.004,-1.15,1.15);drag=[e.clientX,e.clientY]}};canvas.onlostpointercapture=()=>drag=null;reset();requestAnimationFrame(flatFrame);
