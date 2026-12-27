/**
 * GLSL ES 3.00 шейдеры флагманского WebGL2 3D-рендера Aether Spire:
 *  1) SHADOW: Directional Shadow Map 1024×1024 (PCF 3×3);
 *  2) REFLECTION (480×270): планарное зеркальное отражение 3D-мешей, факелов, клинка,
 *     снарядов, боссов и слешей относительно плоскости пола y = 0;
 *  3) FLOOR (MRT: цвет + Bloom): глубокие контрастные 3 биома пола с реальными отражениями,
 *     опасными зонами hazards и до 12 динамических точечных источников света;
 *  4) MESH (MRT: цвет + Bloom): 6 материалов с приглушённым ambient, PCF-тенями и 12 светами;
 *  5) TELEGRAPH / PARTICLE (GPU-инстансинг) / FX3D / Ping-Pong Bloom / ACES Composite / HUD.
 */

import { MAX_FLOOR_SEGMENTS, MAX_POINT_LIGHTS } from '../types';

export const MAX_HAZARDS = 8;

const SHADOW_AND_LIGHTS_GLSL = `uniform sampler2D uShadowMap;
uniform int uLightCount;
uniform vec4 uLightPosRad[${MAX_POINT_LIGHTS}];
uniform vec4 uLightColInt[${MAX_POINT_LIGHTS}];
float sampleShadowPCF(vec4 lp,float ndl){
vec3 p=lp.xyz/lp.w*.5+.5;
if(p.x<0.||p.x>1.||p.y<0.||p.y>1.||p.z>1.)return 1.;
float b=max(.0022*(1.-ndl),.0009),sh=0.;
vec2 tx=vec2(1./1024.);
for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
sh+=(p.z-b<=texture(uShadowMap,p.xy+vec2(x,y)*tx).r)?1.:0.;
}
return sh/9.;
}
void evalPointLights(vec3 wp,vec3 N,vec3 V,float spP,float spS,out vec3 dS,out vec3 sS){
dS=vec3(0.);sS=vec3(0.);
for(int i=0;i<${MAX_POINT_LIGHTS};i++){
if(i>=uLightCount)break;
vec4 pr=uLightPosRad[i],ci=uLightColInt[i];
vec3 toL=pr.xyz-wp;
float d=sqrt(max(dot(toL,toL),1e-4));
float a=clamp(1.-d*pr.w,0.,1.);a=a*a*ci.w;
if(a<=.002)continue;
vec3 L=toL/d;
float ndl=max(dot(N,L),0.);
dS+=ci.rgb*max((dot(N,L)+.22)/1.22,0.)*a;
if(spS>.001&&ndl>0.){
vec3 hv=L+V;float hl=dot(hv,hv);
if(hl>1e-6){vec3 H=hv*inversesqrt(hl);sS+=ci.rgb*pow(max(dot(N,H),0.),spP)*spS*a;}
}
}
}`;

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){
vec2 p=vec2((gl_VertexID&1)*2,(gl_VertexID>>1)*2);
vUv=p;
gl_Position=vec4(p*2.-1.,0.,1.);
}
`;

export const SHADOW_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uLightMVP;
void main(){gl_Position=uLightMVP*vec4(aPos,1.);}
`;

export const SHADOW_FRAG = `#version 300 es
precision highp float;
void main(){}
`;

export const FLOOR_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj,uLightVP;
uniform vec2 uCamTarget;
out vec3 vWorldPos;
out vec4 vLightPos;
void main(){
vec3 wp=vec3(aPos.x+uCamTarget.x,aPos.y,aPos.z+uCamTarget.y);
vWorldPos=wp;
vLightPos=uLightVP*vec4(wp,1.);
gl_Position=uViewProj*vec4(wp,1.);
}
`;

export const FLOOR_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec4 vLightPos;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 outBloom;
uniform vec3 uCamEye,uSunDir;
uniform vec2 uRes,uCamTarget,uRuneCenter;
uniform float uTime,uRoomCleared;
uniform int uBiome,uSegCount,uHazardCount;
uniform vec4 uSegments[${MAX_FLOOR_SEGMENTS}];
uniform vec4 uHazards[${MAX_HAZARDS}];
uniform float uHazardKinds[${MAX_HAZARDS}];
uniform sampler2D uStoneTex,uStoneNorm,uConcreteTex,uReflTex;
${SHADOW_AND_LIGHTS_GLSL}
float sdBox2(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,q.y),0.);}
void main(){
vec2 xz=vWorldPos.xz;
vec3 V=normalize(uCamEye-vWorldPos),L=normalize(uSunDir);
float dArena=1e4;
for(int i=0;i<${MAX_FLOOR_SEGMENTS};i++){
if(i>=uSegCount)break;
vec4 sg=uSegments[i];
dArena=min(dArena,sdBox2(xz-sg.xy,sg.zw));
}
vec2 tUv=xz*.12;
float stoneH=textureLod(uStoneTex,tUv,3.2).r;
float stoneN=textureLod(uStoneNorm,tUv,3.4).r*2.-1.;
float concH=textureLod(uConcreteTex,xz*.09,3.2).r;
vec2 rP=xz-uRuneCenter;
float rC=length(rP);
float rCir=(1.-smoothstep(.05,.14,abs(rC-3.6)))+(1.-smoothstep(.04,.12,abs(rC-5.4)))*.7;
float rTik=smoothstep(.76,.94,cos(atan(rP.y,rP.x)*16.))*smoothstep(3.6,3.8,rC)*(1.-smoothstep(5.2,5.4,rC));
float runeP=clamp(rCir+rTik*.7,0.,1.)*(1.-smoothstep(-1.25,-.45,dArena));
vec2 cell=abs(fract(xz*.42)-.5);
float groove=smoothstep(.465,.494,max(cell.x,cell.y));
vec3 N=vec3(0.,1.,0.);
vec3 albedo=vec3(.12,.18,.22),amb=vec3(.06,.11,.15),sunC=vec3(.30,.40,.48),em=vec3(0.);
vec3 reflTint=vec3(.88,.98,1.);
float spP=46.,spS=.88,reflAmt=.36,rippleAmp=.0015,bloomFloorCap=.65;
if(dArena>.35){
float ef=smoothstep(.35,4.2,dArena);
if(uBiome==0){
float sw=sin(xz.y*.55+uTime*1.3)*.5+.5;
albedo=mix(vec3(.012,.052,.078),vec3(.028,.10,.135),sw*(1.-ef*.65));
float foam=(1.-smoothstep(.35,.95,dArena))*.6;
albedo=mix(albedo,vec3(.22,.62,.68),foam*.45);
amb=vec3(.032,.072,.098);sunC=vec3(.14,.22,.29);
spP=72.;spS=1.18;reflAmt=.76*(1.-ef*.42);rippleAmp=.0040;
em=vec3(.012,.095,.125)*(1.-ef*.7);
}else if(uBiome==1){
float wp=sin(xz.x*.26+xz.y*.18+uTime*.35)*1.3;
float cr=abs(sin(xz.x*.30-xz.y*.22+wp+concH*2.2));
float mg=1.-smoothstep(.05,.25,cr);
albedo=mix(vec3(.028,.016,.024),vec3(.84,.26,.04),mg);
amb=vec3(.038,.016,.024);sunC=vec3(.16,.10,.08);
em=vec3(.96,.25,.03)*mg*(.52+.48*(1.-ef));
spP=26.;spS=.28;reflAmt=.26*(1.-mg);rippleAmp=.0018;
}else{
float nb=.5+.5*sin(xz.x*.22-xz.y*.18+uTime*.45);
albedo=mix(vec3(.014,.012,.044),vec3(.048,.028,.108),nb);
amb=vec3(.030,.026,.072);sunC=vec3(.14,.12,.22);
float st=smoothstep(.980,.996,sin(xz.x*9.7+xz.y*13.3)*cos(xz.x*7.1-xz.y*11.7));
em=vec3(.042,.030,.12)*nb*.32+vec3(.55,.82,1.)*st*.95;
spP=30.;spS=.34;reflAmt=.36*(1.-ef*.5);rippleAmp=.001;
}
}else{
float bm=smoothstep(-.62,-.02,dArena);
float bt=smoothstep(-.82,-.60,dArena)*(1.-smoothstep(-.54,-.32,dArena));
if(uBiome==0){
albedo=mix(vec3(.062,.112,.148),vec3(.108,.178,.222),stoneH*.65+concH*.35+stoneN*.05);
albedo=mix(albedo,albedo*.46,groove*.84);
albedo=mix(albedo,vec3(.15,.24,.29),bm*.52);
amb=vec3(.038,.080,.116);sunC=vec3(.18,.26,.34);
spP=60.;spS=1.24;reflAmt=.52*(1.-groove*.62);rippleAmp=.0015;reflTint=vec3(.84,.98,1.);
float rp=(.58+.42*sin(uTime*2.4+rC*.7))*(.65+.35*uRoomCleared);
em+=vec3(.09,.74,.72)*(runeP*.48+bt*.54)*rp;
}else if(uBiome==1){
albedo=mix(vec3(.048,.040,.058),vec3(.094,.074,.090),stoneH*.65+concH*.35);
albedo=mix(albedo,vec3(.026,.018,.028),groove*.86);
albedo=mix(albedo,vec3(.14,.095,.090),bm*.50);
amb=vec3(.050,.025,.036);sunC=vec3(.21,.14,.10);
spP=54.;spS=1.08;reflAmt=.46*(1.-groove*.65);rippleAmp=.0013;reflTint=vec3(1.12,.90,.74);
float vn=smoothstep(.58,.78,concH)*groove;
float fp=.72+.28*sin(uTime*3.1+xz.x*.45-xz.y*.38);
em+=vec3(1.06,.32,.04)*(vn*.36+runeP*.46+bt*.50)*fp;
}else{
float mv=smoothstep(.38,.62,sin(xz.x*.52+xz.y*.40+concH*3.5)*.5+.5);
albedo=mix(vec3(.062,.060,.130),vec3(.122,.112,.218),mv*.58+stoneH*.42);
vec3 gold=vec3(.76,.58,.20);
albedo=mix(albedo,gold,clamp(groove*.60+bt*.86,0.,1.));
albedo=mix(albedo,vec3(.18,.16,.28),bm*.48);
amb=vec3(.052,.048,.115);sunC=vec3(.22,.20,.30);
spP=78.;spS=1.14;reflAmt=.58*(1.-groove*.52);rippleAmp=.0007;reflTint=vec3(.94,.95,1.10);
bloomFloorCap=.30;
float ap=.68+.32*sin(uTime*2.8-rC*.6);
vec3 ac=mix(vec3(.50,.22,.92),vec3(.15,.82,.92),.5+.5*sin(uTime+xz.x*.25));
em+=ac*(runeP*.40+bt*.24)*ap;
}
for(int i=0;i<${MAX_HAZARDS};i++){
if(i>=uHazardCount)break;
vec4 hz=uHazards[i];
float dh=sdBox2(xz-hz.xy,hz.zw);
float mk=1.-smoothstep(-.12,.14,dh);
float rm=smoothstep(-.22,-.05,dh)*(1.-smoothstep(.05,.26,dh));
if(mk>.005||rm>.005){
float hk=uHazardKinds[i];
if(hk<.5){
float bl=.5+.5*sin(xz.x*2.2+uTime*3.)*cos(xz.y*2.-uTime*2.4);
vec3 lc=mix(vec3(.95,.24,.03),vec3(1.,.78,.18),bl*.72+concH*.28);
albedo=mix(albedo,lc,mk);albedo=mix(albedo,vec3(.08,.04,.035),rm*.82);
em=mix(em,lc*1.36,mk)+vec3(.90,.26,.04)*rm*.42;
reflAmt=mix(reflAmt,.08,mk);
}else if(hk<1.5){
albedo=mix(albedo,vec3(.020,.12,.18),mk*.94);
spP=mix(spP,96.,mk);spS=mix(spS,1.50,mk);
reflAmt=mix(reflAmt,.82,mk);rippleAmp=mix(rippleAmp,.0040,mk);
em+=vec3(.07,.46,.54)*rm*.42;
}else{
float sw=.5+.5*sin(length(xz-hz.xy)*3.2-uTime*4.);
albedo=mix(albedo,vec3(.030,.018,.085),mk);
em=mix(em,mix(vec3(.44,.12,.84),vec3(.12,.72,.90),sw)*.68,mk*.82+rm*.44);
reflAmt=mix(reflAmt,.54,mk);
}
}
}
}
float ndl=max(dot(N,L),0.);
float sh=(dArena<=.35)?sampleShadowPCF(vLightPos,ndl):1.;
vec3 H=normalize(L+V);
float sSp=pow(max(dot(N,H),0.),spP)*spS*.14*sh;
vec3 pD,pS;
evalPointLights(vWorldPos,N,V,spP,spS,pD,pS);
vec3 lit=albedo*(amb+sunC*ndl*(.12+.88*sh)+pD*1.76)+sunC*sSp+pS*1.28+em;
vec2 rUv=gl_FragCoord.xy/uRes;
rUv+=vec2(sin(xz.y*3.2+uTime*2.2),cos(xz.x*2.8-uTime*1.8))*rippleAmp;
vec4 rf=texture(uReflTex,clamp(rUv,vec2(.002),vec2(.998)));
float fres=mix(.74,1.22,pow(max(0.,1.-max(V.y,0.)),2.1));
float rPk=max(rf.r,max(rf.g,rf.b));
lit+=rf.rgb*(1.+rPk*.36)*reflTint*rf.a*reflAmt*fres;
if(uBiome==1&&dArena<=.35&&uHazardCount>0){
float lavGlow=0.;
for(int i=0;i<${MAX_HAZARDS};i++){
if(i>=uHazardCount)break;
if(uHazardKinds[i]<.5){
float dL=max(0.,sdBox2(xz-uHazards[i].xy,uHazards[i].zw));
lavGlow+=exp(-dL*.58);
}
}
lit+=vec3(.92,.28,.04)*min(lavGlow,1.15)*.22*(1.-groove*.45);
}
float df=smoothstep(22.,42.,length(xz-uCamTarget));
vec3 af=(uBiome==0)?vec3(.009,.036,.058):(uBiome==1?vec3(.036,.014,.020):vec3(.018,.014,.052));
lit=mix(lit,af,df);
vec3 reflBloom=max(rf.rgb-vec3(.62),vec3(0.))*rf.a*reflAmt*.42;
vec3 bloom=max(em*bloomFloorCap+pS*(uBiome==2?.14:.26)+reflBloom-vec3(.18),vec3(0.))*(1.-df);
outColor=vec4(lit,1.);
outBloom=vec4(bloom,1.);
}
`;

export const MESH_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uModel,uViewProj,uLightVP;
uniform mat3 uNormalMat;
out vec3 vWorldPos,vWorldNormal;
out vec4 vLightPos;
void main(){
vec4 w=uModel*vec4(aPos,1.);
vWorldPos=w.xyz;
vWorldNormal=normalize(uNormalMat*aNormal);
vLightPos=uLightVP*w;
gl_Position=uViewProj*w;
}
`;

export const MESH_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos,vWorldNormal;
in vec4 vLightPos;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 outBloom;
uniform vec3 uCamEye,uSunDir,uColor;
uniform int uBiome,uMaterial;
uniform float uEmissive,uHitFlash,uChill,uTime;
uniform sampler2D uConcreteTex;
${SHADOW_AND_LIGHTS_GLSL}
float sampleTri(vec3 p,vec3 n){
vec3 w=pow(abs(n),vec3(4.));w/=max(w.x+w.y+w.z,1e-4);
float s=.24;
return textureLod(uConcreteTex,p.yz*s,2.4).r*w.x+textureLod(uConcreteTex,p.xz*s,2.4).r*w.y+textureLod(uConcreteTex,p.xy*s,2.4).r*w.z;
}
void main(){
vec3 N=normalize(vWorldNormal),V=normalize(uCamEye-vWorldPos),L=normalize(uSunDir);
vec3 hv=L+V;vec3 H=dot(hv,hv)>1e-6?normalize(hv):N;
float ndl=max(dot(N,L),0.),fr=pow(max(0.,1.-max(dot(N,V),0.)),2.6);
if(uMaterial==5){
float core=.74+.42*max(dot(N,V),0.);
vec3 glow=uColor*min(max(uEmissive,1.0),2.5)*core;
glow=mix(glow,vec3(1.38,1.32,1.22),uHitFlash*.65);
outColor=vec4(glow,1.);
outBloom=vec4(max(glow-vec3(.24),vec3(0.))*.85,1.);
return;
}
float sh=sampleShadowPCF(vLightPos,ndl);
vec3 al=uColor,rT=vec3(.55,.85,1.),em=vec3(0.);
float spP=24.,spS=.24,rS=.24;
if(uMaterial==0){
al*=(uBiome==2?.70:.86)+sampleTri(vWorldPos,N)*.14;
spP=24.;spS=.20;rS=.20;
}else if(uMaterial==1){spP=56.;spS=.82;rT=vec3(.95,.88,.72);rS=.38;}
else if(uMaterial==2){al*=.84;spP=24.;spS=.28;rT=vec3(.42,.96,1.);rS=.66;}
else if(uMaterial==3){al*=.88;spP=38.;spS=.48;rT=vec3(1.,.44,.34);rS=.46;}
else if(uMaterial==4){
al=mix(vec3(.12,.14,.20),uColor*.62,.62);spP=68.;spS=.96;
float vn=smoothstep(.84,.96,sin(vWorldPos.y*5.8+vWorldPos.x*3.4+uTime*2.6));
em+=uColor*vn*clamp(uEmissive,.5,1.6)*.95;
rT=mix(uColor,vec3(1.,.84,.45),.48);rS=.56;
}
if(uEmissive>.01&&uMaterial!=4)em+=uColor*min(uEmissive,1.2)*.46;
vec3 amb=(uBiome==0)?vec3(.048,.095,.145):(uBiome==1?vec3(.068,.034,.050):vec3(.078,.072,.155));
vec3 sunC=(uBiome==0)?vec3(.24,.32,.42):(uBiome==1?vec3(.32,.21,.15):vec3(.30,.28,.38));
vec3 pD,pS;
evalPointLights(vWorldPos,N,V,spP,spS,pD,pS);
float hemi=N.y*.5+.5;
vec3 lit=al*(amb*(.42+.58*hemi)+sunC*ndl*(.12+.88*sh)+pD*1.62);
lit+=sunC*pow(max(dot(N,H),0.),spP)*spS*(.20+.80*sh)+pS*1.08+rT*fr*rS+em;
if(uChill>.01){
vec3 ic=vec3(.38,.88,1.);
lit=mix(lit,ic*(.60+.45*ndl),uChill*.48)+ic*fr*uChill*.62;
}
vec3 hB=vec3(0.);
if(uHitFlash>.01){lit=mix(lit,vec3(1.28,1.24,1.16),uHitFlash*.75);hB=vec3(.82,.76,.64)*uHitFlash*.55;}
outColor=vec4(lit,1.);
outBloom=vec4(max(em*.78+hB-vec3(.14),vec3(0.)),1.);
}
`;

export const TELEGRAPH_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aLocal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec4 aParams;
uniform mat4 uViewProj;
out vec2 vLocal;
out vec3 vColor;
out vec4 vParams;
void main(){vLocal=aLocal;vColor=aColor;vParams=aParams;gl_Position=uViewProj*vec4(aPos,1.);}
`;

export const TELEGRAPH_FRAG = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec3 vColor;
in vec4 vParams;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 outBloom;
uniform float uTime;
void main(){
int k=int(vParams.x+.5);
float pr=clamp(vParams.y,0.,1.),p2=vParams.z,fl=0.,ed=0.;
if(k==0){
float r=length(vLocal);if(r>1.)discard;
ed=smoothstep(.88,.96,r)*(1.-smoothstep(.97,1.,r));
float w=1.-smoothstep(max(pr-.06,0.),pr+.01,r);
fl=.16+w*.34+smoothstep(max(pr-.08,0.),max(pr-.02,.01),r)*w*.45;
}else if(k==1){
float ay=abs(vLocal.y);if(vLocal.x<0.||vLocal.x>1.||ay>1.)discard;
ed=clamp(smoothstep(.76,.92,ay)+(smoothstep(.94,1.,vLocal.x)+(1.-smoothstep(0.,.05,vLocal.x)))*.7,0.,1.);
fl=.15+(1.-smoothstep(max(pr-.05,0.),pr+.01,vLocal.x))*.46;
}else if(k==2){
float r=length(vLocal);if(r>1.||r<p2)discard;
ed=clamp(smoothstep(.90,.97,r)+(1.-smoothstep(p2,p2+.07,r)),0.,1.);
fl=.16+(1.-smoothstep(max(pr-.08,0.),pr+.02,(r-p2)/max(1.-p2,.05)))*.44;
}else{
float r=length(vLocal),an=abs(atan(vLocal.y,vLocal.x));if(r>1.||an>p2)discard;
ed=clamp(smoothstep(.90,.97,r)+smoothstep(max(p2-.08,0.),p2,an),0.,1.);
fl=.16+(1.-smoothstep(max(pr-.06,0.),pr+.01,r))*.42;
}
float ur=.78+.22*sin(uTime*(8.+pr*18.));
float a=clamp((fl*.72+ed*.92)*ur,0.,.94);
vec3 c=mix(vColor,vec3(1.,.96,.84),ed*.45+smoothstep(.82,1.,pr)*.35);
outColor=vec4(c,a);
outBloom=vec4(c*(.28+ed*.52+pr*.25)*a,a);
}
`;

export const PARTICLE_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aPosSize;
layout(location=2) in vec4 aColorAlpha;
layout(location=3) in float aEmissive;
uniform mat4 uViewProj;
uniform vec3 uCamRight,uCamUp;
out vec2 vUv;
out vec4 vColor;
out float vEmissive;
void main(){
vUv=aCorner;vColor=aColorAlpha;vEmissive=aEmissive;
vec3 wp=aPosSize.xyz+(uCamRight*aCorner.x+uCamUp*aCorner.y)*aPosSize.w;
gl_Position=uViewProj*vec4(wp,1.);
}
`;

export const PARTICLE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in float vEmissive;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 outBloom;
void main(){
float r=length(vUv);if(r>1.)discard;
float sf=pow(max(0.,1.-r),1.65),cr=pow(max(0.,1.-r),4.),a=vColor.a*sf;
if(a<=.004)discard;
vec3 c=mix(vColor.rgb,vec3(1.,.98,.92),cr*min(vEmissive*.35,.75))*max(.8,vEmissive);
outColor=vec4(c,a);
outBloom=vec4(c*clamp(vEmissive*.55,0.,1.2)*a,a);
}
`;

export const FX3D_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
layout(location=2) in vec2 aUv;
layout(location=3) in float aKind;
uniform mat4 uViewProj;
out vec4 vColor;
out vec2 vUv;
out float vKind;
void main(){vColor=aColor;vUv=aUv;vKind=aKind;gl_Position=uViewProj*vec4(aPos,1.);}
`;

export const FX3D_FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
in vec2 vUv;
in float vKind;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 outBloom;
void main(){
float a=vColor.a;vec3 c=vColor.rgb;
if(vKind<.5){
float rd=smoothstep(0.,.45,vUv.y)*(1.-smoothstep(.84,1.,vUv.y));
float sw=smoothstep(0.,.55,vUv.x)*(1.-smoothstep(.92,1.,vUv.x));
c=mix(c,vec3(1.,.98,.90),smoothstep(.62,.92,vUv.y)*smoothstep(.35,.95,vUv.x)*.82);
a*=rd*sw;
}else{
float d=abs(vUv.y);
c=mix(c,vec3(1.),pow(max(0.,1.-d),3.6)*.85);
a*=pow(max(0.,1.-d),1.4);
}
if(a<=.004)discard;
outColor=vec4(c*1.35,a);
outBloom=vec4(c*1.15*a,a);
}
`;

export const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uStep;
void main(){
vec3 s=texture(uTex,vUv).rgb*.227027;
s+=(texture(uTex,vUv+uStep*1.3846).rgb+texture(uTex,vUv-uStep*1.3846).rgb)*.316216;
s+=(texture(uTex,vUv+uStep*3.2308).rgb+texture(uTex,vUv-uStep*3.2308).rgb)*.070270;
fragColor=vec4(s,1.);
}
`;

export const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSceneTex,uBloomTex;
uniform vec2 uInvRes;
uniform int uBiome;
uniform float uHitFlash,uHealFlash,uTransitionFlash,uShake;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 fxaa(vec2 uv){
vec3 nw=texture(uSceneTex,uv-uInvRes).rgb;
vec3 ne=texture(uSceneTex,uv+vec2(uInvRes.x,-uInvRes.y)).rgb;
vec3 sw=texture(uSceneTex,uv+vec2(-uInvRes.x,uInvRes.y)).rgb;
vec3 se=texture(uSceneTex,uv+uInvRes).rgb;
vec3 m=texture(uSceneTex,uv).rgb;
float lNW=lum(nw),lNE=lum(ne),lSW=lum(sw),lSE=lum(se),lM=lum(m);
float lMin=min(lM,min(min(lNW,lNE),min(lSW,lSE)));
float lMax=max(lM,max(max(lNW,lNE),max(lSW,lSE)));
if(lMax-lMin<max(.04,lMax*.12))return m;
vec2 d=vec2(-((lNW+lNE)-(lSW+lSE)),((lNW+lSW)-(lNE+lSE)));
float r=1./(min(abs(d.x),abs(d.y))+max((lNW+lNE+lSW+lSE)*.03125,.0078125));
d=clamp(d*r,vec2(-6.),vec2(6.))*uInvRes;
vec3 a=.5*(texture(uSceneTex,uv+d*(1./3.-.5)).rgb+texture(uSceneTex,uv+d*(2./3.-.5)).rgb);
vec3 b=a*.5+.25*(texture(uSceneTex,uv-d*.5).rgb+texture(uSceneTex,uv+d*.5).rgb);
float lB=lum(b);
return(lB<lMin||lB>lMax)?a:b;
}
void main(){
float sh=clamp(uShake,0.,1.);
vec2 off=(vUv-.5)*sh*.0055;
vec3 sc=fxaa(vUv);
if(sh>.01)sc=vec3(texture(uSceneTex,vUv+off).r,sc.g,texture(uSceneTex,vUv-off).b);
float bS=(uBiome==1)?.78:(uBiome==2?.54:.74);
vec3 c=aces((sc+texture(uBloomTex,vUv).rgb*bS)*1.06);
c*=(uBiome==0)?vec3(.96,1.02,1.05):(uBiome==1?vec3(1.06,.97,.93):vec3(.98,.97,1.06));
vec2 p=vUv*2.-1.;
c*=clamp(1.-dot(p*vec2(.78,.92),p*vec2(.78,.92))*.30,.58,1.);
float e=smoothstep(.35,1.15,length(p));
c=mix(c,vec3(.95,.14,.12),e*clamp(uHitFlash,0.,1.)*.55);
c=mix(c,vec3(.16,.94,.62),e*clamp(uHealFlash,0.,1.)*.45);
c=mix(c,vec3(.86,.96,1.),clamp(uTransitionFlash,0.,1.)*.68);
fragColor=vec4(clamp(c,0.,1.),1.);
}
`;

export const HUD_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aColor;
layout(location=2) in vec2 aLocal;
layout(location=3) in float aKind;
layout(location=4) in float aExtra;
uniform vec2 uRes;
out vec4 vColor;
out vec2 vLocal;
out float vKind,vExtra;
void main(){
vColor=aColor;vLocal=aLocal;vKind=aKind;vExtra=aExtra;
vec2 ndc=(aPos/uRes)*2.-1.;
gl_Position=vec4(ndc.x,-ndc.y,0.,1.);
}
`;

export const HUD_FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
in vec2 vLocal;
in float vKind,vExtra;
out vec4 fragColor;
void main(){
float a=vColor.a;
if(vKind>.5&&vKind<1.5){
float r=length(vLocal);
if(vExtra<-.001)a*=pow(max(0.,1.-r),-vExtra);
else if(vExtra>.001)a*=(1.-smoothstep(.88,1.,r))*smoothstep(vExtra-.08,vExtra+.02,r);
else a*=1.-smoothstep(.84,1.,r);
}else if(vKind>=1.5){
vec2 q=vec2(max(0.,abs(vLocal.x)-max(0.,vExtra)),vLocal.y);
a*=1.-smoothstep(.74,1.,length(q));
}
if(a<=.004)discard;
fragColor=vec4(vColor.rgb,a);
}
`;
