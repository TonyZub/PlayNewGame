/**
 * GLSL ES 3.00 шейдеры флагманского WebGL2 3D-рендера Aether Spire:
 *  1) SHADOW: Directional Shadow Map 1024×1024 (PCF 3×3);
 *  2) FLOOR (MRT: цвет + Bloom): 3 уникальных биома пола, hazards и до 12 точечных светов;
 *  3) MESH (MRT: цвет + Bloom): 6 материалов, PCF-тени, 12 точечных светов, hitFlash и chill;
 *  4) TELEGRAPH (MRT): антиалиасные телеграфы атак (circle, line, ring, cone);
 *  5) PARTICLE (MRT, GPU-инстансинг): сотни частиц за 1 drawArraysInstanced;
 *  6) FX3D (MRT): 3D-дуги комбо и цепные молнии / лучи боссов;
 *  7) BLUR + COMPOSITE: полуразмерный ping-pong Gaussian Bloom + ACES tonemap и биом-грейд;
 *  8) HUD: векторный 2D-слой поверх пост-обработки.
 *
 * Примечание: строки GLSL записаны компактно без лишних комментариев ради экономии бюджета #png-engine.
 */

import { MAX_POINT_LIGHTS } from '../types';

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
dS+=ci.rgb*max((dot(N,L)+.25)/1.25,0.)*a;
if(spS>.001&&ndl>0.){
vec3 H=normalize(L+V);
sS+=ci.rgb*pow(max(dot(N,H),0.),spP)*spS*a;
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
out vec3 vWorldPos;
out vec4 vLightPos;
void main(){
vWorldPos=aPos;
vLightPos=uLightVP*vec4(aPos,1.);
gl_Position=uViewProj*vec4(aPos,1.);
}
`;

export const FLOOR_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec4 vLightPos;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 outBloom;
uniform vec3 uCamEye,uSunDir;
uniform float uTime,uRoomCleared;
uniform int uBiome,uHazardCount;
uniform vec2 uArenaHalf;
uniform vec4 uHazards[${MAX_HAZARDS}];
uniform float uHazardKinds[${MAX_HAZARDS}];
uniform sampler2D uStoneTex,uStoneNorm,uConcreteTex;
${SHADOW_AND_LIGHTS_GLSL}
float sdBox2(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,q.y),0.);}
void main(){
vec2 xz=vWorldPos.xz;
vec3 V=normalize(uCamEye-vWorldPos),L=normalize(uSunDir);
float dArena=sdBox2(xz,uArenaHalf);
vec2 tUv=xz*.12;
float stoneH=textureLod(uStoneTex,tUv,3.2).r;
float stoneN=textureLod(uStoneNorm,tUv,3.4).r*2.-1.;
float concH=textureLod(uConcreteTex,xz*.09,3.2).r;
float rC=length(xz);
float rCir=(1.-smoothstep(.05,.14,abs(rC-3.6)))+(1.-smoothstep(.04,.12,abs(rC-5.4)))*.7;
float rTik=smoothstep(.76,.94,cos(atan(xz.y,xz.x)*16.))*smoothstep(3.6,3.8,rC)*(1.-smoothstep(5.2,5.4,rC));
float runeP=clamp(rCir+rTik*.7,0.,1.);
vec2 cell=abs(fract(xz*.42)-.5);
float groove=smoothstep(.465,.494,max(cell.x,cell.y));
vec3 N=vec3(0.,1.,0.);
vec3 albedo=vec3(.2,.28,.32),amb=vec3(.16,.24,.30),sunC=vec3(.86,.95,1.),em=vec3(0.);
float spP=42.,spS=.62;
if(dArena>.35){
float ef=smoothstep(.35,4.2,dArena);
if(uBiome==0){
float sw=sin(xz.y*.55+uTime*1.3)*.5+.5;
albedo=mix(vec3(.04,.16,.21),vec3(.07,.24,.30),sw*(1.-ef*.6));
float foam=(1.-smoothstep(.35,1.05,dArena))*.65;
albedo=mix(albedo,vec3(.36,.84,.86),foam*.55);
spP=60.;spS=.75;
em=vec3(.03,.20,.24)*(1.-ef*.65);
}else if(uBiome==1){
float wp=sin(xz.x*.26+xz.y*.18+uTime*.35)*1.3;
float cr=abs(sin(xz.x*.30-xz.y*.22+wp+concH*2.2));
float mg=1.-smoothstep(.06,.30,cr);
albedo=mix(vec3(.08,.05,.07),vec3(.94,.36,.06),mg);
em=vec3(1.10,.32,.04)*mg*(.62+.38*(1.-ef));
spP=18.;spS=.14;
}else{
float nb=.5+.5*sin(xz.x*.22-xz.y*.18+uTime*.45);
albedo=mix(vec3(.04,.04,.12),vec3(.12,.07,.24),nb);
float st=smoothstep(.978,.996,sin(xz.x*9.7+xz.y*13.3)*cos(xz.x*7.1-xz.y*11.7));
em=vec3(.10,.07,.24)*nb*.42+vec3(.55,.88,1.)*st*1.1;
spP=18.;spS=.14;
}
}else{
float bm=smoothstep(-.62,-.02,dArena);
float bt=smoothstep(-.82,-.60,dArena)*(1.-smoothstep(-.54,-.32,dArena));
if(uBiome==0){
albedo=mix(vec3(.15,.25,.31),vec3(.22,.35,.41),stoneH*.65+concH*.35+stoneN*.05);
albedo=mix(albedo,albedo*.66,groove*.72);
albedo=mix(albedo,vec3(.28,.43,.48),bm*.55);
amb=vec3(.15,.27,.35);sunC=vec3(.78,.94,1.);
spP=48.;spS=.76;
float rp=(.60+.40*sin(uTime*2.4+rC*.7))*(.68+.32*uRoomCleared);
em+=vec3(.14,.88,.84)*(runeP*.58+bt*.68)*rp;
}else if(uBiome==1){
albedo=mix(vec3(.13,.11,.14),vec3(.22,.18,.20),stoneH*.65+concH*.35);
albedo=mix(albedo,vec3(.08,.06,.07),groove*.78);
albedo=mix(albedo,vec3(.30,.21,.18),bm*.52);
amb=vec3(.24,.13,.14);sunC=vec3(1.05,.76,.48);
spP=34.;spS=.42;
float vn=smoothstep(.58,.78,concH)*groove;
float fp=.72+.28*sin(uTime*3.1+xz.x*.45-xz.y*.38);
em+=vec3(1.15,.38,.06)*(vn*.38+runeP*.55+bt*.65)*fp;
}else{
float mv=smoothstep(.42,.58,sin(xz.x*.52+xz.y*.40+concH*3.5)*.5+.5);
albedo=mix(vec3(.76,.73,.71),vec3(.90,.88,.84),mv*.55+stoneH*.45);
albedo=mix(albedo,vec3(.88,.70,.28),clamp(groove*.56+bt*.85,0.,1.));
albedo=mix(albedo,vec3(.66,.60,.68),bm*.45);
amb=vec3(.34,.30,.48);sunC=vec3(1.04,.96,.86);
spP=64.;spS=.82;
float ap=.68+.32*sin(uTime*2.8-rC*.6);
vec3 ac=mix(vec3(.58,.28,1.),vec3(.20,.92,.98),.5+.5*sin(uTime+xz.x*.25));
em+=ac*(runeP*.78+bt*.45)*ap;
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
vec3 lc=mix(vec3(.95,.26,.04),vec3(1.,.82,.22),bl*.72+concH*.28);
albedo=mix(albedo,lc,mk);albedo=mix(albedo,vec3(.18,.10,.08),rm*.75);
em=mix(em,lc*1.55,mk)+vec3(.95,.32,.06)*rm*.48;
}else if(hk<1.5){
albedo=mix(albedo,vec3(.06,.29,.37),mk*.88);
spP=mix(spP,80.,mk);spS=mix(spS,1.15,mk);
em+=vec3(.12,.64,.70)*rm*.48;
}else{
float sw=.5+.5*sin(length(xz-hz.xy)*3.2-uTime*4.);
albedo=mix(albedo,vec3(.08,.04,.18),mk);
em=mix(em,mix(vec3(.55,.16,.98),vec3(.16,.86,1.),sw)*1.2,mk*.85+rm*.55);
}
}
}
}
float ndl=max(dot(N,L),0.);
float sh=(dArena<=.35)?sampleShadowPCF(vLightPos,ndl):1.;
vec3 H=normalize(L+V);
float sSp=pow(max(dot(N,H),0.),spP)*spS*.32*sh;
vec3 pD,pS;
evalPointLights(vWorldPos,N,V,spP,spS,pD,pS);
vec3 lit=albedo*(amb*.64+sunC*ndl*(.18+.82*sh)+pD*.88)+sunC*sSp+pS*.78+em;
float df=smoothstep(22.,42.,length(xz));
vec3 af=(uBiome==0)?vec3(.03,.11,.15):(uBiome==1?vec3(.09,.04,.05):vec3(.05,.04,.14));
lit=mix(lit,af,df);
vec3 bloom=max(em*.74+pS*.24-vec3(.16),vec3(0.))*(1.-df);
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
vec3 N=normalize(vWorldNormal),V=normalize(uCamEye-vWorldPos),L=normalize(uSunDir),H=normalize(L+V);
float ndl=max(dot(N,L),0.),fr=pow(1.-max(dot(N,V),0.),2.6);
if(uMaterial==5){
float core=.72+.44*max(dot(N,V),0.);
vec3 glow=uColor*min(max(uEmissive,.95),2.4)*core;
glow=mix(glow,vec3(1.38,1.32,1.22),uHitFlash*.65);
outColor=vec4(glow,1.);
outBloom=vec4(max(glow-vec3(.28),vec3(0.))*.82,1.);
return;
}
float sh=sampleShadowPCF(vLightPos,ndl);
vec3 al=uColor,rT=vec3(.55,.85,1.),em=vec3(0.);
float spP=24.,spS=.22,rS=.22;
if(uMaterial==0){al*=.91+sampleTri(vWorldPos,N)*.14;spP=18.;spS=.14;rS=.16;}
else if(uMaterial==1){spP=56.;spS=.78;rT=vec3(.95,.88,.72);rS=.36;}
else if(uMaterial==2){al*=.76;spP=22.;spS=.24;rT=vec3(.42,.96,1.);rS=.52;}
else if(uMaterial==3){al*=.82;spP=36.;spS=.44;rT=vec3(1.,.42,.32);rS=.32;}
else if(uMaterial==4){
al=mix(vec3(.14,.16,.22),uColor*.58,.62);spP=68.;spS=.92;
float vn=smoothstep(.84,.96,sin(vWorldPos.y*5.8+vWorldPos.x*3.4+uTime*2.6));
em+=uColor*vn*clamp(uEmissive,.5,1.6)*.95;
rT=mix(uColor,vec3(1.,.84,.45),.45);rS=.46;
}
if(uEmissive>.01&&uMaterial!=4)em+=uColor*min(uEmissive,1.2)*.42;
vec3 amb=(uBiome==0)?vec3(.16,.28,.36):(uBiome==1?vec3(.24,.12,.14):vec3(.32,.28,.46));
vec3 sunC=(uBiome==0)?vec3(.84,.96,1.):(uBiome==1?vec3(1.08,.78,.48):vec3(1.04,.96,.86));
vec3 pD,pS;
evalPointLights(vWorldPos,N,V,spP,spS,pD,pS);
float hemi=N.y*.5+.5;
vec3 lit=al*(amb*(.48+.52*hemi)+sunC*ndl*(.18+.82*sh)+pD*.78);
lit+=sunC*pow(max(dot(N,H),0.),spP)*spS*(.25+.75*sh)+pS*.68+rT*fr*rS+em;
if(uChill>.01){
vec3 ic=vec3(.38,.88,1.);
lit=mix(lit,ic*(.62+.45*ndl),uChill*.48)+ic*fr*uChill*.58;
}
vec3 hB=vec3(0.);
if(uHitFlash>.01){lit=mix(lit,vec3(1.28,1.24,1.16),uHitFlash*.75);hB=vec3(.82,.76,.64)*uHitFlash*.55;}
outColor=vec4(lit,1.);
outBloom=vec4(max(em*.76+hB-vec3(.14),vec3(0.)),1.);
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
uniform int uBiome;
uniform float uHitFlash,uHealFlash,uTransitionFlash,uShake;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
vec2 off=(vUv-.5)*uShake*.0055;
vec3 sc=vec3(texture(uSceneTex,vUv+off).r,texture(uSceneTex,vUv).g,texture(uSceneTex,vUv-off).b);
float bS=(uBiome==1)?.74:(uBiome==2?.64:.70);
vec3 c=aces((sc+texture(uBloomTex,vUv).rgb*bS)*1.08);
c*=(uBiome==0)?vec3(.96,1.02,1.04):(uBiome==1?vec3(1.05,.98,.94):vec3(1.01,1.,1.04));
vec2 p=vUv*2.-1.;
c*=clamp(1.-dot(p*vec2(.75,.9),p*vec2(.75,.9))*.22,.68,1.);
float e=smoothstep(.35,1.15,length(p));
c=mix(c,vec3(.95,.14,.12),e*uHitFlash*.55);
c=mix(c,vec3(.16,.94,.62),e*uHealFlash*.45);
c=mix(c,vec3(.86,.96,1.),uTransitionFlash*.68);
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
