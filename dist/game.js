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
// Static geometry, movable units, and the cockpit use the same light direction.
// The town's sun-depth texture is shared between both eyes.
const vs=`
attribute vec3 pos,nor,col;
attribute float style;
uniform mat4 vp,model;
uniform float pass;
uniform vec2 shadowSlope;
varying vec3 c,w,n,localPos,worldPos;
varying float styleId;
void main(){
  vec3 world=(model*vec4(pos,1.)).xyz;
  w=pos;localPos=nor;n=mat3(model)*nor;c=col;styleId=style;
  worldPos=world;
  if(pass==1.){
    vec2 uv=(world.xz+world.y*shadowSlope)/286.;
    gl_Position=vec4(uv,1.-world.y*.015,1.);
  }else{
    gl_Position=vp*vec4(pos,1.);
  }
}`;
const fs=`
precision highp float;
varying vec3 c,w,n,localPos,worldPos;
varying float styleId;
uniform vec3 eye;
uniform mat4 model;
uniform mat3 seatDirection;
uniform sampler2D grain,trees,depthMap,signs,skies,site;
uniform float skyReady,stereo;
uniform vec3 impactPos,impactLight;
uniform float pass;
uniform vec3 sun,warm,cold;
uniform vec2 shadowSlope;
uniform float baseLevel;
float randomCell(vec2 cell){
  vec3 a=fract(vec3(cell.xyx)*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float shadeAt(vec3 p){
  vec2 uv=(p.xz+p.y*shadowSlope)/572.+.5;
  vec2 depth=texture2D(depthMap,uv).rg;
  if(max(abs(uv.x-.5),abs(uv.y-.5))>.5)return 1.;
  float height=dot(depth,vec2(128.,128./255.));
  return 1.-smoothstep(.36,1.06,height-p.y);
}
float softShadow(vec3 p){
  vec3 d=vec3(.117,0.,.062);
  if(stereo>.5)return .5*(shadeAt(p+d)+shadeAt(p-d));
  return .25*(shadeAt(p+d)+shadeAt(p-d)+shadeAt(p+d.zyx*vec3(1.,1.,-1.))+shadeAt(p-d.zyx*vec3(1.,1.,-1.)));
}
vec3 skyPlate(vec3 dir){
  vec2 uv=vec2(atan(dir.x,-dir.z)*.15915494+.5,clamp(asin(clamp(dir.y,0.,1.))*.15915494,.001,.249));
  if(baseLevel<.5)uv.y+=.25;
  return texture2D(skies,uv).rgb;
}
vec3 film(vec3 col){
  col=max(col,vec3(0.));
  vec3 excess=max(col-.73,vec3(0.));
  col=min(col,vec3(.73))+excess/(1.+excess*3.68);
  return col*(.83+.17*smoothstep(vec3(.0),vec3(.42),col));
}
vec3 orbitSky(vec3 dir){
  vec2 uv=vec2(atan(dir.z,dir.x)/6.2831853+.5,asin(clamp(dir.y,-1.,1.))/3.14159265+.5);
  vec2 grid=uv*vec2(1250.,650.);
  vec2 cell=floor(grid),f=fract(grid)-.5;
  float h=randomCell(cell);
  vec2 jitter=vec2(randomCell(cell+17.),randomCell(cell+43.))*.70-.35;
  float star=1.-smoothstep(.035,.20,length(f-jitter));
  float bright=step(.964,h)*(.28+.72*pow(h,8.));
  vec3 night=vec3(.0025,.004,.010);
  float dust=texture2D(grain,dir.xz*.7+dir.y*.19).g;
  night+=vec3(.022,.026,.068)*pow(dust,2.)*exp(-abs(dot(dir,normalize(vec3(.1,.9,.2))))*5.);
  night+=star*bright*mix(vec3(.68,.81,1.),vec3(1.,.81,.62),randomCell(cell+21.));
  // Diffuse galactic light and dark dust lanes behind the local stars.
  vec2 band=vec2(dot(dir,vec3(.82,-.46,.31)),dot(dir,normalize(vec3(.45,.84,-.03))));
  float strand=texture2D(grain,band*vec2(.93,2.2)).g;
  float cloud=texture2D(grain,band*vec2(2.8,4.7)+.31).g;
  float cloud2=texture2D(grain,band*8.+.13).g;
  float spread=abs(band.y+.074+(strand-.5)*.32);
  float nebula=exp(-spread*6.6)*smoothstep(.18,.78,strand*.6+cloud*.31+cloud2*.23);
  night+=mix(vec3(.073,.147,.232),vec3(.32,.19,.131),smoothstep(.34,.77,cloud))*nebula;
  night+=vec3(.012,.022,.044)*smoothstep(-.7,.65,dir.y);
  float hot=step(.9976,h)*exp(-length(f-jitter)*5.);
  night+=vec3(.6,.78,1.)*hot;
  vec3 center=normalize(vec3(-.48,.26,-1.));
  float radius=.342;
  float dist=dot(dir,center),disc=dist*dist-(1.-radius*radius);
  if(dist>0.&&disc>0.){
    float hHit=dist-sqrt(disc);
    vec3 N=normalize(dir*hHit-center);
    vec3 Y=normalize(vec3(.15,.985,.015));
    float lat=asin(clamp(dot(N,Y),-1.,1.)),lon=atan(N.z,N.x);
    vec3 gas;
    if(skyReady>.5)gas=texture2D(skies,vec2(lon*.15915494+.5,clamp(.75+lat*.15915494,.502,.998))).rgb;
    else{
    vec2 cloudUv=vec2(lon*.18,lat*.31);
    float broad=texture2D(grain,cloudUv*1.9+vec2(.21,.44)).g;
    float fine=texture2D(grain,vec2(cloudUv.x*4.9,cloudUv.y*16.)+.43).g;
    float detail=texture2D(grain,vec2(cloudUv.x*12.,cloudUv.y*38.)).g;
    float bands=sin(lat*22.+sin(lat*9.)*1.25+(broad-.5)*3.0+(fine-.5)*1.35);
    float lanes=sin(lat*50.+(broad-.5)*3.)*.5+.5;
    vec3 ochre=vec3(.72,.47,.31),cream=vec3(.95,.86,.71),brown=vec3(.38,.22,.17);
    gas=mix(ochre,cream,smoothstep(-.36,.65,bands));
    gas=mix(gas,brown,smoothstep(.70,.94,lanes)*(.27+.40*(1.-fine)));
    gas*=.74+.27*broad+.24*fine+.19*detail;
    // Oval storms embedded in the cloud bands; one red vortex is visible
    // on the facing disk, not a flat decal.
    float x=atan(sin(lon-1.13),cos(lon-1.13));
    vec2 storm=vec2(x/.32,(lat+.38)/.12);
    float radial=length(storm);
    float curl=sin(radial*22.-atan(storm.y,storm.x)*1.65+fine*3.);
    gas=mix(gas,mix(vec3(.70,.27,.14),vec3(.96,.65,.40),.48+.29*curl),1.-smoothstep(.67,1.1,radial));
    }
    vec3 light=sun;
    float illum=max(0.,dot(N,light)),edge=max(0.,dot(N,-dir));
    float facing=dot(N,light);
    gas*=.023+.98*pow(max(0.,facing*.92+.08),.62);
    gas+=vec3(.045,.06,.103)*pow(1.-min(edge,1.),2.);
    gas+=vec3(.30,.40,.51)*pow(1.-min(edge,1.),12.)*smoothstep(-.25,.42,facing);
    gas+=vec3(.25,.12,.058)*pow(1.-edge,3.)*illum*.55;
    return gas;
  }
  night+=vec3(.113,.14,.19)*exp(-abs(disc)*460.)*step(.1,dist)*max(0.,dot(dir-center*.86,sun)*2.6);
  return night;
}
vec3 atmosphere(vec3 dir){
  if(baseLevel>1.5)return orbitSky(dir);
  if(skyReady>.5){
    float d=length(dir-sun);
    vec3 a=skyPlate(dir);
    vec3 light=baseLevel>.5?vec3(1.,.53,.215):vec3(1.,.84,.59);
    a*=baseLevel>.5?vec3(1.04,.88,.84):vec3(.98,1.,1.);
    a+=light*(.15*exp(-d*7.)+.65*exp(-d*37.));
    return mix(a,vec3(1.,.995,.916),1.-smoothstep(.014,.0165,d));
  }
  if(baseLevel>.5){
    float e=max(.0,dir.y), f=max(0.,dot(dir,sun));
    vec3 horizon=mix(vec3(.84,.32,.13),vec3(1.,.66,.29),pow(f,7.));
    vec3 sky=mix(horizon,vec3(.38,.39,.52),smoothstep(.015,.70,e));
    sky=mix(sky,vec3(.20,.26,.39),smoothstep(.55,1.,e));
    vec2 uv=dir.xz/(e+.085)*vec2(.21,.34);
    float vapor=texture2D(grain,uv+.17).g*.72+texture2D(grain,uv*2.1+.75).g*.28;
    float cloud=smoothstep(.43,.60,vapor)*smoothstep(.02,.13,e);
    vec3 cloudColor=mix(vec3(.23,.14,.23),vec3(.75,.25,.12),pow(f,4.));
    cloudColor+=vec3(.44,.18,.045)*smoothstep(.44,.57,vapor)*pow(f,13.);
    sky=mix(sky,cloudColor,cloud*.82);
    sky+=vec3(.66,.20,.035)*pow(f,28.);
    sky+=vec3(1.7,1.03,.38)*smoothstep(.99935,.99975,f);
    return sky;
  }
  float elev=max(.012,dir.y);
  float facing=max(0.,dot(dir,sun));
  vec3 clear=mix(vec3(1.,.814,.65),vec3(.225,.39,.54),smoothstep(.01,.71,elev));
  vec2 uv=dir.xz/(elev+.055)*vec2(.122,.18);
  float vapor=texture2D(grain,uv).g*.78+texture2D(grain,uv*2.67+.31).g*.22;
  float cloud=smoothstep(.43,.625,vapor)*smoothstep(.025,.18,elev);
  float scatter=pow(facing,8.);
  vec3 lit=mix(vec3(1.,.936,.815),vec3(.34,.415,.48),smoothstep(.46,.69,vapor));
  clear=mix(clear,lit,cloud*.89);
  clear+=vec3(.37,.205,.074)*scatter+vec3(.8,.57,.32)*pow(facing,130.);
  return clear+smoothstep(.99972,.99987,facing)*vec3(1.);
}
vec2 planar(vec3 p,vec3 N){
  vec3 a=abs(N);
  if(a.y>max(a.x,a.z))return p.xz;
  return a.x>a.z?p.zy:p.xy;
}
vec3 environment(vec3 R){
  if(baseLevel>1.5){
    float planet=smoothstep(.917,.955,dot(R,normalize(vec3(-.48,.26,-1.))));
    return mix(vec3(.025,.046,.091)+vec3(.19,.24,.31)*max(0.,R.y),vec3(.84,.68,.47),planet);
  }
  vec3 ground=mix(vec3(.115,.137,.15),vec3(.177,.131,.112),baseLevel);
  vec3 sky=skyReady>.5?skyPlate(R):vec3(.51,.61,.72);
  float angle=atan(R.z,R.x);
  float roof=baseLevel>.5?.085:.22;
  float skyline=roof*(.44+randomCell(vec2(floor(angle*6.),2.)));
  return mix(ground,sky,smoothstep(skyline-.095,skyline+.095,R.y));
}
vec3 surfaceMetal(vec3 albedo,vec3 V,vec3 N,float light,vec2 uv){
  vec4 finish=texture2D(grain,uv);
  // Painted alloy, anisotropic scuffing and exposed metal along access panels.
  vec2 tile=fract(uv*vec2(1.6,2.4));
  vec2 ed=min(tile,1.-tile);
  float seam=min(ed.x,ed.y);
  float nearPart=1.-smoothstep(.7,1.8,length(eye-w)*(pass==2.?1.:.018));
  float line=(1.-smoothstep(.002,.013,seam))*nearPart;
  float rivet=(1.-smoothstep(.014,.025,length((ed-.053)*vec2(1.3,1.))))*nearPart;
  float scratch=smoothstep(.65,.97,finish.b);
  vec3 R=reflect(-V,N);
  float v=clamp(abs(dot(V,N)),0.,1.);
  float fresnel=.042+.82*pow(1.-v,5.);
  float metallic=.12+.32*(1.-smoothstep(.03,.22,max(albedo.r,albedo.b)-min(albedo.r,albedo.b)));
  float rough=clamp(.17+.36*finish.g+.12*finish.r+.2*scratch,.2,.76);
  vec3 H=normalize(V+sun);
  float nh=max(dot(N,H),0.),a=rough*rough;
  float k=nh*nh*(a*a-1.)+1.;
  float distribution=a*a/(3.14159*k*k+.001);
  float spec=distribution*light/(.26+2.7*v);
  vec3 paint=mix(albedo,vec3(.52,.54,.56),scratch*.48+rivet*.53);
  vec3 diffuse=mix(cold*.45,cold*1.26,smoothstep(-.85,.92,N.y));
  diffuse+=vec3(.09,.049,.033)*max(-N.y,0.);
  vec3 reflection=environment(R);
  vec3 result=paint*(diffuse+warm*light*1.02)*(.77+.27*finish.g+.15*finish.r);
  result+=reflection*(fresnel*.6+metallic*.41)*(.93-.34*rough);
  result+=warm*min(.94,spec*(.19+.35*metallic));
  result*=1.-line*.53-rivet*.21;
  if(pass==3.){
    float cavity=smoothstep(.0,.85,abs(N.y));
    result*=.76+.24*cavity;
    result+=warm*pow(1.-v,3.)*max(.0,dot(-V,sun))*.47;
  }
  return result;
}
vec3 facade(vec3 N, vec3 V, float direct){
  vec2 uv=planar(w,N);
  float type=fract(c.r*13.1);
  vec2 scale=vec2(.615+type*.18,.278);
  vec2 unit=uv*scale;
  vec2 pane=fract(unit);
  vec2 cell=floor(unit);
  float room=randomCell(cell+floor(w.xz*.033)*7.);
  float depth=smoothstep(.22,.58,pane.y);
  vec2 inner=fract(unit+vec2(dot(V,vec3(N.z,0.,-N.x)),V.y)*.29);
  float partition=step(.067,inner.x)*step(.08,inner.y);
  float bay=randomCell(vec2(cell.x,floor((w.x+w.z)*.023)));
  float spandrel=step(pane.y,.22+type*.14);
  float molding=step(pane.x,.048)+step(pane.y,.054);
  float fin=step(.945,fract(uv.x*.128))*step(.36,type);
  vec3 R=reflect(-V,N);
  float reflected=texture2D(grain,R.xz*.24/(max(.02,R.y)+.13)).g;
  float roofLine=randomCell(floor(R.xz*31.+w.xz*.008))*.31+.096;
  float skyline=smoothstep(roofLine-.02,roofLine+.02,R.y+room*.024);
  vec3 sky=mix(vec3(.82,.75,.65),vec3(.35,.53,.69),smoothstep(.13,.58,R.y));
  if(skyReady>.5)sky=skyPlate(R);
  sky+=pow(max(0.,dot(sun,R)),55.)*warm*.98;
  vec3 glass=mix(vec3(.125,.181,.213)+bay*.056,sky*(.55+reflected*.54),skyline);
  glass*=.56+.13*room+.12*bay+.18*pow(1.-min(1.,abs(dot(N,V))),3.);
  float reveal=smoothstep(.05,.095,pane.x)*smoothstep(.05,.13,pane.y);
  glass*=.65+.35*reveal;
  glass+=vec3(.043,.065,.083)*step(.92,pane.y);
  glass=mix(glass,vec3(.12,.175,.215),spandrel*.56);
  float blind=step(.78,room)*step(pane.y,.28+.56*bay);
  glass=mix(glass,vec3(.41,.392,.33),blind*.43);
  glass*=.82+.18*partition;
  float lamp=step(baseLevel>.5?.71:.928,room)*(1.-spandrel);
  float strip=step(.79,inner.y)*step(inner.y,.885)*step(.15,inner.x)*step(inner.x,.86);
  glass+=vec3(.44,.36,.235)*strip*step(.67,room)*depth;
  glass=mix(glass,vec3(.89,.72,.49)*(.48+.38*depth+.20*partition),lamp*(.39+.52*bay));
  vec3 cement=c*(vec3(.44,.5,.59)+warm*direct*.77)*(.77+bay*.22);
  return mix(glass,cement,clamp(molding+fin,0.,1.));
}
void main(){
  float t=floor(styleId+.5);
  vec4 leaves=vec4(0.);
  if(t==5.){
    leaves=texture2D(trees,localPos.xy);
    if(leaves.a<.40)discard;
  }
  if(pass==1.){
    if(t==9.)discard;
    float h=clamp(worldPos.y/128.,0.,.999);
    gl_FragColor=vec4(floor(h*255.)/255.,fract(h*255.),0.,1.);
    return;
  }
  // RGBA is premultiplied. Sparks and the flash add light, while the
  // cooling outer plumes obscure the scene and rise through the debris.
  // Small additive light sources and ground contacts share the effect batch.
  if(t==18.){
    float d=dot(localPos.xy,localPos.xy);
    float halo=exp(-d*6.)*.36+exp(-d*65.)*.94+exp(-d*290.)*.67;
    halo+=exp(-abs(localPos.y)*52.-abs(localPos.x)*3.5)*.46;
    gl_FragColor=vec4(c*(halo*localPos.z),0.);
    return;
  }
  if(t==19.){
    float d=dot(localPos.xy,localPos.xy);
    float a=localPos.z*(1.-smoothstep(.24,1.,d));
    gl_FragColor=vec4(c*a,a);return;
  }
  if(t==15.){gl_FragColor=vec4(c,localPos.z);return;}
  if(t==16.){
    vec3 N=normalize(n),V=normalize(mat3(model)*(eye-w));
    vec3 R=reflect(-V,N);
    vec3 planet=normalize(vec3(-.48,.26,-1.));
    float pDot=dot(R,planet);
    float pEdge=smoothstep(.895,.947,pDot);
    float bands=.55+.45*sin(33.*R.y+sin(19.*R.x)*.68);
    vec3 env=mix(vec3(.015,.025,.055),vec3(.33,.30,.25),smoothstep(-.35,.18,R.y)*.62);
    env=mix(env,mix(vec3(.60,.38,.21),vec3(1.,.91,.71),bands),pEdge*.90);
    float direct=max(dot(N,sun),0.);
    float gloss=pow(max(dot(R,sun),0.),38.);
    float edge=pow(max(0.,1.-abs(dot(N,V))),3.);
    float sheen=pow(max(0.,dot(R,normalize(vec3(.65,.82,.3)))),8.);
    vec3 chrome=env*(.65+c*.48)+c*(.09+.24*direct);
    chrome+=vec3(.57,.69,.85)*sheen*(.21+c.r*.40);
    chrome+=vec3(1.1,1.06,.96)*gloss*.76+vec3(.10,.19,.30)*edge;
    vec2 skin=vec2(atan(w.y,w.x)*3.82,w.z*.78);
    vec2 plate=fract(skin);
    float joint=1.-smoothstep(.002,.03,min(plate.x,plate.y));
    float grainVal=texture2D(grain,skin*.23).g;
    chrome*=.75+.43*dot(c,vec3(.3,.5,.2));
    chrome*=.86+.25*grainVal-.21*joint;
    chrome+=vec3(.235,.304,.45)*pow(1.-min(abs(dot(N,V)),1.),5.);
    chrome+=vec3(1.,.78,.5)*pow(max(pDot,0.),64.)*.51;
    gl_FragColor=vec4(film(chrome),1.);return;
  }
  if(t>=11.&&t<=14.){
    vec2 uv=localPos.xy;
    float life=localPos.z;
    float r2=dot(uv,uv);
    if(r2>1.)discard;
    if(t==13.){
      float glow=(1.-smoothstep(0.,1.,r2))*(1.-life);
      vec3 hot=mix(vec3(1.,.22,.025),vec3(1.,.94,.55),glow);
      gl_FragColor=vec4(hot*glow*1.6,0.);
    }else if(t==14.){
      gl_FragColor=vec4(vec3(1.,.62,.19)*exp(-4.7*r2)*(1.-life)*.84,0.);
    }else{
      vec2 p=uv*.39+vec2(c.x,life*.23);
      float noise=texture2D(grain,p).g*.69+texture2D(grain,p*2.94).g*.31;
      float field=1.-r2+(noise-.5)*1.35;
      float edge=smoothstep(.06,.66,field)*(1.-smoothstep(.67,1.,r2));
      if(t==11.){
        float alpha=edge*smoothstep(0.,.17,life)*(1.-smoothstep(.3,1.,life))*.79;
        vec3 soot=mix(vec3(.08,.075,.082),vec3(.43,.42,.42),clamp(noise+life*.5-.31,0.,1.));
        soot+=vec3(.33,.092,.012)*(1.-smoothstep(.0,.22,life));
        gl_FragColor=vec4(soot*alpha,alpha);
      }else{
        float heat=clamp(field+.32-life*1.12,0.,1.);
        vec3 fire=mix(vec3(.46,.055,.012),vec3(1.,.38,.035),smoothstep(0.,.61,heat));
        fire=mix(fire,vec3(1.22,1.08,.72),smoothstep(.61,1.,heat));
        float alpha=edge*(1.-smoothstep(.36,1.,life));
        gl_FragColor=vec4(fire*alpha,alpha*.79);
      }
    }
    return;
  }
  if(t==4.){gl_FragColor=vec4(atmosphere(normalize(n)),1.);return;}
  vec3 V=normalize(mat3(model)*(eye-w));
  vec3 N=normalize(n);
  if(pass==2.){
    V=seatDirection*V;
    N=seatDirection*N;
  }
  float distanceToEye=length(eye-w);
  float haze=1.-exp(-distanceToEye*.00365);
  vec3 air=mix(vec3(.64,.71,.76),vec3(1.,.81,.62),pow(max(0.,dot(-V,sun)),5.));
  if(baseLevel>.5){
    air=mix(vec3(.38,.31,.36),vec3(.94,.45,.22),pow(max(0.,dot(-V,sun)),5.));
    haze=1.-exp(-distanceToEye*.00215);
  }
  if(baseLevel>1.5)haze=0.;
  float visibility=(pass==2.||baseLevel>1.5)?1.:softShadow(worldPos);
  float sunward=pow(max(0.,dot(-V,sun)),7.);
  if(baseLevel<1.5&&pass!=2.){
    float low=exp(-.029*max(0.,worldPos.y));
    float path=distanceToEye*(.00165+.0016*low);
    air=mix(baseLevel>.5?vec3(.47,.438,.46):vec3(.51,.61,.71),baseLevel>.5?vec3(1.04,.637,.337):vec3(1.,.83,.655),sunward);
    haze=1.-exp(-path);
  }
  float direct=max(dot(N,sun),0.)*visibility;
  vec3 albedo=c;
  vec3 color;
  if(baseLevel>1.5&&pass!=2.&&t!=3.){
    vec2 uv=planar(w,localPos)*.44;
    vec3 finish=texture2D(grain,uv).rgb;
    float rough=.68+.28*finish.g+.14*finish.r;
    float highlight=pow(max(0.,dot(reflect(-V,N),sun)),24.);
    float grazing=pow(max(0.,1.-abs(dot(N,V))),3.);
    color=c*(vec3(.16,.19,.26)+warm*direct*1.16)*rough;
    color+=vec3(.18,.21,.26)*highlight*(t==1.?.68:.15);
    color+=vec3(.025,.044,.07)*grazing;
    if(t==0.){
      vec3 stone=texture2D(grain,uv*.39).rgb;
      vec3 grit=texture2D(grain,uv*1.5).rgb;
      float pits=smoothstep(.34,.47,stone.g+grit.g*.21);
      color=c*(.49+.65*stone.g+.48*grit.g)*(.45+.55*pits)*(.75+.42*grit.r);
      color*=vec3(.116,.152,.215)+max(0.,direct+.31*(grit.g-.5))*warm*1.29;
      color+=vec3(.23,.132,.063)*max(0.,dot(N,normalize(vec3(-.48,.26,-1.))));
    }
  }else if(t==10.){
    color=texture2D(signs,localPos.xy).rgb*(.84+.18*visibility);
  }else if(t==3.){
    color=c*(1.16+.09*N.y);
    haze*=.41;
  }else if(t==5.){
    float dapple=leaves.r;
    color=mix(vec3(.045,.082,.068),c,dapple)*(.59+visibility*.87);
    color+=warm*leaves.g*leaves.g*visibility*.23;
  }else if(t==2.){
    color=facade(N,V,direct)*(.82+.18*visibility)*mix(.69,1.,smoothstep(0.,21.,w.y));
  }else if(t==1.||pass==2.||pass==3.){
    vec2 uv=planar(w,localPos)*(pass==2.?3.4:.42);
    color=surfaceMetal(albedo,V,N,direct,uv);
    if(pass==2.){
      float lamp=exp(-18.*length((w-vec3(0.,-.36,-.68))*vec3(.45,1.,1.)));
      color+=lamp*vec3(.01,.075,.072);
      float edge=pow(max(0.,1.-abs(dot(N,V))),3.);
      color+=vec3(.055,.046,.03)*edge;
      float spill=exp(-6.5*length((w-vec3(0.,-.34,-.67))*vec3(.56,1.,1.)));
      color=color*.84+vec3(.046,.153,.211)*spill+vec3(.044,.062,.083)*max(0.,-N.y);
    }else if(baseLevel<1.5)color*=.72+.28*smoothstep(0.,3.1,w.y);
  }else if(t==6.||t==7.||t==17.){
    vec4 paving=texture2D(grain,w.xz*.073);
    vec4 coarse=texture2D(grain,w.xz*.027+.17);
    vec2 road=abs(mod(w.xz+32.,64.)-32.);
    float lane=t==17.?abs(w.x):min(road.x,road.y);
    float tracks=1.-smoothstep(.17,.56,abs(abs(lane-(t==17.?4.2:3.24))-.91));
    float water=smoothstep(.425,.665,coarse.g*.65+paving.g*.35+.16*(paving.r-.5)-tracks*.087);
    float grainValue=.44+paving.r*.49+paving.g*.32+coarse.g*.12-.17*tracks;
    vec3 asphalt=vec3(.187,.204,.219)*grainValue;
    if(t==7.)asphalt=mix(asphalt,c,smoothstep(.235,.565,paving.r*.5+paving.g*.5));
    color=asphalt*(vec3(.44,.56,.68)+direct*warm*1.45);
    vec3 reflected=reflect(-V,N);
    reflected.xz+=vec2(paving.r-.5,paving.g-.5)*.085;
    reflected.y+=.13*(paving.r-.5)+.075*(paving.g-.5);
    reflected=normalize(reflected);
    float fresnel=pow(1.-min(1.,abs(V.y)),3.);
    vec3 env=environment(reflected);
    // A compact static height field gives wet patches a broken skyline.
    float cover=0.;
    for(int j=1;j<=4;j++){
      if(stereo>.5&&(j==1||j==3))continue;
      float dist=4.+float(j*j)*3.7;
      float ht=texture2D(site,(worldPos.xz+reflected.xz*dist)/512.+.5).r*128.;
      cover=max(cover,smoothstep(.1,3.,ht-dist*max(.0,reflected.y)));
    }
    env=mix(env,vec3(.106,.145,.181)+.06*coarse.g,cover*.86);
    color=mix(color,env,(.105+.58*water)*(.15+.85*fresnel)*(t==7.?.45:1.));
    float gleam=pow(max(dot(reflected,sun),0.),85.);
    color+=warm*gleam*visibility*(.12+.82*water)*(.35+.65*paving.r);
    if(t==6.)color*=1.-.32*smoothstep(6.,7.35,lane);
  }else if(t==8.){
    vec4 grass=texture2D(grain,w.xz*.105);
    color=mix(vec3(.31,.35,.18),vec3(.42,.225,.115),baseLevel)*(.48+grass.g*.7+grass.r*.3)*(cold+direct*warm*1.72);
  }else if(t==9.){
    vec4 rock=texture2D(grain,planar(w,N)*.021);
    float escarpment=texture2D(grain,w.xz*.008+w.y*.001).g;
    float ridged=abs(escarpment-.5)*1.96;
    color=mix(vec3(.19,.235,.25),vec3(.38,.386,.37),rock.g)*(.64+max(dot(sun,N),0.));
    float frost=smoothstep(76.,108.,w.y+rock.g*22.)*smoothstep(.47,.95,N.y);
    color*=.53+.92*rock.g;
    color=mix(color,vec3(.89,.86,.82),frost);
    haze=clamp(haze-.24+(.9-smoothstep(0.,98.,w.y))*.17,.25,.93);
    if(baseLevel>.5){
      color=mix(vec3(.105,.095,.14),vec3(.25,.16,.19),rock.g)*(.63+.52*max(dot(sun,N),0.));
      color=mix(vec3(.088,.121,.172),vec3(.37,.276,.214),rock.g)*(.41+.63*ridged+.85*max(dot(sun,N),0.));
      float layer=smoothstep(375.,457.,length(w.xz));
      haze=clamp(.11+.15*layer+.14*(1.-smoothstep(21.,73.,w.y))+.09*sunward,.1,.6);
    }
  }else{
    vec2 uv=planar(w,N);
    vec4 concrete=texture2D(grain,uv*.131);
    float mottling=.53+concrete.g*.41+concrete.r*.22+.14*texture2D(grain,uv*.032).g;
    if(abs(N.y)<.22&&w.y>.3){
      float runoff=texture2D(grain,uv*vec2(.14,.014)).g;
      mottling*=.78+.38*runoff;
      vec2 slab=fract(uv*vec2(.36,.54));
      float line=1.-smoothstep(.0,.018,min(slab.x,slab.y));
      mottling*=1.-.24*line*(1.-smoothstep(35.,86.,distanceToEye));
    }
    if(baseLevel<.5&&w.y<.5&&N.y>.9){
      vec2 grout=abs(fract(uv*.57)-.5);
      mottling*=1.-.32*step(.484,max(grout.x,grout.y));
    }
    if(baseLevel>.5&&w.y<.5&&N.y>.9){
      vec2 joint=abs(fract(uv/8.)-.5);
      mottling*=1.-.15*smoothstep(.484,.496,max(joint.x,joint.y));
    }
    color=c*(mix(vec3(.395,.476,.566),vec3(.39,.39,.49),baseLevel)+N.y*.075+warm*direct*1.03)*mottling;
  }
  if(t!=3.&&t!=9.){
    if(baseLevel<1.5&&pass!=2.&&worldPos.y<7.){
      float occ=texture2D(site,worldPos.xz/512.+.5).g;
      color*=1.-occ*.58*(1.-smoothstep(.0,6.,worldPos.y));
    }
    vec3 delta=impactPos-worldPos;
    if(pass!=2.&&impactLight.r>0.)color+=impactLight*(.23+.77*max(0.,dot(N,delta)*inversesqrt(dot(delta,delta)+.001)))/(1.+dot(delta,delta)*.028);
  }
  if(pass==2.)haze=0.;
  vec3 graded=mix(color,air,haze);
  if(pass!=2.&&baseLevel<1.5)graded+=warm*(.045*sunward+.13*pow(max(0.,dot(-V,sun)),78.))*smoothstep(6.,86.,distanceToEye);
  gl_FragColor=vec4(t==3.?graded:film(graded),1.);
}`;
const program=gl.createProgram();for(let [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){let s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(program,s)}gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
const att=['pos','nor','col','style'].map(k=>gl.getAttribLocation(program,k)),vp=gl.getUniformLocation(program,'vp'),eye=gl.getUniformLocation(program,'eye');let mesh=[],cache=new Map();
function color(c){if(!cache.has(c)){let v=parseInt(c,16);cache.set(c,[(v>>16)/255,((v>>8)&255)/255,(v&255)/255])}return cache.get(c)}
function tri(a,b,c,t,s=0,n){let normal=n||unit(cross(sub(b,a),sub(c,a)));for(let p of [a,b,c])mesh.push(...p,...normal,...color(t),s)}
function quad(a,b,c,d,t,s){tri(a,b,c,t,s);tri(a,c,d,t,s)}
function box(x,y,z,w,h,d,t,s=0){let A=x-w/2,B=x+w/2,C=z-d/2,D=z+d/2,Y=y+h;quad([A,y,C],[A,Y,C],[B,Y,C],[B,y,C],t,s);quad([B,y,D],[B,Y,D],[A,Y,D],[A,y,D],t,s);quad([A,y,D],[A,Y,D],[A,Y,C],[A,y,C],t,s);quad([B,y,C],[B,Y,C],[B,Y,D],[B,y,D],t,s);quad([A,Y,C],[A,Y,D],[B,Y,D],[B,Y,C],t,s===2?0:s);quad([A,y,D],[A,y,C],[B,y,C],[B,y,D],t)}
function rod(a,b,r,c,s=0,r2=r,N=7){let axis=unit(sub(b,a)),u=unit(cross(axis,Math.abs(axis[1])>.85?[1,0,0]:[0,1,0])),v=cross(axis,u);let offset=i=>add(mul(u,Math.cos(i*tau/N)),mul(v,Math.sin(i*tau/N)));for(let i=0;i<N;i++){let k=offset(i),l=offset(i+1),A=add(a,mul(k,r)),B=add(a,mul(l,r)),C=add(b,mul(l,r2)),D=add(b,mul(k,r2));quad(A,B,C,D,c,s);tri(b,D,C,c,s);tri(a,B,A,c,s)}}
function ball(p,r,c,s=0){for(let j=0;j<5;j++){let a=-pi/2+j*pi/5,b=a+pi/5;rod(add(p,[0,r*Math.sin(a),0]),add(p,[0,r*Math.sin(b),0]),r*Math.cos(a),c,s,r*Math.cos(b),10)}}
function upload(usage){let b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),usage);let res=[b,mesh.length/10];mesh=[];return res}
function draw(batch,m,e,model=identity){gl.uniformMatrix4fv(modelLoc,false,model);gl.uniformMatrix4fv(vp,false,m);gl.uniform3fv(eye,e);gl.bindBuffer(gl.ARRAY_BUFFER,batch[0]);att.forEach((a,i)=>{gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,i===3?1:3,gl.FLOAT,false,40,i*12)});gl.drawArrays(gl.TRIANGLES,0,batch[1])}
let seed=189;function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
function shadow(x,y,z,w,d,color){
  for(let i=0;i<10;i++){
    let a=i*tau/10,b=a+tau/10;
    tri([x,y,z],[x+w*Math.cos(b),y,z+d*Math.sin(b)],[x+w*Math.cos(a),y,z+d*Math.sin(a)],color);
  }
}
const modelLoc=gl.getUniformLocation(program,'model');
const passLoc=gl.getUniformLocation(program,'pass');
const seatLight=gl.getUniformLocation(program,'seatDirection');
const identity=id();
function textureUnit(name,unit){
  const texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.uniform1i(gl.getUniformLocation(program,name),unit);
  return texture;
}
function finishTexture(){
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
}

// Tileable multi-scale surface maps. The channels hold grain, weathering
// and scratches so each material can sample all three in one lookup.
function buildFinish(){
  const size=512, count=size*size;
  const pixels=new Uint8Array(count*4);
  const heights=new Float32Array(count);
  let amplitude=.62;
  for(let cells=4;cells<=size;cells*=2){
    let field=Float32Array.from({length:cells*cells},()=>rand()-.5);
    const smooth=x=>x*x*(3-2*x);
    for(let y=0;y<size;y++){
      const v=y*cells/size,iy=Math.floor(v),fy=smooth(v-iy);
      const row=iy*cells,next=((iy+1)%cells)*cells;
      for(let x=0;x<size;x++){
        const u=x*cells/size,ix=Math.floor(u),fx=smooth(u-ix),j=(ix+1)%cells;
        const a=field[row+ix]*(1-fx)+field[row+j]*fx;
        const b=field[next+ix]*(1-fx)+field[next+j]*fx;
        heights[y*size+x]+=(a*(1-fy)+b*fy)*amplitude;
      }
    }
    amplitude*=.59;
  }
  for(let i=0;i<count;i++){
    pixels[i*4]=rand()*255;
    pixels[i*4+1]=clamp(.5+heights[i],0,1)*255;
    pixels[i*4+2]=rand()*100;
    pixels[i*4+3]=255;
  }
  for(let i=0;i<1800;i++){
    let x=rand()*size,y=rand()*size,angle=rand()*pi;
    let length=2+Math.pow(rand(),4)*48;
    while(length-->0){
      let k=((Math.floor(y)&511)*size+(Math.floor(x)&511))*4;
      pixels[k+2]=170+rand()*85;
      x+=Math.cos(angle);y+=Math.sin(angle);
    }
  }
  textureUnit('grain',1);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  finishTexture();
}

function buildFoliage(){
  let canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  let ctx=canvas.getContext('2d');
  function branch(x,y,angle,length,depth){
    let ex=x+length*Math.cos(angle),ey=y+length*Math.sin(angle);
    ctx.lineWidth=1+depth*depth*.23;
    ctx.strokeStyle='#271a14';
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(ex,ey);ctx.stroke();
    if(depth>0){
      for(let i=-1;i<=1;i++){
        const bend=i*(.40+rand()*.46)+(rand()-.5)*.59;
        branch(ex,ey,angle*.78-.35+bend,length*(.58+rand()*.19),depth-1);
      }
    }
    if(depth<2){
      const r=11+rand()*25;
      let brightness=clamp(1.04-ey/460+rand()*.35,.16,1);
      for(let k=0;k<105;k++){
        const a=rand()*tau,dist=r*Math.sqrt(rand());
        const dx=Math.cos(a)*dist,dy=Math.sin(a)*dist;
        const tone=clamp(brightness*(.39+rand()*.62-dy*.016),.08,1);
        ctx.fillStyle='rgb('+Math.round(255*tone)+','+Math.round(220*tone)+',0)';
        ctx.beginPath();ctx.ellipse(ex+dx,ey+dy,1+rand()*2.2,1+rand()*2,a,0,tau);ctx.fill();
      }
    }
  }
  branch(256,517,-1.56,113,5);
  branch(253,382,-2.32,77,4);
  branch(259,383,-.78,69,4);
  textureUnit('trees',2);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  finishTexture();
}
function bakeSun(city,includeDistricts=true){
  const size=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  const map=textureUnit('depthMap',3);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  for(let a of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,a,gl.CLAMP_TO_EDGE);
  const framebuffer=gl.createFramebuffer(),depth=gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,map,0);
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  // Use a separate sampler while writing the depth texture.
  const sampler=gl.getUniformLocation(program,'depthMap');
  gl.uniform1i(sampler,1);
  gl.viewport(0,0,size,size);
  gl.clearColor(0,0,0,1);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.uniform1f(passLoc,1);
  draw(city,identity,[0,0,0]);
  if(includeDistricts)drawDistricts(identity,[0,0,0],true);
  gl.uniform1f(passLoc,0);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteRenderbuffer(depth);
  gl.uniform1i(sampler,3);
  gl.activeTexture(gl.TEXTURE0);
  return map;
}
// Three intersecting crown planes provide depth as the pilot moves past a tree.
function parkTree(x,z,r,k){
  const height=6.5+5.5*r, width=height*(.70+.21*rand());
  const tint=color(['617138','76834c','9a8442','68783c','89934e'][k%5]);
  shadow(x,.34,z,width*.35,width*.34,'474d34');
  rod([x,.16,z],[x,height*.44,z],.21,'534e42',0,.087,6);
  for(let j=0;j<3;j++){
    const angle=j*pi/3+r*3;
    const u=width*Math.cos(angle),v=width*Math.sin(angle);
    const point=(a,b)=>mesh.push(x+(a-.5)*u,.22+(1-b)*height,z+(a-.5)*v,a,b,1,...tint,5);
    point(0,0);point(0,1);point(1,1);
    point(0,0);point(1,1);point(1,0);
  }
}
function ridges(){
  for(let band=0;band<2;band++){
    const count=480;
    const rows=[];
    for(let i=0;i<count;i++){
      const a=i*tau/count;
      const summit=49+band*35+14*Math.sin(5*a)+12*Math.cos(13*a+band)
                 +5*Math.cos(a*31)+2*Math.sin(69*a)+rand()*3;
      let row=[];
      for(let j=0;j<=7;j++){
        const rise=j/7;
        const r=264+band*135+rise*103+rand()*5+Math.sin(34*a)*7;
        row.push([Math.cos(a)*r,-4+rise*summit+rand()*5,Math.sin(a)*r]);
      }
      rows.push(row);
    }
    for(let i=0;i<count;i++){
      let a=rows[i],b=rows[(i+1)%count];
      for(let j=0;j<7;j++){
        const prev=rows[(i+count-1)%count],next=rows[(i+2)%count];
        const normal=(row,u,v,index)=>unit(cross(sub(v[index],u[index]),sub(row[Math.min(index+1,7)],row[Math.max(0,index-1)])));
        const vertex=(row,u,v,index)=>mesh.push(...row[index],...normal(row,u,v,index),.4,.42,.45,9);
        vertex(a,prev,b,j);vertex(b,a,next,j);vertex(b,a,next,j+1);
        vertex(a,prev,b,j);vertex(b,a,next,j+1);vertex(a,prev,b,j+1);
      }
    }
  }
}
function streetDetails(x,z){
  for(let side of [-1,1]){
    const post=x+side*7.9;
    rod([post,.1,z+10],[post,7.7,z+10],.122,'53595c',0,.07);
    rod([post,7.68,z+10],[post-side*2.3,8.14,z+10],.076,'596268');
    box(post-side*2.41,8.06,z+10,1.2,.17,.45,'434843');
    box(post-side*2.47,8.039,z+10,.92,.025,.36,'ffe1b2',3);
    rod([post,.1,z+side*8.2],[post,5.7,z+side*8.2],.093,'3f4b4c');
    box(post-side*1.35,5.42,z+side*8.2,2.81,.14,.13,'414849');
    box(post-side*2.65,4.36,z+side*8.2,.47,1.34,.35,'262a2c');
    for(let i=0;i<3;i++){
      const lit=i===(side>0?0:2);
      const col=lit?(i===0?'61f6a2':'ff5323'):'242624';
      box(post-side*2.65,4.45+i*.41,z+side*8.2,.25,.23,.376,col,lit?3:0);
    }
  }
}
function tower(x,z,w,d,h){
  // Concrete pylons, sheltered ground-floor entries, roof mechanical equipment.
  for(let k of [-1,1]){
    for(let side of [-1,1]){
      box(x+k*(w*.5-.21),.22,z+side*(d*.5-.27),.56,h,.72,'acaca3');
    }
    if(h>32&&k===1){
      for(let floor=10;floor<h-2;floor+=10.8){
        box(x,floor,z,w+.39,.31,d+.39,'797d80');
      }
    }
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

// One mipmapped atlas serves the street signs, station markers and shop fascias.
function buildSigns(){
  const sheet=document.createElement('canvas');
  sheet.width=1024;
  sheet.height=1024;
  const ink=sheet.getContext('2d');
  const names=['CENTRAL PARK','EAST MARKET','NORTH QUAY','WEST END',
    'METRO','M','CENTRAL AVE','HARBOR RD',
    'COFFEE','MARKET','PHARMACY','HOTEL',
    'NORTHLINE','PORT  09','EAST YARD','RELAY'];
  const colors=['#155c59','#2d5872','#344d65','#4d6254',
    '#044878','#096296','#226058','#275868',
    '#773c2a','#304950','#146859','#714332',
    '#bb4821','#21434a','#a26222','#3b4551'];
  for(let i=0;i<16;i++){
    ink.save();
    ink.translate((i%2)*512,Math.floor(i/2)*128);
    ink.fillStyle=colors[i];
    ink.fillRect(0,0,512,128);
    ink.strokeStyle='#e7e7dc';ink.lineWidth=3;
    ink.strokeRect(8,8,496,112);
    ink.textAlign='center';ink.textBaseline='middle';
    ink.fillStyle='#fff7dd';
    ink.font='bold 72px sans-serif';
    if(i===5){ink.translate(-563,0);ink.scale(3.2,1);ink.font='bold 112px sans-serif';}
    ink.fillText(names[i],i<4?219:256,68,i<4?376:454);
    if(i<4){
      ink.beginPath();
      ink.moveTo(453,34);ink.lineTo(482,67);ink.lineTo(463,67);
      ink.lineTo(463,97);ink.lineTo(443,97);ink.lineTo(443,67);ink.lineTo(424,67);
      ink.fill();
    }
    ink.restore();
  }
  textureUnit('signs',4);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,sheet);
  finishTexture();
  gl.activeTexture(gl.TEXTURE0);
}
function sign(x,y,z,width,height,id,side=1,axis='z'){
  const horizontal=axis==='z';
  const u=(id%2)*.5,v=Math.floor(id/2)*.125;
  const thickness=.13;
  box(x,y-height/2,z,horizontal?width:thickness,height,horizontal?thickness:width,'323d43');
  function vertex(a,b){
    const along=(a-.5)*width*side;
    const front=side*.08;
    mesh.push(x+(horizontal?along:front),y+height*(.5-b),z+(horizontal?front:-along),
      u+.004+.492*a,v+.004+.117*b,1,1,1,1,10);
  }
  vertex(0,0);vertex(0,1);vertex(1,1);
  vertex(0,0);vertex(1,1);vertex(1,0);
}
const steel='45535a', cement='aeaaa1', amber='e4983d', iron='313c42';
function bench(x,z){
  for(const s of [-1,1])box(x+s*.88,.26,z,.12,.61,.69,iron);
  box(x,.82,z,2.52,.13,.77,'9e6b44');
  box(x,1.07,z-.32,2.52,.42,.11,'916341');
}
function pathLight(x,z){
  box(x,.22,z,.15,3.43,.15,steel);
  box(x,3.65,z,.35,.48,.35,'ffdda0',3);
  box(x,4.13,z,.49,.085,.49,iron);
}
function planter(x,z){
  box(x,.18,z,3.6,.64,1.54,cement);
  box(x,.82,z,3.28,.08,1.29,'4b4338');
  for(let i=-1;i<=1;i++){
    const r=.77-.073*i;
    rod([x+i,.81,z],[x+i,1.49+.19*i,z],r,'52613d',0,.52,6);
  }
}
function guardrail(x,z,length,alongX){
  const w=alongX?length:.09,d=alongX?.09:length;
  for(let y of [.73,1.36])box(x,y,z,w,.085,d,steel);
  const runs=Math.ceil(length/3);
  for(let i=0;i<=runs;i++){
    const a=(i/runs-.5)*length;
    box(x+(alongX?a:0),.18,z+(alongX?0:a),.11,1.22,.11,iron);
  }
}
function curbWork(x,z){
  for(let i=0;i<3;i++){
    const p=z+i*2.77;
    box(x,.01,p,.81,.29,2.54,'847f76');
    box(x,.30,p,.46,.74,2.54,i===1?'ce652d':cement);
    for(let k of [-1,1])box(x,.78,p+k*.78,.49,.18,.37,'ffe299',3);
  }
  for(let k of [-1,1]){
    const p=z+2.77+k*5.1;
    box(x,.02,p,.6,.09,.6,iron);
    rod([x,.1,p],[x,.94,p],.245,'e06324',0,.05,6);
    rod([x,.45,p],[x,.61,p],.174,'fff1d4',0,.139,6);
  }
}
function station(x,z){
  // Entrance faces the avenue. Glass canopy sections alternate with steel ribs.
  box(x,.20,z,10,.34,7.2,cement);
  box(x,.54,z-1.48,9.4,2.86,3.5,'283d4a');
  for(let s of [-1,1]){
    box(x+s*4.48,.54,z,.49,3.94,6.7,'626f73');
    for(let i=0;i<4;i++)box(x+s*4.25,.58,z-2.8+i*1.52,.15,3.54,.16,paleSteel);
  }
  for(let i=0;i<6;i++){
    const h=.13+i*.16;
    box(x,.52,z+3.48-i*.55,7.9,h,.56,'908d84');
  }
  for(let s of [-1,0,1]){
    rod([x+s*3.7,1.48,z+3.42],[x+s*3.7,2.42,z+.46],.071,paleSteel,1,.071,6);
    box(x+s*3.7,.57,z+3.42,.089,.92,.089,steel);
  }
  box(x,4.12,z,10.9,.21,7.49,'526c77');
  for(let i=-4;i<=4;i++)box(x+i*1.23,4.33,z,.125,.19,7.55,paleSteel);
  box(x,4.04,z+3.73,10.92,.44,.23,iron);
  box(x,3.99,z+3.84,10.6,.059,.14,'ffe3b3',3);
  sign(x,3.42,z+3.77,5.4,1.19,4);
  box(x+5.66,.18,z+3.85,.25,5.27,.25,steel);
  sign(x+5.66,5.85,z+3.85,1.68,1.68,5);
  sign(x+5.66,5.85,z+3.68,1.68,1.68,5,-1);
  buildings.push([x,z,9.6,6.9,4.52]);
}
function monument(x,z){
  // A pair of canted weathering-steel rings over a reflecting basin.
  rod([x,.19,z],[x,.62,z],7.06,'a39d91',0,7.06,28);
  rod([x,.62,z],[x,.69,z],6.66,'416b76',1,6.66,28);
  rod([x,.69,z],[x,1.44,z],2.98,'596165',0,2.74,16);
  for(const side of [-1,1]){
    const ring=(a,r,thickness)=>[
      x+side*1.29+r*Math.cos(a)*.866-thickness*side*.5,
      5.14+r*Math.sin(a),
      z+side*r*Math.cos(a)*.5+thickness*.866
    ];
    for(let i=0;i<28;i++){
      const a=tau*i/28,b=tau*(i+1)/28;
      for(let face of [-.29,.29]){
        quad(ring(a,3.46,face),ring(b,3.46,face),ring(b,4.07,face),ring(a,4.07,face),'bb5327',1);
      }
      for(let r of [3.46,4.07]){
        quad(ring(a,r,-.29),ring(b,r,-.29),ring(b,r,.29),ring(a,r,.29),'783624',1);
      }
    }
  }
  buildings.push([x,z,6.2,3.7,9.21]);
}
function crane(x,z,h,dir){
  const yellow='d99534';
  const beam=(a,b,r=.105)=>rod(a,b,r,yellow,0,r,4);
  for(const sx of [-1,1])for(const sz of [-1,1]){
    box(x+sx*1.29,.2,z+sz*1.29,.24,h,.24,yellow);
  }
  for(let i=0;i<h-4;i+=4){
    let k=(i/4)%2?1:-1;
    for(let s of [-1,1]){
      beam([x+k*1.29,i,z+s*1.29],[x-k*1.29,i+4,z+s*1.29]);
      beam([x+s*1.29,i,z+k*1.29],[x+s*1.29,i+4,z-k*1.29]);
    }
    box(x,i,z,2.78,.11,2.78,yellow);
  }
  box(x,h-1.25,z,4.9,1.2,4.9,iron);
  box(x+dir*2,h,z+1.29,2.94,2.69,2.43,yellow);
  box(x+dir*2,h+.97,z+1.31,3,1.41,2.47,'364c53');
  const end=x+dir*30,back=x-dir*10;
  for(let side of [-1,1])box(x+dir*10,h+2.76,z+side*.94,40,.31,.24,yellow);
  box(x+dir*10,h+4.64,z,40,.22,.22,yellow);
  for(let a=-10;a<30;a+=4){
    for(let b of [0,4])beam([x+dir*(a+b),h+2.87,z+.91],[x+dir*(a+2),h+4.71,z]);
  }
  box(back+dir*1.9,h+.45,z,3.8,2.32,2.55,'8e9088');
  for(let attach of [back,end,x+dir*16]){
    rod([x,h+10,z],[attach,h+4.68,z],.071,iron,0,.071,4);
  }
  beam([x,h+4.5,z],[x,h+10,z],.23);
  box(x,h+10,z,.36,.32,.36,'ff5036',3);
  const hook=x+dir*17;
  for(let s of [-1,1])box(hook+s*.34,h-12,z,.066,14.89,.066,iron);
  box(hook,h-12.95,z,1.32,1.05,.86,yellow);
  buildings.push([x,z,2.8,2.8,h+5]);
}
function worksite(x,z){
  box(x,.18,z,45,.15,45,'978978');
  for(let i=-2;i<=2;i++)for(let j=-1;j<=1;j++){
    box(x+i*6,.32,z+j*6,1.07,20.5,1.07,'968e81');
  }
  for(let y=4;y<=20;y+=4){
    box(x,y,z,26,.59,15,'b5aa94');
    box(x,y+.61,z+7.4,25.9,.61,.18,'c27739');
  }
  box(x+6,.3,z,5.8,25,5.8,'868278');
  buildings.push([x,z,26,15,20.59],[x+6,z,5.8,5.8,25.3]);
  crane(x+17,z-8,36,-1);
  for(let k=0;k<5;k++){
    let a=x-13+k*6.49;
    box(a,.33,z+14,6.1,2.54,2.61,['9b4729','3c5962','b5945f'][k%3]);
    for(let j=-4;j<=4;j++)box(a+j*.64,.49,z+15.33,.09,2.22,.082,steel);
  }
  for(let side of [-1,1]){
    box(x+side*22,.27,z,.17,2.12,44,steel);
    box(x+side*12.8,.27,z+22,18.5,2.12,.17,steel);
    sign(x+side*13,1.45,z+22.14,6.54,1.46,14);
  }
}
function rooftop(x,z,w,d,height,index){
  const y=height-1.4;
  if(index%4===0){
    const a=x-w*.31,b=z+d*.28;
    for(let s of [-1,1])box(a+s*.97,y,b,.17,2.55,1.79,iron);
    rod([a,y+2,b],[a,y+5.8,b],1.74,'8b7964',0,1.74,10);
    rod([a,y+5.8,b],[a,y+6.59,b],1.82,steel,0,.13,10);
    for(let j of [2.31,5.46])rod([a,y+j,b],[a,y+j+.119,b],1.77,iron,0,1.77,10);
  }else if(index%4===1){
    for(let side of [-1,1])for(let i=-1;i<=1;i++){
      let a=x+i*3,b=z+side*d*.326;
      box(a,y,b,2.69,.44,1.87,steel);
      quad([a-1.28,y+1.25,b-.93],[a-1.28,y+.49,b+.93],[a+1.28,y+.49,b+.93],[a+1.28,y+1.25,b-.93],'305675',1);
    }
  }else{
    for(let i of [-1,1]){
      const a=x+i*2.11,b=z-d*.32;
      box(a,y,b,3.5,1.33,2.95,'a7aaa4');
      rod([a,y+1.32,b],[a,y+1.46,b],1.1,iron,0,1.1,8);
      box(a,y+1.46,b,1.94,.08,.29,paleSteel);
    }
    box(x,y+.48,z-d*.345,9.66,.44,.45,paleSteel);
  }
}
function beacon(x,z){
  const baseHeight=87;
  box(x,0,z,16,baseHeight,16,'928a7b',2);
  for(let s of [-1,1]){
    box(x+s*6.9,0,z,2,baseHeight+5,17,'a29e93');
    rod([x+s*6.9,baseHeight,z],[x,baseHeight+24,z],.87,paleSteel,0,.29,6);
  }
  rod([x,baseHeight,z],[x,baseHeight+34,z],2.15,steel,0,.34,10);
  for(let y of [94,99]){
    rod([x,y,z],[x,y+.91,z],9.7,cement,0,10.51,20);
    rod([x,y+1,z],[x,y+3.92,z],10.19,'38505d',2,10.19,20);
    rod([x,y+3.91,z],[x,y+4.41,z],10.56,paleSteel,0,10.56,20);
  }
  box(x,120,z,.68,.68,.68,'fe6741',3);
}
function streetscape(block){
  const {x,z,park,index}=block;
  for(const s of [-1,1]){
    const corner=x+s*23.72;
    const front=z+24.1;
    // Stagger benches, utility boxes and lamps along the sidewalk.
    for(let j of [-1,1]){
      pathLight(corner,z+j*16);
      if(park)guardrail(corner,z+j*8.65,11,false);
      else{
        box(corner,.18,z+j*10,1.12,1.68,1.47,'697679');
        box(corner,1.86,z+j*10,1.18,.09,1.53,steel);
      }
      for(let k=0;k<3;k++){
        const a=x+s*(18+k*2.1);
        box(a,.19,z+j*24.55,.22,1.04,.22,iron);
        box(a,1.01,z+j*24.55,.238,.116,.238,amber);
      }
    }
    bench(x+s*6,front);
    planter(x+s*13,front);
    if(park){
      guardrail(x+s*10,z-23.87,13,true);
      pathLight(x+s*3,z+3);
      bench(x+s*4,z+2.42);
      planter(x+s*6,z-2.46);
    }else{
      const lot=block.lots[s>0?3:1];
      const [cx,cz,width,depth]=lot;
      const entry=cz+depth*.5;
      box(cx,3.01,entry+1.05,width*.82,.19,2.1,'61655c');
      sign(cx,3.56,entry+2.08,5.52,1.02,8+((index+(s>0?1:0))%4));
      for(let j=-2;j<=2;j++)box(cx+j*1.81,.18,entry+.26,.097,2.86,.112,paleSteel);
    }
  }
  if(index%3===1&&!park)curbWork(x+26.14,z-9);
}
function wayfinding(x,z,destination,side){
  const post=x+side*7.68;
  box(post,.12,z,.22,7.14,.22,steel);
  box(post-side*1.65,6.79,z,3.49,.21,.26,steel);
  sign(post-side*1.66,6.59,z+.22,4.43,1.28,destination);
  sign(post-side*1.66,6.59,z-.22,4.43,1.28,(destination+2)%4,-1);
}
function transitStop(x,z){
  box(x,.2,z,12.6,.21,5.24,cement);
  box(x,3.59,z,12.27,.29,4.48,steel);
  box(x,3.49,z+2.19,12.12,.10,.13,'ffe8af',3);
  for(let i=-2;i<=2;i++){
    box(x+i*2.87,.38,z-1.76,.16,3.24,.16,iron);
    if(i<2)box(x+i*2.87+1.43,.73,z-1.81,2.71,2.49,.09,'4d6066');
  }
  for(let side of [-1,1]){
    bench(x+side*2.15,z-.24);
    box(x+side*5.64,.39,z+1.87,.15,3.22,.15,steel);
  }
  sign(x,3.88,z+2.27,7.12,1.28,6);
  box(x+6.68,.22,z+1.25,1.47,2.76,.83,'283b42');
  box(x+6.68,1.43,z+1.69,1.09,1.2,.05,'65afc6',3);
  box(x+6.68,.79,z+1.69,.71,.12,.06,iron);
  buildings.push([x,z,12.27,4.48,3.88]);
}
function cityLandmarks(){
  transitStop(16,-13);
  for(let i=0;i<4;i++){
    const x=24.6+i*4.8;
    box(x,.26,-11,.12,6.8,.12,steel);
    box(x+.77,3.96,-11,1.44,3.05,.08,i%2?'b65d32':'295362');
    box(x+.77,4.47,-10.95,1.43,.26,.04,'e7dabb');
  }
  station(-14,12);
  monument(14.44,14.4);
  worksite(-32,-32);
  crane(112,101,66,-1);
  crane(-111,-108,70,1);
  beacon(-28,-216);
  for(const block of blocks){
    const {x,z,index,park}=block;
    if(park&&Math.abs(x)+Math.abs(z)>64){
      if(index%2)station(x,z);
      else monument(x,z);
    }
    if(!park){
      for(let k=0;k<block.lots.length;k++){
        const lot=block.lots[k];
        rooftop(...lot,index+k);
        if(k===1&&index%3===0){
          const [cx,cz,w,d,height]=lot;
          sign(cx,height-5.26,cz+d*.5+.48,w*.79,2.69,12+(index%4));
        }
      }
    }
  }
  for(let i=-2;i<=2;i++){
    wayfinding(i*64,13.6,i===0?0:1,-1);
    wayfinding(i*64,-53.6,2,1);
    wayfinding(i*64,82.3,3,1);
  }
  curbWork(5.99,15);
  curbWork(-5.99,-25);
}
// Small props are grouped by block. The shadow bake includes all of them.
// During play only nearby blocks are submitted, with the same cutoff for both eyes.
function drawDistricts(matrix,viewer,bake=false){
  for(const {x,z,batch} of blocks){
    const dx=x-viewer[0],dz=z-viewer[2];
    if(!bake){
      if(dx*dx+dz*dz>128*128)continue;
      // Cull blocks outside the current view, allowing for the tallest storefront.
      const cx=matrix[0]*x+matrix[4]*2+matrix[8]*z+matrix[12];
      const cy=matrix[1]*x+matrix[5]*2+matrix[9]*z+matrix[13];
      const cw=matrix[3]*x+matrix[7]*2+matrix[11]*z+matrix[15];
      const pad=i=>28*(Math.abs(matrix[i])+Math.abs(matrix[i+8]))+3*Math.abs(matrix[i+4]);
      if(Math.abs(cx)>cw+pad(0)+pad(3)||Math.abs(cy)>cw+pad(1)+pad(3))continue;
    }
    draw(batch,matrix,viewer);
  }
}

const paleSteel='b3bab7';
buildFinish();
buildFoliage();
buildSigns();
seed=189;
const cityBuildings=[],blocks=[];
let buildings=cityBuildings;
const lightLocations=Object.fromEntries(['sun','warm','cold','shadowSlope','baseLevel'].map(n=>[n,gl.getUniformLocation(program,n)]));
function levelLighting(base,space=false){
  const sun=space?unit([-.67,.44,.8]):base?unit([-.43,.23,-.87]):unit([-.386,.305,-.872]);
  gl.useProgram(program);
  gl.uniform3fv(lightLocations.sun,sun);
  gl.uniform3fv(lightLocations.warm,space?[1.07,1.02,.96]:base?[1.22,.81,.51]:[1.,.835,.645]);
  gl.uniform3fv(lightLocations.cold,space?[.20,.24,.37]:base?[.43,.42,.57]:[.38,.49,.64]);
  gl.uniform2fv(lightLocations.shadowSlope,[-sun[0]/sun[1],-sun[2]/sun[1]]);
  gl.uniform1f(lightLocations.baseLevel,space?2:base?1:0);
}
levelLighting(false);
box(0,-1,0,1400,1,1400,'525f6a',6);
function plantPark(x,z){
  if(x!==-32||z!==-32){
    box(x,.18,z,47,.1,47,'85996c',8);
    box(x,.28,z,3,.04,46,'c8b694');
    box(x,.28,z,46,.04,3,'c8b694');
  }
  for(let k=0;k<23;k++){
    let a=x+(rand()-.5)*43,b=z+(rand()-.5)*43,r=rand();
    if(Math.abs(a-x)<=1.9||Math.abs(b-z)<=1.9)continue;
    // Keep the same seed sequence for all existing towers and roads.
    const inStation=Math.abs(a+14)<7&&Math.abs(b-12)<6;
    const inPlaza=Math.hypot(a-14.44,b-14.4)<8.7;
    const inCenter=Math.abs(x)+Math.abs(z)>64&&Math.hypot(a-x,b-z)<8.3;
    const inShelter=a>7&&a<24&&b>-18&&b<-7;
    const inYard=x===-32&&z===-32;
    const inCrane=Math.hypot(a-112,b-101)<5||Math.hypot(a+111,b+108)<5;
    if(inStation||inPlaza||inCenter||inShelter||inYard||inCrane){rand();continue;}
    parkTree(a,b,r,k);
  }
}
for(let i=-3;i<3;i++)for(let j=-3;j<3;j++){
  const x=i*64+32,z=j*64+32;
  const park=(i===0&&j===-1)||(i===-1&&j===0)||(i-j+10)%5===0;
  const block={x,z,park,index:blocks.length,lots:[]};
  blocks.push(block);
  box(x,0,z,50,.18,50,'a39f99');
  if(park){

    plantPark(x,z);
    continue;
  }
  for(let a of [-12,12])for(let b of [-12,12]){
    const X=x+a,Z=z+b,h=13+rand()*55,w=13+rand()*6,d=14+rand()*5;
    const lot=[X,Z,w,d,h+2];
    buildings.push(lot);
    block.lots.push(lot);
    box(X,.18,Z,w,h,d,['85979e','9d9d90','7e9298','acaa9c'][Math.floor(rand()*4)],2);
    tower(X,Z,w,d,h);
    box(X,h,Z,w+.5,.6,d+.5,'b9bbaf');
    box(X,h+.6,Z,w*.55,1.4,d*.62,'798788');
    if(h>47)box(X,h+2,Z,.28,5,.28,'8c9997');
  }
}
for(let i=-3;i<=3;i++){for(let k=-19;k<=19;k++){for(let side of [-1,1]){
  box(i*64+side*.124,.008,k*10,.087,.013,4,'d5ac58',7);
  box(k*10,.008,i*64+side*.124,4,.013,.087,'d5ac58',7);
  if(Math.abs(k*10-Math.round(k*10/64)*64)>10){
    box(i*64+side*6.52,.01,k*10,.12,.012,10,'d9d6c3',7);
    box(k*10,.01,i*64+side*6.52,10,.012,.12,'d9d6c3',7);
  }
}}for(let j=-3;j<=3;j++){let x=i*64,z=j*64;for(let k=-3;k<=3;k++){box(x+k*1.4,.04,z+8,.65,.02,2.4,'dad8c6',7);box(x+8,.04,z+k*1.4,2.4,.02,.65,'dad8c6',7)}streetDetails(x,z)}}
// Distant towers give the horizon depth without entering the playable blocks.
for(let i=0;i<85;i++){
  const angle=i*tau/85;
  const r=222+rand()*47;
  const h=16+Math.pow(rand(),1.6)*71;
  const x=r*Math.cos(angle), z=r*Math.sin(angle);
  box(x,0,z,14+rand()*11,h,13+rand()*9,'939696',2);
  box(x,h,z,9,2,9,'777d80');
}
ridges();
cityLandmarks();
const city=upload(gl.STATIC_DRAW);
for(const block of blocks){
  streetscape(block);
  block.batch=upload(gl.STATIC_DRAW);
}
// Ground occlusion uses the collision footprints, shared by both eyes.
function bakeSite(solids){
  const N=512, map=new Uint8Array(N*N*4);
  for(const [cx,cz,w,d,h] of solids){
    const rx=w*.5,rz=d*.5,margin=Math.min(16,3+h*.25);
    for(let j=Math.max(-256,Math.floor(cz-rz-margin));j<Math.min(256,cz+rz+margin);j++){
      for(let i=Math.max(-256,Math.floor(cx-rx-margin));i<Math.min(256,cx+rx+margin);i++){
        const x=Math.max(0,Math.abs(i+.5-cx)-rx),z=Math.max(0,Math.abs(j+.5-cz)-rz);
        const k=((j+256)*N+i+256)*4;
        if(x+z===0)map[k]=Math.max(map[k],Math.min(255,2*h));
        map[k+1]=Math.max(map[k+1],255*Math.exp(-3*Math.hypot(x,z)/margin));
        map[k+3]=255;
      }
    }
  }
  const result=textureUnit('site',6);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,N,N,0,gl.RGBA,gl.UNSIGNED_BYTE,map);
  finishTexture();gl.activeTexture(gl.TEXTURE0);
  return result;
}
const skyMap=textureUnit('skies',5);
gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([92,122,155,255]));
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
gl.activeTexture(gl.TEXTURE0);
function loadEnvironment(){
  const img=$('environment');
  if(!img.naturalWidth)return;
  gl.useProgram(program);gl.activeTexture(gl.TEXTURE0+5);
  gl.bindTexture(gl.TEXTURE_2D,skyMap);
  try{
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.uniform1f(gl.getUniformLocation(program,'skyReady'),1);
  }catch(err){
    // A browser may block textures in a file:// preview. Keep the procedural sky.
    console.warn('Using built-in sky',err);
  }finally{gl.activeTexture(gl.TEXTURE0);}
}
if($('environment').complete)loadEnvironment();
else $('environment').onload=loadEnvironment;
const citySite=bakeSite(cityBuildings);
const cityDepth=bakeSun(city);
for(let i=0;i<64;i++)for(let j=0;j<12;j++){let v=(i,j)=>[Math.cos(j*pi/12-pi/2)*Math.cos(i*tau/64),Math.sin(j*pi/12-pi/2),Math.cos(j*pi/12-pi/2)*Math.sin(i*tau/64)],a=v(i,j),b=v(i+1,j),c=v(i+1,j+1),d=v(i,j+1);for(let q of [a,b,c,a,c,d])mesh.push(...mul(q,650),...q,1,1,1,4)}const sky=upload(gl.STATIC_DRAW);
// Cinder Basin: a fictional aerospace support compound built from lightweight,
// batched geometry. Ground collision and cover use the same footprints as
// the city; map changes only occur outside an immersive session.
const levels={
  city:{spawn:[0,0,36],contacts:[[0,-12,0],[2,-72,30],[64,-55,0],[-64,-3,0],[2,-138,50],[-63,-125,36]],mission:'M-02 / SUNDOWN PATROL',location:'CENTRAL AVENUE',victory:'DISTRICT SECURED'},
  base:{spawn:[0,0,155],contacts:[[0,94,0],[48,39,0],[-48,-14,0],[165,-72,32],[-4,-104,44],[115,-143,53],[125,-28,0,'titan']],mission:'M-01 / CINDER BASIN',location:'CINDER BASIN',victory:'COMPOUND SECURED'},
  space:{spawn:[0,0,133],contacts:[
    [-14,58,13,'drone'],[14,62,-6,'drone'],[-28,50,-10,'drone'],[28,48,19,'drone'],
    [-44,12,21,'drone'],[44,10,-12,'drone'],[-8,-5,39,'drone'],[8,-13,-29,'drone'],
    [-69,-30,8,'drone'],[69,-25,24,'drone'],[-37,-56,-19,'drone'],[38,-62,8,'drone'],
    [-16,83,-22,'drone'],[16,86,28,'drone'],[-35,31,12,'drone'],[34,32,-4,'drone'],
    [-58,-8,-17,'drone'],[57,-7,31,'drone'],[-22,-30,51,'drone'],[21,-34,-46,'drone'],
    [-92,-48,22,'drone'],[92,-39,-24,'drone'],[-38,-84,14,'drone'],[42,-86,-18,'drone'],
    [22,-130,7,'ship']
  ],mission:'M-03 / JOVIAN INTERCEPT',location:'JOVIAN INTERCEPT',victory:'JOVIAN SECTOR SECURED'}
};
let currentLevel='city',baseWorld=null;
// A fully three-dimensional orbital battlefield. All rocks and salvage are
// original, batched meshes. No terrain, gravity, shadow bake or sky texture
// needs to be loaded at runtime.
const spaceBounds=[310,180,310];
let spaceWorld=null,droneMesh=null,carrierMesh=null;
// Jovian Intercept uses its own encounter timings, independent of the ground missions.
const swarm={opening:18,reserve:12,wave:4,cap:20,interval:14,arkHP:38,
  firstAttack:3.6,spacing:.84,maxDives:3,windup:1.12,damage:4,recovery:1.45};
let carrierReserve=0,shipLaunchAt=0,ramGrace=0,nextDiveAt=0,swarmStart=null;
function isSpace(){return currentLevel==='space'}
function makeDroneContact(pos,i,wait=0){
  return {id:i,pos:pos.slice(),home:1,drone:true,hp:1,maxHP:1,vel:[0,0,0],
    yaw:0,pitch:0,bank:0,cd:0,lock:0,gait:0,dodgeSide:i%2?1:-1,phase:'approach',
    phaseUntil:0,chargeAt:wait,chargeDir:[0,0,-1],windup:0};
}
function makeCarrier(pos,i){
  return {id:i,pos:pos.slice(),home:1,ship:true,hp:swarm.arkHP,maxHP:swarm.arkHP,vel:[0,0,0],
    yaw:.68,pitch:0,bank:0,cd:0,lock:0,windup:0,dodgeSide:1,gait:0};
}
function transformedMesh(start,m){
  for(let i=start;i<mesh.length;i+=10){
    const a=point(m,mesh.slice(i,i+3)),n=point(m,mesh.slice(i+3,i+6),0);
    for(let k=0;k<3;k++){mesh[i+k]=a[k];mesh[i+3+k]=n[k]}
  }
}
function buildSpace(){
  const savedSeed=seed;seed=85023;
  const solids=[];
  function field(pos,r,fn,angles=[0,0,0]){
    const start=mesh.length;fn();
    const m=mat(trans(pos),mat(rot(angles[0],'y'),mat(rot(angles[1],'x'),rot(angles[2],'z'))));
    transformedMesh(start,m);solids.push({pos:pos.slice(),r});
  }
  function asteroid(r){
    // Uneven facets, dusty craters and exposed minerals; the facets have
    // different radii so no two boulders are the same.
    // Retain the original random sequence for the placement of later debris.
    const state=seed,bands=12,N=22,verts=[];
    const phase=rand()*tau;
    const pitAxis=unit([Math.cos(phase),.38,Math.sin(phase)]);
    for(let j=0;j<=bands;j++){
      const a=pi*(j/bands-.5),row=[];
      for(let k=0;k<N;k++){
        const b=k*tau/N+(j%2)*.103;
        const n=[Math.cos(a)*Math.cos(b),Math.sin(a),Math.cos(a)*Math.sin(b)];
        const crater=Math.max(0,dot(n,pitAxis)-.86);
        const rad=r*(.814+.07*Math.sin(4*n[0]+phase)*Math.cos(7*n[1])+.067*Math.sin(6*n[2]-phase)*Math.cos(5*n[0])+.082*(rand()-.5)*Math.cos(a)-crater*1.35);
        row.push([rad*n[0],rad*n[1]*.83,rad*n[2]]);
      }verts.push(row);
    }
    const tint=color(['8b8280','77767a','827d74','6f7279'][state%4]);
    function face(a,b,c){
      const normal=unit(cross(sub(b,a),sub(c,a)));
      for(const v of [a,b,c]){
        const smooth=unit(mix(normal,unit(v),.68));
        mesh.push(...v,...smooth,...tint,0);
      }
    }
    for(let j=0;j<bands;j++)for(let k=0;k<N;k++){
      const kn=(k+1)%N,a=verts[j][k],b=verts[j+1][k],c=verts[j+1][kn],d=verts[j][kn];
      if(j>0)face(a,b,d);if(j<bands-1)face(b,c,d);
    }
    seed=state;for(let i=0;i<121;i++)rand();
  }
  function wreck(r,variant){
    const metal='596878',dark='272d3b',trim='b0a9a0',panel='253753',hot='d4a663';
    if(variant===0){
      // Torn structural truss with shattered solar panels and exposed joints.
      const L=r*.8,W=r*.32;
      for(let k of [-1,1]){
        rod([-L,k*W,0],[L,k*W,0],r*.035,metal,1,.035*r,6);
        rod([-L,0,k*W],[L,0,k*W],r*.033,metal,1,.033*r,6);
        for(let i=0;i<5;i++){
          const x=-L+i*L*.4,x2=x+L*.4;
          rod([x,k*W,0],[x2,0,k*W],r*.018,trim,1,.018*r,5);
          rod([x,0,k*W],[x2,k*W,0],r*.015,metal,1,.015*r,5);
        }
      }
      for(let i=0;i<5;i++)if(i!==3){
        const x=-L+(i+.5)*L*.4;
        box(x,-.025,r*.44,L*.37,r*.04,r*.51,dark,1);
        for(let j=0;j<4;j++)box(x,-.02+r*.04,r*(.22+j*.134),L*.35,r*.009,r*.118,panel,1);
      }
      box(-r*.6,-r*.24,0,r*.22,r*.48,r*.34,trim,1);
      for(let k of [-1,1])rod([-r*.65,k*r*.19,.17*r],[-r*.35,k*r*.25,.38*r],r*.016,hot,1,r*.011,5);
    }else if(variant===1){
      // Abandoned cryogenic tank segment, ribbed hull and an open flange.
      rod([0,-r*.66,0],[0,r*.60,0],r*.44,metal,1,r*.44,14);
      for(let j=0;j<5;j++)rod([0,-r*.58+j*r*.26,0],[0,-r*.51+j*r*.26,0],r*.47,trim,1,r*.47,14);
      rod([0,r*.60,0],[0,r*.68,0],r*.50,dark,1,r*.50,14);
      rod([0,r*.68,0],[0,r*.69,0],r*.35,'111621',1,r*.35,14);
      for(let k=0;k<5;k++){
        const a=k*tau/5;rod([r*.44*Math.cos(a),-r*.61,r*.44*Math.sin(a)],[r*.44*Math.cos(a),r*.37,r*.44*Math.sin(a)],r*.029,hot,1,r*.029,6);
      }
    }else{
      // Jagged plating with buckled ribs, fragmented panels and exposed cabling.
      const A=[-r*.73,-r*.13,-r*.43],B=[r*.64,-r*.2,-r*.57],C=[r*.58,r*.15,r*.23],D=[-r*.23,r*.08,r*.67],E=[-r*.67,r*.38,r*.18];
      tri(A,B,C,metal,1);tri(A,C,D,metal,1);tri(A,D,E,trim,1);
      for(const [a,b] of [[A,B],[B,C],[C,D],[D,E],[E,A],[A,C]])rod(a,b,r*.035,dark,1,r*.035,6);
      for(let i=0;i<4;i++){
        const a=mix(A,B,i/4),b=mix(E,D,i/4);
        rod(add(a,[0,.07*r,0]),add(b,[0,.08*r,0]),r*.021,trim,1,r*.017,6);
      }
      rod(A,[-r*.52,-r*.35,r*.52],r*.021,hot,1,r*.012,5);
    }
  }
  const planned=[
    [[-52,9,87],11,0],[[65,-22,40],13,1],[[-83,36,-16],12,2],[[119,15,-65],16,0],
    [[-122,-40,-75],12,1],[[52,52,-135],14,2],[[15,-65,-42],10,0],[[110,70,102],15,0],
    [[-52,-40,119],8,2],[[17,59,58],9,1],[[155,-55,13],13,2], [[-147,60,102],11,1]
  ];
  for(const [p,r,v] of planned)field(p,r,()=>wreck(r,v),[rand()*tau,rand()*tau,rand()*tau]);
  for(let i=0;i<42;i++){
    let p,r=2.4+rand()*9.4;
    for(let tries=0;tries<40;tries++){
      p=[(rand()-.5)*480,(rand()-.5)*280,(rand()-.5)*500];
      if(len(sub(p,[0,4,133]))<36||len(sub(p,[22,7,-130]))<68||solids.some(s=>len(sub(p,s.pos))<s.r+r+5))continue;
      if(levels.space.contacts.some(([x,z,y])=>len(sub(p,[x,y,z]))<r+8))continue;
      break;
    }
    if(len(sub(p,[0,4,133]))<36||len(sub(p,[22,7,-130]))<68||solids.some(s=>len(sub(p,s.pos))<s.r+r+5)||levels.space.contacts.some(([x,z,y])=>len(sub(p,[x,y,z]))<r+8))continue;
    field(p,r,()=>asteroid(r),[rand()*tau,rand()*tau,rand()*tau]);
  }
  const batch=upload(gl.STATIC_DRAW);seed=savedSeed;
  return {batch,solids};
}
// Original alien forms: smooth, curved metallic seeds and an asymmetric
// multi-petal ark. This uses geometric lofts rather than conventional wings,
// turrets, engines, or any assets from the reference clip.
function alienLoft(rows,N,tint,style=16){
  const c=color(tint);
  const pos=(j,k)=>{const [z,x,y,cx=0,cy=0]=rows[j];const a=k*tau/N;return [cx+x*Math.cos(a),cy+y*Math.sin(a),z]};
  function vertex(j,k){
    const p=pos(j,k),t=sub(pos(j,k+1),pos(j,k-1)),l=sub(pos(Math.min(rows.length-1,j+1),k),pos(Math.max(0,j-1),k));
    let n=unit(cross(t,l));
    const [, , ,cx=0,cy=0]=rows[j],out=[p[0]-cx,p[1]-cy,0];
    if(dot(n,out)<0)n=mul(n,-1);
    mesh.push(...p,...n,...c,style);
  }
  for(let j=0;j<rows.length-1;j++)for(let k=0;k<N;k++)for(const [a,b] of [[j,k],[j,k+1],[j+1,k+1],[j,k],[j+1,k+1],[j+1,k]])vertex(a,b);
}
function spaceMeshes(){
  if(droneMesh)return;
  // The interceptor is a compact, faceted-smooth seed shape with two offset
  // silver shells around a dark center, and unequal swept crescent flanks.
  alienLoft([[-2.45,.035,.035],[-2.02,.34,.28],[-1.18,.71,.48],[-.15,.87,.58],[.95,.77,.50],[1.96,.36,.31],[2.42,.03,.03]],12,'444c60');
  for(const sign of [-1,1]){
    const zoff=sign===1?-.18:.13;
    alienLoft([[-2.10+zoff,.035,.035,sign*.56,.06],[-1.52+zoff,.30,.27,sign*.86,.10],[-.45+zoff,.45,.34,sign*1.01,.16],[.85+zoff,.40,.32,sign*.91,.16],[1.94+zoff,.21,.20,sign*.40,.07],[2.48+zoff,.035,.03,sign*.15,0]],10,sign===1?'d4e3e8':'aebac7');
  }
  // Recessed blue-violet seam, and a small forward sensor line. The threat
  // itself is the entire craft, never a projectile.
  alienLoft([[-1.35,.07,.06,0,-.46],[-.85,.16,.10,0,-.49],[.55,.16,.10,0,-.54],[1.28,.05,.04,0,-.4]],8,'7fbeff',3);
  droneMesh=upload(gl.STATIC_DRAW);

  // AXIOM ARK: a 90 m long alien vessel with layered chrome shells and an
  // oblong obsidian core. Three discontinuous curved plates wrap around the
  // core, rather than forming a conventional ship or a spherical copy.
  const shape=[[-45,.18,.18],[-40,6.1,5.0],[-29,12.7,10.5],[-13,15.4,13.8],[4,13.1,12.3],[20,10.5,9.1],[34,6.2,5.6],[43,.30,.30]];
  alienLoft(shape,28,'384257');
  // A softly luminous internal belt, partly visible through the shell gaps.
  alienLoft([[-8,13.95,12.7],[-6.5,14.5,13.3],[-3,14.3,13.2],[-1,13.3,12.1]],28,'668cae',16);
  alienLoft([[-5.9,14.58,13.35],[-5.45,14.68,13.4]],28,'a4ddff',3);
  function surface(k,u,v){
    const th=k*tau/3 + (v-.5)*1.42 + .19*Math.sin(u*pi*2)+u*1.16;
    const width=Math.pow(Math.sin(pi*clamp(u,.0001,.9999)),.60);
    const r=(7.0+21*width)*(1-.145*Math.pow(2*v-1,2)) + 1.4*Math.cos(u*tau+k);
    const z=-42+83*u + 2.7*Math.sin(v*pi)*Math.sin(k*1.77);
    return [r*Math.cos(th),r*.76*Math.sin(th),z];
  }
  for(let k=0;k<3;k++){
    const U=20,V=9;
    function vertex(u,v,tint,inner=false){
      const sample=(a,b)=>surface(k,clamp(a,0,1),clamp(b,0,1));
      let p=sample(u,v);
      let n=unit(cross(sub(sample(u+.002,v),sample(u-.002,v)),sub(sample(u,v+.003),sample(u,v-.003))));
      if(dot(n,[p[0],p[1],0])<0)n=mul(n,-1);
      if(inner){p=[p[0]*.88,p[1]*.88,p[2]];n=mul(n,-1);}
      mesh.push(...p,...n,...color(tint),16);
    }
    for(let j=0;j<U;j++)for(let i=0;i<V;i++){
      const a=j/U,b=(j+1)/U,c=i/V,d=(i+1)/V;
      // Darker shoulders, reflected bright silver edges, and continuous
      // tapered curvature along the hull.
      const tint=i===0||i===V-1?'c3d4e0':j%7===0?'536176':k===1?'8a9bac':'67768b';
      for(const [u,v] of [[a,c],[b,c],[b,d],[a,c],[b,d],[a,d]])vertex(u,v,tint);
    }
    for(let j=0;j<U;j++){
      const a=j/U,b=(j+1)/U;
      for(const v of [0,1]){
        const p=surface(k,a,v),q=surface(k,b,v),p2=[p[0]*.88,p[1]*.88,p[2]],q2=[q[0]*.88,q[1]*.88,q[2]];
        quad(p,q,q2,p2,'303848',16);
        if(j>2&&j<U-3&&v===0){
          const offset=x=>[x[0]*1.003,x[1]*1.003,x[2]];
          rod(offset(p),offset(q),.10,'96c7ef',3,.10,5);
        }
      }
    }
  }
  // Split front face and three softly glowing vents are a distinct feature
  // of the ark's original silhouette. All can be seen when it banks.
  for(let k=0;k<3;k++){
    const a=k*tau/3+.7,cx=4.1*Math.cos(a),cy=3.7*Math.sin(a);
    alienLoft([[29,.14,.14,cx,cy],[34,1.95,1.35,cx,cy],[39,1.6,1.1,cx,cy],[44,.10,.10,cx*.46,cy*.46]],10,'b9cbd8');
    rod([cx,cy,-39],[cx*1.2,cy*1.2,-43],.40,'a3d6ff',3,.12,7);
  }
  carrierMesh=upload(gl.STATIC_DRAW);
}

function buildBase(){
  const savedSeed=seed;seed=4802;
  const solids=[],slate='555f70',navy='3e4c5d',trim='a9a39a',roof='b9a593',concrete='9c9290',sand='765649';
  function slab(x,z,w,d,tint=concrete,y=.025){
    box(x,y,z,w,.045,d,tint,['6f7079','70717a','75727a','615f67','787276'].includes(tint)?17:0);
  }
  function mark(x,z,w,d,tint='dfcaaa'){box(x,.091,z,w,.016,d,tint,7);}
  function structure(x,z,w,d,h){solids.push([x,z,w,d,h]);}
  function windowBand(x,z,w,d,y,h){
    for(let i of [-1,1]){
      box(x,y,z+i*(d/2+.035),w-1.1,h,.075,'293c4d',2);
      box(x+i*(w/2+.035),y,z,.075,h,d-1.1,'293c4d',2);
      for(let a=-w/2+2;a<w/2-1;a+=2.4){
        box(x+a,y,z+i*(d/2+.085),.085,h,.095,trim);
        if(rand()>.89)box(x+a+.42,y+.16,z+i*(d/2+.093),.66,h*.52,.04,'d7b48a',3);
      }
      for(let a=-d/2+2;a<d/2-1;a+=2.4){
        box(x+i*(w/2+.085),y,z+a,.095,h,.085,trim);
        if(rand()>.91)box(x+i*(w/2+.093),y+.16,z+a+.45,.04,h*.54,.65,'d7b48a',3);
      }
    }
  }
  function hvac(x,y,z,w=3,d=2.5){
    box(x,y,z,w,1.1,d,'73777a',1);
    box(x,y+1.1,z,w+.12,.13,d+.12,'aaa7a0');
    for(let j=0;j<4;j++)box(x-w*.32+j*w*.21,y+1.24,z,.16,.06,d*.7,'454e59',1);
    box(x+w/2+.03,y+.36,z,.08,.44,d*.68,navy);
  }
  const chars={
    'A':['01110','10001','10001','11111','10001','10001','10001'],
    'B':['11110','10001','10001','11110','10001','10001','11110'],
    'C':['01111','10000','10000','10000','10000','10000','01111'],
    'D':['11110','10001','10001','10001','10001','10001','11110'],
    'E':['11111','10000','10000','11110','10000','10000','11111'],
    'G':['01111','10000','10000','10111','10001','10001','01111'],
    'H':['10001','10001','10001','11111','10001','10001','10001'],
    'I':['11111','00100','00100','00100','00100','00100','11111'],
    'K':['10001','10010','10100','11000','10100','10010','10001'],
    'L':['10000','10000','10000','10000','10000','10000','11111'],
    'M':['10001','11011','10101','10101','10001','10001','10001'],
    'N':['10001','11001','10101','10011','10001','10001','10001'],
    'O':['01110','10001','10001','10001','10001','10001','01110'],
    'P':['11110','10001','10001','11110','10000','10000','10000'],
    'R':['11110','10001','10001','11110','10100','10010','10001'],
    'S':['01111','10000','10000','01110','00001','00001','11110'],
    'T':['11111','00100','00100','00100','00100','00100','00100'],
    'U':['10001','10001','10001','10001','10001','10001','01110'],
    'W':['10001','10001','10001','10101','10101','11011','10001'],
    'Y':['10001','10001','01010','00100','00100','00100','00100'],
    '0':['01110','10001','10011','10101','11001','10001','01110'],
    '1':['00100','01100','00100','00100','00100','00100','01110'],
    '2':['01110','10001','00001','00010','00100','01000','11111'],
    '3':['11110','00001','00001','01110','00001','00001','11110'],
    '8':['01110','10001','10001','01110','10001','10001','01110']
  };
  // South-facing architectural identification, and runway stencils.
  function label(text,x,y,z,size=.23,ground=false){
    const w=(text.length*6-1)*size, h=7*size;
    if(!ground)box(x,y-h*.18,z,w+.7,h*1.36,.12,navy);
    for(let n=0;n<text.length;n++){
      const glyph=chars[text[n]];if(!glyph)continue;
      for(let r=0;r<7;r++)for(let c=0;c<5;c++)if(glyph[r][c]==='1'){
        const X=x-w/2+(n*6+c+.5)*size;
        if(ground){const Z=z+(r-3)*size;quad([X-size*.47,.104,Z+size*.47],[X+size*.47,.104,Z+size*.47],[X+size*.47,.104,Z-size*.47],[X-size*.47,.104,Z-size*.47],'eee3ce',0);}
        else{const Y=y+(6-r)*size;box(X,Y,z+.071,size*.93,size*.93,.019,'eae3cd',3);}
      }
    }
  }
  // Distinct three- and four-storey operations buildings, with shallow roof
  // setbacks, window ribbons, entrance canopies and mechanical penthouses.
  function office(x,z,w,d,h,name){
    slab(x,z,w+5,d+5,'b1a7a0');
    box(x,0,z,w,h,d,slate);
    box(x,0,z,w+.15,.65,d+.15,navy);
    // Recessed glazing, poured piers and projecting shades break up the perimeter.
    for(const k of [-1,1]){
      for(let j=-w*.5+1.1;j<w*.5;j+=6.1)box(x+j,.18,z+k*(d*.5+.19),.34,h-.32,.48,'777975');
      for(let j=-d*.5+.9;j<d*.5;j+=5.85)box(x+k*(w*.5+.19),.18,z+j,.48,h-.32,.34,'777975');
      for(let y=2.81;y<h-1.;y+=3.4){
        box(x,y,z+k*(d*.5+.37),w+.14,.16,.87,'727574',1);
        box(x+k*(w*.5+.37),y,z,.87,.16,d+.14,'727574',1);
      }
    }
    for(let y=1.4;y<h-1.7;y+=3.4)windowBand(x,z,w,d,y,1.32);
    box(x,h-.25,z,w+.7,.68,d+.7,roof);
    box(x,h+.43,z,w+.7,.25,.32,trim);
    for(let i of [-1,1]){
      box(x+i*(w*.5+.12),h+.43,z,.24,.25,d+.35,trim);
      box(x,h+.43,z+i*(d*.5+.12),w+.35,.25,.24,trim);
    }
    hvac(x-w*.23,h+.43,z-d*.16,3.6,2.7);
    hvac(x+w*.19,h+.43,z+d*.20,3,2.2);
    box(x,0,z+d/2+.14,4.8,3.2,.4,navy,1);
    box(x,3.15,z+d/2+1.2,6,.35,2.5,trim);
    for(let i of [-1,1])box(x+i*2.6,.08,z+d/2+2,.23,3.1,.23,navy);
    label(name,x,h-1.17,z+d*.5+.16,.20);
    structure(x,z,w+.7,d+.7,h+.7);
  }
  function hangar(x,z,w,d,h,name){
    const sideH=h*.60, rise=h-sideH, N=18;
    slab(x,z,w+8,d+14,'a59b93');
    // Arched steel roof, alternating standing seams and closed end walls.
    box(x-w/2+.25,0,z,.50,sideH,d,slate);
    box(x+w/2-.25,0,z,.50,sideH,d,slate);
    box(x,0,z-d/2,w,sideH,.36,slate);
    box(x,0,z+d/2,w,sideH,.36,slate);
    const A=i=>{const a=i*pi/N;return [x-w/2*Math.cos(a),sideH+rise*Math.sin(a)]};
    for(let i=0;i<N;i++){
      const [xa,ya]=A(i),[xb,yb]=A(i+1);
      quad([xa,ya,z-d/2],[xa,ya,z+d/2],[xb,yb,z+d/2],[xb,yb,z-d/2],i%3===0?'777f85':'929398',1);
      if(i%2===0)rod([xa,ya+.11,z-d/2],[xa,ya+.11,z+d/2],.092,'aab0ac',1,.092,5);
      quad([xa,sideH,z+d/2+.024],[xb,sideH,z+d/2+.024],[xb,yb,z+d/2+.024],[xa,ya,z+d/2+.024],navy);
      quad([xb,sideH,z-d/2-.024],[xa,sideH,z-d/2-.024],[xa,ya,z-d/2-.024],[xb,yb,z-d/2-.024],slate);
    }
    const doorW=w*.81;
    box(x,.12,z+d/2+.22,doorW,sideH*.87,.20,navy,1);
    for(let i=-doorW/2+.6;i<doorW/2;i+=1.25)box(x+i,.18,z+d/2+.36,.10,sideH*.84,.09,'7e8a92',1);
    box(x,sideH*.88,z+d/2+.52,doorW+1,.32,.5,'b4a290');
    label(name,x,sideH+1.0,z+d/2+.17,.26);
    for(let i of [-1,1]){
      box(x+i*(w/2-1.7),sideH*.87,z+d/2+.45,.75,.27,.60,'ffe0a2',3);
      box(x+i*(w*.5+.1),0,z,.28,sideH*.91,.5,trim);
    }
    structure(x,z,w,d+.8,h);
  }
  function tank(x,z,r,h){
    rod([x,.07,z],[x,h,z],r,'777e83',1,r,20);
    rod([x,h,z],[x,h+.65,z],r,'8e9394',1,r*.80,20);
    for(let y of [.6,h*.63,h-.16])rod([x,y,z],[x,y+.12,z],r+.08,'bbab97',1,r+.08,20);
    rod([x,h+.65,z],[x,h+1.1,z],.28,'bec4c3',1);
    for(let y=.4;y<h;y+=.65)box(x+r+.12,y,z,.32,.08,.50,trim,1);
    for(let dz of [-.25,.25])box(x+r+.17,.15,z+dz,.075,h+.2,.075,trim,1);
    structure(x,z,2*r,2*r,h+.65);
  }
  function container(x,z,w=5.7,d=2.8,tint='86634e'){
    box(x,0,z,w,2.45,d,tint,1);
    for(let i=-w/2+.28;i<w/2;i+=.42)for(let side of [-1,1])box(x+i,.16,z+side*(d/2+.07),.07,2.1,.09,trim,1);
    box(x,2.45,z,w+.07,.09,d+.07,trim);
    structure(x,z,w,d,2.54);
  }
  function lamp(x,z,h=7){
    box(x,0,z,1.0,.24,1,'8e8880');
    rod([x,.24,z],[x,h,z],.13,'656b71',1,.08,7);
    rod([x,h-.05,z],[x,h-.05,z-.9],.085,'656b71',1);
    box(x,h-.13,z-.91,.65,.22,.48,navy,1);
    box(x,h-.17,z-.91,.49,.09,.36,'ffe1a4',3);
  }
  function desertTree(x,z,h){
    rod([x,.2,z],[x,h*.74,z],.16,'795b42',0,.07,6);
    for(let i=0;i<4;i++){
      let a=i*tau/4+rand()*.7, o=[x+Math.cos(a)*.77,h*.76+rand()*.55,z+Math.sin(a)*.77];
      rod([x,h*.47,z],o,.09,'795b42',0,.045,5);
      ball(o,.68+rand()*.26,['99794e','826743','b08a53','786a45'][i],0);
    }
    ball([x,h*.91,z],.85,'94764a');
  }
  function transport(x,z,sz=1){
    // Fictional compact cargo tilt-jet; one solid hull and two broad nacelles.
    const Y=.4, f=(a,b,c)=>[x+a*sz,Y+b*sz,z+c*sz];
    const hull='7b8790',dark='3d4855',panels='a3aaa7';
    function face(a,b,c,d,t,s=1){quad(f(...a),f(...b),f(...c),f(...d),t,s);}
    const ring=(w,y0,y1,z0)=>[[-w,y0,z0],[-w*.8,y1,z0],[w*.8,y1,z0],[w,y0,z0]];
    const rings=[ring(.8,1.4,2.1,-7.6),ring(2.85,1.5,3.55,-4.5),ring(3.25,1.5,3.75,2.5),ring(1.65,1.6,2.8,6.8)];
    for(let i=0;i<rings.length-1;i++)for(let k=0;k<4;k++){
      let j=(k+1)%4;
      face(rings[i][k],rings[i+1][k],rings[i+1][j],rings[i][j],k===1?panels:hull);
    }
    face(...rings[0],dark);
    face(...rings[3].slice().reverse(),dark);
    for(let side of [-1,1]){
      // Lifting wing and tilt-jet pods.
      face([side*2.7,2.5,-1.9],[side*7.2,2.5,.2],[side*7.2,2.5,3.4],[side*2.7,2.5,4],panels);
      face([side*2.7,2.25,4],[side*7.2,2.25,3.4],[side*7.2,2.25,.2],[side*2.7,2.25,-1.9],dark);
      rod(f(side*6.1,2.25,-1.1),f(side*6.1,2.25,4.45),1.28*sz,hull,1,1.05*sz,10);
      rod(f(side*6.1,2.25,-1.12),f(side*6.1,2.25,-1.22),1.03*sz,dark,1,.77*sz,10);
      rod(f(side*6.1,2.25,4.38),f(side*6.1,2.25,4.62),.81*sz,dark,1,.69*sz,10);
      box(x+side*6.1*sz,Y+.68*sz,z+1.9*sz,.35*sz,1.06*sz,.54*sz,dark,1);
      box(x+side*6.1*sz,.04,z+1.9*sz,1.5*sz,.36*sz,2.2*sz,navy,1);
      box(x+side*2.2*sz,.04,z-4.2*sz,.85*sz,1.15*sz,1.34*sz,navy,1);
      box(x+side*2.9*sz,Y+2.91*sz,z-2.8*sz,.12*sz,.20*sz,2.2*sz,'718a98',1);
      face([side*.57,2.1,-7.54],[side*2.24,3.47,-4.53],[side*2.08,3.36,-4.19],[side*.43,2.07,-7.40],'3c566f');
    }
    structure(x,z,14.7*sz,15*sz,Y+3.75*sz);
  }
  function planting(x,z,w,d){
    slab(x,z,w+.65,d+.65,'b8a18f');
    box(x,.07,z,w,.14,d,sand,8);
    for(let i=0;i<Math.floor(w*d/5);i++){
      const X=x+(rand()-.5)*(w-1), Z=z+(rand()-.5)*(d-1),R=.30+rand()*.75;
      rod([X,.23,Z],[X,.23+R*.6,Z],R*.7,['9b6c42','6d5a3e','544f40','9f814b'][i%4],0,R*.44,5);
      if(i%8===0)rod([X,.23,Z],[X,1.7+R,Z],.12,'655347',0,.06,5);
    }
    if(w>20)for(let i=-w/2+4;i<w/2-2;i+=11)desertTree(x+i,z,3.2+rand()*1.4);
  }
  box(0,-1,0,1400,1,1400,'5f4d46');
  slab(0,0,392,392,'a59b92',-.04);
  // Wide primary access route and apron. No city-sized tower blocks.
  slab(0,0,20,382,'6f7079');
  slab(-34,65,312,12,'6f7079',.032);
  slab(-34,-58,312,15,'6f7079',.032);
  slab(0,128,170,11,'70717a',.031);
  slab(-80,0,11,253,'75727a',.017);
  for(let z=-179;z<180;z+=11)mark(0,z,.20,6,'d3b478');
  for(let x=-180;x<99;x+=11){mark(x,65,5,.17,'d3b478');mark(x,-58,5,.17,'d3b478');}
  for(let z=-168;z<166;z+=16){mark(-9.65,z,.13,12);mark(9.65,z,.13,12);}
  // Broad runway / VTOL flight strip to the east, with taxi spur and lamps.
  slab(125,0,54,370,'615f67',.031);
  for(let x of [99.0,151.0])mark(x,0,.44,357);
  for(let z=-158;z<=158;z+=18)mark(125,z,.65,10,'eee3ce');
  for(let end of [-1,1]){
    for(let i=0;i<8;i++)mark(125+(i<4?-1:1)*(5.2+Math.abs(i%4)*3.2),end*166,1.35,9,'eee3ce');
    label(end===1?'18':'01',125,end*151,1.15,true);
  }
  for(let z=-177;z<180;z+=12)for(let x of [97.6,152.4]){
    box(x,.085,z,.5,.18,.5,navy);
    box(x,.26,z,.29,.17,.29,'a1d6ef',3);
  }
  slab(69,-58,58,16,'787276',.038);
  for(let x=26;x<99;x+=9)mark(x,-58,5,.31,'d9b267');
  // Inset shoulder drains and flush amber reflectors along the access road.
  for(let z=-179;z<181;z+=8)for(const side of [-1,1]){
    if(Math.abs(z-65)<8||Math.abs(z+58)<9||Math.abs(z-128)<7)continue;
    const x=side*10.35;
    box(x,.08,z,.56,.068,7.9,'696567');
    box(x,.15,z,.31,.01,1.6,'343944',1);
    for(let j=-3;j<=3;j++)box(x,.16,z+j*.20,.32,.021,.042,'818181',1);
    box(x-side*.88,.116,z+.24,.118,.04,.32,'eca74f',3);
  }
  // Administration and mission control. Open avenues provide combat lanes.
  office(-53,111,47,19,11.0,'OPS');
  office(54,108,43,22,10.5,'ADMIN');
  office(-50,35,34,21,13.9,'CONTROL');
  office(47,12,33,24,10.5,'COMMS');
  office(-126,31,52,21,9.4,'DEPOT');
  office(-114,103,26,29,10.7,'CREW');
  office(-135,-6,32,13,6.5,'STORE');
  office(-53,-29,31,12,6.5,'ENERGY');
  // Tall control cab with panoramic windows and an external stair core.
  office(81,42,13,13,17.3,'TOWER');
  box(81,18.1,42,17.6,3.9,17.6,navy,1);
  windowBand(81,42,17.6,17.6,19.05,1.85);
  box(81,22.0,42,18.3,.55,18.3,roof);
  rod([81,22.55,42],[81,25.6,42],.13,trim,1,.07,7);
  ball([81,25.6,42],.25,'ffb87d',3);
  structure(81,42,17.6,17.6,22.55);
  // Cargo staging stands, north of the taxi spur.
  slab(42,-83,48,24,'8b8383',.028);
  for(let x of [29,55]){
    mark(x,-83,.22,18,'d8c18d');
    mark(x,-74,16,.22,'d8c18d');
    transport(x,-83,x===29?.96:.78);
  }
  // Western maintenance hangars and north-side service annexes.
  hangar(-133,-102,42,41,14.5,'HANGAR 1');
  hangar(-65,-112,43,44,15.3,'HANGAR 2');
  hangar(-131,-159,51,34,13.8,'HANGAR 3');
  office(-57,-168,40,19,6.9,'REPAIR');
  for(let x of [-169,-160,-151])container(x,-36,7,3.4,'7e6a56');
  for(let x of [-166,-154,-142])container(x,-29,9,3.5,'787d83');
  // Fuel yard at the northeast. The tanks and pipe racks break line of sight.
  slab(55,-135,62,55,'958c86');
  for(let x of [40,60,78])for(let z of [-119,-145])tank(x,z,6.2,10.4);
  for(let x of [31,87])for(let z of [-150,-109])box(x,0,z,.35,3.2,.35,navy);
  for(let z of [-150,-109]){
    rod([31,3.0,z],[87,3.0,z],.40,'a4a5a1',1);
    for(let x of [40,60,78])rod([x,3,z],[x,3,z+(z<-130?5:-10)],.28,'747983',1);
  }
  for(let x of [26,88])guardrail(x,-135,55,false);
  for(let z of [-162,-108])guardrail(55,z,61,true);
  // Circular radar station near the northern apron. Distinctive dish landmark.
  const X=-13,Z=-157;
  rod([X,0,Z],[X,3,Z],5.2,'767b81',1,4.0,16);
  rod([X,3,Z],[X,18,Z],1.0,'7f878d',1,.7,12);
  rod([X,17.5,Z],[X,19,Z],3.3,'a8a49a',1,2.2,12);
  const dishCenter=[X,20.1,Z], normal=unit([.21,.52,.82]);
  const u=unit(cross(normal,[0,1,0])),v=cross(normal,u);
  const dish=(r,a)=>add(dishCenter,add(mul(normal,1.9*(r/6)**2),add(mul(u,r*Math.cos(a)),mul(v,r*Math.sin(a)))));
  for(let i=0;i<5;i++)for(let j=0;j<24;j++){
    let a=j*tau/24,b=(j+1)*tau/24,r=i*1.2,R=r+1.2;
    quad(dish(r,a),dish(R,a),dish(R,b),dish(r,b),j%2?'9ba29f':'adb0a7',1);
    if(i===4)rod(dish(R,a),dish(R,b),.12,navy,1,.12,5);
  }
  const focus=add(dishCenter,mul(normal,4.1));
  for(let i=0;i<3;i++)rod(dish(5.6,i*tau/3),focus,.11,'747d83',1);
  ball(focus,.38,'d1b997',1);
  structure(X,Z,10.5,10.5,19.0);
  // Two landing pads, room for aerial engagements over the central apron.
  for(let [x,z] of [[-21,-91],[44,-30]]){
    slab(x,z,25,25,'77747b');
    for(let i=0;i<48;i++){
      const a=i*tau/48,b=(i+1)*tau/48,r=10.4,R=10.8;
      const pt=(rad,angle)=>[x+rad*Math.cos(angle),.107,z+rad*Math.sin(angle)];
      quad(pt(r,b),pt(R,b),pt(R,a),pt(r,a),'d6bd8b');
    }
    mark(x-3,z,.9,9,'e1cfa8');mark(x+3,z,.9,9,'e1cfa8');mark(x,z,6,.9,'e1cfa8');
  }
  // Desiccated landscape in bounded planting beds, and perimeter illumination.
  for(const [x,z,w,d] of [[-52,87,36,7],[53,87,32,7],[-42,9,23,8],[-125,58,45,7],[-119,140,45,6],[48,145,36,7],[-49,145,33,7],[-166,3,8,36],[83,26,7,42]])planting(x,z,w,d);
  for(let z=-175;z<180;z+=24)lamp(-13,z,6.4);
  for(let x=-168;x<96;x+=28)lamp(x,72,6.5);
  // A low service perimeter, with repeated panels silhouetted by the sunset.
  for(let a=-186;a<187;a+=12)for(let side of [-1,1]){
    box(a,.06,side*190,11.6,.44,.55,slate);
    box(side*190,.06,a,.55,.44,11.6,slate);
    box(a,.48,side*190,.18,2.2,.18,navy);
    box(side*190,.48,a,.18,2.2,.18,navy);
    box(a,.62,side*190,11.5,.09,.08,navy);
    box(a,2.50,side*190,11.5,.09,.08,navy);
    box(side*190,.62,a,.08,.09,11.5,navy);
    box(side*190,2.50,a,.08,.09,11.5,navy);
  }
  ridges();
  const batch=upload(gl.STATIC_DRAW);seed=savedSeed;
  return {batch,solids,depth:bakeSun(batch,false),site:bakeSite(solids)};
}
const stageOrder=['base','city','space'];
const stageNames=['Cinder Basin','City','Jovian Intercept'];
let campaignProgress=0,campaignCleared=0,returnTimer=null;
function nextStage(){return stageOrder[(stageOrder.indexOf(currentLevel)+1)%stageOrder.length]}
function nextStageLabel(){return 'Next mission · '+stageNames[stageOrder.indexOf(nextStage())]+' →'}
function scheduleCampaignReturn(){
  clearTimeout(returnTimer);
  if(!isSpace() || mode!=='win' || (linked.socket && (!linked.playing || linked.kind!=='coop' || linked.seat!==0)))return;
  returnTimer=setTimeout(()=>{
    if(isSpace() && mode==='win')continueMission();
  },5000);
}
// A clear bit for each mission permits freely playing maps out of order
// without falsely crediting earlier missions. Migrate old sequential saves.
function readCampaign(){
  try{
    const saved=localStorage.getItem('iron-meridian.campaign.v2');
    if(saved!==null){const mask=Number(saved);if(Number.isInteger(mask)&&mask>=0&&mask<=7)return mask;}
    const old=Number(localStorage.getItem('iron-meridian.campaign.v1'));
    const completed=Number.isInteger(old)?clamp(old,0,3):0;
    return (1<<completed)-1;
  }catch{return 0;}
}
function updateCampaignProgress(){
  campaignProgress=0;
  while(campaignProgress<3&&(campaignCleared&(1<<campaignProgress)))campaignProgress++;
}
function missionVictory(){
  return campaignCleared===7?'CAMPAIGN COMPLETE':levels[currentLevel].victory;
}
function syncCampaign(){
  const stage=stageOrder.indexOf(currentLevel);
  const sel=$('level');sel.value=currentLevel;
  for(const option of Array.from(sel.options||[])){
    const index=stageOrder.indexOf(option.value);
    option.disabled=false;
    option.textContent=(index+1)+' · '+stageNames[index]+((campaignCleared&(1<<index))?' ✓':'');
  }
  $('progress').textContent=campaignProgress===3?'CAMPAIGN COMPLETE':'CAMPAIGN '+(stage+1)+' / 3';
  $('lift').textContent=isSpace()?'Thrust up':'Jump / lift';$('hover').textContent=isSpace()?'Thrust down':'Hover';
  $('nextMission').hidden=mode==='play';
  $('nextMission').textContent=mode==='win'?nextStageLabel():'Retry mission';
}
function changeLevel(name,internal=false){
  if((session&&!internal)||!stageOrder.includes(name)){$('level').value=currentLevel;return false;}
  const base=name==='base',space=name==='space';
  levelLighting(base,space);
  if(base&&!baseWorld)baseWorld=buildBase();
  if(base)titanAssets();
  if(space&&!spaceWorld)spaceWorld=buildSpace();
  if(space)spaceMeshes();
  buildings=space?[]:base?baseWorld.solids:cityBuildings;
  gl.activeTexture(gl.TEXTURE0+6);
  gl.bindTexture(gl.TEXTURE_2D,base?baseWorld.site:citySite);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D,base?baseWorld.depth:cityDepth);
  gl.activeTexture(gl.TEXTURE0);
  currentLevel=name;$('level').value=name;$('mission').textContent=levels[name].mission;
  reset();
  if(space)setWeapon(1);
  lastRefresh=-1;lastAlert='';paused=false;$('panel').hidden=true;
  syncCampaign();return true;
}
function recordMissionClear(){
  const stage=stageOrder.indexOf(currentLevel);
  campaignCleared|=1<<stage;updateCampaignProgress();
  try{localStorage.setItem('iron-meridian.campaign.v2',String(campaignCleared));localStorage.setItem('iron-meridian.campaign.v1',String(campaignProgress));}catch{}
}
function completeMission(){
  if(linked.room){
    if(linked.kind==='coop' && linked.seat===0 && mode==='play'){
      sendWorld();mode='win';relay({type:'finish',win:true});
    }
    return;
  }
  if(mode!=='play')return;
  recordMissionClear();
  mode='win';clearLocks();missiles=[];bolts=[];threat='';tell(missionVictory());syncCampaign();scheduleCampaignReturn();
}
function continueMission(){
  if(linked.room){
    if(mode!=='play' && linked.seat===0) {
      clearTimeout(returnTimer);
      relay({type:'replay',level:linked.kind==='coop' && mode==='win'?nextStage():currentLevel});
    }
    return;
  }
  if(mode==='play')return;
  if(mode==='win'){chooser.open=false;changeLevel(nextStage(),true);}
  else {reset();if(isSpace())setWeapon(1);syncCampaign();}
}

// Relative to the seated eye position, in metres. Grabs and rendering share these centres.
const homes = {left: [-.20, -.32, -.29], right: [.20, -.32, -.29]};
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
const graphite='202325', gunmetal='444749', piston='9fa2a0', ivory='9d9e94', safety='c98937';
// Mechanical collars on the seat-mounted hardware.
function collar(a,b,at,width,radius,tint,material=1){
  let half=width/len(sub(a,b))*.5;
  rod(mix(a,b,at-half),mix(a,b,at+half),radius,tint,material,radius,10);
}
// An open, panoramic seat. Panel dimensions are in metres and each glass
// surface and its matching frame share a local coordinate system.
const monitors = [
  {center:[0,-.319,-.795], width:.462, height:.31, yaw:0, pitch:-.20, region:[0,0,640,440]},
  ...[-1,1].map(side=>({
    center:[side*.376,-.359,-.767],width:.215,height:.157,
    yaw:-side*.37,pitch:-.30,region:[648,side<0?0:264,376,248]
  }))
];
const glass=[];
function makeMonitor({center,width,height,yaw,pitch,region}){
  const pose=mat(trans(center),mat(rot(yaw,'y'),rot(pitch,'x')));
  const first=mesh.length;
  const halfW=width/2,halfH=height/2;
  const [u,v,du,dv]=region;
  const caseColor='535e66';
  plate(0,-halfH-.041,-.061,width+.070,height+.075,.071,'202733');
  for(const side of [-1,1]){
    const x=side*(halfW+.026);
    box(x,-halfH-.019,-.017,.014,height+.042,.021,'65727c',1);
    for(let j=0;j<5;j++)box(x,halfH-.029-j*.009,-.005,.014,.004,.009,'111822',1);
    const badge=side*(halfW-.04);
    box(badge,halfH+.021,-.012,.061,.009,.014,'0a1015',1);
    for(let j=0;j<4;j++)box(badge-.021+j*.014,halfH+.023,.003,.008,.003,.003,j===0?'e3af5a':'80beb8',3);
  }
  plate(0,-halfH-.025,-.04,width+.048,height+.05,.064,caseColor);
  plate(0,-halfH-.010,-.013,width+.020,height+.020,.018,'17171e');
  for(const side of [-1,1]){
    const x=side*(halfW+.015);
    box(x,-halfH,.001,.012,height,.009,'45444a',1);
    for(const y of [-halfH+.006,halfH-.006]){
      rod([x,y,.003],[x,y,.011],.0045,'a2a0a1',1,.004,6);
      box(x,y-.0006,.0115,.005,.0012,.001,graphite);
    }
    box(0,side*(halfH+.014)-.005,.002,width+.01,.01,.012,'504f53',1);
    for(let i=0;i<4;i++){
      const keyX=side*(halfW-.019-i*.021);
      box(keyX,-halfH-.019,.009,.014,.008,.006,'1a1b22',1);
      box(keyX,-halfH-.016,.0125,.006,.0016,.001,'918ba7',3);
    }
    const hinge=[side*(halfW+.023),-halfH*.61,-.033];
    rod(hinge,add(hinge,[side*.014,0,0]),.021,gunmetal,1,.021,12);
  }
  for (const side of [-1,1]) {
    box(side*(halfW+.014),halfH*.28,.007,.004,height*.155,.003,'aca0ff',3);
  }
  box(0,-halfH-.018,.009,width*.21,.004,.006,yaw===0?'ef6e52':'9e9add',3);
  for(let k=first;k<mesh.length;k+=10){
    const xyz=point(pose,mesh.slice(k,k+3));
    const normal=point(pose,mesh.slice(k+3,k+6),0);
    for(let i=0;i<3;i++){
      mesh[k+i]=xyz[i];
      mesh[k+i+3]=normal[i];
    }
  }
  for(const [a,b] of [[0,0],[0,1],[1,1],[0,0],[1,1],[1,0]]){
    glass.push(...point(pose,[(a-.5)*width,(.5-b)*height,0]),
      (u+1+a*(du-2))/1024,(v+1+b*(dv-2))/512);
  }
}
for(const screen of monitors)makeMonitor(screen);
// Open suspension pod. The rails turn up on either side of the pilot,
// leaving a clear sightline between the console, footrests and seat.
const porcelain='bec4cb', carbon='1b202c', alloy='515666', trim='84bfc8';
function ribbon(curve,from,to,width,depth,paint,style=1,segments=14){
  let previous;
  for(let i=0;i<=segments;i++){
    const t=from+(to-from)*i/segments;
    const center=curve(t);
    const tangent=unit(sub(curve(t+.001),curve(t-.001)));
    const lateral=mul(unit(cross(tangent,[0,1,0])),width/2);
    const up=mul(unit(cross(lateral,tangent)),depth/2);
    const ring=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>add(center,add(mul(lateral,a),mul(up,b))));
    if(previous){
      for(let j=0;j<4;j++){
        const k=(j+1)%4;
        quad(previous[j],ring[j],ring[k],previous[k],paint,style);
      }
    }else quad(...ring,paint,style);
    previous=ring;
  }
  quad(...previous.reverse(),paint,style);
}
for(const side of [-1,1]){
  // One curved spar supports each wing display. The illuminated strip
  // follows the inner edge, clear of the instrument faces.
  const rail=t=>[
    side*(.38+.25*Math.sin(t*pi*.81)-.19*t),
    -.49-.125*Math.sin(pi*t)+.045*t,
    -.775+1.01*t
  ];
  ribbon(rail,0,1,.067,.078,carbon);
  for(let k=0;k<5;k++){
    const panel=t=>add(rail(t),[side*.009,.041,0]);
    ribbon(panel,k/5+.006,(k+1)/5-.006,.065,.016,porcelain,1,6);
  }
  ribbon(t=>add(rail(t),[-side*.029,.04,0]),.015,.97,.009,.011,trim,3);
  const hinge=rail(0);
  rod(hinge,[side*.38,-.419,-.79],.022,alloy,1,.025,10);
  rod([side*.23,-.417,-.819],[side*.297,-.405,-.808],.021,alloy,1,.021,10);
  // A lateral joint runs from the outer rail to the adjustable grip.
  rod(rail(.48),[side*.323,-.497,-.305],.035,alloy,1,.046,10);
  plate(side*.331,-.546,-.225,.138,.096,.394,carbon);
  plate(side*.331,-.457,-.254,.128,.018,.31,porcelain);
  plate(side*.309,-.446,-.319,.087,.016,.118,graphite);
  for(let k=0;k<4;k++){
    box(side*.34,-.438,-.236+k*.031,.062,.012,.021,alloy,1);
    box(side*.34,-.425,-.236+k*.031,.026,.002,.008,k===0?'fca55b':trim,3);
  }
  // Split foot pedals float on two slim articulated links.
  const heel=[side*.139,-.783,-.508],toe=[side*.16,-.688,-.667];
  const knee=[side*.168,-.734,-.27];
  rod([side*.194,-.655,.064],knee,.024,carbon,1,.029,8);
  rod(knee,heel,.019,alloy,1,.025,8);
  collar(knee,heel,.52,.073,.021,piston);
  rod(add(heel,[-.065,0,0]),add(heel,[.065,0,0]),.021,gunmetal,1,.021,10);
  ribbon(t=>mix(heel,toe,t),0,1,.137,.023,alloy,1,1);
  for(let k=1;k<7;k++){
    const tread=add(mix(heel,toe,k/7),[0,.012,.006]);
    rod(add(tread,[-.056,0,0]),add(tread,[.056,0,0]),.006,carbon,1,.006,6);
  }
}
// Load-bearing instrument yoke, exposed hoses and a small under-panel switch bank.
for(const side of [-1,1]){
  const a=[side*.166,-.492,-.857],b=[side*.334,-.582,-.665];
  rod(a,b,.037,'242c35',1,.031,10);
  for(let i=1;i<=6;i++)collar(a,b,i*.11,.009,.038,i===1?'a4a7a1':'414c52');
  for(let k=0;k<3;k++){
    const cable=t=>[side*(.061+.239*t+.012*k),-.494-.074*Math.sin(pi*t)-.064*t-.011*k,-.841+.18*t];
    for(let j=0;j<8;j++)rod(cable(j/8),cable((j+1)/8),.007,k===0?'934f2b':'1c252b',1,.007,5);
  }
  const x=side*.382;
  plate(x,-.491,-.743,.183,.036,.061,'232b35');
  for(let k=0;k<5;k++){
    box(x-.065+k*.032,-.483,-.71,.023,.021,.008,'0c1116',1);
    box(x-.065+k*.032,-.469,-.705,.017,.003,.005,k===1?'f7a856':'8bbeb9',3);
  }
}
const shell=upload(gl.STATIC_DRAW);

// The aft bucket is only visible when looking around inside the headset.
armor(carbon,[[0,-.717,.067,.344,.31],[0,-.648,.059,.471,.436],[0,-.574,.045,.479,.453]],.24);
plate(0,-.59,.037,.393,.059,.378,'383742');
armor(alloy,[[0,-.66,.232,.443,.125],[0,-.194,.263,.475,.114],[0,.146,.303,.295,.09]]);
plate(0,-.205,.215,.251,.314,.088,'31313d');
for(const side of [-1,1]){
  const back=t=>[side*(.195+.094*Math.sin(t*pi)), -.634+.717*t, .175+.081*t];
  ribbon(back,0,1,.068,.073,porcelain);
  ribbon(t=>add(back(t),[0,0,-.044]),.04,.94,.011,.014,trim,3);
  rod([side*.22,-.612,.12],[side*.34,-.454,.235],.04,carbon,1,.05,10);
  for(let k=0;k<4;k++)plate(side*.097,-.507+k*.076,.197,.182,.069,.053,'383742');
}
const seatBucket=upload(gl.STATIC_DRAW);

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
// The controls and their pinch targets share the same seated reference.
const heightControl = $('heightControl');
const motionControl = $('motionControl');
const preferenceKey = 'iron-meridian.vr-comfort.v1';
let comfort = true;
let mounts;

function positionOrbs(cmBelowEyes) {
  for (const side of sides) {
    const orb = homes[side];
    orb[1] = -cmBelowEyes / 100;
    const root = [side === 'left' ? -.30 : .30, -.438, -.32];
    const joint = mix(root, orb, 1 - .032 / len(sub(orb, root)));
    rod(root, joint, .025, graphite, 1, .014);
    collar(root, joint, .24, .029, .030, gunmetal);
    collar(root, joint, .74, .014, .020, piston);
  }
  if (mounts) gl.deleteBuffer(mounts[0]);
  mounts = upload(gl.STATIC_DRAW);
  $('heightValue').textContent = cmBelowEyes + ' cm below eyes';
}

function configureVR() {
  let settings;
  try { settings = JSON.parse(localStorage.getItem(preferenceKey)); } catch {}
  const height = settings?.height;
  heightControl.value = Number.isInteger(height) && height >= 20 && height <= 42 ? height : 32;
  comfort = settings?.comfort !== false;
  motionControl.checked = comfort;
  positionOrbs(Number(heightControl.value));
  function save() {
    const value = {height:Number(heightControl.value), comfort};
    try { localStorage.setItem(preferenceKey, JSON.stringify(value)); } catch {}
  }
  heightControl.oninput = () => {
    positionOrbs(Number(heightControl.value));
    save();
  };
  motionControl.onchange = () => {
    comfort = motionControl.checked;
    save();
  };
}
configureVR();

function drawOrbs(cm,localEye){
  draw(mounts,cm,localEye);
  for(let [index,s] of sides.entries()){
    if(hands[s].pad)continue;
    const hand=hands[s],offset=hand.held?mul(hand.disp,.35):[0,0,0];
    const pos=add(homes[s],offset),model=mat(trans(pos),rot(hand.tilt,'z'));
    draw(spheres[hand.held?2:index],mat(cm,model),point(inv(model),localEye));
  }
}
// Render short non-musical Foley buffers once, outside the XR frame loop.
// Shape filtered noise, chassis resonances, pressure transients and echoes.
let audio,fxBus;
const clips={};
function makeSounds(ctx){
  makeMissileAlarm(ctx);
  const rate=24000;
  function sample(name,seconds,peak,build,echo=.08){
    const buffer=ctx.createBuffer(1,Math.ceil(seconds*rate),rate);
    const data=buffer.getChannelData(0);
    function layer(start,length,fn){
      const offset=Math.floor(start*rate), n=Math.min(data.length-offset,Math.ceil(length*rate));
      for(let i=0;i<n;i++){
        const t=i/rate;
        data[offset+i]+=fn(t)*Math.min(1,i/24,(n-i)/120);
      }
    }
    function noise(at,decay,gain,lo,hi){
      let high=0,low=0;
      const h=1-Math.exp(-tau*hi/rate),l=1-Math.exp(-tau*lo/rate);
      layer(at,decay*6,t=>{
        const v=2*Math.random()-1;
        high+=h*(v-high);low+=l*(v-low);
        return (high-low)*gain*Math.exp(-t/decay);
      });
    }
    function body(at,decay,gain,start,end=start,fall=.03){
      layer(at,decay*6,t=>gain*Math.exp(-t/decay)*
        Math.sin(tau*(end*t+(start-end)*fall*(1-Math.exp(-t/fall)))));
    }
    function steel(at,gain){
      noise(at,.025,gain*1.3,760,9900);
      for(const [f,d,g] of [[183,.09,.26],[361,.045,.19],[697,.14,.09],[1496,.077,.06],[2859,.041,.05]])
        body(at,d,gain*g,f);
    }
    build(noise,body,steel);
    let max=.001;
    for(let i=0;i<data.length;i++){
      if(i>1640)data[i]+=echo*(data[i-1640]+.65*(i>2631?data[i-2631]:0));
      data[i]=Math.tanh(data[i])*Math.min(1,(data.length-i)/700);
      max=Math.max(max,Math.abs(data[i]));
    }
    for(let i=0;i<data.length;i++)data[i]*=peak/max;
    if(name==='jet'){
      for(let i=0;i<rate*.045;i++)data[i]*=i/(rate*.045);
    }
    clips[name]=buffer;
  }
  sample('beam',.69,.36,(noise,body,steel)=>{
    steel(0,.4);noise(.006,.059,.98,2400,10800);
    body(.007,.056,.51,2870,162,.022);body(.01,.11,.57,188,53,.036);
    noise(.025,.13,1.4,160,1300);noise(.13,.065,.31,1400,5600);
  },.19);
  sample('strike',.8,.52,(noise,body,steel)=>{
    steel(0,1.35);noise(0,.105,2.7,80,850);body(.003,.095,.59,230,62);
    for(let i=0;i<8;i++)steel(.045+Math.random()*.28,.18*(1-i/10));
  },.12);
  sample('blast',2.45,.56,(noise,body,steel)=>{
    noise(0,.045,1.85,300,10000);body(.003,.19,.91,146,37,.04);
    noise(.008,.31,4.7,54,880);noise(.034,.44,7.4,24,138);
    for(let i=0;i<9;i++){
      const at=.08+Math.random()*.65;
      noise(at,.07,1.5-at,130,2700);steel(at,.28);
    }
    noise(.24,.41,1.4,100,480);
  },.24);
  sample('servo',.48,.2,(noise,body,steel)=>{
    noise(0,.094,.75,700,6300);body(0,.067,.16,210,640,.046);steel(.142,.67);
  });
  sample('stride',.59,.31,(noise,body,steel)=>{
    noise(0,.084,2.7,50,485);body(.004,.094,.65,111,43);
    steel(.027,.46);steel(.081,.17);noise(.11,.071,.29,1200,5800);
  });
  sample('jet',.86,.24,(noise,body)=>{
    noise(0,.26,3.3,32,462);noise(.025,.17,.53,660,3500);
    body(.003,.13,.19,76,124,.1);
  });
}
// Paired, band-limited warning bursts from a small panel transducer.
// Every launch has the same timbre. Only threat direction and urgency change.
function makeMissileAlarm(ctx){
  const rate=24000;
  const clip=ctx.createBuffer(1,Math.round(rate*.24),rate);
  const samples=clip.getChannelData(0);
  for(const start of [0,.104]){
    const length=start===0 ? .078 : .105;
    let phase=0,low=0,band=0;
    for(let i=0;i<length*rate;i++){
      const t=i/rate;
      const envelope=Math.min(1,t/.004,(length-t)/.012);
      const freq=985+345*Math.exp(-t/.029)+28*Math.sin(tau*32*t);
      phase+=tau*freq/rate;
      const pulse=Math.tanh(2.2*Math.sin(phase)+.34*Math.sin(phase*2.04));
      low+=.58*(pulse-low);band+=.105*(low-band);
      const grit=(Math.random()-.5)*.15*Math.exp(-t/.012);
      samples[Math.round(start*rate)+i]=(.114*(low-band)+.042*Math.sin(phase*.51)+grit)*envelope;
    }
  }
  for(let i=514;i<samples.length;i++)samples[i]+=.113*samples[i-514];
  clips.missile=clip;
}
function inboundAlert(missile){
  if(!audio||audio.state!=='running'||!clips.missile)return;
  const source=audio.createBufferSource();
  source.buffer=clips.missile;
  if(audio.createStereoPanner){
    const pan=audio.createStereoPanner();
    const direction=unit(sub(missile.pos,eyePos()));
    pan.pan.value=.54*dot(direction,point(basis(),headRight,0));
    source.connect(pan);pan.connect(audio.destination);
  }else source.connect(audio.destination);
  source.start();
}
function updateWarning(locking,dt){
  const ramming=isSpace()&&enemies.some(e=>e.drone&&e.hp>0&&(e.phase==='charge'||e.phase==='windup')&&len(sub(e.pos,eyePos()))<85);
  const warning=ramming?'SWARM INBOUND':missiles.length?'MISSILE INBOUND':enemies.some(e=>e.titan&&e.hp>0&&e.windup>0)?'TITAN STOMP - LIFT':locking?'ENEMY LOCK':'';
  if(warning!==threat)alertClock=0;
  threat=warning;
  alertClock-=dt;
  if(!threat)return;
  if(!missiles.length){
    if(alertClock<=0){beep(ramming?810:485,ramming?1180:665,.14);alertClock=ramming?.48:.82}
    return;
  }
  let priority,soonest=Infinity;
  for(const m of missiles){
    const delta=sub(eyePos(),m.pos),range=len(delta);
    const closing=dot(sub(mul(m.dir,m.speed||23),p.vel),unit(delta));
    const eta=Math.max(0,range-2.3)/Math.max(1,closing);
    if(eta<soonest){priority=m;soonest=eta}
  }
  // Accelerate as a missile approaches. Keep successive bursts separate.
  const period=.25+.30*clamp((soonest-.38)/2.75,0,1);
  if(alertClock<=0){inboundAlert(priority);alertClock=period}
  else alertClock=Math.min(alertClock,period);
}

function wake(){
  try{
    if(!audio){
      audio=new AudioContext();
      fxBus=audio.createDynamicsCompressor();
      fxBus.threshold.value=-12;fxBus.ratio.value=5;
      fxBus.attack.value=.004;fxBus.release.value=.16;
      fxBus.connect(audio.destination);
      makeSounds(audio);
    }
    if(audio.state==='suspended')audio.resume().catch(()=>{});
  }catch{}
}
let headRight=[1,0,0],strideDistance=0,stepSide=1,jetTime=0;
function sound(name,at=null,level=1,pan=0){
  if(!audio||audio.state!=='running'||!clips[name])return;
  const source=audio.createBufferSource(),volume=audio.createGain();
  source.buffer=clips[name];
  source.playbackRate.value=.93+.14*Math.random();
  let delay=0;
  if(at){
    const v=sub(at,eyePos()),distance=len(v);
    pan=.83*dot(unit(v),point(basis(),headRight,0));
    level/=1+distance/85;
    delay=isSpace()?0:Math.min(.4,distance/343);
  }
  volume.gain.value=level*(threat ? .55 : 1);
  source.connect(volume);
  if(audio.createStereoPanner){
    const balance=audio.createStereoPanner();
    balance.pan.value=clamp(pan,-1,1);
    volume.connect(balance);balance.connect(fxBus);
  }else volume.connect(fxBus);
  source.start(audio.currentTime+delay);
}
function driveSound(dt,before,airborne){
  if(isSpace()){
    if(len(p.vel)>1&&t>=jetTime){sound('jet',null,.23+Math.min(.4,len(p.vel)/75));jetTime=t+.46;}
    return;
  }
  const distance=Math.hypot(p.pos[0]-before[0],p.pos[2]-before[2]);
  const inAir=p.pos[1]>ground()+.12;
  if(inAir){
    strideDistance=0;
    if(!airborne||t>=jetTime){
      sound('jet',null,airborne ? .32+Math.min(.38,len(p.vel)/36) : 1);
      jetTime=t+.36;
    }
  }else if(airborne){
    sound('stride',null,1.6);strideDistance=0;
  }else if(distance>.001){
    strideDistance+=distance;
    if(strideDistance>4.9){
      strideDistance-=4.9;stepSide*=-1;
      sound('stride',null,.86,stepSide*.22);
    }
  }
}
function beep(f,end,dur=.12,delay=0,vol=.065){if(!audio||audio.state!=='running')return;let o=audio.createOscillator(),g=audio.createGain(),now=audio.currentTime+delay;o.frequency.setValueAtTime(f,now);o.frequency.exponentialRampToValueAtTime(end,now+dur);g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(vol,now+.012);g.gain.exponentialRampToValueAtTime(.0001,now+dur);o.connect(g);g.connect(audio.destination);o.start(now);o.stop(now+dur+.01)}
let p,enemies,missiles,beams,bolts,shockwaves,t,active,mode,fireCD,meleeCD,alertClock,threat,flatHover,rollTimer,rollSide,flatPunch,msg='',msgUntil=0,keys={},stick=[0,0],drag=null,session=null,ref=null,layer=null,seat=null,last=0,calibrated=false,paused=false;
// Shared weapon behavior for the cockpit's physical hand menu and the flat HUD.
const weapons=[
  {id:'beam',name:'BEAM',title:'BEAM RIFLE',kind:'ranged',cd:.26,damage:1,tint:'9fffe7'},
  {id:'pulse',name:'PULSE',title:'PULSE BLASTER',kind:'ranged',cd:.56,damage:2,tint:'ffc577'},
  {id:'blade',name:'BLADE',title:'ARC BLADE',kind:'melee',cd:.52,damage:4,tint:'b5baff'},
  {id:'fists',name:'FISTS',title:'IMPACT FISTS',kind:'melee',cd:.48,damage:3,tint:'ffe2a9'}
];
let weaponIndex=0,flatSwingSide='left';
const selectedWeapon=()=>weapons[weaponIndex];
const menu={z:-.440,y:-.278,w:.392,h:.085};
function setWeapon(index){
  if(index<0||index>=weapons.length||!Number.isInteger(index))return;
  weaponIndex=index;clearLocks();
  for(const hand of Object.values(hands)){hand.gun=0;hand.prevArm=null;hand.prevBlade=null;}
  document.querySelectorAll('[data-weapon]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.weapon===weapons[index].id)));
  if($('attack'))$('attack').textContent=weapons[index].kind==='melee'?'Swing':'Fire';
  beep(610,790,.085,0,.032);
}
function freshHand(){return {held:false,turnLatched:false,j:null,pad:null,disp:[0,0,0],tilt:0,gun:0,prev:null,resetPinch:false,prevArm:null,prevBlade:null,menuHover:-1,menuLatch:false,menuUntil:0}}
let hands={left:freshHand(),right:freshHand()};
function release(){clearLocks();hands={left:freshHand(),right:freshHand()};keys={};stick=[0,0];drag=null;$('knob').style.transform=''}
function reset(){
  clearTimeout(returnTimer);returnTimer=null;
  particles.length=0;burstBatch=null;strideDistance=jetTime=0;
  p={pos:levels[currentLevel].spawn.slice(),vel:[0,0,0],yaw:0,pitch:0,bank:0,hp:100};// Keep all candidate spawn positions reserved during debris generation.
  const contacts=levels[currentLevel].contacts;
  enemies=(isSpace()?contacts.filter((c,i)=>c[3]==='ship'||i<swarm.opening):contacts).map(([x,z,y,type],i)=>{
    if(type==='drone')return makeDroneContact([x,y,z],i,swarm.firstAttack+Math.floor(i/4)*1.5+(i%4)*.22);
    if(type==='ship')return makeCarrier([x,y,z],i);
    const titan=type==='titan',maxHP=titan?28:3;
    return {pos:[x,y,z],home:y,titan,hp:maxHP,maxHP,cd:titan?6:3+i*.8,lock:0,id:i,vel:[0,0,0],yaw:Math.atan2(p.pos[0]-x,p.pos[2]-z),bank:0,gait:0,dodgeSide:i%2?1:-1,nextDodge:1.2+i*.54,dashUntil:0,stompCD:4,windup:0};
  });
  carrierReserve=isSpace()?swarm.reserve:0;shipLaunchAt=swarm.interval;
  nextDiveAt=swarm.firstAttack;ramGrace=0;swarmStart=null;
  missiles=[];beams=[];bolts=[];shockwaves=[];t=0;active=false;mode='play';fireCD=0;meleeCD={left:0,right:0};threat='';alertClock=0;flatHover=isSpace();rollTimer=flatPunch=0;rollSide=1;msgUntil=0;release()}
function tell(s){msg=s;msgUntil=t+1.5}
function blocked(v,r=0){if(isSpace())return spaceWorld.solids.some(b=>len(sub(v,b.pos))<b.r+r);return buildings.some(([x,z,w,d,h])=>Math.abs(v[0]-x)<w/2+r&&Math.abs(v[2]-z)<d/2+r&&v[1]<h-.05)}
function ground(){if(isSpace())return -spaceBounds[1];let h=0;for(let [x,z,w,d,H] of buildings)if(Math.abs(p.pos[0]-x)<w/2+1.2&&Math.abs(p.pos[2]-z)<d/2+1.2&&p.pos[1]>=H-.07)h=Math.max(h,H);return h}
function rayBox(o,d,b,limit){let [x,z,w,dep,h]=b,lo=0,hi=limit;for(let [i,mn,mx] of [[0,x-w/2,x+w/2],[1,0,h],[2,z-dep/2,z+dep/2]]){if(Math.abs(d[i])<.00001){if(o[i]<mn||o[i]>mx)return Infinity;continue}let a=(mn-o[i])/d[i],c=(mx-o[i])/d[i];lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c));if(lo>hi)return Infinity}return lo}
function cover(o,d,dist){
  let min=dist;
  if(isSpace()){
    for(const b of spaceWorld.solids){
      const q=sub(o,b.pos),v=dot(q,d),c=dot(q,q)-b.r*b.r,disc=v*v-c;
      if(disc<0||-v+Math.sqrt(disc)<0)continue;
      const at=Math.max(0,-v-Math.sqrt(disc));if(at<min)min=at;
    }
  }else for(let b of buildings)min=Math.min(min,rayBox(o,d,b,min));
  return min;
}
// One XR metre is one metre in the city. The ninefold reach belongs
// only to the mech's external manipulators, never to the headset or seat.
const seatHeight=10.5,armScale=9;
const target=e=>add(e.pos,[0,e.drone||e.ship?0:e.titan?24:4.8,0]);
function nearestPilot(pos){
  const peer=linked.peer;
  if(linked.playing && linked.kind==='coop' && peer && len(sub(peer.pos,pos))<len(sub(p.pos,pos)))return peer;
  return p;
}
function pilotEye(pilot){return pilot===p?eyePos():add(pilot.pos,[0,pilot.eye,0]);}
const eyePos=()=>add(p.pos,[0,session?seatHeight:6,0]);
const basis=()=>mat(rot(p.yaw,'y'),rot(p.bank,'z'));
const world=v=>add(eyePos(),point(basis(),v,0));
const armWorld=v=>world(mul(v,armScale));
function hurt(e,n,pointOfHit=target(e),weapon=selectedWeapon()){
  if(linked.playing && (linked.kind==='vs' || linked.seat===1)){
    relay({type:'impact',id:e.id,at:pointOfHit,weapon:weapon.id,splash:n===1 && weapon.id==='pulse'});
    burst(pointOfHit,false,false,.6);
    return;
  }
  if(e.hp<=0)return;
  e.hp=Math.max(0,e.hp-n);
  const destroyed=e.hp===0;
  if(destroyed){
    pulseLocks=pulseLocks.filter(other=>other!==e);
    if(e===beamLock)beamLock=pulseLocks[0]||null;
  }
  const center=destroyed?target(e):pointOfHit;
  burst(center,destroyed,false,e.ship?(destroyed?4.5:1.7):e.drone?.60:e.titan?(destroyed?3.1:1.6):1);
  sound(destroyed?'blast':'strike',center,e.ship?1.6:e.drone?.48:e.titan?1.4:1);
  if(e.titan&&destroyed){e.windup=0;shockwaves=[];for(const offset of [[-9,28,0],[9,28,0],[0,10,0]])burst(add(e.pos,offset),true,false,1.25);}
  if(e.ship&&destroyed){
    carrierReserve=0;
    for(const at of [[-19,0,-14],[19,0,-14],[0,13,13],[0,-9,-30]])burst(add(e.pos,point(enemyBasis(e),at,0)),true,false,2);
  }
  tell(e.ship?(destroyed?'ARK DESTROYED':'ARK ARMOR '+Math.round(e.hp/e.maxHP*100)+'%'):e.titan?(destroyed?'TITAN DESTROYED':'TITAN ARMOR '+Math.round(e.hp/e.maxHP*100)+'%'):(destroyed?'CONTACT DOWN':'HIT'));
  if(enemies.every(a=>a.hp<=0))completeMission();
}
// The beam tracks an enemy, never the camera. Use the same world-space
// firing solution for the two eyes, the finger guide and the shot.
const beamRange=220, hitRadius=2.8;
const combatRange=()=>isSpace()?295:beamRange;
const acquireAngle=14*pi/180, releaseAngle=20*pi/180;
let beamLock=null,pulseLocks=[];
const pulseLimit=4;
function clearLocks(){beamLock=null;pulseLocks=[]}
function locked(e){return e===beamLock||pulseLocks.includes(e)}

// The Titan is composed of broad torso, shoulders and legs. Its collision
// shape follows its actual proportions, not the normal scout's hit sphere.
const titanVolumes=[
  [[0,23,0],[9.1,9.4,5.9]],[[0,34.2,1.0],[4.2,4.7,4.3]],
  ...[-1,1].flatMap(k=>[
    [[k*10.6,28.2,0],[5.5,5.9,5.5]],[[k*12.4,19.8,1.0],[4.0,6.4,4.5]],
    [[k*5.4,10.5,0],[4.0,9.35,4.1]],[[k*5.6,2.0,1.7],[4.3,2.2,6.0]]
  ])
];
const regularVolumes=[[[0,4.8,0],[hitRadius,hitRadius,hitRadius]]];
const shipVolumes=[[[0,0,-3],[23,19,32]],[[0,0,24],[15,12,21]],[[0,0,-30],[13,10,15]]];
const droneVolumes=[[[0,0,0],[1.55,.95,2.48]]];
const volumes=e=>e.drone?droneVolumes:e.ship?shipVolumes:e.titan?titanVolumes:regularVolumes;
const enemyBasis=e=>mat(rot(e.yaw,'y'),mat(rot(e.pitch||0,'x'),rot(e.bank||0,'z')));
function localToEnemy(e,v){return point(inv(enemyBasis(e)),sub(v,e.pos),0)}
function firstMech(origin,dir,limit){
  let victim=null;
  for(const e of enemies){
    if(e.hp<=0)continue;
    // Quickly reject distant hulls before transforming a ray into each local frame.
    // All callers supply unit directions. Bound each hull about its base point.
    const radius=e.ship?48:e.titan?41:e.drone?2.5:8;
    const x=e.pos[0]-origin[0],y=e.pos[1]-origin[1],z=e.pos[2]-origin[2];
    const along=clamp(x*dir[0]+y*dir[1]+z*dir[2],0,limit);
    if((x-along*dir[0])**2+(y-along*dir[1])**2+(z-along*dir[2])**2>radius*radius)continue;
    const inverse=inv(enemyBasis(e)),o=point(inverse,sub(origin,e.pos),0),d=point(inverse,dir,0);
    for(const [center,radii] of volumes(e)){
      const u=sub(o,center).map((v,i)=>v/radii[i]),v=d.map((q,i)=>q/radii[i]);
      const a=dot(v,v),b=dot(u,v),c=dot(u,u)-1,disc=b*b-a*c;
      if(disc<0||a<1e-10)continue;
      const exit=(-b+Math.sqrt(disc))/a;if(exit<0)continue;
      const entry=Math.max(0,(-b-Math.sqrt(disc))/a);
      if(entry<limit){victim=e;limit=entry}
    }
  }
  return {victim,distance:limit};
}
function clearPath(from,to){
  const v=sub(to,from), distance=len(v);
  return cover(from,unit(v),distance)>=distance;
}
// Rank once per frame and stop testing occlusion once the salvo is full.
function acquireLocks(origin,dir,pulse){
  const candidates=[],range=combatRange();
  for(const e of enemies){
    if(e.hp<=0)continue;
    const center=target(e),delta=sub(center,origin),distance=len(delta);
    if(distance>range||distance<.01)continue;
    const ray=mul(delta,1/distance);
    const angle=Math.acos(clamp(dot(ray,dir),-1,1));
    const cone=e.ship?Math.min(.75,.20+Math.atan2(28,distance)):e.titan?Math.min(.66,.18+Math.atan2(12,distance)):e.drone?(e===beamLock?.44:.30):(e===beamLock?releaseAngle:acquireAngle);
    const width=pulse?((locked(e)?36:32)+(e.drone?10:0))*pi/180:cone+(e.titan&&e===beamLock?.08:0);
    if(angle>width)continue;
    const bias=e===beamLock?3:pulse&&locked(e)?1.5:0;
    const score=angle+(distance/range*(isSpace()?8:2)-bias)*pi/180-(e.drone&&e.phase==='charge'?.035:0);
    candidates.push({e,ray,distance,center,score});
  }
  candidates.sort((a,b)=>a.score-b.score);
  const hits=[];
  for(const {e,ray,distance,center} of candidates){
    if(cover(origin,ray,distance)<distance||session&&!clearPath(eyePos(),center))continue;
    if(firstMech(origin,ray,distance).victim!==e)continue;
    hits.push(e);
    if(hits.length===(pulse?pulseLimit:1))break;
  }
  beamLock=hits[0]||null;
  pulseLocks=pulse?hits:[];
}
function updateRifle(){
  const weapon=selectedWeapon(),hand=hands.right;
  if(weapon.kind==='melee'){
    clearLocks();
    if(!session&&keys.KeyF)flatMelee();
    return;
  }
  let origin,dir,firing;
  if(session){
    if(!hand.pad&&(!hand.j||hand.held||!hand.gun||hand.menuHover>=0||t<hand.menuUntil)){clearLocks();return}
    const axis=weaponWrist('right');
    origin=armWorld(add(armEnd('right'),mul(axis,.57)));
    dir=point(basis(),axis,0);
    firing=hand.pad?hand.pad.trigger:hand.gun>.075;
    if(!clearPath(eyePos(),origin)){clearLocks();return}
  }else{
    origin=eyePos();
    dir=point(mat(basis(),rot(p.pitch,'x')),[0,0,-1],0);
    firing=keys.KeyF;
  }
  acquireLocks(origin,dir,weapon.id==='pulse');
  if(firing)shoot(origin,beamLock?sub(target(beamLock),origin):dir,weapon);
}
function shoot(o,d,weapon=selectedWeapon()){
  if(fireCD>0||mode!=='play'||weapon.kind!=='ranged')return;
  d=unit(d);
  const view=mat(basis(),rot(p.pitch,'x'));
  if(weapon.id==='pulse'){
    // One cooldown per volley. Empty space still gets one straight shot.
    for(const guide of pulseLocks.length?pulseLocks:[null]){
      const dir=guide?unit(sub(target(guide),o)):d;
      bolts.push({pos:o.slice(),dir,life:isSpace()?2.65:2.25,guide,damage:weapon.damage});
    }
    transmitShot(o,add(o,mul(d,Math.min(40,cover(o,d,combatRange())))),true);
    sound('beam',null,1.0);
  }else{
    const {victim,distance}=firstMech(o,d,cover(o,d,combatRange()));
    const hit=add(o,mul(d,Math.max(.5,distance)));
    if(victim)hurt(victim,weapon.damage,hit);
    const muzzle=session?add(o,mul(d,Math.min(2,distance*.4))):add(o,point(view,[2.6,-1.05,-4.8],0));
    transmitShot(muzzle,hit,false);
    beams.push({a:muzzle,b:hit,life:.12,tint:weapon.tint});
    sound('beam');
  }
  fireCD=weapon.cd;
}
function moveBolts(dt){
  bolts=bolts.filter(b=>{
    if(mode!=='play'||(b.life-=dt)<=0)return false;
    // Soft target tracking makes the slower blaster usable against fast jets,
    // but a solid obstacle still intercepts every shot.
    if(b.guide&&b.guide.hp>0&&clearPath(b.pos,target(b.guide))){
      // Lead small crossing drones, especially when several turn away together.
      const delta=sub(target(b.guide),b.pos);
      const lead=b.guide.drone?Math.min(.36,len(delta)/145):0;
      const wanted=unit(lead?add(delta,mul(b.guide.vel,lead)):delta);
      const tracking=b.guide.drone?10:4.2;
      if(dot(wanted,b.dir)>.47)b.dir=unit(mix(b.dir,wanted,1-Math.exp(-tracking*dt)));
    }
    const distance=dt*(isSpace()?145:105),wall=cover(b.pos,b.dir,distance);
    const {victim,distance:hit}=firstMech(b.pos,b.dir,wall);
    if(victim){
      const at=add(b.pos,mul(b.dir,hit));hurt(victim,b.damage,at,weapons[1]);
      if(isSpace()){
        for(const e of enemies)if(e!==victim&&e.drone&&e.hp>0&&len(sub(e.pos,at))<7&&clearPath(at,e.pos))hurt(e,1,e.pos,weapons[1]);
        burst(at,false,false,1.1);
      }
      return false;
    }
    if(wall<distance-.001){burst(add(b.pos,mul(b.dir,wall)),false);return false}
    b.pos=add(b.pos,mul(b.dir,distance));return true;
  });
}
function sweepContact(a,b,e,extra=.85){
  const o=localToEnemy(e,a),d=point(inv(enemyBasis(e)),sub(b,a),0);
  for(const [center,radii] of volumes(e)){
    const u=sub(o,center).map((v,i)=>v/(radii[i]+extra));
    const v=d.map((q,i)=>q/(radii[i]+extra));
    const k=clamp(-dot(u,v)/(dot(v,v)||1),0,1);
    if(len(add(u,mul(v,k)))<1)return mix(a,b,k);
  }
  return null;
}
function sweep(a,b,e){return !!sweepContact(a,b,e)}
function melee(side,a,b,weapon=weapons[3]){
  if(meleeCD[side]>0||mode!=='play')return false;
  let connected=false;
  for(const e of enemies){
    if(e.hp<=0)continue;
    const at=sweepContact(a,b,e,weapon.id==='blade'?1.2:.85);
    if(!at||!clearPath(a,at))continue;
    hurt(e,weapon.damage,at,weapon);connected=true;
    if(!(isSpace()&&weapon.id==='blade'&&e.drone))break;
  }
  if(connected){meleeCD[side]=weapon.cd;fireCD=Math.max(fireCD,weapon.cd);sound('strike',null,.85);}
  return connected;
}
function flatMelee(quick=false){
  const weapon=quick?weapons[3]:selectedWeapon();
  if(weapon.kind!=='melee'||fireCD>0||mode!=='play')return;
  const side=weapon.id==='blade'?'right':'left',o=eyePos();
  flatSwingSide=side;flatPunch=.75;fireCD=weapon.cd;sound('servo');
  const dir=point(mat(basis(),rot(p.pitch,'x')),[0,0,-1],0),reach=weapon.id==='blade'?24:15;
  melee(side,add(o,mul(dir,1.5)),add(o,mul(dir,reach)),weapon);
}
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
// All controls share seat-space geometry with their drawn panels, in metres.
const missionTab={x:.261,y:menu.y,z:menu.z,w:.111,h:menu.h};
const missionPanel={x:0,y:-.041,z:-.455,w:.464,h:.348};
const missionBoxes=[[36,151,952,100],[36,263,952,100],[36,375,952,100],
                    [36,622,376,112],[432,622,556,112],[520,491,468,94],[36,491,468,94]];
const roomsChoice=stageOrder.length,exitChoice=roomsChoice+1;
let endingSession=null,exitError='';
const chooser={open:false,index:0,hover:-1,neutral:false,waitForLift:false};
let centerSticks=false;
// The same rectangles drive drawing, controller navigation and fingertip hit tests.
const vrLobby={page:'',focus:0,kind:'coop',map:'base',code:''};
function lobbyRow(y,h,labels,ids){
  const gap=12,w=(952-gap*(labels.length-1))/labels.length;
  return labels.map((label,i)=>({label,id:ids?ids[i]:label,x:36+i*(w+gap),y,w,h}));
}
const lobbyLayouts={
  setup:[
    ...lobbyRow(185,96,['Co-op','Versus'],['coop','vs']),
    ...lobbyRow(342,96,stageNames,stageOrder),
    ...lobbyRow(515,93,['Create room','Join by code'],['create','keyboard']),
    ...lobbyRow(638,88,['Back'],['back'])
  ],
  code:[
    ...['ABCDEFGH','JKLMNPQR','STUVWXYZ','23456789'].flatMap((row,i)=>lobbyRow(205+i*93,80,[...row])),
    ...lobbyRow(626,98,['Back','Delete','Join room'],['back','delete','join'])
  ],
  connected:lobbyRow(615,102,['Back','Leave room','Exit VR'],['back','leave','exit']),
  pending:lobbyRow(615,102,['Back','Cancel connection','Exit VR'],['back','leave','exit'])
};
function lobbyKeys(){
  if(linked.socket)return linked.room?lobbyLayouts.connected:lobbyLayouts.pending;
  return lobbyLayouts[vrLobby.page]||lobbyLayouts.setup;
}
function openVRLobby(page){
  vrLobby.page=page;vrLobby.focus=0;
  chooser.hover=-1;chooser.neutral=false;chooser.waitForLift=true;
}
function lobbyBack(){
  if(!linked.socket && vrLobby.page==='code')openVRLobby('setup');
  else if(!linked.socket){
    vrLobby.page='';chooser.index=roomsChoice;chooser.hover=-1;chooser.waitForLift=true;chooser.neutral=false;
  }else closeMissions(false);
}
function activateLobbyKey(id){
  if(id==='back'){lobbyBack();return}
  if(id==='exit'){exitVR();return}
  if(id==='leave'){
    disconnect('You left the room.',false);openVRLobby('setup');return;
  }
  if(linked.socket)return;
  if(id==='coop'||id==='vs')vrLobby.kind=id;
  else if(stageOrder.includes(id))vrLobby.map=id;
  else if(id==='keyboard'){roomStatus('');openVRLobby('code')}
  else if(id==='create')connectRoom({type:'create',kind:vrLobby.kind,level:vrLobby.map});
  else if(id==='delete')vrLobby.code=vrLobby.code.slice(0,-1);
  else if(id==='join'){
    if(vrLobby.code.length===6)connectRoom({type:'join',code:vrLobby.code});
    else roomStatus('Enter all six characters.');
  }else if(id.length===1 && vrLobby.code.length<6){
    vrLobby.code+=id;roomStatus('');
  }
  if(linked.socket){vrLobby.focus=0;chooser.hover=-1;chooser.waitForLift=true}
}
function controlVRLobby(left,right,click,tap){
  if(click||left?.back||right?.back){lobbyBack();return}
  const keys=lobbyKeys();
  vrLobby.focus=Math.min(vrLobby.focus,keys.length-1);
  const sticks=[left,right].filter(Boolean);
  const pad=sticks.sort((a,b)=>Math.hypot(b.x,b.y)-Math.hypot(a.x,a.y))[0];
  const dx=pad?.x||0,dy=pad?.y||0;
  if(Math.max(Math.abs(dx),Math.abs(dy))<.24)chooser.neutral=true;
  else if(chooser.neutral && Math.max(Math.abs(dx),Math.abs(dy))>.56){
    const item=keys[vrLobby.focus],row=keys.filter(k=>k.y===item.y);
    let next;
    if(Math.abs(dx)>Math.abs(dy)){
      next=row[(row.indexOf(item)+Math.sign(dx)+row.length)%row.length];
    }else{
      const rows=[...new Set(keys.map(k=>k.y))];
      const y=rows[(rows.indexOf(item.y)+Math.sign(dy)+rows.length)%rows.length];
      const center=item.x+item.w/2;
      next=keys.filter(k=>k.y===y).reduce((a,b)=>Math.abs(a.x+a.w/2-center)<=Math.abs(b.x+b.w/2-center)?a:b);
    }
    vrLobby.focus=keys.indexOf(next);chooser.neutral=false;
  }
  if(tap>=0 || left?.next || right?.next){
    const key=keys[tap>=0?tap:vrLobby.focus];
    if(key)activateLobbyKey(key.id);
  }
}
function paintVRLobby(box,label,hover,controller){
  const white='#edf8ff',aqua='#86f5d3',light='#abc8d8',amber='#ffcb83';
  box(3,3,1018,762,'#071721fb','#588091',5);
  label('MULTIPLAYER',36,62,47,white);
  label(controller?'Stick to move · A / X to select':'Tap with your index finger',988,62,24,light,'right');
  if(linked.socket){
    label(linked.room?'ROOM CODE':'Connecting…',512,225,37,light,'center');
    if(linked.room)label(linked.room,512,335,96,aqua,'center');
    label(linked.playing?'Both pilots connected.':linked.room?'Share this code with the second pilot.':'Opening the room server.',512,442,32,white,'center');
    if(exitError)label(exitError,512,540,28,amber,'center');
  }else if(vrLobby.page==='code'){
    label(vrLobby.code.padEnd(6,'_').split('').join(' '),512,142,52,aqua,'center');
    if(linked.notice)label(linked.notice,512,590,24,amber,'center');
  }else{
    label('Mode',36,149,30,light);label('Mission',36,310,30,light);
    if(linked.notice)label(linked.notice,36,476,24,amber);
  }
  const keys=lobbyKeys();
  for(let i=0;i<keys.length;i++){
    const k=keys[i],focus=hover===i || (controller&&i===Math.min(vrLobby.focus,keys.length-1));
    const selected=k.id===vrLobby.kind||k.id===vrLobby.map;
    box(k.x,k.y,k.w,k.h,selected?'#155145':'#193442',focus?amber:selected?aqua:'#477184',focus?6:3);
    label(k.label,k.x+k.w/2,k.y+k.h/2,k.id.length===1?40:32,focus?amber:white,'center');
  }
}

function missionContact(surface,finger){
  const u=(finger[0]-surface.x)/surface.w+.5;
  const v=.5-(finger[1]-surface.y)/surface.h;
  if(u<0||u>1||v<0||v>1)return -1;
  if(surface===missionTab)return 0;
  if(vrLobby.page)return lobbyKeys().findIndex(k=>u*1024>=k.x && u*1024<=k.x+k.w && v*768>=k.y && v*768<=k.y+k.h);
  return missionBoxes.findIndex(([x,y,w,h],i)=>(!linked.room||i===3||i===4) &&
    u*1024>=x&&u*1024<=x+w&&v*768>=y&&v*768<=y+h);
}
function closeMissions(launch){
  chooser.open=false;chooser.hover=-1;chooser.waitForLift=true;
  const touching=sides.filter(s=>{
    const finger=hands[s].j?.[tip('index')];
    return finger&&missionContact(missionPanel,finger)>=0&&finger[2]<missionPanel.z+.08;
  });
  if(launch)changeLevel(stageOrder[chooser.index],true);
  else release();
  // Discard held buttons and let the pilot retract the finger that hit Launch.
  for(const h of Object.values(hands)){h.resetPinch=true;h.menuUntil=t+.32;h.menuLatch=true}
  for(const s of touching)hands[s].retractMenu=true;
  vrLobby.page='';centerSticks=true;
  restarting=false;lastRefresh=-1;lastAlert='';
}
function missionControls(){
  const left=hands.left.pad,right=hands.right.pad;
  const click=left?.click||right?.click;
  const surface=chooser.open?missionPanel:missionTab;
  let hover=-1,tap=-1,contact=false;
  for(const s of sides){
    const h=hands[s];
    if(!h.j||h.held)continue;
    const finger=h.j[tip('index')],depth=finger[2]-surface.z;
    const hit=missionContact(surface,finger);
    // A sideways sweep across rows must never count as a second press.
    if(depth<=.08&&depth>=-.11&&Math.abs(finger[0]-surface.x)<surface.w*.5&&
       Math.abs(finger[1]-surface.y)<surface.h*.5)contact=true;
    if(hit<0||depth>.08||depth<-.11)continue;
    if(straight(h.j,'index')<.60)continue;
    hover=hit;
    if(depth<.032&&depth>-.073)tap=hit;
    if(!chooser.open)h.menuUntil=t+.22;
  }
  if(!contact)chooser.waitForLift=false;
  if(chooser.waitForLift)tap=-1;
  if(tap>=0)chooser.waitForLift=true;
  chooser.hover=hover;
  if(!chooser.open){
    if(!click&&tap<0)return false;
    chooser.open=true;chooser.index=stageOrder.indexOf(currentLevel);
    vrLobby.page='';
    if(linked.socket)openVRLobby('setup');
    exitError='';
    chooser.hover=-1;chooser.neutral=false;chooser.waitForLift=true;
    clearLocks();restarting=false;
    for(const h of Object.values(hands)){
      h.held=false;h.gun=0;h.prevArm=h.prevBlade=null;h.menuHover=-1;
    }
    return true;
  }
  if(vrLobby.page){controlVRLobby(left,right,click,tap);return true}
  // Buttons are edge-triggered. One deflection moves one row, even at 90 Hz.
  if(click||right?.back||left?.back||tap===3){closeMissions(false);return true}
  const y=Math.abs(left?.y||0)>Math.abs(right?.y||0)?left.y:right?.y||0;
  const count=stageOrder.length+2;
  if(Math.abs(y)<.24)chooser.neutral=true;
  else if(chooser.neutral&&Math.abs(y)>.56){
    chooser.index=(chooser.index+Math.sign(y)+count)%count;
    chooser.neutral=false;
  }
  const confirm=right?.next||left?.next;
  if(tap===6 || ((tap===4||confirm)&&chooser.index===roomsChoice)){
    vrLobby.map=currentLevel;vrLobby.code='';roomStatus('');openVRLobby('setup');
  }else if(tap===5 || ((tap===4||confirm)&&chooser.index===exitChoice))exitVR();
  else if(tap>=0&&tap<3)chooser.index=tap;
  else if(tap===4||confirm)closeMissions(true);
  return true;
}
function weaponTap(h,j){
  const finger=j[tip('index')];
  const inRow=Math.abs(finger[0])<menu.w/2+.014&&Math.abs(finger[1]-menu.y)<menu.h/2+.025;
  const near=inRow&&Math.abs(finger[2]-menu.z)<.10;
  const slot=near?clamp(Math.floor((finger[0]+menu.w/2)/menu.w*weapons.length),0,weapons.length-1):-1;
  h.menuHover=h.held?-1:slot;
  if(!near||Math.abs(finger[2]-menu.z)>.065)h.menuLatch=false;
  if(!h.held&&slot>=0&&!h.menuLatch&&straight(j,'index')>.60&&Math.abs(finger[2]-menu.z)<.042){
    setWeapon(slot);h.menuLatch=true;h.menuUntil=t+.26;h.prevArm=null;h.prevBlade=null;return true;
  }
  if(near&&!h.held)h.menuUntil=Math.max(h.menuUntil,t+.16);
  return h.menuHover>=0;
}
// WebXR xr-standard mapping. Controller and hand tracking can switch per side.
// Read the controller's pointing ray independently of its grip and thumbstick.
function readController(frame,src,m){
  const gamepad=src.gamepad,s=src.handedness;
  if(!gamepad||gamepad.connected===false||src.hand||!hands[s]||src.targetRayMode!=='tracked-pointer')return false;
  const aim=frame.getPose(src.targetRaySpace,ref);
  if(!aim)return false;
  const grip=src.gripSpace&&frame.getPose(src.gripSpace,ref);
  const ray=mat(m,aim.transform.matrix),body=grip?mat(m,grip.transform.matrix):ray;
  if(hands[s].pad?.src!==src)hands[s]=freshHand();
  const h=hands[s],lastPad=h.pad;
  const down=i=>!!gamepad.buttons[i]?.pressed||(gamepad.buttons[i]?.value||0)>.55;
  const axes=gamepad.axes,offset=axes.length>=4?2:0;
  const axis=i=>{
    const v=axes[offset+i]||0;
    return Math.sign(v)*clamp((Math.abs(v)-.16)/.84,0,1);
  };
  const x=axis(0),y=axis(1);
  h.pad={src,body,start:ray.slice(12,15),axis:unit(point(ray,[0,0,-1],0)),
    x,y,trigger:down(0),grip:down(1),stickDown:down(3),primary:down(4),secondary:down(5)};
  // Suppress a held button on connection, after a tracking loss or on mission reset.
  h.pad.click=!!lastPad&&h.pad.stickDown&&!lastPad.stickDown;
  h.pad.next=!!lastPad&&h.pad.primary&&!lastPad.primary;
  h.pad.back=!!lastPad&&h.pad.secondary&&!lastPad.secondary;
  h.pad.armed=!h.pad.trigger||!!lastPad?.armed;
  h.pad.trigger=h.pad.trigger&&h.pad.armed;
  return true;
}
function handleControllers(){
  const l=hands.left.pad,r=hands.right.pad;
  if(mode!=='play')return !!r?.next;
  if(r?.next||r?.back)setWeapon((weaponIndex+(r.next?1:-1)+weapons.length)%weapons.length);
  else if(l?.next||l?.back)setWeapon(l.next?0:1);
  if(l?.trigger||r?.trigger||l?.x||l?.y||r?.x||r?.y)active=true;
  return false;
}
function readHands(frame,dt){
  if(!seat)return;let seen=new Set(),m=inv(seat);
  for(const src of session.inputSources)if(readController(frame,src,m))seen.add(src.handedness);
  for(let src of session.inputSources){
    let s=src.handedness;if(!src.hand||!hands[s]||seen.has(s))continue;
    let j=jointData(frame,src,m);if(!j)continue;seen.add(s);
    if(hands[s].pad)hands[s]=freshHand();
    hands[s].j=j;
  }
  for(const s of sides)if(!seen.has(s)){hands[s]=freshHand();hands[s].resetPinch=true;}
  if(missionControls())return true;
  if(centerSticks){
    centerSticks=false;
    for(const s of sides){
      const pad=hands[s].pad;
      if(pad&&(pad.x||pad.y)){centerSticks=true;pad.x=pad.y=0;}
    }
  }
  for(const s of sides){
    const h=hands[s],j=h.j;
    if(!j)continue;
    let pin=mix(j['thumb-tip'],j[tip('index')],.5),gap=len(sub(j['thumb-tip'],j[tip('index')])),orb=homes[s];
    let palm=len(sub(j.wrist,j[base('middle')]))||.09;
    // A finger extended to press a menu button is not a firing gesture.
    if(h.retractMenu){
      const f=j[tip('index')];
      if(f[2]>missionPanel.z+.09||Math.abs(f[0])>missionPanel.w*.55||straight(j,'index')<.55)h.retractMenu=false;
      else continue;
    }
    const menuContact=weaponTap(h,j);
    if(gap>palm*.55)h.resetPinch=false;
    if(!menuContact&&!h.held&&!h.resetPinch&&gap<palm*.39&&len(sub(pin,orb))<.138){
      h.held=true;h.origin=pin;h.angle=palmAngle(j);h.gun=0;h.prevArm=null;h.prevBlade=null;active=true;beep(s==='left'?320:410,510,.065,0,.025);
    }
    if(h.held&&gap>palm*.58){h.held=false;h.prevArm=null;h.prevBlade=null;h.resetPinch=true;}
    h.disp=h.held?sub(pin,h.origin):[0,0,0];h.tilt=orbTilt(h,j);
    // Relaxed blaster grip: point the index and curl at least two remaining
    // fingers. No precise thumb angle or sustained tight fist is required.
    const curled=['middle','ring','pinky'].filter(f=>straight(j,f)<.69).length;
    const fingerGun=s==='right'&&selectedWeapon().kind==='ranged'&&!h.held&&!menuContact&&t>=h.menuUntil&&straight(j,'index')>.74&&curled>=2;
    h.gun=fingerGun?h.gun+dt:0;if(h.gun>.075)active=true;
  }
  return false;
}
// Shoulder pivots sit on the torso, just behind the head camera.
// Both the visible fist and the melee sweep use this lowered wrist pose.
const restingWrist=k=>[k*.72,-.81,-.74];
function armEnd(s) {
  const h=hands[s], k=s==='left'?-1:1;
  if(session&&h.pad){
    const [x,y,z]=h.pad.body.slice(12,15);
    const wrist=[clamp(k*.45+(x-k*.23)*1.55,-.94,.94),clamp(-.50+(y+.23)*1.45,-.94,.24),clamp(-.68+(z+.34)*1.6,-1.24,-.41)];
    if(s===flatSwingSide&&flatPunch>0)return add(mix(wrist,[0,-.15,-.40],flatPunch),mul(h.pad.axis,flatPunch*1.46));
    return wrist;
  }
  if(session&&(!h.j||h.held))return restingWrist(k);
  if(!session) {
    const punch=s===flatSwingSide?flatPunch:0;
    return [k*(.69-.72*punch),-.67+.87*punch,-.82-punch];
  }
  const wrist=add([k*.47,-.47,-.73],mul(sub(h.j[base('middle')],[k*.24,-.20,-.34]),1.8));
  wrist[1]=Math.max(-.98,wrist[1]);
  return wrist;
}
function weaponWrist(side){
  const h=hands[side];
  if(session&&h.pad)return h.pad.axis;
  if(session&&h.j&&!h.held){
    if(side==='right'&&selectedWeapon().kind==='ranged'&&straight(h.j,'index')>.60)return unit(sub(h.j[tip('index')],h.j[base('index')]));
    return unit(sub(h.j[base('middle')],h.j.wrist));
  }
  return unit([side==='left'?.18:-.18,.05,-.98]);
}
function bladeTip(side){return add(armEnd(side),mul(weaponWrist(side),1.20))}
function controllerStrike(side,weapon){
  const pad=hands[side].pad;
  if(!pad?.trigger||fireCD>0||meleeCD[side]>0||mode!=='play')return;
  const o=eyePos(),dir=point(basis(),pad.axis,0);
  flatSwingSide=side;flatPunch=.78;fireCD=weapon.cd;
  sound('servo');
  melee(side,o,add(o,mul(dir,weapon.id==='blade'?24:15)),weapon);
}
function handMelee(dt){
  const weapon=selectedWeapon();
  for(let s of sides){
    const h=hands[s],allowed=weapon.kind==='melee'&&(weapon.id==='fists'||s==='right');
    if(h.pad){
      if(s==='left'||allowed)controllerStrike(s,s==='left'?weapons[3]:weapon);
      // Measure physical motion in seat space so piloting cannot cause a strike.
      if(!allowed||flatPunch>0||h.pad.trigger){h.prevArm=h.prevBlade=null;continue;}
      const end=armEnd(s),tip=weapon.id==='blade'?bladeTip(s):null;
      if(h.prevArm){
        const travel=Math.max(len(sub(end,h.prevArm)),tip&&h.prevBlade?len(sub(tip,h.prevBlade))*.82:0);
        if(travel<.46&&travel/dt>1.45){
          active=true;
          if(tip&&h.prevBlade){
            if(!melee(s,armWorld(h.prevBlade),armWorld(tip),weapon))melee(s,armWorld(end),armWorld(tip),weapon);
          }else melee(s,armWorld(h.prevArm),armWorld(end),weapon);
        }
      }
      h.prevArm=end;h.prevBlade=tip;
      continue;
    }
    if(!allowed||!h.j||h.held||h.menuHover>=0||t<h.menuUntil){h.prevArm=null;h.prevBlade=null;continue;}
    const end=armWorld(armEnd(s)),blade=weapon.id==='blade'?armWorld(bladeTip(s)):null;
    const travel=h.prevArm?len(sub(end,h.prevArm)):0;
    const tipTravel=blade&&h.prevBlade?len(sub(blade,h.prevBlade)):0;
    const swing=Math.max(travel,tipTravel*.82);
    // A swing uses wrist or blade-tip motion, not a hard-to-hold fist grip.
    if(h.prevArm&&swing<4.3&&swing/dt>(weapon.id==='blade'?3.6:4.1)){
      if(t>=(h.nextServo||0)){sound('servo',null,.7,s==='left'?-.42:.42);h.nextServo=t+.30;}
      active=true;
      if(blade&&h.prevBlade){
        if(!melee(s,h.prevBlade,blade,weapon)&&!melee(s,end,blade,weapon))melee(s,h.prevArm,end,weapon);
      }else melee(s,h.prevArm,end,weapon);
    }
    h.prevArm=end;h.prevBlade=blade;
  }
}
function controlAxis(n) {
  if (!comfort) return Math.sign(n) * clamp((Math.abs(n)-.010)/.078, 0, 1);
  // Ignore small grip changes and ease into motion near the center.
  const u = clamp((Math.abs(n)-.018)/.074, 0, 1);
  return Math.sign(n) * u * u * (3 - 2*u);
}
function stabilizeSeat() {
  p.bank = 0;
  p.vel = [0,0,0];
  rollTimer = 0;
}
function updateHeading(right,dt) {
  if (session && comfort) {
    p.bank = 0;
    const x = right.pad?right.pad.x:right.disp[0]/.092;
    if (Math.abs(x) < .25) right.turnLatched = false;
    if (!right.turnLatched && Math.abs(x) >= .555) {
      p.yaw -= Math.sign(x) * 20 * pi / 180;
      right.turnLatched = true;
      // A heading change alone must never generate a punch.
      for (const side of sides) hands[side].prevArm = null;
    }
    return;
  }
  const turn = session ? (right.pad?.x??controlAxis(right.disp[0])) : Number(!!keys.ArrowRight)-Number(!!keys.ArrowLeft);
  p.yaw -= turn*1.45*dt;
  if (!session) {
    const pitch = Number(!!keys.ArrowUp)-Number(!!keys.ArrowDown);
    p.pitch = clamp(p.pitch + dt*pitch,-1.15,1.15);
    if (rollTimer>0 && p.airRoll) {
      const q = 1-rollTimer/.68;
      p.bank = rollSide*tau*q*q*(3-2*q);
      return;
    }
  }
  const desiredBank = session ? (right.pad||hands.left.pad ? Number(!!hands.left.pad?.grip)-Number(!!right.pad?.grip) : right.tilt)*.68 : rollSide*Math.sin(pi*rollTimer/.68)*.70;
  p.bank = Math.atan2(Math.sin(p.bank),Math.cos(p.bank));
  p.bank += (desiredBank-p.bank)*(1-Math.exp(-7*dt));
}
function movePilot(dt) {
  const left = hands.left, right = hands.right;
  const gentle = session && comfort;
  const strafe = session ? (left.pad?.x??controlAxis(left.disp[0])) : stick[0]+Number(!!keys.KeyD)-Number(!!keys.KeyA);
  const forward = session ? -(left.pad?.y??controlAxis(left.disp[2])) : stick[1]+Number(!!keys.KeyW)-Number(!!keys.KeyS);
  updateHeading(right,dt);
  if(isSpace()){moveSpacePilot(dt,left,right,strafe,forward,gentle);return;}
  const heading = rot(p.yaw,'y');
  const v = point(heading,[strafe,0,-forward],0);
  const speed = (gentle ? 10 : 19) / Math.max(1,len(v));
  const moving = Math.abs(strafe)+Math.abs(forward)>.01;
  // Leave a short glide for a moving punch. Cancel drift if tracking drops.
  const response = gentle ? (moving ? 2.6 : 7) : (moving ? 2.7 : 1.05);
  for (const i of [0,2]) {
    let want = v[i]*speed;
    if (!session && rollTimer>0) want += point(heading,[-rollSide*24,0,0],0)[i];
    p.vel[i] += (want-p.vel[i])*(1-Math.exp(-response*dt));
    if (gentle && ((!left.j&&!left.pad) || (!moving && Math.abs(p.vel[i])<.035))) p.vel[i]=0;
    const next = p.pos.slice();
    next[i] = clamp(next[i]+p.vel[i]*dt,-194,194);
    if (!blocked(next,1.2)&&!titanBlocks(next)) p.pos=next;
    else p.vel[i]=0;
  }
  const floor = ground();
  if (session || flatHover) {
    const climb = session ? (right.pad?-right.pad.y:controlAxis(right.disp[1])) : Number(!!keys.Space);
    const verticalResponse = gentle && !climb ? 8 : 3.1;
    p.vel[1] += (climb*(gentle ? 6 : 15)-p.vel[1])*(1-Math.exp(-verticalResponse*dt));
    if (gentle && ((!right.j&&!right.pad) || (!climb && Math.abs(p.vel[1])<.035))) p.vel[1]=0;
  } else p.vel[1]-=30*dt;
  const nextHeight=clamp(p.pos[1]+p.vel[1]*dt,floor,100);
  if(!titanBlocks([p.pos[0],nextHeight,p.pos[2]]))p.pos[1]=nextHeight;else p.vel[1]=0;
  if ((p.pos[1]===floor && p.vel[1]<0) || (p.pos[1]===100 && p.vel[1]>0)) p.vel[1]=0;
}
// In zero gravity movement is translational in all three axes. Existing
// comfort mode remains snap-turn with damped velocities and no camera shake.
function moveSpacePilot(dt,left,right,strafe,forward,gentle){
  const orient=session?rot(p.yaw,'y'):mat(rot(p.yaw,'y'),rot(p.pitch,'x'));
  const v=point(orient,[strafe,0,-forward],0);
  const horizontal=(gentle?17:34)/Math.max(1,len(v));
  const lift=session?(right.pad?-right.pad.y:controlAxis(right.disp[1])):Number(!!keys.Space)-Number(!!keys.KeyH);
  const desired=mul(v,horizontal);desired[1]+=lift*(gentle?12:23);
  if(!session&&rollTimer>0){const dodge=point(rot(p.yaw,'y'),[-rollSide*25,0,0],0);desired[0]+=dodge[0];desired[2]+=dodge[2];}
  const moving=len(desired)>.01,response=moving?2.7:gentle?6.5:1.65;
  for(let i=0;i<3;i++){
    p.vel[i]+=(desired[i]-p.vel[i])*(1-Math.exp(-response*dt));
    if(Math.abs(p.vel[i])<.025&&!moving)p.vel[i]=0;
    const next=p.pos.slice();next[i]=clamp(next[i]+p.vel[i]*dt,-spaceBounds[i],spaceBounds[i]);
    // Check at pilot hull center (the same point the drones pursue).
    if(!blocked(add(next,[0,6,0]),3.2)&&!shipBlocks(next))p.pos=next;else p.vel[i]=0;
    if(Math.abs(p.pos[i])===spaceBounds[i])p.vel[i]=0;
  }
}
function shipBlocks(v){
  const ship=enemies.find(e=>e.ship&&e.hp>0);if(!ship)return false;
  const q=localToEnemy(ship,add(v,[0,6,0]));
  return shipVolumes.some(([c,r])=>len(sub(q,c).map((x,i)=>x/(r[i]+3.2)))<1);
}
function droneClear(v,padding=0){
  if(!v.every((x,i)=>Math.abs(x)<spaceBounds[i]+21)||blocked(v,1.5+padding))return false;
  const ship=enemies.find(e=>e.ship&&e.hp>0);
  if(ship){
    const q=localToEnemy(ship,v);
    if(shipVolumes.some(([c,r])=>len(sub(q,c).map((x,i)=>x/(r[i]+1.2+padding)))<1))return false;
  }
  return true;
}
function trajectoryDistance(a,b,o){
  const d=sub(b,a),f=clamp(dot(sub(o,a),d)/(dot(d,d)||1),0,1);
  return len(sub(add(a,mul(d,f)),o));
}
function spaceSlide(e,want,dt,response=5){
  e.vel=mix(e.vel,want,1-Math.exp(-response*dt));
  let next=add(e.pos,mul(e.vel,dt)),safe=false;
  if(droneClear(next))safe=true;
  else{
    for(const i of [0,1,2]){
      const at=e.pos.slice();at[i]+=e.vel[i]*dt;
      if(droneClear(at)){e.pos=at;safe=true;}else e.vel[i]*=-.30;
    }
    return false;
  }
  e.pos=next;return safe;
}
function steerDrone(e,want){
  const dir=unit(want),speed=len(want);
  if(speed<.05)return want;
  const from=e.pos;
  // A cheap obstacle probe and six directional alternatives keep ramming
  // craft from idling behind wreckage. They do not phase through it.
  if(droneClear(add(from,mul(dir,Math.min(15,speed*.43))),1))return want;
  const right=unit(cross(dir,Math.abs(dir[1])>.88?[1,0,0]:[0,1,0])),up=cross(right,dir);
  for(const offset of [right,mul(right,-1),up,mul(up,-1),mul(dir,-1)]){
    const d=unit(add(dir,mul(offset,1.4)));
    if(droneClear(add(from,mul(d,Math.min(14,speed*.45))),1))return mul(d,speed*.80);
  }
  return mul(dir,-speed*.45);
}
function orbitalTime(){return swarmStart===null?0:t-swarmStart}
function stepDrone(e,dt){
  const pilot=nearestPilot(e.pos),center=pilotEye(pilot),delta=sub(center,e.pos),range=len(delta),dir=unit(delta);
  const before=e.pos.slice(),phase=e.phase;
  if(phase==='approach'){
    // Staggered, converging attack vectors, followed by a fast committed
    // charge. Outside the attack range each drone actively pursues.
    const side=unit(cross(dir,Math.abs(dir[1])>.90?[1,0,0]:[0,1,0]));
    const up=cross(side,dir),orbit=e.id*1.71+orbitalTime()*.48;
    const tangent=add(mul(side,Math.cos(orbit)),mul(up,Math.sin(orbit)));
    const nearby=enemies.reduce((offset,n)=>{
      if(n===e||!n.drone||n.hp<=0)return offset;
      const d=sub(e.pos,n.pos),l=len(d);return l>0&&l<5?add(offset,mul(d,.75*(5-l)/l)):offset;
    },[0,0,0]);
    const inward=clamp((range-28)/25,-.75,1);
    const wish=mul(unit(add(add(mul(dir,inward),mul(tangent,.45)),nearby)),15+(e.id%4)*1.35);
    spaceSlide(e,steerDrone(e,wish),dt,5.5);
    if(t>=nextDiveAt&&t>=e.chargeAt&&range<84&&range>16&&clearPath(e.pos,center)&&enemies.filter(n=>n.drone&&n.hp>0&&(n.phase==='windup'||n.phase==='charge')).length<swarm.maxDives){
      nextDiveAt=t+swarm.spacing;
      e.phase='windup';e.phaseUntil=t+swarm.windup+(e.id%3)*.08;e.lock=1;
    }
  }else if(phase==='windup'){
    spaceSlide(e,mul(e.vel,.30),dt,5);
    if(t>=e.phaseUntil){
      e.phase='charge';e.phaseUntil=t+2.3;
      const intercept=add(center,mul(pilot.vel,Math.min(.34,range/112)));
      e.chargeDir=unit(sub(intercept,e.pos));e.lock=1;
    }
  }else if(phase==='charge'){
    // Committed attack, not a heat-seeking projectile. The weak correction
    // rate makes dodging sideways or vertically an effective counter.
    if(range>12)e.chargeDir=unit(mix(e.chargeDir,dir,1-Math.exp(-.16*dt)));
    const safe=spaceSlide(e,mul(e.chargeDir,38+(e.id%3)*3),dt,11);
    const hit=trajectoryDistance(before,e.pos,center)<4.15;
    if(hit){
      burst(e.pos,false,false,.58);
      if(t>=ramGrace&&mode==='play'){
        ramGrace=t+swarm.recovery;hitPilot(swarm.damage,add(center,mul(unit(sub(e.pos,center)),2.9)));tell('RAM IMPACT');
      }
    }
    if(hit||!safe||t>=e.phaseUntil||dot(e.chargeDir,dir)<-.18){
      e.phase='recover';e.phaseUntil=t+1.7+(e.id%4)*.13;
      e.chargeDir=unit(add(e.vel,mul(dir,-12)));e.lock=0;
      if(hit)e.vel=mul(dir,-28);
    }
  }else{
    const out=unit(add(mul(dir,-1.0),mul(e.chargeDir,.60)));
    spaceSlide(e,steerDrone(e,mul(out,24)),dt,3.9);
    if(t>=e.phaseUntil){
      e.phase='approach';e.chargeAt=t+1.1+(e.id%5)*.16;
    }
  }
  // Match the narrow 3D model and elongated hit volumes to the attack vector.
  const forward=phase==='windup'?dir:len(e.vel)>1?unit(e.vel):dir;
  if(len(forward)>.01){
    yawToward(e,Math.atan2(forward[0],forward[2]),dt,11);
    e.pitch+=(-Math.asin(clamp(forward[1],-1,1))-e.pitch)*(1-Math.exp(-11*dt));
  }
  e.bank=Math.sin(e.id*1.3+t*2)*.16;
}
function reserveSlot(ship,i){
  const a=(i%8)*tau/8+orbitalTime()*.16+(Math.floor(i/8)*.33);
  const r=33+(i%3)*2.2,layer=Math.floor(i/8);
  const local=[r*Math.cos(a),r*.77*Math.sin(a),-17+layer*17+3.5*Math.sin(a*2)];
  return {pos:add(ship.pos,point(enemyBasis(ship),local,0)),local};
}
function launchDrones(ship){
  const alive=enemies.filter(e=>e.drone&&e.hp>0).length;
  if(carrierReserve<=0||alive>=swarm.cap||t<shipLaunchAt)return;
  const n=Math.min(swarm.wave,carrierReserve,swarm.cap-alive);
  let count=0;
  for(let i=0;i<n;i++){
    const {pos,local}=reserveSlot(ship,carrierReserve-1);
    if(!droneClear(pos,.9)||len(sub(pos,eyePos()))<18){
      // A short alternate detachment offset avoids a blocked reserve slot.
      const side=i%2?-1:1,alt=[side*(36+(i>>1)*5),10+(i>>1)*6,15+(i>>1)*6];
      const q=add(ship.pos,point(enemyBasis(ship),alt,0));
      if(!droneClear(q,1)||len(sub(q,eyePos()))<18)continue;
      pos.splice(0,3,...q);local.splice(0,3,...alt);
    }
    const e=makeDroneContact(pos,enemies.length,t+.65+i*.19);
    e.yaw=ship.yaw;e.vel=point(enemyBasis(ship),[local[0]*.24,local[1]*.22,16],0);
    enemies.push(e);carrierReserve--;count++;
    burst(pos,false,false,.36);
  }
  shipLaunchAt=t+(count?swarm.interval:2);
  if(count)tell('ARK RELEASE - '+count+' CONTACTS');
}
function stepCarrier(e,dt){
  const delta=sub(eyePos(),e.pos),range=len(delta),direction=unit(delta);
  yawToward(e,Math.atan2(direction[0],direction[2])+.72,dt,.9);
  const elapsed=orbitalTime();
  const anchor=[22+Math.sin(elapsed*.11)*18,7+Math.sin(elapsed*.08)*9,-130+Math.cos(elapsed*.09)*9];
  const targetPos=range<82?add(e.pos,mul(direction,-35)):anchor;
  const want=mul(unit(sub(targetPos,e.pos)),Math.min(7.1,len(sub(targetPos,e.pos))*.5));
  e.vel=mix(e.vel,want,1-Math.exp(-dt*1.7));
  const next=add(e.pos,mul(e.vel,dt));
  if(next.every((x,i)=>Math.abs(x)<spaceBounds[i]-44)&&!spaceWorld.solids.some(b=>len(sub(next,b.pos))<b.r+34)&&len(sub(next,eyePos()))>45)e.pos=next;
  else e.vel=[0,0,0];
  launchDrones(e);
}

function titanBlocks(pos){
  const boss=enemies.find(e=>e.titan&&e.hp>0);if(!boss)return false;
  const q=localToEnemy(boss,add(pos,[0,4,0]));
  return titanVolumes.some(([c,r])=>len(sub(q,c).map((x,i)=>x/(r[i]+1.1)))<1);
}
function enemyClear(e,v,padding=0){
  const r=(e.titan?13.8:e.home?2.7:1.9)+padding;
  if(Math.abs(v[0])>194-r||Math.abs(v[2])>194-r||blocked(v,r))return false;
  const titan=enemies.find(b=>b.titan&&b.hp>0);
  if(titan&&e!==titan&&v[1]<43&&Math.hypot(v[0]-titan.pos[0],v[2]-titan.pos[2])<16.5)return false;
  if(e.titan&&Math.hypot(v[0]-p.pos[0],v[2]-p.pos[2])<14.5&&p.pos[1]<42)return false;
  return true;
}
function yawToward(e,yaw,dt,rate){
  const a=Math.atan2(Math.sin(yaw-e.yaw),Math.cos(yaw-e.yaw));
  e.yaw+=a*(1-Math.exp(-dt*rate));
}
function navigateEnemy(e,want,dt){
  // A persistent side preference avoids a left/right flip when a corner is
  // blocked. Predict a short step, then try sliding or turning around cover.
  const speed=Math.hypot(want[0],want[2]),response=e.titan?2.5:e.home?5.1:7.0;
  if(speed>.05){
    let steer=want;
    const ahead=add(e.pos,mul(want,e.titan?.8:.42));
    if(!enemyClear(e,ahead,.35)){
      steer=[0,0,0];const sign=e.dodgeSide;
      for(const a of [.55*sign,-.55*sign,1.12*sign,-1.12*sign,1.72*sign,-1.72*sign,pi]){
        const v=point(rot(a,'y'),want,0);
        if(enemyClear(e,add(e.pos,mul(v,.28)),.2)){steer=v;break}
      }
    }
    want=steer;
  }
  for(const i of [0,2])e.vel[i]+=(want[i]-e.vel[i])*(1-Math.exp(-response*dt));
  const before=e.pos.slice(),next=add(e.pos,[e.vel[0]*dt,0,e.vel[2]*dt]);
  if(enemyClear(e,next))e.pos=next;
  else for(const i of [0,2]){
    const v=e.pos.slice();v[i]+=e.vel[i]*dt;
    if(enemyClear(e,v))e.pos=v;else e.vel[i]=0;
  }
  const distance=Math.hypot(e.pos[0]-before[0],e.pos[2]-before[2]);
  const old=e.gait;e.gait+=distance*(e.titan?.42:2.30);
  if(e.titan&&Math.floor(old/pi)!==Math.floor(e.gait/pi))sound('stride',e.pos,1.9);
}
function stepEnemy(e,dt){
  if(e.drone){stepDrone(e,dt);return;}
  if(e.ship){stepCarrier(e,dt);return;}
  const pilot=nearestPilot(e.pos),delta=sub(pilot.pos,e.pos),range=Math.hypot(delta[0],delta[2]);
  const forward=unit([delta[0],0,delta[2]]);
  yawToward(e,Math.atan2(delta[0],delta[2]),dt,e.titan?1.7:8);
  if(e.titan){
    // The heavy chassis patrols the unobstructed runway instead of crushing
    // through the small buildings. Ground mechs can use the surrounding cover.
    const x=clamp(pilot.pos[0],113,138),z=clamp(pilot.pos[2],-150,152);
    let d=[x-e.pos[0],0,z-e.pos[2]];
    if(range<39||e.windup>0)d=[0,0,0];
    const speed=e.hp<e.maxHP*.45?6.0:4.3;
    navigateEnemy(e,mul(unit(d),Math.min(speed,len(d)*.55)),dt);
    e.stompCD-=dt;
    if(e.windup>0){
      e.windup-=dt;
      if(e.windup<=0){
        shockwaves.push({pos:e.pos.slice(),radius:3,passed:false});
        e.stompCD=8.2;burst(add(e.pos,[0,.5,0]),false,false,1.45);
        sound('blast',e.pos,1.5);
      }
    }else if(e.stompCD<=0&&range<30&&pilot.pos[1]<8){e.windup=1.40;tell('TITAN STOMP - LIFT');}
    return;
  }
  // Both types circle, retreat and sidestep. The dodge phase is rate limited
  // so lock-on still provides a fair firing window, even at comfort speed.
  if(t>=e.nextDodge){
    e.dodgeSide*=-1;
    e.nextDodge=t+(e===beamLock?1.7:2.4)+(e.id%3)*.24;
    e.dashUntil=t+(e.home?.75:.58);
  }
  const dashing=t<e.dashUntil,side=[forward[2]*e.dodgeSide,0,-forward[0]*e.dodgeSide];
  const preferred=e.home?49:23;
  const approach=clamp((range-preferred)/(e.home?22:13),-.95,1);
  const flank=(range>preferred+34?.26:dashing?1.05:.72);
  let desired=add(mul(forward,approach),mul(side,flank));
  const speed=e.home?(dashing?23:15):(dashing?14:8.2);
  navigateEnemy(e,mul(unit(desired),speed*Math.min(1,len(desired))),dt);
  if(e.home){
    let required=0;
    const ahead=add(e.pos,mul([e.vel[0],0,e.vel[2]],.48));
    for(const [x,z,w,d,h] of buildings)if(Math.abs(ahead[0]-x)<w/2+3&&Math.abs(ahead[2]-z)<d/2+3)required=Math.max(required,h+5);
    const desiredHeight=clamp(Math.max(required,e.home*.70+pilot.pos[1]*.46+Math.sin(t*1.14+e.id*1.9)*(dashing?11:7)),10,95);
    e.vel[1]+=(clamp((desiredHeight-e.pos[1])*1.9,-11,13)-e.vel[1])*(1-Math.exp(-4.5*dt));
    let next=e.pos.slice();next[1]=clamp(next[1]+e.vel[1]*dt,9,96);
    if(enemyClear(e,next))e.pos=next;else e.vel[1]=Math.max(0,e.vel[1]);
    const lateral=dot(e.vel,point(rot(e.yaw,'y'),[1,0,0],0));
    e.bank+=(-clamp(lateral/30,-.38,.38)-e.bank)*(1-Math.exp(-6*dt));
  }
}
function hitPilot(damage,point){
  p.hp=Math.max(0,p.hp-damage);tell('HULL IMPACT');
  burst(point||eyePos(),!p.hp,true);
  sound('strike',point);sound('blast',point,p.hp?.46:1);
  if(!p.hp){if(linked.playing && linked.kind==='coop')relay({type:'finish',win:false});mode='lose';clearLocks();shockwaves=[];syncCampaign()}
}
function advanceShockwaves(dt){
  shockwaves=shockwaves.filter(w=>{
    const previous=w.radius;w.radius+=dt*28;
    const pilot=nearestPilot(w.pos);
    const d=Math.hypot(pilot.pos[0]-w.pos[0],pilot.pos[2]-w.pos[2]);
    if(!w.passed&&d<=w.radius+2){
      w.passed=true;
      if(d>=previous-3&&pilot.pos[1]<3.5&&clearPath(add(w.pos,[0,1,0]),add(pilot.pos,[0,1,0])))hitPilot(18,pilotEye(pilot));
    }
    return w.radius<39&&mode==='play';
  });
}
function fireEnemy(e,dt){
  if(e.hp<=0||e.drone||e.ship)return false;
  const pilot=nearestPilot(e.pos),eye=pilotEye(pilot);
  let o=target(e),aim=sub(eye,o),d=len(aim),dir=unit(aim);
  e.cd-=dt;if(e.cd>0||e.windup>0){e.lock=0;return false}
  if(d>(e.titan?155:108)||cover(o,dir,d)<d-.25){e.lock=0;return false}
  e.lock+=dt;
  if(e.lock>(e.titan?2.45:1.92)){
    if(missiles.length>(e.titan?6:7)){e.cd=.70;e.lock=0;return false;}
    const launch=(at,damage,speed)=>{
      const dir=unit(sub(eye,at));
      missiles.push({pos:at,remote:pilot!==p,dir,life:6.7,guide:2.4,damage,speed});
    };
    if(e.titan){
      for(const k of [-1,1])launch(add(e.pos,point(rot(e.yaw,'y'),[k*10.6,30,2.6],0)),9,26);
      sound('jet',o,.85);
    }else launch(o,12,24);
    e.lock=0;e.cd=(e.titan?(e.hp<e.maxHP*.45?6.0:8.4):5.6+e.id*.46);
  }
  return true;
}

function tick(dt,menuOpen=false){
  updateLink(dt);
  if(paused || linked.room && !linked.playing)return;
  advanceBursts(dt);
  beams=beams.filter(b=>(b.life-=dt)>0);
  if(mode!=='play')return;
  // Anchor attack deadlines to the first movement or attack. Cockpit input,
  // including the weapon menu's release delay, still uses the normal clock.
  if(active&&isSpace()&&swarmStart===null){
    swarmStart=t;
    nextDiveAt+=t;shipLaunchAt+=t;
    for(const e of enemies)if(e.drone)e.chargeAt+=t;
  }
  t+=dt;
  fireCD-=dt;for(let s of sides)meleeCD[s]-=dt;flatPunch=Math.max(0,flatPunch-dt*1.5);rollTimer=Math.max(0,rollTimer-dt);
if(menuOpen)p.vel=[0,0,0];
else{
  const before=p.pos.slice(),airborne=before[1]>ground()+.12;
  movePilot(dt);
  if(active)driveSound(dt,before,airborne);
  if(session)handMelee(dt);
  if(mode==='play')updateRifle();
}
moveBolts(dt);
if(!active||mode!=='play'||linked.playing&&(linked.kind==='vs'||linked.seat===1))return;
let locking=false;
for(const e of enemies.slice()){if(e.hp<=0)continue;stepEnemy(e,dt);if(fireEnemy(e,dt))locking=true;if(mode!=='play')break;}
advanceShockwaves(dt);
missiles=missiles.filter(m=>{
  if(mode!=='play')return false;
  const eye=m.remote && linked.peer?pilotEye(linked.peer):eyePos();
  const aim=sub(eye,m.pos);
  if((m.guide-=dt)>0)m.dir=unit(mix(m.dir,unit(aim),1-Math.exp(-1.2*dt)));
  const step=dt*(m.speed||23);
  if(cover(m.pos,m.dir,step)<step)return false;
  m.pos=add(m.pos,mul(m.dir,step));
  if(len(sub(eye,m.pos))<2.3){
    const impact=add(eye,mul(unit(sub(m.pos,eye)),2.35));
    hitPilot(m.damage||12,impact);
    return false;
  }
  return (m.life-=dt)>0;
});
if(mode==='lose'){threat='';missiles=[];return}
updateWarning(locking,dt);
}
function dynamicBatch(b){gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),gl.DYNAMIC_DRAW);let n=mesh.length/10;mesh=[];return [b,n]}
const dyn=gl.createBuffer(),armBuffer=gl.createBuffer(),cab=gl.createBuffer();
function buildChassis(air){
  const paint=air?'455964':'904431', highlight=air?'788d94':'ba7647';
  const light=air?'99d1df':'ff8c32';

  // Spine, floating breastplate, neck and recessed optics.
  plate(0,3.9,0,2.12,.81,1.44,gunmetal);
  rod([0,4.45,0],[0,5.65,0],.77,graphite,1,.92,10);
  // Reinforced service panels, latch screws and asymmetric shoulder markings.
  for(const side of [-1,1]){
    const x=side*2.83;
    for(const k of [-1,1]){
      box(x+k*.74,6.39,.96,.064,.59,.072,'a2a5a1',1);
      for(const h of [6.45,6.88])rod([x+k*.57,h,1.05],[x+k*.57,h,1.09],.048,'a9b2b1',1,.042,6);
    }
    for(let j=0;j<(side===1?3:1);j++){
      const px=x-.56+j*.24;
      quad([px,7.17,1.00],[px+.11,7.17,1.00],[px+.23,7.37,.99],[px+.12,7.37,.99],'eadaba',1);
    }
    for(let q=0;q<3;q++)box(side*1.14,6.17+q*.15,1.373,.57,.029,.024,'b89761',1);
  }
  for(let i=0;i<3;i++)box(0,4.63+i*.25,.75,1.15,.11,.14,piston);
  armor(graphite,[[0,5.13,0,1.9,1.45],[0,6.53,0,3.44,1.96],[0,7.24,-.1,2.65,1.7]]);
  armor(paint,[[0,5.23,.78,.48,.58],[0,6.44,.89,1.27,1.35],[0,7.05,.58,1.52,1.03]]);
  plate(0,6.21,1.54,.57,.38,.12,graphite);
  box(0,6.29,1.616,.35,.16,.02,light,3);
  rod([0,7,0],[0,7.58,0],.44,piston,1);
  armor(graphite,[[0,7.31,.22,.76,.68],[0,7.91,.16,1.37,1.32],[0,8.4,.05,1.27,1.12]]);
  armor(gunmetal,[[0,8.03,.14,1.65,1.58],[0,8.49,0,1.24,1.3],[0,8.64,-.04,.68,1.02]]);
  plate(0,7.76,.827,1.21,.31,.18,graphite);
  rod([-.24,7.92,.90],[-.24,7.92,1.02],.143,'14191d',1,.138,10);
  rod([-.24,7.92,1.03],[-.24,7.92,1.04],.088,light,3,.077,10);
  box(.24,7.91,.93,.31,.055,.032,light,3);
  plate(0,7.44,.76,.55,.32,.28,gunmetal);
  for(let s of [-1,1]){
    // Sloping armored collar, twin ram linkages and shoulder hardpoints.
    armor(gunmetal,[[s*1.07,6.62,.05,.58,1.25],[s*1.23,7.41,.01,1.23,1.62],[s*1.29,7.72,-.29,.88,1.15]]);
    rod([s*1.12,4.24,.32],[s*1.73,6.12,.82],.145,graphite,1,.14);
    rod([s*1.32,4.71,.51],[s*1.57,5.61,.72],.154,piston,1,.146);
    rod([s*.79,4.32,.41],[s*1.02,5.78,.85],.103,gunmetal,1,.11);
    for(let i=0;i<5;i++){
      box(s*(2.21+i*.223),7.52,-.14,.122,.196,1.18,graphite,1);
      box(s*(2.21+i*.223),7.16,.998,.131,.068,.028,gunmetal,1);
    }
    box(s*2.82,4.57,1.239,.84,.21,.08,graphite,1);
    for(let i=0;i<3;i++)box(s*(2.60+i*.19),4.56,1.297,.075,.221,.072,piston,1);
    if(s<0){
      plate(s*1.8,7.14,-.91,1.13,1.74,1.05,gunmetal);
      for(let row=0;row<3;row++)for(let col=0;col<2;col++){
        let x=s*(1.56+col*.45),y=7.75+row*.409;
        rod([x,y,-.42],[x,y,-.19],.187,graphite,1,.176,8);
        rod([x,y,-.20],[x,y,-.14],.108,'736256',1,.101,8);
      }
    }
    armor(ivory,[[s*.49,7.44,.36,.27,.68],[s*.71,8.14,.11,.33,1.12]]);
    rod([s*.61,8.06,-.37],[s*.64,8.52,-.47],.044,graphite,1,.022);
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
  if(!air){
    groundChassis=upload(gl.STATIC_DRAW);
  }

}
let groundChassis;
function robotShape(air,phase){
  const paint=air?'455964':'904431', light=air?'99d1df':'ff8c32';
  const swing=Math.sin(phase),lift=Math.cos(phase);
  if(air||!groundChassis)buildChassis(air);
  for(let s of [-1,1]){
    let stride=air?-.58:s*swing*.64,up=air?.26:Math.max(0,s*lift)*.36;
    let x=s*(air?.95:1.49),knee=[x,2.69+up,.38+stride*.45];
    rod([s*.88,4.31,0],knee,.58,gunmetal,1,.44);
    rod([x-.61,knee[1],knee[2]],[x+.61,knee[1],knee[2]],.49,graphite,1,.49,10);
    armor(air?ivory:paint,[[x,.67+up,stride,1.14,1.22],[x,2.07+up,stride*.48,1.54,1.76],[x,2.52+up,stride*.44,1.21,1.22]]);
    armor(gunmetal,[[x,1.09+up,stride+.72,.42,.25],[x,2.23+up,stride*.48+.82,.84,.46]]);
    for(let k of [-1,1]){
      rod([x+k*.46,.65+up,stride+.39],[x+k*.53,knee[1]-.31,knee[2]+.37],.083,graphite,1,.075);
      rod([x+k*.50,1.45+up,stride*.6+.71],[x+k*.54,knee[1]-.31,knee[2]+.49],.067,piston,1,.058);
    }
    plate(x,knee[1]-.34,knee[2]+.4,1.08,.87,.79,ivory);
    plate(x,up+.035,stride+.21,1.52,.39,2.52,graphite);
    armor(gunmetal,[[x,up+.37,stride+.32,1.5,2.31],[x,up+.79,stride-.02,1.08,1.33]]);
    box(x,up+.22,stride+1.47,.88,.14,.045,gunmetal,1);
    if(air)rod([x,up,stride],[x,-1.18,stride],.37,light,3,.035);
  }
  return upload(gl.STATIC_DRAW);
}
const walkers=Array.from({length:16},(_,i)=>robotShape(false,i*tau/16)),flyer=robotShape(true,0);
// Original 39-metre industrial siege frame; its model is built in world-scale
// metres. Large armor faces, articulated legs, recessed vents and a bright core
// make its silhouette and scale legible at a distance.
let titanBody=null,titanLegs=null;
function titanChassis(){
  const gray='60666e',light='a6a7a0',dark='30343b',steel='737d87',red='8b4738',hot='ff864d';
  armor(dark,[[0,14.4,0,10,7],[0,18.3,0,12.8,9.6],[0,21.2,0,13,10]],.19);
  armor(gray,[[0,19.2,0,11.6,8.0],[0,24.1,0,17.8,11.7],[0,29.5,-.3,17.2,10.5],[0,31.2,-.38,13.9,8.3]],.22);
  armor(light,[[0,23.4,5.0,10.6,3.6],[0,27.5,5.55,13.7,3.2],[0,30.2,4.85,11.0,2.7]],.26);
  // Layered breastplate with a signature hexagonal reactor aperture.
  rod([0,25.25,5.8],[0,25.25,7.10],2.36,dark,1,2.25,6);
  rod([0,25.25,7.08],[0,25.25,7.21],1.85,red,1,1.75,6);
  rod([0,25.25,7.22],[0,25.25,7.27],1.32,hot,3,1.24,6);
  rod([0,25.25,7.28],[0,25.25,7.32],.67,'ffe2af',3,.64,6);
  for(let k of [-1,1]){
    armor(red,[[k*2.8,20.2,3.9,3.9,3.25],[k*6.45,23.5,4.9,4.6,2.7],[k*6.7,28.0,4.6,3.75,2.65]],.17);
    for(let i=0;i<4;i++)box(k*5.1,27.4-i*.77,6.18,2.6,.30,.17,dark,1);
    rod([k*3.3,17.5,4],[k*5.9,22.2,5.18],.37,dark,1,.32,8);
    rod([k*4.2,18.3,4.45],[k*5.4,21.2,5.03],.40,'b6b8b3',1,.38,8);
    // Broad shoulder armor with vertically stacked red identification panels.
    rod([k*7.25,27.0,0],[k*12.5,27.0,0],2.65,dark,1,2.35,12);
    armor(gray,[[k*11.7,25.0,0,7.1,8.0],[k*11.4,28.1,-.15,10.0,10.2],[k*10.7,32.6,-.7,8.9,8.9],[k*9.1,35.2,-1.0,5.5,6.5]],.24);
    armor(light,[[k*12.0,28.2,4.1,7.3,2.0],[k*11.55,31.2,4.05,6.7,2.1],[k*10.4,33.8,3.1,4.3,1.3]],.20);
    for(let i=0;i<3;i++){
      box(k*(11.4+(i-1)*1.65),31.95,4.94,.58,.65,.15,i===1?'ffae65':red,i===1?3:1);
      box(k*(11.4+(i-1)*1.65),30.7,5.18,1.1,.19,.08,dark,1);
    }
    // Huge forearms, hydraulic elbow and fingers. No separate projectile
    // attachment is needed; the twin shoulder ports launch the energy volley.
    armor(dark,[[k*12.8,22.3,.2,4.2,4.4],[k*12.5,26.7,0,5.2,5.7]]);
    rod([k*10.1,22.1,.7],[k*15.0,22.1,.7],1.9,steel,1,1.7,12);
    armor(red,[[k*13.4,14.7,1.0,5.4,5.7],[k*13.0,19.0,.55,6.4,7.0],[k*12.7,22.1,.45,5.3,5.9]],.21);
    armor(light,[[k*13.3,16.3,3.82,4.6,2.0],[k*13.0,20.9,3.55,5.1,2.5]],.18);
    for(let i=0;i<4;i++)box(k*13.0+(i-1.5)*.84,17.4,4.98,.40,1.52,.15,dark,1);
    plate(k*13.6,11.0,1.1,4.1,3.9,4.6,dark);
    for(let i=0;i<4;i++)plate(k*13.6+(i-1.5)*.87,11.6,3.45,.76,2.0,.80,gray);
    plate(k*13.6-k*2.2,11.6,2.1,1.1,2.35,1.5,gray);
    rod([k*11.1,26.2,-5.4],[k*11.1,33.1,-5.4],2.3,dark,1,2.10,10);
    for(let j=0;j<3;j++)rod([k*11.1+(j-1)*1.02,29.7+j*.13,-4.0],[k*11.1+(j-1)*1.02,30.4+j*.13,4.9],.48,steel,1,.42,8);
    for(let j=0;j<3;j++)rod([k*11.1+(j-1)*1.02,30.4+j*.13,4.89],[k*11.1+(j-1)*1.02,30.41+j*.13,5.04],.28,hot,3,.25,8);
    // Back-mounted cooling stacks, clearly a different shape from normal units.
    armor(gray,[[k*4.1,20.4,-5.0,4.9,3.4],[k*4.1,30.2,-5.8,5.1,3.7],[k*4.1,34.6,-6.0,3.2,3.1]],.18);
    for(let i=0;i<6;i++)box(k*4.1,23.1+i*1.45,-7.87,3.15,.43,.14,dark,1);
  }
  rod([0,30.4,0],[0,33.9,0],2.15,dark,1,2.3,10);
  armor(dark,[[0,32.5,.8,4.8,4.4],[0,34.0,.5,7.5,7.0],[0,36.6,.05,7.8,7.0],[0,38.5,-.12,5.0,4.7]],.20);
  armor(gray,[[0,34.1,.8,6.9,6.6],[0,36.9,.2,6.9,6.4],[0,38.65,-.08,4.8,4.4]],.24);
  box(0,34.8,3.85,5.05,1.02,.42,dark);
  box(0,35.08,4.10,4.15,.36,.12,'ffc477',3);
  plate(0,32.95,2.85,3.7,1.75,2.7,steel);
  for(let k of [-1,1]){
    rod([k*2.9,36.8,.3],[k*3.2,39.2,-.15],.15,dark,1,.08,6);
    box(k*2.7,33.2,3.65,1.25,.85,.42,red,1);
  }
  return upload(gl.STATIC_DRAW);
}
function titanLegFrames(phase){
  const gray='60666e',light='a6a7a0',dark='30343b',red='8b4738';
  const swing=Math.sin(phase),lift=Math.cos(phase);
  for(const k of [-1,1]){
    const x=k*5.4,z=k*swing*1.45,up=Math.max(0,k*lift)*.8;
    const knee=[x,9.0+up,z*.47+1.0];
    rod([k*4.0,17.0,0],knee,1.77,dark,1,1.55,12);
    armor(gray,[[x,10.4+up,knee[2],5.3,5.8],[k*4.8,15.7,.25,5.9,6.2],[k*4.2,17.4,0,5.3,4.8]],.20);
    rod([x-2.35,knee[1],knee[2]],[x+2.35,knee[1],knee[2]],1.85,dark,1,1.8,12);
    armor(gray,[[x,2.5+up,z,5.7,5.9],[x,6.9+up,z*.64,6.65,6.0],[x,9.6+up,z*.46,5.8,5.2]],.21);
    armor(light,[[x,3.3+up,z+2.0,5.2,3.1],[x,7.2+up,z*.64+2.5,5.1,2.7],[x,9.6+up,z*.47+2.45,4.6,2.4]],.19);
    plate(x,knee[1]-.85,knee[2]+1.75,4.5,2.2,2.8,red);
    for(const side of [-1,1]){
      rod([x+side*2.65,3.0+up,z-.5],[x+side*2.45,8.7+up,z*.47],.38,dark,1,.31,8);
      rod([x+side*2.7,6.2+up,z*.65],[x+side*2.45,8.9+up,z*.47],.35,'a6a7a0',1,.26,8);
    }
    plate(x,up+.06,z+1.25,7.2,2.0,9.0,dark);
    armor(gray,[[x,up+.8,z+1.3,7.2,8.7],[x,up+2.4,z+.45,6.4,7.6],[x,up+3.25,z-.62,5.3,4.7]],.16);
    for(let i=0;i<3;i++)plate(x+(i-1)*1.98,up+.25,z+4.55,1.71,1.45,2.4,'898987');
  }
  return upload(gl.STATIC_DRAW);
}
function titanAssets(){
  if(!titanBody){titanBody=titanChassis();titanLegs=Array.from({length:12},(_,i)=>titanLegFrames(i*tau/12));}
}
function drawRobots(wm){
  const visible=linked.playing && linked.peer && linked.kind==='coop' ? [...enemies,linked.peer] : enemies;
  for(const e of visible){
    if(e.hp<=0)continue;
    const model=mat(trans(e.pos),enemyBasis(e));
    const moving=active&&Math.hypot(e.vel[0],e.vel[2])>.25;
    if(e.drone||e.ship){draw(e.ship?carrierMesh:droneMesh,mat(wm,model),point(inv(model),eyePos()),model);}
    else if(e.titan){
      titanAssets();
      const phase=moving?Math.floor(e.gait/tau*12)%12:3;
      const upper=mat(model,trans([0,moving?Math.abs(Math.sin(phase*tau/12))*.18:0,0]));
      draw(titanBody,mat(wm,upper),point(inv(upper),eyePos()),upper);
      draw(titanLegs[phase],mat(wm,model),point(inv(model),eyePos()),model);
    }else{
      const phase=moving?Math.floor(e.gait/tau*16)%16:4;
      if(!e.home){
        const upper=mat(model,trans([0,moving?Math.abs(Math.sin(phase*tau/16))*.17:0,0]));
        draw(groundChassis,mat(wm,upper),point(inv(upper),eyePos()),upper);
      }
      draw(e.home?flyer:walkers[phase],mat(wm,model),point(inv(model),eyePos()),model);
    }
  }
}

// World-space corner marks share the city's depth buffer and stereo parallax.
function aimBrackets(enemy,tint='49ffbb'){
  const center=target(enemy), toPilot=sub(eyePos(),center), distance=len(toPilot);
  const normal=unit(toPilot);
  const up=point(basis(),[0,1,0],0);
  const x=unit(cross(Math.abs(dot(up,normal))>.98?[1,0,0]:up,normal));
  const y=cross(normal,x);
  const radius=clamp((enemy.ship?31:enemy.drone?2.6:enemy.titan?13.2:4.65)/distance,.025,enemy.ship?.44:enemy.titan?.36:.24)*distance;
  const thickness=distance*.0028;
  const at=(u,v,z)=>add(center,add(mul(normal,z),add(mul(x,u),mul(y,v))));
  function strip(u,v,w,h,z,color){
    quad(at(u,v,z),at(u+w,v,z),at(u+w,v+h,z),at(u,v+h,z),color,3);
  }
  for(const a of [-1,1])for(const b of [-1,1]){
    for(const outline of [true,false]){
      const pad=outline?thickness*.55:0;
      const r=radius+pad, width=thickness+2*pad, span=radius*.29+2*pad;
      const z=outline?0:distance*.001, color=outline?'062528':tint;
      strip(a*r,b*r,-a*span,-b*width,z,color);
      strip(a*r,b*r,-a*width,-b*span,z,color);
    }
  }
}
// Transient effects use one depth-tested batch for both eyes. No camera shake.
const particles=[],burstBuffer=gl.createBuffer();
let burstBatch=null;
const smoke=11,flame=12,spark=13,flash=14;
function burst(center,destroyed=false,hull=false,multiplier=1){
  const size=(destroyed?1:.24)*(hull ? .21:1)*multiplier;
  const random=(a,b)=>a+(b-a)*Math.random();
  const addParticle=(kind,life,radius,velocity,offset=[0,0,0],delay=0)=>{
    particles.push({kind,life,radius:radius*size,v:velocity,pos:add(center,mul(offset,size)),
      age:-delay,spin:random(-pi,pi),phase:Math.random(),size});
  };
  addParticle(flash,destroyed ? .27:.14,8,[0,0,0]);
  for(let i=0;i<(destroyed?46:16);i++){
    const speed=random(8,35)*(hull ? .35:destroyed?1:.63);
    const dir=unit([random(-1,1),random(-.55,1.15),random(-1,1)]);
    addParticle(spark,random(.22,destroyed?1.24:.52),random(.052,.106),mul(dir,speed));
  }
  for(let i=0;i<(destroyed?13:4);i++){
    const offset=[random(-1.8,1.8),random(-2.3,2.3),random(-1.8,1.8)];
    const drift=mul([offset[0]*1.36,random(2,7),offset[2]*1.36],size);
    const delay=i===0?0:Math.random()*(destroyed ? .24:.04);
    addParticle(flame,random(.42,.95)*(destroyed?1:.34),random(2.6,4.7),drift,offset,delay);
    addParticle(smoke,random(1.6,2.85)*(destroyed?1:.36),random(3,5.1),
      add(drift,[.9,1,0]),offset,delay+.06);
  }
  if(particles.length>240)particles.splice(0,particles.length-240);
}
function advanceBursts(dt){
  let count=0;
  for(const part of particles){
    part.age+=dt;
    if(part.age>=part.life)continue;
    if(part.age>0){
      const step=Math.min(part.age,dt);
      if(part.kind===spark){
        const drag=Math.exp(-1.35*step);
        if(!isSpace()){part.v[0]*=drag;part.v[2]*=drag;part.v[1]=part.v[1]*drag-18*step;}
      }
      for(let i=0;i<3;i++)part.pos[i]+=part.v[i]*step;
      if(!isSpace()&&part.pos[1]<.25){
        part.pos[1]=.25;part.v[1]=Math.abs(part.v[1])*.37;
      }
    }
    particles[count++]=part;
  }
  particles.length=count;
}
// World-space quads respect occlusion. Both eyes use the same centre poses.
function opticalEffects(pilot){
  function quadFX(pos,x,y,tint,alpha,style){
    for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
      for(let i=0;i<3;i++)mesh.push(pos[i]+u*x[i]+v*y[i]);
      mesh.push(u,v,alpha,...color(tint),style);
    }
  }
  function glow(pos,r,tint,strength=.86){
    const d=sub(pilot,pos),dist=len(d);
    if(dist<.7||dist>270)return;
    const n=mul(d,1/dist),x=unit(cross(n,Math.abs(n[1])<.97?[0,1,0]:[0,0,1]));
    quadFX(pos,mul(x,r*1.46),mul(cross(n,x),r),tint,strength,18);
  }
  function stain(x,z,y,width,length,amount,slope=0){
    const dir=unit([slope,0,1]);
    quadFX([x,y,z],mul([dir[2],0,-dir[0]],width),mul(dir,length),'050917',amount,19);
  }
  const base=currentLevel==='base';
  if(!isSpace()){
    for(const e of enemies){
      if(e.hp<=0)continue;
      const [x,y,z]=e.pos,s=e.titan?4:1;
      const dx=base?1.87:1.27,dz=base?3.78:2.86;
      if(!e.home){
        stain(x,z,.134,4.1*s,2.8*s,.55);
        for(const k of [-1,1]){
          const foot=point(rot(e.yaw,'y'),[k*1.23*s,0,.35*s],0);
          stain(x+foot[0],z+foot[2],.15,1.65*s,2.1*s,.56);
        }
      }
      const altitude=y+s*4.2;
      stain(x+altitude*dx,z+altitude*dz,.123,4.7*s,Math.hypot(dx,dz)*5.42*s,e.home?.21:.37,dx/dz);
      const front=point(enemyBasis(e),[0,0,1],0);
      const facing=dot(front,unit(sub(pilot,e.pos)));
      if(facing>.1){
        const sensor=e.titan?[0,35.22,4.28]:[-.24,7.92,1.12];
        glow(add(e.pos,point(enemyBasis(e),sensor,0)),s*1.17,e.home?'7ddfff':'ff6228',facing*1.68);
        if(!e.titan)glow(add(e.pos,point(enemyBasis(e),[0,6.36,1.68],0)),.82,e.home?'75ccff':'ff8124',facing*.8);
      }
    }
    if(base){
      for(let z=-175;z<180;z+=24)glow([-13,6.18,z-.91],1.54,'ffbc6d',.95);
      for(let x=-168;x<96;x+=28)glow([x,6.28,71.09],1.36,'ffd794',.93);
      for(let z=-177;z<180;z+=12)for(const x of [97.6,152.4])glow([x,.44,z],1.28,'68cfff',1.26);
      glow([81,25.6,42],2.9,'ff6329',.67+.53*Math.sin(t*5));
    }else{
      for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
        if(Math.abs(i*64-pilot[0])+Math.abs(j*64-pilot[2])>128)continue;
        for(const side of [-1,1]){
          glow([i*64+side*5.43,7.98,j*64+10],1.46,'ffe3af',.77);
          glow([i*64+side*5.25,4.56+(side>0?0:.82),j*64+side*8.2+.22],.89,side>0?'4cffb4':'ff401e',.88);
        }
      }
    }
  }else{
    for(const e of enemies){
      if(e.hp<=0)continue;
      const at=v=>add(e.pos,point(enemyBasis(e),v,0));
      if(e.ship){
        for(const k of [-1,1])glow(at([k*14.65,.25,-5.7]),7.8,'73bcff',1.2);
      }else{
        const ram=e.phase==='charge'||e.phase==='windup';
        glow(at([0,-.36,2.26]),ram?2.32:1.26,ram?'ff6b25':'76caff',ram?1.32:.63);
      }
    }
  }
  for(const b of bolts)glow(b.pos,1.52,'ff8b28',1.37);
  for(const b of beams)glow(b.b,2.28,'92ffee',b.life*8.);
  for(const m of missiles)glow(m.pos,1.47,'ff5f23',1.1);
}
function buildBursts(){
  burstBatch=null;
  const pilot=eyePos();
  opticalEffects(pilot);
  for(const q of particles)q.depth=len(sub(q.pos,pilot));
  particles.sort((a,b)=>b.depth-a.depth);
  for(const q of particles){
    if(q.age<0||q.depth<.65)continue;
    const f=q.age/q.life;
    const n=unit(sub(pilot,q.pos));
    const tangent=unit(cross(n,Math.abs(n[1])>.99?[1,0,0]:[0,1,0]));
    let x,y;
    if(q.kind===spark){
      const width=Math.max(q.depth*.0019,q.radius*Math.sqrt(q.size));
      x=mul(unit(cross(q.v,n)),width);
      y=mul(unit(cross(n,x)),width+len(q.v)*.027);
    }else{
      const r=Math.min(q.depth*.46,q.radius*(q.kind===flash?1:.32+Math.sqrt(f)));
      const a=q.spin+f*.45;
      x=mul(add(mul(tangent,Math.cos(a)),mul(cross(n,tangent),Math.sin(a))),r);
      y=cross(n,x);
    }
    for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
      mesh.push(q.pos[0]+u*x[0]+v*y[0],q.pos[1]+u*x[1]+v*y[1],
        q.pos[2]+u*x[2]+v*y[2],u,v,f,q.phase,q.size,0,q.kind);
    }
  }
  if(mesh.length)burstBatch=dynamicBatch(burstBuffer);
}
function drawBursts(matrix,from){
  if(!burstBatch)return;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  draw(burstBatch,matrix,from);
  gl.disable(gl.BLEND);
}

// Small hollow cues for other visible contacts. Keep the green brackets
// exclusive to the selected one. The triangles share world depth and scale.
const cueBuffer=gl.createBuffer();
let contactBatch=null;
function prepareContacts(){
  contactBatch=null;
  if(mode!=='play')return;
  const eye=eyePos(), up=point(basis(),[0,1,0],0);
  const visible=isSpace()?enemies.filter(e=>e.hp>0).sort((a,b)=>Number(!!b.ship)-Number(!!a.ship)||len(sub(a.pos,eye))-len(sub(b.pos,eye))).slice(0,8):enemies;
  for(const enemy of visible){
    if(enemy.hp<=0||locked(enemy))continue;
    const pos=target(enemy), ray=sub(pos,eye),distance=len(ray);
    if(distance<6||distance>(enemy.ship?300:enemy.titan?225:enemy.drone?120:160)||!clearPath(eye,pos))continue;
    const normal=unit(ray),right=unit(cross(normal,up)),vertical=cross(right,normal);
    const width=Math.max(enemy.drone?.70:1.05,distance*(enemy.drone?.009:.016));
    const center=add(pos,mul(vertical,(enemy.ship?21:enemy.drone?2.1:enemy.titan?17.0:5.42)+width*.9));
    const at=(x,y)=>add(center,add(mul(right,x*width),mul(vertical,y*width)));
    for(const side of [-1,1]){
      const a=at(side*.82,.55),b=at(0,-.63);
      for(const [tint,weight,alpha] of [['203438',.004,.53],[enemy.drone&&(enemy.phase==='charge'||enemy.phase==='windup')?'ff7659':'ffefcc',enemy.drone?.0018:.0022,.85]]){
        const line=(u,v)=>markLine(u,v,distance*weight,tint,alpha,eye);
        line(a,b);
        line(a,at(side*.24,.55));
      }
    }
  }
  if(mesh.length)contactBatch=dynamicBatch(cueBuffer);
}

const stereoLoc=gl.getUniformLocation(program,'stereo');
const impactPosLoc=gl.getUniformLocation(program,'impactPos'), impactLightLoc=gl.getUniformLocation(program,'impactLight');
function updateImpactLight(){
  let weight=0,location=[0,0,0],intensity=0;
  const from=eyePos();
  for(const q of particles){
    if(q.kind!==flash||q.age<0||q.age>q.life)continue;
    const energy=Math.min(1.8,q.size*.19)*Math.pow(1-q.age/q.life,2);
    const score=energy/(8+len(sub(from,q.pos)));
    if(score>weight){location=q.pos;weight=score;intensity=energy;}
  }
  gl.useProgram(program);
  gl.uniform1f(stereoLoc,session?1:0);
  gl.uniform3fv(impactPosLoc,location);
  gl.uniform3fv(impactLightLoc,[intensity*1.48,intensity*.66,intensity*.19]);
}
function movingWorld(){
  updateImpactLight();
  prepareContacts();
  if(linked.playing && linked.kind==='coop' && linked.peer)aimBrackets(linked.peer,'60e5ff');
  buildBursts();
  if(beamLock)aimBrackets(beamLock);
  for(const e of pulseLocks)if(e!==beamLock)aimBrackets(e,'ffc577');
for(let b of beams)rod(b.a,b.b,.09,b.tint||'aaffea',3,.035);
for(const b of bolts){
  const tail=add(b.pos,mul(b.dir,-2.2));
  rod(tail,b.pos,.31,'ff8d38',3,.31,9);
  rod(add(tail,mul(b.dir,.35)),add(b.pos,mul(b.dir,.37)),.15,'fff4b7',3,.07,7);
}
function ring(center,radius,width,color,dashed=false){
  const at=(r,a)=>[center[0]+r*Math.cos(a),.19,center[2]+r*Math.sin(a)];
  for(let i=0;i<64;i++){
    if(dashed&&i%3===1)continue;
    const a=i*tau/64,b=(i+1)*tau/64;
    quad(at(radius-width,a),at(radius+width,a),at(radius+width,b),at(radius-width,b),color,3);
  }
}
for(const e of enemies)if(e.titan&&e.hp>0&&e.windup>0){
  ring(e.pos,30,.24,'cc6b3c',true);
  ring(e.pos,4+(1-e.windup/1.4)*25,.13,'e7a361',true);
}
for(const w of shockwaves){ring(w.pos,w.radius,.66,'ffb457');ring(w.pos,Math.max(.5,w.radius-1.65),.18,'d47c48');}
for(const e of enemies)if(!isSpace()&&!e.titan&&e.hp>0&&t<e.dashUntil){
  const v=unit([e.vel[0],0,e.vel[2]]);
  const origin=add(e.pos,[0,e.home?2.7:2.5,0]);
  rod(origin,add(origin,mul(v,-2.4)),.25,e.home?'9fdbff':'ffd591',3,.035,6);
}
// Distinct exhaust: the orange luminous streak identifies a committed ram.
if(isSpace())for(const e of enemies){
  if(e.hp<=0)continue;
  const m=enemyBasis(e),at=v=>add(e.pos,point(m,v,0));
  if(e.drone){
    const charging=e.phase==='charge',tail=charging?9.5:3.1;
    rod(at([0,0,-2.40]),at([0,0,-tail-2.0]),charging?.23:.095,charging?'91c7ff':'6093be',3,.010,5);
    if(charging)rod(at([0,0,-2.45]),at([0,0,-tail*.66-1.8]),.065,'e5f5ff',3,.005,5);
    if(e.phase==='windup')rod(at([-.22,-.09,2.17]),at([.22,-.09,2.17]),.075,'ffc28a',3,.075,5);
  }else if(e.ship){
    // Orbiting reserve seeds remain tethered to the ark until they detach;
    // their count is the same finite reserve used by the launch logic.
    for(let i=0;i<carrierReserve;i++){
      const {pos}=reserveSlot(e,i),axis=point(m,[0,0,1],0);
      rod(add(pos,mul(axis,-1.45)),add(pos,mul(axis,.40)),.53,'8298ad',16,.36,6);
      rod(add(pos,mul(axis,.40)),add(pos,mul(axis,1.62)),.36,'c2d8e5',16,.035,6);
      rod(add(pos,mul(axis,-1.48)),add(pos,mul(axis,-2.65)),.10,'8cb9da',3,.012,5);
    }
  }
}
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
function gauntlet(s,rest=false){
  const k=s==='left'?-1:1,h=hands[s],free=!rest&&h.j&&!h.held;
  const root=session?[k*.40,-.36,.075]:[k*.79,-.67,-.52];
  const b=rest?restingWrist(k):armEnd(s);
  const elbow=session?add(mix(root,b,.48),[k*.117,-.156,.055])
                     :add(mix(root,b,.32),[k*.08,-.019,.026]);
  rod(root,elbow,.106,graphite,1,.086,8);
  rod(elbow,b,.093,gunmetal,1,.065,10);
  collar(elbow,b,.22,.083,.106,'607685');
  for(let i=0;i<5;i++)collar(elbow,b,.46+i*.041,.008,.091,i===0?gunmetal:graphite);
  for(let side of [-1,1]){
    const offset=[side*.057,.063,.014];
    rod(add(mix(elbow,b,.18),offset),add(mix(elbow,b,.9),offset),.014,graphite,1,.012,8);
    rod(add(mix(elbow,b,.33),offset),add(mix(elbow,b,.6),offset),.015,piston,1,.015,8);
  }
  collar(elbow,b,.42,.012,.098,safety);
  collar(elbow,b,.68,.046,.083,graphite);
  collar(elbow,b,.82,.016,.076,piston);
  for(let i of [-1,1]){
    let off=[i*.042,.071,0];
    rod(add(mix(elbow,b,.25),off),add(mix(elbow,b,.76),off),.012,piston,1,.008,6);
  }
  const wrist=free||(!rest&&h.pad)?weaponWrist(s):[-k*.18,.07,-.98];
  const end=add(b,mul(wrist,.13));
  rod(b,end,.082,graphite,1,.089,8);
  collar(b,end,.11,.005,.087,'d5aa62',3);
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
    for(let i of [-1,1]){
      for(let j of [-1,1]){
        const x=end[0]+i*.058,z=end[2]+.052+j*.036;
        rod([x,end[1]+.08,z],[x,end[1]+.095,z],.007,graphite,1,.006,6);
      }
    }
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
  if(s==='right'&&!rest&&selectedWeapon().id!=='fists'){
    const weapon=selectedWeapon(),axis=weaponWrist(s);
    const at=d=>add(b,mul(axis,d));
    const right=unit(cross(axis,Math.abs(axis[1])>.94?[1,0,0]:[0,1,0]));
    if(weapon.id==='blade'){
      rod(at(.08),at(.28),.085,graphite,1,.065,8);
      rod(add(at(.23),mul(right,-.15)),add(at(.23),mul(right,.15)),.035,'a1a9b1',1,.035,8);
      rod(at(.28),at(.96),.049,'7f89ff',3,.026,7);
      rod(at(.30),at(1.20),.021,'e0e5ff',3,.008,6);
      for(let k of [-1,1]){
        const a=add(at(.31),mul(right,k*.048)),q=add(at(.91),mul(right,k*.024));
        quad(a,q,at(1.20),at(.33),'a8b7ff',3);
      }
    }else{
      const tint=weapon.id==='pulse'?'ffb968':'89f8d9';
      rod(at(.05),at(.28),.114,graphite,1,.102,8);
      rod(at(.24),at(.55),.083,'74838a',1,.054,8);
      for(let k of [-1,1])rod(add(at(.15),mul(right,k*.085)),add(at(.46),mul(right,k*.082)),.023,gunmetal,1,.019,6);
      rod(at(.50),at(.57),.061,tint,3,.052,8);
      rod(at(.57),at(.58),.037,'182927',1,.037,8);
    }
  }
}
// Reuse the rigid arm mesh on each side while piloting. Only tracked
// joints and free arms need new geometry for each stereo frame.
const restingArms = {};
function cockpit() {
  const arms = [];
  for (const side of sides) {
    if (session && !restingArms[side]) {
      gauntlet(side,true);
      restingArms[side] = upload(gl.STATIC_DRAW);
    }
  }
  for (const side of sides) {
    const hand = hands[side];
    const punching = side === flatSwingSide && flatPunch > 0;
    if (punching || hand.pad || (hand.j && !hand.held) || (!session&&side==='right'&&selectedWeapon().id!=='fists')) gauntlet(side);
    else if(session) arms.push(restingArms[side]);
  }
  // Mechanical arms live outside the glass. Pilot gloves and the aiming
  // guide need their own batch to participate in cockpit depth testing.
  if (mesh.length) arms.push(dynamicBatch(armBuffer));
  for (const side of sides) {
    const hand = hands[side];
    if(hand.pad){
      const {body,start,axis,trigger}=hand.pad;
      const at=(x,y,z)=>point(body,[x,y,z]);
      const color=trigger?'fff2ca':side==='left'?'9fd6ff':selectedWeapon().tint;
      const sideSign=side==='left'?-1:1;
      rod(at(0,-.091,.026),at(0,-.018,.005),.016,'303d47',1,.021,10);
      rod(at(0,-.018,.005),at(0,.013,-.003),.021,'a0a6a3',1,.033,12);
      rod(at(0,.013,-.003),at(0,.018,-.004),.033,'364451',1,.034,12);
      rod(at(0,.018,-.004),at(0,.020,-.004),.034,color,3,.034,12);
      rod(at(0,.020,-.004),at(0,.024,-.005),.034,'111920',1,.031,12);
      const tipX=-.013*sideSign+hand.pad.x*.006,tipZ=-.011+hand.pad.y*.006;
      rod(at(-.013*sideSign,.024,-.011),at(tipX,.034,tipZ),.005,'495461',1,.004,7);
      rod(at(tipX,.034,tipZ),at(tipX,.038,tipZ),.010,'29363e',1,.009,10);
      for(const k of [-1,1]){
        const x=(.012+.004*k)*sideSign,z=-.006-.010*k;
        rod(at(x,.024,z),at(x,.028,z),.0062,'62727a',1,.0054,8);
      }
      rod(at(0,.003,-.022),at(0,-.013,trigger?-.023:-.029),.010,'343941',1,.007,8);
      if(!chooser.open&&side==='right'&&mode==='play'){
        const d=beamLock?point(inv(basis()),unit(sub(target(beamLock),world(start))),0):axis;
        rod(add(start,mul(d,.04)),add(start,mul(d,1.7)),.0017,beamLock?'9fffe7':color,3,.001,4);
      }
      continue;
    }
    if (!hand.j) continue;
    const j = hand.j;
    const tint = hand.held ? 'e9be72' : 'c7c4d6';
    const across=unit(sub(j[base('index')],j[base('pinky')]));
    const palm=mix(j[base('index')],j[base('pinky')],.5);
    const normal=unit(cross(across,sub(palm,j.wrist)));
    const back=mul(normal,side==='left'?-.012:.012);
    rod(j.wrist,palm,.027,'474654',1,.035,8);
    rod(add(mix(j.wrist,palm,.22),back),add(mix(j.wrist,palm,.81),back),.025,'858391',1,.027,6);
    for (const f of ['thumb','index','middle','ring','pinky']) {
      const a = j[f==='thumb' ? 'thumb-phalanx-proximal' : base(f)];
      const b = j[f==='thumb' ? 'thumb-phalanx-distal' : mid(f)];
      rod(j.wrist,a,.010,'504e59',1,.012,6);
      rod(a,b,.0105,'a5a1aa',1,.009,6);
      rod(b,j[tip(f)],.009,'747482',1,.0065,6);
      collar(a,b,.77,.003,.010,tint,3);
    }
    if (hand.gun > .075&&hand.menuHover<0&&selectedWeapon().kind==='ranged') {
      const start=j[tip('index')];
      const d=beamLock ? point(inv(basis()),unit(sub(target(beamLock),world(start))),0)
                       : unit(sub(start,j[base('index')]));
      rod(start,add(start,mul(d,1.7)),.0017,'aeffda',3,.001,4);
    }
  }
  return {arms, gloves:mesh.length ? dynamicBatch(cab) : null};
}
// The readout is rendered on a physical panel so both eyes see it at the correct depth.
const display=document.createElement('canvas');display.width=1024;display.height=512;const ink=display.getContext('2d'),tex=gl.createTexture(),tp=gl.createProgram();
for(let [k,src] of [[gl.VERTEX_SHADER,'attribute vec3 pos;attribute vec2 uv;uniform mat4 vp;varying vec2 v;void main(){v=uv;gl_Position=vp*vec4(pos,1.);}'],[gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 v;uniform sampler2D tex;void main(){gl_FragColor=texture2D(tex,v);}']]){let s=gl.createShader(k);gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(tp,s)}gl.linkProgram(tp);
// Draw all instruments into a single atlas at 10 Hz. The cockpit remains
// locked to the seat and both eyes use the same readings each frame.
const screenBuf=gl.createBuffer();
const pa=gl.getAttribLocation(tp,'pos'),ua=gl.getAttribLocation(tp,'uv');
const tm=gl.getUniformLocation(tp,'vp');
gl.bindBuffer(gl.ARRAY_BUFFER,screenBuf);
gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(glass),gl.STATIC_DRAW);
gl.bindTexture(gl.TEXTURE_2D,tex);
for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,512,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
// The same cards rendered on a small transparent texture are physically
// anchored to the seat, just below the forward view. Index fingertip hit
// testing uses these exact seat-space bounds in every XR frame.
const weaponCanvas=document.createElement('canvas');
weaponCanvas.width=1024;weaponCanvas.height=256;
const weaponInk=weaponCanvas.getContext('2d'),weaponTex=gl.createTexture(),weaponBuf=gl.createBuffer();
let menuPaintKey='';
const menuVertices=[];
for(const [a,b] of [[0,0],[0,1],[1,1],[0,0],[1,1],[1,0]])menuVertices.push((a-.5)*menu.w,menu.y+(.5-b)*menu.h,menu.z,a,b);
gl.activeTexture(gl.TEXTURE0);
gl.bindTexture(gl.TEXTURE_2D,weaponTex);
for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,256,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
gl.bindBuffer(gl.ARRAY_BUFFER,weaponBuf);
gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(menuVertices),gl.STATIC_DRAW);
function drawWeaponIcon(ctx,i,x,y,color){
  ctx.strokeStyle=color;ctx.lineWidth=6;ctx.lineJoin='round';ctx.lineCap='round';
  function path(points,close=false){
    ctx.beginPath();ctx.moveTo(x+points[0][0],y+points[0][1]);
    for(const p of points.slice(1))ctx.lineTo(x+p[0],y+p[1]);
    if(close)ctx.closePath();ctx.stroke();
  }
  if(i===0){path([[-49,-9],[7,-9],[40,-22],[49,-12],[49,7],[10,7],[-5,17],[-15,34],[-32,34],[-23,7],[-49,7]],true);path([[54,-6],[70,-6]]);}
  if(i===1){path([[-50,-16],[27,-16],[48,-5],[48,17],[-47,17]],true);path([[-16,17],[-21,37],[-38,37],[-29,17]]);path([[4,-9],[4,10]]);path([[14,-9],[14,10]]);path([[54,3],[68,3]]);}
  if(i===2){path([[-36,30],[-19,14],[24,-34],[52,-39],[44,-10],[-8,25],[-24,42]],true);path([[-34,12],[-11,34]]);path([[-35,31],[-46,43]]);}
  if(i===3){path([[-45,-8],[-30,-23],[5,-23],[30,-9],[44,11],[33,33],[-17,33],[-38,17]],true);path([[-22,-19],[-10,3],[30,3]]);path([[2,-22],[12,-1]]);}
}
function paintWeaponHUD(){
  const hover=Math.max(hands.left.menuHover,hands.right.menuHover),key=weaponIndex+'|'+hover+'|'+pulseLocks.length;
  if(key===menuPaintKey)return;
  menuPaintKey=key;
  const ctx=weaponInk;ctx.clearRect(0,0,1024,256);
  for(let i=0;i<4;i++){
    const x=i*256+6,selected=i===weaponIndex,focused=i===hover,color=selected?'#b7ffe8':focused?'#ffe3a1':'#a0bfd0';
    ctx.fillStyle=selected?'rgba(18,93,86,.92)':focused?'rgba(69,69,75,.89)':'rgba(15,32,45,.79)';
    ctx.fillRect(x,8,244,236);ctx.strokeStyle=color;ctx.lineWidth=selected||focused?5:2;ctx.strokeRect(x+2,10,240,232);
    ctx.fillStyle=color;ctx.fillRect(x+9,17,selected?65:26,5);
    drawWeaponIcon(ctx,i,x+122,75,color);
    ctx.textAlign='center';ctx.fillStyle=selected?'#f0fff7':'#dbe7ee';
    ctx.font='bold 33px monospace';ctx.fillText(weapons[i].name,x+122,171);
    ctx.fillStyle=color;ctx.font='bold 21px monospace';ctx.fillText(i===1?(selected?pulseLocks.length+' / '+pulseLimit+' LOCKS':'MULTI'):selected?'EQUIPPED':weapons[i].kind==='melee'?'SWING':'BLASTER',x+122,213);
  }
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,weaponTex);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,weaponCanvas);
}
// The closed tab and the open panel share a texture. Repaint on state changes only.
const missionCanvas=document.createElement('canvas'),missionInk=missionCanvas.getContext('2d');
const missionTex=gl.createTexture(),missionBuf=gl.createBuffer();
gl.bindTexture(gl.TEXTURE_2D,missionTex);
for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
let missionPaintKey='';
function missionArt(ctx,i,x,y){
  ctx.save();ctx.translate(x,y);
  ctx.beginPath();ctx.rect(0,0,154,94);ctx.clip();
  const bg=ctx.createLinearGradient(0,0,0,94);
  bg.addColorStop(0,['#573c57','#255278','#0e152a'][i]);
  bg.addColorStop(1,['#ffa652','#ffdcac','#384674'][i]);
  ctx.fillStyle=bg;ctx.fillRect(0,0,154,94);
  function disc(a,b,r,color){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(a,b,r,0,tau);ctx.fill();
  }
  if(i===0){
    disc(106,41,22,'#ffe4ad');
    for(const j of [0,1]){
      ctx.fillStyle=j?'#2d2939':'#884442';ctx.beginPath();ctx.moveTo(0,98);
      for(let k=0;k<=16;k++)ctx.lineTo(k*10,54+17*j+Math.sin(k*1.28+j*5)*10+Math.cos(k*3)*4);
      ctx.lineTo(160,98);ctx.fill();
    }
    ctx.fillStyle='#151e2b';ctx.fillRect(30,37,7,51);ctx.fillRect(22,33,23,11);ctx.fillRect(32,20,2,18);
    ctx.fillStyle='#ffb364';ctx.fillRect(23,35,21,3);
  }else if(i===1){
    disc(50,38,14,'#ffe9c6');
    for(let k=0;k<10;k++){
      const h=[33,53,47,26,39,61,80,58,41,32][k];
      ctx.fillStyle=k%2?'#203747':'#152737';ctx.fillRect(k*16,94-h,16,h);
      ctx.fillStyle='#f2c48a';
      for(let j=0;j<h-12;j+=9)if((k+j)%3!==1)ctx.fillRect(k*16+4,99-h+j,7,3);
    }
  }else{
    for(let j=0;j<25;j++)disc((j*71)%153,(j*j*53)%93,1.2,'#cdeaff');
    ctx.translate(96,62);ctx.rotate(.22);
    disc(0,0,53,'#f0d6b2');ctx.clip();
    for(let j=0;j<13;j++){ctx.fillStyle=['#975138','#c38c64','#f9e5c7'][j%3];ctx.fillRect(-55,-50+j*9,110,j%2?4:7)}
    disc(-20,10,7,'#ae542b');
    const shade=ctx.createLinearGradient(-45,-15,49,9);shade.addColorStop(0,'#070c2000');shade.addColorStop(1,'#070c20ef');
    ctx.fillStyle=shade;ctx.fillRect(-54,-54,108,108);
  }
  ctx.restore();
}
function paintMissions(){
  const {open,index,hover}=chooser;
  const bothPads=!!(hands.left.pad&&hands.right.pad),right=!!hands.right.pad,left=!!hands.left.pad;
  const roomPaint=vrLobby.page?[vrLobby.page,vrLobby.focus,vrLobby.kind,vrLobby.map,vrLobby.code,linked.room,!!linked.socket,linked.playing,linked.notice].join('|'):'';
  const key=[open,index,hover,currentLevel,campaignCleared,roomPaint,exitError,left,right,!!hands.left.j,!!hands.right.j].join('/');
  if(key===missionPaintKey)return;
  missionPaintKey=key;
  const ctx=missionInk,panel=open?missionPanel:missionTab;
  const w=open?1024:336,h=open?768:256;
  if(missionCanvas.width!==w){missionCanvas.width=w;missionCanvas.height=h}
  ctx.clearRect(0,0,w,h);
  function box(x,y,width,height,fill,line,thickness=3){
    ctx.fillStyle=fill;ctx.fillRect(x,y,width,height);
    if(line){ctx.strokeStyle=line;ctx.lineWidth=thickness;ctx.strokeRect(x,y,width,height)}
  }
  function label(str,x,y,size,color,align='left'){
    ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;
    ctx.font='bold '+size+'px system-ui, sans-serif';ctx.fillText(str,x,y);
  }
  const white='#edf8ff',light='#abc8d8',aqua='#86f5d3',amber='#ffcb83';
  if(!open){
    box(4,9,w-8,h-18,hover===0?'#524430':'#152f3bef',amber,5);
    for(let i=0;i<3;i++){
      box(109,42+i*24,12,11,amber);box(134,42+i*24,93,11,amber);
    }
    label('MENU',168,152,40,white,'center');
    label(bothPads?'CLICK STICK':left||right?'TAP / CLICK STICK':'TAP TO OPEN',168,206,25,amber,'center');
  }else if(vrLobby.page){
    paintVRLobby(box,label,hover,right||left);
  }else{
    box(3,3,1018,762,'#071721fb','#588091',5);
    box(36,31,62,6,aqua);
    label('COCKPIT MENU',36,81,49,white);
    label('GAME PAUSED',980,74,26,amber,'right');
    const instruction=right?'Stick up / down to select     A to confirm     B to return':
      left?'Stick up / down to select     X to confirm     Y to return':'Tap a mission, Multiplayer or Exit VR';
    label(instruction,38,122,24,light);
    missionBoxes.slice(0,3).forEach(([x,y,bw,bh],i)=>{
      const pick=index===i,over=hover===i,current=stageOrder[i]===currentLevel;
      box(x,y,bw,bh,pick?'#15483f':over?'#233e47':'#112a38',over?amber:pick?aqua:'#345569',pick||over?5:2);
      if(pick)box(x,y,8,bh,aqua);
      missionArt(ctx,i,x+18,y+3);
      label('0'+(1+i),x+202,y+60,30,pick?aqua:light);
      label(stageNames[i],x+274,y+60,38,white);
      const cleared=campaignCleared&(1<<i);
      if(current)label('CURRENT',x+bw-26,y+(cleared?43:61),23,amber,'right');
      if(cleared)label('CLEARED',x+bw-26,y+(current?81:61),23,aqua,'right');
    });
    const restart=currentLevel===stageOrder[index];
    const [ex,ey,ew,eh]=missionBoxes[5],exitFocused=index===exitChoice||hover===5;
    box(ex,ey,ew,eh,exitFocused?'#315448':'#18323c',exitFocused?aqua:light);
    label(exitError || 'EXIT VR',ex+ew/2,ey+eh/2,38,white,'center');
    const [rx,ry,rw,rh]=missionBoxes[6],roomFocused=index===roomsChoice||hover===6;
    box(rx,ry,rw,rh,roomFocused?'#315448':'#18323c',roomFocused?aqua:light);
    label('MULTIPLAYER',rx+rw/2,ry+rh/2,38,white,'center');
    for(let i=3;i<5;i++){
      const [x,y,bw,bh]=missionBoxes[i],focus=hover===i,go=i===4;
      box(x,y,bw,bh,focus?amber:go?aqua:'#1c3442',focus?amber:go?aqua:'#628899');
      label(go?(index===exitChoice?'EXIT VR':index===roomsChoice?'MULTIPLAYER':restart?'RESTART':'LAUNCH'):'BACK',x+bw/2,y+bh/2,35,focus||go?'#07262c':white,'center');
    }
  }
  const vertices=[];
  const y=panel.y+(!open&&bothPads?-.074:0);
  for(const [u,v] of [[0,0],[0,1],[1,1],[0,0],[1,1],[1,0]]){
    vertices.push(panel.x+(u-.5)*panel.w-(!open&&bothPads?.060:0),y+(.5-v)*panel.h,panel.z,u,v);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,missionBuf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,missionTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,missionCanvas);
}

function drawWeaponHUD(m){
  if(!chooser.open)paintWeaponHUD();
  paintMissions();
  att.forEach(a=>gl.disableVertexAttribArray(a));gl.useProgram(tp);
  gl.activeTexture(gl.TEXTURE0);
  function drawCard(texture,buffer,pose){
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.uniformMatrix4fv(tm,false,pose);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [i,n,k] of [[pa,3,0],[ua,2,12]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,20,k);}
    gl.drawArrays(gl.TRIANGLES,0,6);
  }
  // Keep the physical touch targets fixed when hands are present.
  const displayPose=hands.left.pad&&hands.right.pad?mat(m,trans([-.060,-.074,0])):m;
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
  if(!chooser.open)drawCard(weaponTex,weaponBuf,displayPose);
  drawCard(missionTex,missionBuf,m);
  gl.depthMask(true);gl.disable(gl.BLEND);
  gl.disableVertexAttribArray(pa);gl.disableVertexAttribArray(ua);gl.useProgram(program);
}

const frost='#e8f6f6', violet='#a9d5e3', dim='#427280', mint='#81ffe0', gold='#ffbc75';
function textAt(label,x,y,size,color=frost,align='center'){
  ink.textAlign=align;
  ink.textBaseline='middle';
  ink.font='bold '+size+'px monospace';
  ink.fillStyle=color;
  ink.fillText(label,x,y);
}
function trace(points,color=dim,width=2,fill=false){
  ink.beginPath();
  for(let p of points)ink.lineTo(...p);
  if(fill){
    ink.closePath();ink.fillStyle=color;ink.fill();
  }else{
    ink.lineWidth=width;ink.strokeStyle=color;ink.stroke();
  }
}
function arc(x,y,r,color,width=2,from=0,to=tau){
  ink.beginPath();
  ink.arc(x,y,r,from,to);
  ink.strokeStyle=color;ink.lineWidth=width;ink.stroke();
}
function face(screen){
  const [x,y,w,h]=screen.region;
  ink.save();ink.translate(x,y);
  ink.beginPath();ink.rect(0,0,w,h);ink.clip();
  const bg=ink.createLinearGradient(0,0,w*.21,h);
  bg.addColorStop(0,'#213843');bg.addColorStop(.48,'#0b1c24');bg.addColorStop(1,'#061015');
  ink.fillStyle=bg;ink.fillRect(0,0,w,h);
  for(const s of [-1,1]){
    ink.save();if(s<0){ink.translate(w,0);ink.scale(-1,1)}
    trace([[7,h-38],[7,44],[34,17],[w*.23,17],[w*.256,34]],dim,3);
    trace([[14,h-60],[14,h-36],[42,h-8],[w*.28,h-8]],dim,2);
    trace([[11,83],[11,52],[40,23],[72,23]],violet,3);
    for(let i=0;i<4;i++)trace([[14,91+i*10],[22,84+i*10]],dim,3);
    ink.restore();
  }
}
function finishFace(screen){
  const [, ,w,h]=screen.region;
  const reflection=ink.createLinearGradient(0,0,w*.29,h);
  reflection.addColorStop(0,'rgba(198,228,240,.13)');
  reflection.addColorStop(.39,'rgba(144,198,207,.026)');
  reflection.addColorStop(.4,'rgba(64,124,131,.005)');
  reflection.addColorStop(1,'rgba(4,11,20,.09)');
  ink.fillStyle=reflection;ink.fillRect(0,0,w,h);
  ink.fillStyle='rgba(8,8,24,.12)';
  for(let y=0;y<h;y+=4)ink.fillRect(0,y,w,1);
  ink.restore();
}
function dial(cx,cy,r,fraction,color){
  const start=pi*.78,span=pi*1.44;
  arc(cx,cy,r,dim,5,start,start+span);
  arc(cx,cy,r,color,6,start,start+span*clamp(fraction,0,1));
  arc(cx,cy,r-12,'#454463',2,start,start+span);
  for(let i=0;i<=32;i++){
    const a=start+i*span/32;
    const at=radius=>[cx+Math.cos(a)*radius,cy+Math.sin(a)*radius];
    trace([at(r+6),at(r+(i%4===0?16:10))],i%4===0?violet:dim,2);
  }
}
function paintRadar(contacts,heading){
  const cx=320,cy=209,r=123;
  ink.save();ink.translate(cx,cy);
  // The pilot is at the origin. Arrowheads point ahead in seat coordinates.
  for(const radius of [41,82,123])arc(0,0,radius,'#524e78',1.7);
  for(let k=0;k<48;k++){
    const a=k*tau/48;
    const at=radius=>[radius*Math.sin(a),-radius*Math.cos(a)];
    trace([at(k%6===0?0:r+4),at(r+(k%6===0?13:8))],k%6===0?'#74639a':'#4d4774',1.6);
  }
  for(let k=0;k<4;k++){
    const a=heading+k*pi/2;
    textAt('NESW'[k],Math.sin(a)*149,-Math.cos(a)*149,18,violet);
  }
  trace([[-11,-36],[0,-48],[11,-36]],mint,2);
  trace([[0,-14],[-10,10],[0,5],[10,10]],mint,1,true);
  function marker(position,missile=false,locking=false,selected=false,titan=false,drone=false){
    const [x,alt,z]=point(rot(-heading,'y'),sub(position,p.pos),0);
    const range=Math.hypot(x,z);
    const scale=r/Math.max(160,range);
    ink.save();ink.translate(x*scale,z*scale);
    const color=position===linked.peer?.pos && linked.kind==='coop'?mint:missile?'#fff3b9':titan?'#ff7059':locking?'#ff695f':gold;
    if(missile)arc(0,0,6,color,4);
    else if(titan){trace([[0,-15],[-14,0],[0,15],[14,0],[0,-15]],color,3);trace([[-4,-4],[4,-4],[4,4],[-4,4],[-4,-4]],color,2);}
    else if(drone){arc(0,0,3.2,color,3);if(alt>12)trace([[0,-9],[-3,-5],[3,-5]],color,1,true);else if(alt<-12)trace([[0,9],[-3,5],[3,5]],color,1,true);}
    else if(alt>8)trace([[0,-9],[9,7],[-9,7]],color,1,true);
    else if(alt< -8)trace([[0,9],[9,-7],[-9,-7]],color,1,true);
    else trace([[0,-8],[-8,0],[0,8],[8,0]],color,1,true);
    if(selected){
      for(const k of [-1,1])trace([[k*12,-16],[k*19,-16],[k*19,16],[k*12,16]],mint,3);
    }
    if(locking)arc(0,0,14,color,2.5);
    ink.restore();
  }
  for(const enemy of contacts)marker(enemy.pos,false,enemy.lock>0,locked(enemy),enemy.titan||enemy.ship,enemy.drone);
  if(linked.playing && linked.kind==='coop' && linked.peer)marker(linked.peer.pos);
  for(const missile of missiles)marker(missile.pos,true);
  ink.restore();
}
function paintCenter(contacts,main,hint){
  face(monitors[0]);
  const degrees=(Math.round(-p.yaw*180/pi)%360+360)%360;
  textAt('HDG  '+String(degrees).padStart(3,'0')+'°',320,29,26);
  textAt(isSpace()?'M–03':currentLevel==='base'?'M–01':'M–02',89,48,19,violet);
  textAt('160 M',551,48,19,violet);
  for(const s of [-1,1]){
    const x=320+s*215;
    const path=[[41,69],[120,69],[171,124],[171,285],[131,329],[38,329]];
    trace(path.map(([u,v])=>[s<0?u:640-u,v]),dim,3);
    trace([[x-41,303],[x+41,303]],violet,2);
  }
  textAt('HULL',102,140,22,violet);
  textAt(p.hp+'%',102,198,41,p.hp>30?mint:gold);
  for(let i=0;i<10;i++){
    ink.fillStyle=i*10<p.hp?(p.hp>30?mint:gold):dim;
    ink.fillRect(45+i*11.7,239,8,17);
  }
  textAt('HOSTILE',538,140,21,violet);
  textAt(String(contacts.length).padStart(2,'0'),538,198,44,gold);
  const nearest=Math.min(...contacts.map(e=>len(sub(target(e),eyePos()))));
  textAt(Number.isFinite(nearest)?Math.round(nearest)+' M':'CLEAR',538,248,22);
  const titan=contacts.find(e=>e.titan||e.ship);
  if(titan){
    textAt((titan.ship?'ARK ':'TITAN ')+Math.round(titan.hp/titan.maxHP*100)+'%',538,278,14,'#ff9974');
    ink.fillStyle='#4c3541';ink.fillRect(484,289,108,6);
    ink.fillStyle='#ff9165';ink.fillRect(484,289,108*titan.hp/titan.maxHP,6);
  }
  if(isSpace()&&titan)textAt('RESERVE '+carrierReserve,538,317,14,violet);
  paintRadar(contacts,p.yaw);
  const alert=threat&&mode==='play';
  const inkColor=alert?'#ff8975':frost;
  if(alert){ink.fillStyle='#712633';ink.fillRect(19,365,602,39)}
  textAt(main,320,385,27,inkColor);
  textAt(hint,320,421,19,violet);
  finishFace(monitors[0]);
}
function paintAux(screen,title,value,unitText,fraction,color,caption){
  face(screen);
  textAt(title,188,24,21,violet);
  dial(188,139,76,fraction,color);
  textAt(value,188,130,45,color);
  textAt(unitText,188,168,20);
  textAt(caption,188,220,21,frost);
  for(let k=0;k<2;k++)for(let j=0;j<9;j++){
    ink.fillStyle=(8-j)/9<fraction?color:'#403960';
    ink.fillRect(k?304:46,82+j*11,26,5);
  }
  finishFace(screen);
}
let lastRefresh=-1,lastAlert='';
// Relative bearings help the player find drones that have passed the cockpit.
function swarmHint(contacts,normal){
  if(!isSpace()||mode!=='play')return normal;
  if(!active)return selectedWeapon().id==='pulse'?'HOLD FIRE  /  TARGET THE ARK':'EQUIP PULSE  /  TARGET THE ARK';
  const diving=contacts.filter(e=>e.drone&&(e.phase==='windup'||e.phase==='charge'));
  const threats=diving.length?diving:contacts;
  if(!diving.length&&contacts.some(e=>e.ship))return 'DESTROY ARK TO STOP LAUNCHES';
  if(!threats.length)return normal;
  const origin=eyePos();
  let nearest=null,range=Infinity;
  for(const e of threats){
    const d=len(sub(e.pos,origin));
    if(d<range){nearest=e;range=d}
  }
  const [x,y,z]=point(inv(basis()),sub(nearest.pos,origin),0);
  const angle=Math.atan2(x,-z)*180/pi;
  const side=Math.abs(angle)<18?'AHEAD':Math.abs(angle)>150?'BEHIND':angle<0?'LEFT':'RIGHT';
  const height=y>range*.29?' HIGH':y< -range*.29?' LOW':'';
  return (diving.length?'DIVE ':'DRONE ')+side+height+'  /  '+Math.round(range)+' M';
}
function instrument(){
  const main=linked.room && !linked.playing?'WAITING / '+linked.room:linked.playing && mode!=='play'?linked.result:mode==='win'?missionVictory():mode==='lose'?'HULL DISABLED':threat||(msgUntil>t?msg:levels[currentLevel].location);
  const key=main+p.hp+'|'+pulseLocks.map(e=>e.id).join(',')+'|'+!!hands.right.pad+'|'+!!hands.left.pad+'|'+weaponIndex+'|'+(enemies.find(e=>e.titan||e.ship)?.hp||0)+'|'+enemies.filter(e=>e.hp>0).length+'|'+carrierReserve+'|'+(beamLock?beamLock.id:'-')+'|'+String(active)+String(!!session)+String(comfort)+String(!!(hands.left.j||hands.right.j));
  if(key===lastAlert && t>=lastRefresh && (!active || t-lastRefresh<.10))return;
  lastRefresh=t;lastAlert=key;
  const contacts=enemies.filter(e=>e.hp>0);
  const hint=hands.right.pad?(mode!=='play'?(mode==='win'?'A / NEXT MISSION':'A / REDEPLOY'):'A B / WEAPON    R TRIGGER / ATTACK'):
    mode!=='play'?(mode==='win'?(session?'PINCH BOTH ORBS FOR NEXT MISSION':'ENTER / NEXT MISSION'):(session?'PINCH BOTH ORBS TO REDEPLOY':'PRESS ENTER TO REDEPLOY')):
    session?(hands.left.j||hands.right.j?(comfort?'L / DRIVE    R / SNAP TURN + LIFT':'L / DRIVE      R / STEER + LIFT'):'USE CONTROLLERS OR PINCH ORBS'):levels[currentLevel].mission;
  const altitude=Math.round(p.pos[1]),speed=len(p.vel);
  const weapon=selectedWeapon(),charge=clamp(1-fireCD/weapon.cd,0,1);
  const flight=p.pos[1]>ground()+.15;
  const state=isSpace()?(speed>1?'THRUST':'DRIFT'):flight?(p.vel[1]>1?'CLIMB':p.vel[1]<-1?'DESCENT':'HOVER'):'GROUND';
  const titan=contacts.find(e=>e.titan||e.ship);
  const status='HULL '+p.hp+'%   '+(isSpace()?'Y ':'ALT ')+altitude+'m   CONTACTS '+contacts.length+(titan?'   '+(titan.ship?'ARK ':'TITAN ')+Math.round(titan.hp/titan.maxHP*100)+'%':'')+' · '+main;
  if(weapon.id==='pulse')$('pulseCount').textContent=pulseLocks.length+' / '+pulseLimit+' LOCKS';
  else if($('pulseCount').textContent!=='MULTI')$('pulseCount').textContent='MULTI';
  if($('status').textContent!==status)$('status').textContent=status;
  const onlineHint=linked.playing?(mode==='play'?(linked.kind==='coop'?'CO-OP / TEAM ARMOR':'DUEL / RIVAL '+(linked.peer?.hp??100)+'%'):(linked.seat===1?'WAITING FOR HOST':session?'A OR BOTH PINCHES / CONTINUE':'ENTER / CONTINUE')):null;
  const returning=mode==='win' && isSpace() && (!linked.room || linked.kind==='coop');
  paintCenter(contacts,main,returning?'RETURNING TO CINDER BASIN':onlineHint || swarmHint(contacts,hint));
  const height=session?eyePos()[1]-ground():altitude;
  if(isSpace())paintAux(monitors[1],'ORBITAL FLIGHT',Math.round(speed),'M/S',clamp(speed/45,0,1),mint,state+'  Y '+altitude+' M');
  else paintAux(monitors[1],'FLIGHT',session?height.toFixed(1):height,session?'M EYE AGL':'M ALT',clamp(height/100,0,1),mint,state+'  '+Math.round(speed)+' M/S');
  paintAux(monitors[2],weapon.title,Math.round(charge*100)+'%',weapon.kind==='melee'?'RECOVERY':'CHARGE',charge,charge===1?violet:gold,
    missiles.length?'MISSILES  '+missiles.length:
    pulseLocks.length?'LOCKS  '+pulseLocks.length+' / '+pulseLimit:beamLock?'LOCK  '+Math.round(len(sub(target(beamLock),eyePos())))+' M':charge===1?(weapon.kind==='melee'?'SWING':'READY'):'RECOVERING');
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,display);
}
function panelDraw(m){att.forEach(a=>gl.disableVertexAttribArray(a));gl.useProgram(tp);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniformMatrix4fv(tm,false,m);gl.bindBuffer(gl.ARRAY_BUFFER,screenBuf);for(let [i,n,k] of [[pa,3,0],[ua,2,12]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,20,k)}gl.drawArrays(gl.TRIANGLES,0,glass.length/5);gl.disableVertexAttribArray(pa);gl.disableVertexAttribArray(ua);gl.useProgram(program)}
// Compose the flat-screen pod by shifting the projection centre. Moving
// the camera backwards on portrait screens would put it behind the pilot.
let panelFit;
function fitPod(){
  const w=canvas.clientWidth, h=canvas.clientHeight;
  if(!w||!h)return;
  const pad=$('pad').getBoundingClientRect();
  const buttons=$('actions').getBoundingClientRect();
  const roomBelow=Math.min(pad.top,buttons.top)-10;
  const roomBetween=w-2*Math.max(pad.right,w-buttons.left)-14;
  // The housing extends about 0.75 m sideways and 0.68 m down per metre
  // of depth. Fit it above the thumb controls or between them.
  const over=Math.min(1.22,1.26*w/h,Math.max(.22,(roomBelow/h-.60)*3.75));
  const between=Math.min(1.22,roomBetween/(.77*h));
  const useSides=between>over;
  const f=useSides?between:over;
  const bottom=useSides ? .945 : Math.min(.878,roomBelow/h);
  const result=perspective(w/h);
  result[0]=f*h/w;
  result[5]=f;
  result[9]=2*bottom-1-.68*f;
  panelFit=result;
}
if(typeof ResizeObserver!=='undefined'){
  const resizePod=new ResizeObserver(fitPod);
  for(const element of [canvas,$('actions'),$('pad')])resizePod.observe(element);
}
if(typeof window!=='undefined'){
  window.addEventListener('resize',fitPod);
  fitPod();
}
// The panoramic glass is a shell around the seat. Draw the linework once
// per eye from shared geometry, behind the console and the pilot's hands.
const degree=pi/180,glassRadius=5.6;
function domePoint(az,el){
  const a=az*degree,b=el*degree,c=glassRadius*Math.cos(b);
  return [c*Math.sin(a),glassRadius*Math.sin(b),-c*Math.cos(a)];
}
function markLine(a,b,width,tint,alpha,origin=[0,0,0]){
  const side=mul(unit(cross(sub(b,a),sub(a,origin))),width*.5);
  const corners=[sub(a,side),add(a,side),add(b,side),sub(b,side)];
  for(const k of [0,1,2,0,2,3])mesh.push(...corners[k],0,0,alpha,...color(tint),15);
}
const guideInk='c1ece6';
function etch(a,b,w=.112,opacity=.54,tint=guideInk){
  markLine(domePoint(...a),domePoint(...b),glassRadius*w*degree,tint,opacity);
}
function digits(value,cx,cy,h,alpha){
  const segments=[[0,1,1,1],[1,1,1,.5],[1,.5,1,0],[0,0,1,0],[0,0,0,.5],[0,.5,0,1],[0,.5,1,.5]];
  const masks=[63,6,91,79,102,109,125,7,127,111];
  const text=String(value);
  for(let i=0;i<text.length;i++){
    const x=cx+(i-(text.length-1)*.5)*h*.8-h*.26;
    const y=cy-h*.5;
    const code=text[i]==='-'?64:masks[Number(text[i])];
    segments.forEach(([a,b,c,d],k)=>{
      if(code&(1<<k))etch([x+a*h*.52,y+b*h],[x+c*h*.52,y+d*h],.139,alpha);
    });
  }
}
function buildGlass(){
  // Three unique edges per flat-topped cell. 24 columns close at the rear.
  const r=10, step=Math.sqrt(3)*r;
  for(let col=-12;col<12;col++)for(let row=-5;row<=4;row++){
    const az=col*r*1.5,el=(row+(col&1)*.5)*step;
    for(let edge=0;edge<3;edge++){
      const vertex=i=>[az+r*Math.cos(i*pi/3),el+r*Math.sin(i*pi/3)];
      const a=vertex(edge),b=vertex(edge+1);
      const alpha=.119*clamp((76-Math.abs((a[1]+b[1])*.5))/26,0,1);
      if(alpha===0)continue;
      const tint='122734';
      for(let n=0;n<3;n++){
        const q=i=>[a[0]+(b[0]-a[0])*i/3,a[1]+(b[1]-a[1])*i/3];
        etch(q(n),q(n+1),.152,alpha,tint);
      }
    }
  }
  return upload(gl.STATIC_DRAW);
}
function buildCompass(){
  // Absolute headings circle the seat. The tape rotates beneath the fixed index.
  for(let d=0;d<360;d+=2){
    const major=d%10===0;
    const el=14;
    etch([d,el],[d,el+(major ? .84:.35)],major ? .14:.10,major ? .69:.46);
    if(d%20===0)digits(String(d).padStart(3,'0'),d,el+1.92,1.39,.78);
  }
  return upload(gl.STATIC_DRAW);
}
function buildSight(){
  // The graduated arc subtends a constant angle around the firing axis.
  const radial=(deg,r)=>{
    const t=deg*degree,s=Math.tan(r*degree);
    return mul(unit([s*Math.sin(t),s*Math.cos(t),-1]),glassRadius);
  };
  for(let a=-112;a<=112;a+=2){
    const major=a%10===0;
    const end=major?26.48:26.11;
    markLine(radial(a,major?25.55:25.82),radial(a,end),glassRadius*degree*(major ? .155:.245),guideInk,major ? .75:.66);
  }
  etch([0,29.1],[0,33],.10,.24);
  for(const sign of [-1,1]){
    etch([0,12.72],[sign*.48,13.45],.145,.86);
    etch([sign*1.5,0],[sign*2.33,0],.109,.54);
    for(let a=30;a<=90;a+=30){
      const d=a*sign;
      for(const k of [-1,1])markLine(radial(d+k*1.28,27.4),radial(d,26.72),.013,guideInk,.68);
    }
  }
  return upload(gl.STATIC_DRAW);
}
function buildElevation(width){
  // Elevation ticks every five degrees. Long marks are ten degrees apart.
  for(const sign of [-1,1])for(let h=-40;h<=40;h+=5){
    const major=h%10===0;
    const a=sign*width;
    etch([a,h],[a+sign*(h===0?3.1:major?1.95:.85),h],major ? .136:.10,major ? .69:.42);
    if(major){
      etch([a,h],[a,h+(h<0 ? .48:-.48)],.11,.61);
      digits(String(h),sign*(width-1.88),h,1.25,.74);
    }
  }
  for(const sign of [-1,1])etch([sign*4,0],[sign*7,0],.096,.44);
  return upload(gl.STATIC_DRAW);
}
const honeycomb=buildGlass(),compassTape=buildCompass(),sightMarks=buildSight(),pitchMarks=buildElevation(21),narrowMarks=buildElevation(13);
function drawCanopy(projection,eyeView){
  const view=session?mat(projection,eyeView):projection;
  const level=mat(session?view:mat(projection,eyeView),rot(-p.bank,'z'));
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  draw(honeycomb,view,[0,0,0]);
  draw(compassTape,mat(view,rot(-p.yaw,'y')),[0,0,0]);
  draw(sightMarks,view,[0,0,0]);
  draw(!session&&projection[5]/projection[0]<.75?narrowMarks:pitchMarks,level,[0,0,0]);
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
}

function render(projection,eyeView,worldBatch,{arms,gloves},viewport){
  const viewProjection=mat(projection,eyeView);
  const orientation=basis();
  const origin=eyePos();
  // The exterior can use a longer near plane for road and facade depth
  // precision. Keep the headset's off-centre optics and full eye separation.
  const outside=projection.slice();
  if(session){
    const near=.3,far=900;
    outside[10]=-(far+near)/(far-near);
    outside[14]=-2*far*near/(far-near);
  }
  const exterior=session?mat(outside,eyeView):mat(viewProjection,scale(1/9));
  const wm=mat(exterior,inv(mat(trans(origin),orientation)));
  // Keep the console anchored to the seat in VR and to the viewport on a flat screen.
  const cm=session?viewProjection:(panelFit||projection);
  const localEye=session?point(inv(eyeView),[0,0,0]):[0,0,0];
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  draw(isSpace()?spaceWorld.batch:currentLevel==='base'?baseWorld.batch:city,wm,origin);
  if(currentLevel==='city')drawDistricts(wm,origin);
  gl.uniform1f(passLoc,3);
  drawRobots(wm);
  gl.uniform1f(passLoc,0);
  draw(worldBatch,wm,origin);
  gl.uniformMatrix3fv(seatLight,false,[...orientation.slice(0,3),...orientation.slice(4,7),...orientation.slice(8,11)]);
  gl.uniform1f(passLoc,2);
  const armView=session?mat(exterior,scale(armScale)):projection;
  const armEye=session?mul(localEye,1/armScale):localEye;
  for (const arm of arms) draw(arm,armView,armEye);
  gl.uniform1f(passLoc,0);
  gl.depthMask(false);
  draw(sky,mat(wm,trans(origin)),[0,0,0]);
  if(contactBatch){
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    draw(contactBatch,wm,origin);
    gl.disable(gl.BLEND);
  }
  drawBursts(wm,origin);
  drawCanopy(projection,eyeView);
  gl.depthMask(true);

  // Preserve the finished exterior color, then give the cabin its own depth.
  // A viewport alone does not restrict clear() on the shared stereo framebuffer.
  if (viewport) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(viewport.x,viewport.y,viewport.width,viewport.height);
  }
  gl.clear(gl.DEPTH_BUFFER_BIT);
  if (viewport) gl.disable(gl.SCISSOR_TEST);

  gl.uniform1f(passLoc,2);
  draw(shell,cm,localEye);
  if(session){
    draw(seatBucket,cm,localEye);
    if(!chooser.open&&(!hands.left.pad||!hands.right.pad))drawOrbs(cm,localEye);
  }
  if (gloves) draw(gloves,cm,localEye);
  gl.uniform1f(passLoc,0);
  panelDraw(cm);
  if(session)drawWeaponHUD(viewProjection);
}
function perspective(aspect){let f=1.48;return [f/aspect,0,0,0,0,f,0,0,0,0,-1.0002,-1,0,0,-.026,0]}
function flatFrame(now){requestAnimationFrame(flatFrame);if(session)return;document.body.classList.toggle("looking",Math.abs(p.pitch)>.05);let dt=clamp((now-last)/1000,.001,.045);last=now;tick(dt);let d=Math.min(devicePixelRatio||1,1.4),w=Math.max(1,Math.round(canvas.clientWidth*d)),h=Math.max(1,Math.round(canvas.clientHeight*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);gl.clear(gl.DEPTH_BUFFER_BIT);instrument();render(perspective(w/h),rot(-p.pitch,'x'),movingWorld(),cockpit())}
let restarting=false;function xrFrame(now,frame){let s=frame.session;if(s!==session)return;s.requestAnimationFrame(xrFrame);let dt=clamp((now-last)/1000,.001,.04);last=now;let pose=frame.getViewerPose(ref);if(!pose||s.visibilityState!=='visible'){chooser.waitForLift=true;chooser.neutral=false;release();stabilizeSeat();return}if(!calibrated){let m=pose.transform.matrix;seat=mat(trans([m[12],m[13],m[14]]),rot(Math.atan2(m[8],m[10]),'y'));calibrated=true}
headRight=point(mat(inv(seat),pose.transform.matrix),[1,0,0],0);
if(!readHands(frame,dt)){
  const both=hands.left.held&&hands.right.held;
  if(handleControllers()||(mode!=='play'&&both&&!restarting))continueMission();
  restarting=both;
  tick(dt);
}else if(linked.playing)tick(dt,true);
gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);gl.clear(gl.DEPTH_BUFFER_BIT);instrument();let worldBatch=movingWorld(),cockpitBatch=cockpit();for(let v of pose.views){let r=layer.getViewport(v);gl.viewport(r.x,r.y,r.width,r.height);render(v.projectionMatrix,mat(v.transform.inverse.matrix,seat),worldBatch,cockpitBatch,r)}}
async function exitVR(){
  const current=session;
  if(!current || endingSession===current)return;
  endingSession=current;
  try{
    await current.end();
  }catch{
    if(session===current){
      endingSession=null;
      exitError='Exit failed. Try again.';
      tell(exitError);
    }
  }
}

function finishVR(current){
  if(session!==current)return;
  const resume=endingSession===current || !!linked.room;
  session=endingSession=null;exitError='';
  chooser.open=false;chooser.hover=-1;chooser.waitForLift=false;
  centerSticks=false;restarting=false;calibrated=false;headRight=[1,0,0];
  ref=seat=layer=null;release();
  $('enter').textContent='Enter VR';
  paused=!resume;
  if(resume)$('panel').hidden=true;
  else explain('VR session ended. Return to the cockpit or enter VR again.');
  last=performance.now();
}

async function enter(){
  if(session){await exitVR();return}
  wake();$('enter').disabled=true;
  let current;
  try{
    if(!navigator.xr||!await navigator.xr.isSessionSupported('immersive-vr'))
      throw Error('Open this link directly in Meta Quest Browser on your headset to enter immersive VR.');
    current=await navigator.xr.requestSession('immersive-vr',{optionalFeatures:['local-floor','hand-tracking']});
    await gl.makeXRCompatible();
    layer=new XRWebGLLayer(current,gl,{alpha:false,framebufferScaleFactor:.86});
    current.updateRenderState({baseLayer:layer,depthNear:.025,depthFar:900});
    ref=await current.requestReferenceSpace('local');
    ref.onreset=()=>{calibrated=false;chooser.waitForLift=true;chooser.neutral=false;release();stabilizeSeat()};
    session=current;stabilizeSeat();seat=null;calibrated=false;paused=false;release();
    $('panel').hidden=true;$('enter').textContent='Exit VR';last=performance.now();
    current.addEventListener('end',()=>finishVR(current),{once:true});
    current.requestAnimationFrame(xrFrame);
  }catch(e){
    if(current&&current!==session)await current.end().catch(()=>{});
    explain(e.name==='NotSupportedError'?'Immersive VR is unavailable. Open the game over HTTPS in Quest Browser with controllers or hand tracking enabled.':e.message);
  }finally{$('enter').disabled=false}
}
$('level').onfocus=()=>release();
$('level').onchange=()=>{changeLevel($('level').value);$('level').blur()};
$('enter').onclick=enter;$('help').onclick=()=>{paused=true;release();explain('')};$('close').onclick=()=>{paused=false;$('panel').hidden=true;wake()};
$('nextMission').onclick=()=>{wake();continueMission();$('nextMission').blur()};
function key(k,on){if(session||paused)return;
if(on&&['Digit1','Digit2','Digit3','Digit4'].includes(k)){setWeapon(Number(k.slice(-1))-1);return;}
if(on){active=true;wake();if(!keys[k]){if(k==='KeyH'&&!isSpace())flatHover=!flatHover;if(k==='Space'&&!isSpace()&&!flatHover&&p.pos[1]<=ground()+.12)p.vel[1]=19;if(k==='KeyQ'||k==='KeyR'){p.airRoll=isSpace()||flatHover||p.pos[1]>ground()+.8;rollTimer=.68;rollSide=k==='KeyQ'?1:-1}if(k==='KeyE'&&flatPunch<=0)flatMelee(selectedWeapon().kind==='ranged');if(k==='Enter'&&mode!=='play'){continueMission();return}}}keys[k]=on}
onkeydown=e=>{if($('roomDialog').open||paused||e.target?.id==='level')return;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(!e.repeat)key(e.code,true)};onkeyup=e=>{if(!$('roomDialog').open)key(e.code,false)};onblur=()=>{if(!session)release()};
document.querySelectorAll('[data-weapon]').forEach(b=>{b.onclick=()=>{setWeapon(weapons.findIndex(w=>w.id===b.dataset.weapon));b.blur()}});
document.querySelectorAll('[data-key]').forEach(b=>{b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);key(b.dataset.key,true)};b.onlostpointercapture=()=>key(b.dataset.key,false)});
let joyId=null;function joystick(e){let r=$('pad').getBoundingClientRect(),s=r.width*.34,x=(e.clientX-r.left-r.width/2)/s,y=(e.clientY-r.top-r.height/2)/s,n=Math.max(1,Math.hypot(x,y));stick=[x/n,-y/n];$('knob').style.transform='translate('+stick[0]*s+'px,'+-stick[1]*s+'px)'}
$('pad').onpointerdown=e=>{active=true;wake();joyId=e.pointerId;$('pad').setPointerCapture(joyId);joystick(e)};$('pad').onpointermove=e=>{if(e.pointerId===joyId)joystick(e)};$('pad').onlostpointercapture=()=>{joyId=null;stick=[0,0];$('knob').style.transform=''};
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];active=true;wake();canvas.setPointerCapture(e.pointerId)};canvas.onpointermove=e=>{if(drag){p.yaw-=(e.clientX-drag[0])*.005;p.pitch=clamp(p.pitch-(e.clientY-drag[1])*.004,-1.15,1.15);drag=[e.clientX,e.clientY]}};canvas.onlostpointercapture=()=>drag=null;
campaignCleared=readCampaign();updateCampaignProgress();changeLevel(stageOrder[campaignProgress%stageOrder.length],true);if(!isSpace())setWeapon(0);
bindLobby();
requestAnimationFrame(flatFrame);

