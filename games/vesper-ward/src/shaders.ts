export const SCENE_VERTEX = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`;

export const SCENE_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
out vec4 outColor;
uniform usampler2D uMap;
uniform vec2 uPos;
uniform vec2 uDir;
uniform int uLevel;
uniform float uTick;
uniform float uFlash;
uniform float uHurt;
uniform float uOpen;
uniform int uCount;
uniform vec4 uRect[36];
uniform vec4 uSprite[36];
const float F=190.;
const float H=80.;
const float EYE=.78;
const float WALL=1.6;
const vec3 AMBER=vec3(.98,.42,.09);

float rnd(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float block(vec2 p){return rnd(floor(p));}
int tile(ivec2 c){
  if(c.x<0||c.y<0||c.x>=19||c.y>=15)return 1;
  return int(texelFetch(uMap,c,0).r);
}
float box(vec2 p,vec2 lo,vec2 hi){return float(all(greaterThanEqual(p,lo))&&all(lessThanEqual(p,hi)));}
float oval(vec2 p,vec2 c,vec2 r){vec2 d=(p-c)/r;return float(dot(d,d)<1.);}
float seg(vec2 p,vec2 a,vec2 b,float r){
  vec2 d=b-a;float t=clamp(dot(p-a,d)/max(.0001,dot(d,d)),0.,1.);return float(length(p-a-d*t)<r);
}
void paint(inout vec4 s,float a,vec3 c){if(a>.5)s=vec4(c,1.);}
vec4 spriteArt(vec2 p,float kind,float anim,float hit){
  vec4 s=vec4(0.);
  p=(floor(p*vec2(27.,43.))+.5)/vec2(27.,43.);
  float swing=sin(anim)*.075;
  if(kind<.5){
    // Ash stalker: jointed black-grey body, crooked silhouette, pale porcelain mask.
    vec3 dark=vec3(.105,.12,.105),edge=vec3(.22,.235,.21),mask=vec3(.59,.59,.48);
    paint(s,seg(p,vec2(.45,.60),vec2(.34+swing,.82),.083),dark);
    paint(s,seg(p,vec2(.34+swing,.82),vec2(.29+swing,.965),.057),edge*.65);
    paint(s,seg(p,vec2(.59,.62),vec2(.70-swing,.84),.085),dark);
    paint(s,seg(p,vec2(.70-swing,.84),vec2(.74-swing,.976),.054),edge*.70);
    paint(s,oval(p,vec2(.26+swing,.966),vec2(.12,.032)),dark);
    paint(s,oval(p,vec2(.77-swing,.976),vec2(.11,.025)),dark);
    paint(s,oval(p,vec2(.49,.43),vec2(.235,.29)),dark);
    paint(s,seg(p,vec2(.32,.26),vec2(.145,.54),.065),edge*.73);
    paint(s,seg(p,vec2(.145,.54),vec2(.095,.84-swing),.048),dark);
    paint(s,seg(p,vec2(.66,.28),vec2(.84,.57),.066),edge*.71);
    paint(s,seg(p,vec2(.84,.57),vec2(.91,.86+swing),.048),dark);
    paint(s,seg(p,vec2(.10,.79),vec2(.06,.91),.017),edge);
    paint(s,seg(p,vec2(.13,.81),vec2(.16,.93),.018),edge);
    paint(s,seg(p,vec2(.89,.81),vec2(.85,.93),.018),edge);
    paint(s,seg(p,vec2(.92,.81),vec2(.97,.92),.018),edge);
    paint(s,seg(p,vec2(.37,.35),vec2(.44,.65),.024),edge);
    for(int i=0;i<3;i++){
      float y=.39+float(i)*.075;
      paint(s,seg(p,vec2(.44,y),vec2(.61,y+.035),.014),edge*.78);
    }
    paint(s,oval(p,vec2(.57,.17),vec2(.18,.165)),vec3(.15,.16,.13));
    paint(s,oval(p,vec2(.59,.17),vec2(.138,.147)),mask);
    paint(s,oval(p,vec2(.64,.203),vec2(.088,.12)),mask*.71);
    paint(s,oval(p,vec2(.525,.15),vec2(.039,.041)),dark);
    paint(s,oval(p,vec2(.637,.15),vec2(.042,.041)),dark);
    paint(s,box(p,vec2(.511,.133),vec2(.548,.162)),AMBER*1.5);
    paint(s,box(p,vec2(.624,.133),vec2(.661,.162)),AMBER*1.5);
    paint(s,oval(p,vec2(.58,.241),vec2(.034,.023)),dark);
  }else if(kind<1.5){
    // Skitter: broad, low, red shell and four hooked legs.
    vec3 hull=vec3(.30,.115,.075),rim=vec3(.53,.195,.09),dark=vec3(.10,.055,.04);
    for(int i=0;i<3;i++){
      float y=.42+float(i)*.17;
      float q=sin(anim+float(i)*2.4)*.065;
      paint(s,seg(p,vec2(.26,y),vec2(.12,y+.10+q),.055),rim*.66);
      paint(s,seg(p,vec2(.12,y+.10+q),vec2(.035,y+.32),.033),dark);
      paint(s,seg(p,vec2(.74,y),vec2(.88,y+.10-q),.055),rim*.66);
      paint(s,seg(p,vec2(.88,y+.10-q),vec2(.965,y+.32),.033),dark);
    }
    paint(s,oval(p,vec2(.5,.56),vec2(.34,.37)),dark);
    paint(s,oval(p,vec2(.5,.51),vec2(.30,.32)),hull);
    paint(s,oval(p,vec2(.5,.36),vec2(.24,.20)),rim);
    paint(s,box(p,vec2(.475,.25),vec2(.535,.77)),dark);
    paint(s,oval(p,vec2(.51,.40),vec2(.22,.19)),dark);
    paint(s,oval(p,vec2(.41,.35),vec2(.07,.061)),vec3(1.,.27,.10));
    paint(s,oval(p,vec2(.61,.35),vec2(.07,.061)),vec3(1.,.27,.10));
    paint(s,box(p,vec2(.38,.51),vec2(.64,.59)),vec3(.66,.49,.26));
    paint(s,box(p,vec2(.44,.51),vec2(.48,.60)),dark);
    paint(s,box(p,vec2(.55,.51),vec2(.58,.60)),dark);
  }else if(kind<2.5){
    // Wailer: floating angular mantle, turquoise ribs, bright mask and central wound of light.
    vec3 robe=vec3(.08,.16,.17),rim=vec3(.17,.34,.36),light=vec3(.33,1.,.89);
    float width=.17+.34*p.y;
    if(p.y>.25&&p.y<.97&&abs(p.x-.5)<width*(1.-.52*pow(p.y,3.)))s=vec4(robe,1.);
    paint(s,seg(p,vec2(.32,.34),vec2(.13,.78+swing),.05),rim);
    paint(s,seg(p,vec2(.68,.34),vec2(.87,.78-swing),.05),rim);
    for(int i=0;i<4;i++){
      float y=.43+float(i)*.095;
      paint(s,seg(p,vec2(.39,y),vec2(.61,y+.015),.015),rim);
    }
    paint(s,oval(p,vec2(.5,.22),vec2(.22,.21)),robe*.68);
    paint(s,oval(p,vec2(.50,.22),vec2(.15,.17)),vec3(.43,.54,.46));
    paint(s,oval(p,vec2(.445,.198),vec2(.038,.047)),robe);
    paint(s,oval(p,vec2(.555,.198),vec2(.038,.047)),robe);
    paint(s,box(p,vec2(.427,.187),vec2(.465,.212)),light);
    paint(s,box(p,vec2(.535,.187),vec2(.573,.212)),light);
    paint(s,oval(p,vec2(.5,.293),vec2(.029,.050)),robe);
    paint(s,oval(p,vec2(.5,.55),vec2(.085,.14)),rim);
    paint(s,oval(p,vec2(.5,.55),vec2(.045,.075)),light*.90);
  }else if(kind<3.5){
    // Cell crate.
    paint(s,box(p,vec2(.05,.20),vec2(.95,.92)),vec3(.11,.10,.075));
    paint(s,box(p,vec2(.11,.18),vec2(.89,.84)),vec3(.43,.37,.19));
    paint(s,box(p,vec2(.11,.18),vec2(.89,.29)),vec3(.73,.54,.25));
    for(int i=0;i<3;i++){
      float x=.19+float(i)*.24;
      paint(s,box(p,vec2(x,.35),vec2(x+.13,.7)),AMBER);
    }
  }else if(kind<4.5){
    // Medkit.
    paint(s,box(p,vec2(.04,.2),vec2(.96,.92)),vec3(.10,.16,.12));
    paint(s,box(p,vec2(.1,.16),vec2(.9,.83)),vec3(.43,.64,.49));
    paint(s,box(p,vec2(.42,.29),vec2(.58,.70)),vec3(.10,.28,.19));
    paint(s,box(p,vec2(.28,.42),vec2(.72,.57)),vec3(.10,.28,.19));
  }else if(kind<5.5){
    float d=length((p-.5)*2.);
    if(d<.9)s=vec4(mix(vec3(.05,.49,.4),vec3(.72,1.,.93),1.-d),1.);
    if(d<.3)s=vec4(.83,1.,.96,1.);
  }else{
    // Fallen husk, opaque silhouette on the floor rather than gore.
    paint(s,oval(p,vec2(.5,.67),vec2(.45,.23)),vec3(.085,.105,.095));
    paint(s,oval(p,vec2(.74,.57),vec2(.13,.22)),vec3(.27,.30,.26));
  }
  if(s.a>0.5&&hit>.5)s.rgb=mix(s.rgb,vec3(.93,.74,.48),.56);
  return s;
}

vec3 localLight(vec2 wp){
  vec2 q=uLevel==0?vec2(11.6,7.5):(uLevel==1?vec2(14.,7.5):vec2(16.7,7.5));
  float l=exp(-length(wp-q)*.52);
  vec3 tint=uLevel==1?vec3(.1,.40,.60):vec3(.95,.29,.075);
  return tint*l*1.0;
}

void main(){
  vec2 p=vec2(gl_FragCoord.x,180.-gl_FragCoord.y);
  if(p.y>=160.){outColor=vec4(.025,.031,.026,1.);return;}
  vec2 right=vec2(-uDir.y,uDir.x);
  vec2 ray=uDir+right*((p.x-160.)/F);
  ivec2 cell=ivec2(floor(uPos));
  vec2 delta=1./max(abs(ray),vec2(.00001));
  ivec2 stepDir=ivec2(ray.x>=0.?1:-1,ray.y>=0.?1:-1);
  vec2 side=vec2(ray.x>=0.?float(cell.x+1)-uPos.x:uPos.x-float(cell.x),
                 ray.y>=0.?float(cell.y+1)-uPos.y:uPos.y-float(cell.y))*delta;
  float dist=30.;int sideId=0;int mat=1;
  for(int i=0;i<48;i++){
    if(side.x<side.y){dist=side.x;side.x+=delta.x;cell.x+=stepDir.x;sideId=0;}
    else{dist=side.y;side.y+=delta.y;cell.y+=stepDir.y;sideId=1;}
    mat=tile(cell);
    if(mat!=0)break;
  }
  dist=max(dist,.025);
  float top=H-(WALL-EYE)*F/dist;
  float bottom=H+EYE*F/dist;
  float dep=dist;
  vec3 c;
  float cone=1.-smoothstep(.10,.95,length(vec2((p.x-160.)/170.,(p.y-78.)/116.)));
  if(p.y>=top&&p.y<=bottom){
    vec2 wp=uPos+ray*dist;
    float u=fract(sideId==0?wp.y:wp.x),v=clamp((p.y-top)/(bottom-top),0.,.9999);
    vec2 uv=vec2(u,v);
    float n=block(uv*vec2(20.,30.)+vec2(cell)*71.);
    float big=block(uv*vec2(7.,10.)+vec2(cell)*11.);
    vec3 base=mat==3?vec3(.23,.30,.31):(mat==2||mat==5?vec3(.34,.205,.135):vec3(.30,.33,.245));
    base*=.70+n*.24+big*.21;
    // Stamped panels, seams, pipe stripe, rusty bolt heads.
    float seam=float(u<.045||u>.955||v<.038||v>.965);
    base*=1.-seam*.54;
    if(v>.52&&v<.65){
      base=vec3(.25,.12,.065)*(.8+n*.4);
      if(v<.547||v>.623)base*=.49;
      if(abs(u-.19)<.038||abs(u-.78)<.038){
        if(abs(v-.585)<.035)base=vec3(.075,.08,.065);
        if(abs(v-.579)<.016&&(abs(u-.19)<.022||abs(u-.78)<.022))base=vec3(.37,.36,.29);
      }
    }
    if(v<.10){base=vec3(.15,.085,.058)*(.7+n*.4);if(v<.03)base*=.45;}
    // Patches of corrosion and distressed concrete.
    if(big>.83&&n>.25&&mat!=4)base=mix(base,vec3(.21,.095,.046),.48);
    float emission=0.;
    vec3 glow=vec3(0.);
    if(mat==5){
      if(u>.13&&u<.87&&v>.10&&v<.24){
        base=vec3(.19,.10,.045);
        if(u>.19&&u<.81&&v>.135&&v<.20){
          float split=float(fract(u*9.)>.11);
          glow=(uLevel==1?vec3(.34,.89,1.):vec3(1.,.52,.09))*split;
          emission=1.4;
        }
      }
      if(u>.22&&u<.78&&v>.31&&v<.50){
        // abstract distressed warning plate
        base=vec3(.19,.12,.085);
        if(fract(u*14.)>.25&&fract(v*26.)>.35)base+=vec3(.13,.09,.05);
      }
    }
    if(mat==4){
      vec3 sig=mix(vec3(.85,.13,.055),vec3(.15,.96,.43),uOpen);
      base=vec3(.13,.19,.18)*(.75+n*.4);
      if(u<.10||u>.90||v<.08||v>.91)base=vec3(.36,.25,.11)*(.7+n*.35);
      if(abs(u-.5)<.025)base=vec3(.04,.055,.049);
      if(v>.13&&v<.23&&u>.21&&u<.79){glow=sig;emission=1.0;}
      if(v>.77&&v<.87&&fract(u*8.+v*6.)<.52)base=vec3(.60,.37,.07);
    }
    float l=.26+.85/(1.+dist*dist*.085)+cone*.22/(1.+dist*.17);
    c=base*l*(sideId==1?.78:1.)+localLight(wp)*base*.86+glow*emission;
  }else{
    bool floorSide=p.y>H;
    dep=(floorSide?EYE:WALL-EYE)*F/max(.35,abs(p.y-H));
    vec2 wp=uPos+ray*dep;
    vec2 uv=fract(wp);
    float n=block(wp*15.);
    float broad=block(wp*3.);
    float checker=mod(floor(wp.x)+floor(wp.y),2.);
    vec3 base=floorSide?mix(vec3(.13,.143,.13),vec3(.23,.232,.19),checker):vec3(.20,.22,.17);
    if(uLevel==1)base*=vec3(.82,1.,1.12);
    if(uLevel==2)base*=vec3(1.12,.86,.75);
    base*=.70+.21*n+.16*broad;
    if(uv.x<.035||uv.y<.035)base*=.42;
    if(!floorSide&&(uv.x<.055||uv.y<.055))base*=.65;
    float l=.19+.82/(1.+dep*dep*.075)+cone*.24/(1.+dep*.17);
    c=base*l+localLight(wp)*base*.77;
  }
  float visibleDepth=dep;
  // Billboards sorted back-to-front by the CPU; nearest visible texel wins.
  for(int i=0;i<36;i++){
    if(i>=uCount)break;
    vec4 r=uRect[i], b=uSprite[i];
    if(b.x>=visibleDepth||p.x<r.x||p.x>=r.x+r.z||p.y<r.y||p.y>=r.y+r.w)continue;
    vec4 a=spriteArt((p-r.xy)/r.zw,b.y,b.z,b.w);
    if(a.a>.5){
      float light=.32+.85/(1.+b.x*b.x*.085);
      if(b.y>4.5&&b.y<5.5)light=1.;
      c=a.rgb*light+localLight(uPos+ray*b.x)*a.rgb*.55;
      visibleDepth=b.x;
    }
  }
  c+=vec3(.85,.42,.10)*uFlash*.16*cone;
  float vign=1.-.34*smoothstep(.3,1.13,length(vec2((p.x-160.)/165.,(p.y-80.)/90.)));
  c*=vign;
  c=mix(c,vec3(.38,.035,.025),uHurt*.28*(1.-cone*.6));
  // restrained retro color quantization instead of expensive post-processing.
  c=floor(clamp(c,0.,1.)*45.+.5)/45.;
  if((abs(p.x-160.)<.55&&abs(p.y-80.)>2.&&abs(p.y-80.)<5.)||
     (abs(p.y-80.)<.55&&abs(p.x-160.)>2.&&abs(p.x-160.)<5.))c=vec3(.85,.78,.57);
  outColor=vec4(c,1.);
}`;

export const UI_VERTEX = `#version 300 es
in vec2 aPos;in vec3 aColor;out vec3 vColor;
void main(){gl_Position=vec4(aPos.x/160.-1.,1.-aPos.y/90.,0.,1.);vColor=aColor;}`;
export const UI_FRAGMENT = `#version 300 es
precision mediump float;in vec3 vColor;out vec4 outColor;void main(){outColor=vec4(vColor,1.);}`;
