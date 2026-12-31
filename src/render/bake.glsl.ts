/** One-off GPU bake of all solid materials + per-biome back walls into tiling texture arrays.
 *  Tile = 128 world units. Layer order is LAYER_OF (materials) then BACKWALL_LAYER (biomes). */
import { M } from '../core/materials';
import type { BiomeId } from '../core/types';

export const TILE_UNITS = 128;
const SOLIDS = [M.STONE, M.DIRT /* id 2 = sandstone */, M.SAND, M.WOOD, M.ICE, M.GUNPOWDER, M.METAL, M.GLASS, M.BEDROCK, M.COAL, M.MOSS, M.ASH, M.GRAIN, M.PLANK, M.BRICK, M.CRYSTAL];
export const LAYER_OF = new Int32Array(32);
SOLIDS.forEach((m, i) => { LAYER_OF[m] = i; });
export const BACKWALL_LAYER: Record<BiomeId, number> = { hub: 16, amber: 17, drowned: 18, kiln: 19 };
export const LAYER_COUNT = 20;
/** branch id used by BAKE_FS for a layer */
export const bakeId = (layer: number): number => (layer < 16 ? layer + 1 : layer + 4);

const NOISE = /* glsl */`
uvec3 pcg(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 h3(ivec2 p,int s){ return vec3(pcg(uvec3(uint(p.x+4096),uint(p.y+4096),uint(s))))/4294967295.0; }
ivec2 wrapi(ivec2 p,ivec2 per){ return ivec2(((p.x%per.x)+per.x)%per.x,((p.y%per.y)+per.y)%per.y); }
float vn(vec2 p,ivec2 per,int s){ ivec2 i=ivec2(floor(p)); vec2 f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  float a=h3(wrapi(i,per),s).x,b=h3(wrapi(i+ivec2(1,0),per),s).x,c=h3(wrapi(i+ivec2(0,1),per),s).x,d=h3(wrapi(i+ivec2(1,1),per),s).x;
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 uv,ivec2 per,int oct,int s){ float a=.5,t=0.,n=0.; for(int i=0;i<oct;i++){ t+=a*vn(uv*vec2(per),per,s+i); n+=a; a*=.5; per*=2; } return t/n; }
/* F1, F2, id(2), and offset to nearest centre through o */
vec4 wor(vec2 uv,ivec2 per,int s,out vec2 o){ vec2 p=uv*vec2(per); ivec2 i=ivec2(floor(p)); vec2 f=fract(p); float a=9.,b=9.; vec2 id=vec2(0); o=vec2(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 g=ivec2(x,y); vec3 r=h3(wrapi(i+g,per),s); vec2 d=vec2(g)+.12+.76*r.xy-f; float q=dot(d,d);
    if(q<a){ b=a; a=q; id=vec2(r.z,fract(r.x*7.3+r.y*3.1)); o=d; } else if(q<b) b=q; }
  return vec4(sqrt(a),sqrt(b),id); }
float sdBox(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float bev(float d,float w){ return smoothstep(0.,1.,clamp(-d/w,0.,1.)); }
`;

export const BAKE_FS = /* glsl */`#version 300 es
precision highp float; precision highp int;
in vec2 vUv; uniform int uM;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oH;
${NOISE}
vec3 C(int h){ return vec3(float((h>>16)&255),float((h>>8)&255),float(h&255))/255.; }
/* rows of blocks: returns local coords (units, centred), half size, id */
void blocks(vec2 u,float w,float h,float off,int s,out vec2 q,out vec2 hs,out vec3 id){ float r=floor(u.y/h); float x=u.x+off*w*mod(r,2.); float c=floor(x/w);
  ivec2 per=ivec2(int(128./w+.5),int(128./h+.5)); id=h3(wrapi(ivec2(int(c),int(r)),per),s); q=vec2(x-(c+.5)*w,u.y-(r+.5)*h); hs=vec2(w,h)*.5; }
float crack(vec2 uv,ivec2 per,int s,float w){ vec2 o; vec2 q=uv+.012*vec2(fbm(uv,ivec2(12),3,s+40),fbm(uv,ivec2(12),3,s+50)); vec4 v=wor(q,per,s,o); return 1.-smoothstep(0.,w,v.y-v.x); }

void main(){
  vec2 uv=vUv, u=uv*128.; vec3 c=vec3(.5); float h=0.,g=.15,e=0.; vec2 o; int m=uM;
  float f1=fbm(uv,ivec2(8),5,11), f2=fbm(uv,ivec2(32),4,23), f3=fbm(uv,ivec2(128),2,37);
  if(m==1){ // stone: packed irregular rubble with facets
    vec2 q=uv+.02*(vec2(f1,fbm(uv,ivec2(8),4,71))-.5);
    vec4 v=wor(q,ivec2(6,12),1,o); float edge=v.y-v.x; vec4 k=wor(q,ivec2(28,28),2,o);
    float slab=smoothstep(.01,.11,edge); h=slab*1.5+smoothstep(0.,.5,edge)*1.6+dot(o,vec2(v.z-.5,v.w-.5))*.8+f2*1.3+smoothstep(0.,.08,k.y-k.x)*.35;
    c=mix(C(0x4b4757),C(0x77707c),v.z*.7+f2*.4); c=mix(c,C(0x6e6250),smoothstep(.5,.8,f1)*.45); float cr=crack(uv,ivec2(13),61,.022)*step(.4,f1); h-=cr*.8; c*=mix(.52,1.,slab)*(1.-.35*cr)*(.80+.40*f3); g=.16+.1*v.w;
  } else if(m==2){ // sandstone: warped strata, laminae, cracks, embedded pebbles
    float y=uv.y+.03*(f1-.5)+.006*f2; float band=vn(vec2(uv.x*2.,y*20.),ivec2(2,20),3), lam=vn(vec2(uv.x*3.,y*96.),ivec2(3,96),4); float led=vn(vec2(uv.x*5.,y*26.),ivec2(5,26),6);
    vec2 q,hs; vec3 id; blocks(u+vec2(0,2.*f1),128./3.,16.,.37,5,q,hs,id); float jt=bev(sdBox(q,hs-.35)-.2,1.);
    float cr=crack(uv,ivec2(6,9),9,.035); vec4 p=wor(uv,ivec2(20),10,o); float peb=step(.86,p.z)*smoothstep(.3,.18,p.x);
    h=smoothstep(.3,.7,led)*1.7+lam*.9+f2*1.1+jt*1.1-cr*1.4+peb*1.1; c=mix(C(0x6f4a2e),C(0xb88a55),band*.75+lam*.3+f3*.15-.05); c=mix(c,C(0xd2ab74),smoothstep(.72,.9,lam)*.45); c=mix(c,C(0x8a4a30),smoothstep(.6,.85,vn(vec2(uv.x*2.,y*9.),ivec2(2,9),7))*.4);
    c=mix(c,C(0xa9957c)*(.7+.5*p.w),peb); c*=mix(.5,1.,jt)*(1.-.55*cr)*(.85+.3*f3); g=.1+peb*.2;
  } else if(m==3){ // sand: ripples + glittering grains
    float r=sin((uv.y*12.+.55*f1+.25*fbm(uv,ivec2(6,18),3,5))*6.2831); h=r*.45+f3*1.1+f1*.8; c=mix(C(0xb98645),C(0xf0c47c),f3*.7+.18*r+.15); g=.22+.5*step(.93,h3(ivec2(gl_FragCoord.xy)/2,4).x);
  } else if(m==4){ // wood: planks 8u tall, grain & knots, nails
    vec2 q,hs; vec3 id; blocks(u,64.,8.,.5,6,q,hs,id); float warp=fbm(uv+id.xy,ivec2(4,16),3,8)*5.;
    vec2 kc=vec2((id.x-.5)*44.,(id.y-.5)*3.); vec2 kd=(q-kc)*vec2(.55,1.); float kn=exp(-dot(kd,kd)*.16)*step(.45,id.z);
    float gr=sin((q.y*1.25+warp+kn*5.+fbm(uv,ivec2(6,64),2,4)*3.)*3.1); float d=sdBox(q,hs-.15)-.25; float b=bev(d,1.1);
    h=b*1.9+gr*.28+f3*.25-kn*.6; c=mix(C(0x4d2f1b),C(0x8f6238),.45+.25*gr+.35*(id.x-.5)+.2*f3); c=mix(c,C(0x2c190f),kn*.75); c*=mix(.28,1.,b);
    float nd=min(length(q-vec2(hs.x-3.,-2.)),length(q-vec2(-hs.x+3.,2.))); float nl=smoothstep(.9,.6,nd); c=mix(c,C(0x7a7a80),nl); h+=nl*.7; g=.16+nl*.5;
  } else if(m==5){ // ice
    vec4 v=wor(uv+.03*f1,ivec2(7),7,o); float cr=1.-smoothstep(0.,.05,v.y-v.x); float cr2=crack(uv,ivec2(15),31,.03);
    h=f1*2.2+dot(o,vec2(v.z-.5,v.w-.5))*2.5-cr*.5; c=mix(C(0x5fa9c9),C(0xbfeaf4),f1*.9+.15*v.z); c=mix(c,C(0xf4ffff),max(cr*.7,cr2*.35)); g=.95;
  } else if(m==6){ // gunpowder
    vec4 v=wor(uv,ivec2(72),12,o); h=(1.-v.x)*1.3+f1; c=mix(C(0x26242a),C(0x55505a),v.z*.8+f2*.2); c=mix(c,C(0xb84a2c),step(.93,v.w)*.8); g=.35*v.z;
  } else if(m==7){ // metal: riveted plates, brushed, rust in seams
    vec2 q,hs; vec3 id; blocks(u,32.,16.,.5,13,q,hs,id); float d=sdBox(q,hs-.5)-.2; float b=bev(d,.9); float br=fbm(uv,ivec2(8,256),2,14);
    vec2 rq=abs(q)-hs+2.4; float rv=smoothstep(1.05,.55,length(rq)); float emb=bev(sdBox(q,hs-vec2(5.,4.5))-.6,.7)*step(.55,id.z);
    float rust=smoothstep(.48,.75,f1*.75+.4*(1.-b)+.25*f2); h=b*1.4+rv*1.1+emb*.8+br*.25-rust*.3; c=mix(C(0x55656d),C(0x93a4a9),br*.6+.3*id.x); c*=mix(.3,1.,b);
    c=mix(c,mix(C(0x6b3a22),C(0xa05a2c),f2),rust*.85); c+=rv*.08; g=mix(.88,.18,rust);
  } else if(m==8){ // glass
    float s=sin((u.x+u.y)*.196+f1*2.); h=f1*1.4; c=mix(C(0x54857f),C(0xa9d8ce),.35+.35*smoothstep(.75,1.,s)+.2*f1); g=1.;
  } else if(m==9){ // bedrock: huge jagged facets, faint time-runes
    vec4 v=wor(uv+.02*f1,ivec2(6,7),17,o); float ed=smoothstep(0.,.12,v.y-v.x); h=ed*2.4+dot(o,vec2(v.z-.5,v.w-.5))*6.+f2*1.4;
    c=mix(C(0x211d2b),C(0x3d364a),v.z*.7+f2*.4)*mix(.45,1.,ed); g=.4;
  } else if(m==10){ // coal
    vec4 v=wor(uv,ivec2(24,28),19,o); float ed=smoothstep(0.,.18,v.y-v.x); h=ed*1.7+dot(o,vec2(v.z-.5,v.w-.5))*5.; c=mix(C(0x17151b),C(0x3b3842),v.z)*mix(.4,1.,ed); g=.8;
  } else if(m==11){ // moss tufts
    vec2 q=uv+.012*vec2(f2,f1); vec4 v=wor(q,ivec2(34),21,o); vec4 w=wor(q,ivec2(70),22,o); h=(1.-v.x)*2.8+(1.-w.x)*1.1+f1*1.5; c=mix(C(0x233d20),C(0x7ea344),(1.-v.x)*.55+w.z*.35+f1*.2-.1); c=mix(c,C(0xd9d07a),step(.955,v.w)*smoothstep(.3,.1,v.x)); g=.06;
  } else if(m==12){ // ash
    h=f1*2.+f2*1.2+f3*.7; c=mix(C(0x47424c),C(0x938b94),f2*.6+f3*.4); g=.05;
  } else if(m==13){ // grain: heaped tiny golden coins
    vec4 v=wor(uv,ivec2(58),25,o); float r=smoothstep(.62,.35,v.x); h=r*1.3+dot(o,vec2(v.z-.5,v.w-.5))*3.; c=mix(C(0xc98a1e),C(0xffe28a),v.z*.8+.2*r)*mix(.45,1.,r); g=.98; e=.25+.75*step(.8,v.w)*r;
  } else if(m==14){ // plank platform: 4u bands
    float y=mod(u.y,4.)-2.; float seg=mod(u.x,16.)-8.; float b=bev(sdBox(vec2(seg,y),vec2(7.7,1.9))-.1,.8); float gr=sin((u.y*2.+fbm(uv,ivec2(6,64),3,4)*9.)*3.); h=b*1.2+gr*.2; c=mix(C(0x6b4322),C(0xb27a44),.5+.25*gr+.3*(f2-.5))*mix(.45,1.,b);
    float nl=smoothstep(.8,.5,length(vec2(abs(seg)-6.3,y+.6))); c=mix(c,C(0x9a9aa0),nl); h+=nl*.5; g=.18+nl*.5;
  } else if(m==15){ // brick courses
    vec2 q,hs; vec3 id; blocks(u,128./11.,128./22.,.5,27,q,hs,id); q+=.35*(vec2(f2,f3)-.5); float d=sdBox(q,hs-.75)-.35; float b=bev(d,.8);
    h=b*1.5+f3*.5+f2*.5+(id.z-.5)*.5; vec3 br=mix(C(0x5c3329),C(0x9a5c48),id.x*.8+f3*.3); br=mix(br,C(0x3a2a33),step(.86,id.y)*.7); c=mix(C(0x3b3335)*(.7+.5*f3),br,b); g=.12+.1*id.z;
  } else if(m==16){ // crystal facets
    vec4 v=wor(uv,ivec2(11,8),29,o); float ed=smoothstep(0.,.08,v.y-v.x); h=dot(o,vec2(v.z-.5,v.w-.5))*13.+ed*.8; c=mix(C(0x3576d8),C(0xb8e4ff),v.z*.75+(1.-ed)*.6); g=1.; e=.3+.7*(1.-ed)+.3*v.w;
  } else if(m==20){ // hub wall: dressed ashlar with brass inlay rings
    vec2 q,hs; vec3 id; blocks(u,32.,16.,.5,41,q,hs,id); float d=sdBox(q,hs-.7)-.3; float b=bev(d,1.6); h=b*1.6+f2*.9+f3*.3; c=mix(C(0x3b3440),C(0x5d5160),id.x*.6+f2*.5)*mix(.45,1.,b);
    vec2 r=u-64.; float rr=length(r); float ring=min(abs(rr-44.),abs(rr-50.)); float sp=abs(sin(atan(r.y,r.x)*6.))*rr*.17; ring=min(ring,max(sp,max(44.-rr,rr-50.)));
    float br=smoothstep(1.1,.6,ring); c=mix(c,mix(C(0x7a5a2c),C(0xd9a855),f2),br); h+=br*1.1; g=mix(.12,.85,br);
  } else if(m==21){ // amber wall: strata blocks, carved hourglass frieze
    float y=u.y+f1*5.; float st=.5+.5*sin(y*.196*4.)*sin(y*.0491*3.); vec2 q,hs; vec3 id; blocks(u,128./3.,32.,.5,43,q,hs,id); float d=sdBox(q,hs-1.)-.6; float b=bev(d,1.8);
    h=b*1.8+st*.8+f2*1.2+f3*.4; c=mix(C(0x5a3d2a),C(0x94683f),st*.5+f2*.45+.15*id.x)*mix(.42,1.,b);
    vec2 a=abs(q); float hg=max(a.y-10.,a.x-(1.4+a.y*.62)); float ln=smoothstep(1.,.35,abs(hg))*step(.5,id.z); h-=ln*1.2; c*=1.-.45*ln; float cr=crack(uv,ivec2(5),44,.03); h-=cr*.9; c*=1.-.5*cr; g=.1;
  } else if(m==22){ // drowned wall: glazed tiles, slime streaks, pipes
    vec2 q,hs; vec3 id; blocks(u,16.,8.,.5,45,q,hs,id); float d=sdBox(q,hs-.5)-.2; float b=bev(d,.7); h=b*1.1+f2*.6; c=mix(C(0x29444c),C(0x4a6b6c),id.x*.7+.3*f2); float miss=step(.88,id.y); h-=miss*b*.9; c=mix(c,C(0x22282e),miss*.8)*mix(.4,1.,b); g=mix(.55,.1,miss);
    float slime=smoothstep(.52,.78,fbm(uv,ivec2(24,3),4,46)*.75+f1*.35); c=mix(c,C(0x3c5a30),slime*.7); h+=slime*.6;
    float py=mod(u.y,64.)-20.; float pr=1.-pow(clamp(abs(py)/4.2,0.,1.),2.); if(abs(py)<4.2){ float jt=smoothstep(2.4,2.,abs(mod(u.x,32.)-16.)); h=4.2*sqrt(pr)+jt*1.; c=mix(C(0x4a5a5c),C(0x7d5236),smoothstep(.4,.7,f1+.2*f2))*(.75+.25*jt); g=.6; } else c*=smoothstep(0.,6.,abs(py)-3.)*.5+.5;
  } else { // kiln wall: sooty bricks, iron girders, ember seams
    vec2 q,hs; vec3 id; blocks(u,16.,8.,.5,47,q,hs,id); q+=.3*(vec2(f2,f3)-.5); float d=sdBox(q,hs-.8)-.3; float b=bev(d,1.); h=b*1.4+f2*.9; c=mix(C(0x2c2630),C(0x54434a),id.x*.7+f2*.35)*mix(.4,1.,b); g=.12;
    float cr=crack(uv,ivec2(4),48,.035)*smoothstep(.54,.70,f1); h-=cr*1.6; c=mix(c,C(0x0c0808),cr); e=cr;
    float gx=abs(mod(u.x,64.)-32.); if(gx<5.){ float fl=smoothstep(3.2,3.6,gx); h=1.6+fl*1.4+f3*.2; float rv=smoothstep(.95,.5,length(vec2(gx-4.3,mod(u.y,8.)-4.))); h+=rv; c=mix(C(0x3a3a42),C(0x6d4a3a),smoothstep(.45,.75,f1+f3*.2))*(.65+.35*fl); g=.6; e=0.; } else c*=.55+.45*smoothstep(5.,10.,gx);
  }
  h=clamp(h/12.+.35,0.,.9999); float H=h*255.; oC=vec4(clamp(c,0.,1.),e); oH=vec4(floor(H)/255.,fract(H),clamp(g,0.,1.),1.);
}`;
export const BAKE_NRM_FS = /* glsl */`#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uH; uniform float uPx; /* texels per unit */
out vec4 o;
float H(ivec2 p){ ivec2 s=textureSize(uH,0); vec4 t=texelFetch(uH,ivec2((p.x+s.x)%s.x,(p.y+s.y)%s.y),0); return (t.r*255.+t.g)/255.*12.; }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy);
  float a=H(p+ivec2(-1,-1)),b=H(p+ivec2(0,-1)),c=H(p+ivec2(1,-1)),d=H(p+ivec2(-1,0)),e=H(p+ivec2(1,0)),f=H(p+ivec2(-1,1)),g=H(p+ivec2(0,1)),i=H(p+ivec2(1,1));
  vec2 q=vec2(c+2.*e+i-a-2.*d-f,f+2.*g+i-a-2.*b-c)/8.*uPx; vec3 n=normalize(vec3(-q,1.));
  float cav=clamp(.5+(H(p)-(a+c+f+i+b+d+e+g)/8.)*.9,0.,1.);
  o=vec4(n.xy*.5+.5,texelFetch(uH,p,0).b,cav); }`;
