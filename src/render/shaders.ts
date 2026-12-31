/** All per-frame GLSL. Internal targets are y-DOWN: texture row 0 = top of the view; only FINAL flips. */
import { WORLD_H, WORLD_W } from '../core/constants';
import { M, MATS } from '../core/materials';

const mask = (ids: number[]): string => `${ids.reduce((a, i) => a + 2 ** i, 0) >>> 0}u`;
const FG = MATS.filter((m) => m.phase === 'static' || m.phase === 'powder').map((m) => m.id);
const POWDER = MATS.filter((m) => m.phase === 'powder').map((m) => m.id);
const LIQ = MATS.filter((m) => m.phase === 'liquid').map((m) => m.id);
/** what blocks light: IS_SOLID minus see-through glass/ice; planks stay open so platforms never black out rooms */
const BLOCK = FG.filter((m) => m !== M.GRAIN && m !== M.PLANK && m !== M.GLASS && m !== M.ICE);

/** uCam = centre.xy, half extents.xy (world units); uRot = cos,sin of camera roll */
export const VIEW_GLSL = /* glsl */`
uniform vec4 uCam; uniform vec2 uRot;
vec2 toWorld(vec2 uv){ vec2 s=(uv*2.-1.)*uCam.zw; return uCam.xy+vec2(uRot.x*s.x+uRot.y*s.y,-uRot.y*s.x+uRot.x*s.y); }
vec2 toUv(vec2 w){ vec2 d=w-uCam.xy; return vec2(uRot.x*d.x-uRot.y*d.y,uRot.y*d.x+uRot.x*d.y)/uCam.zw*.5+.5; }
`;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2DArray;
`;
const GRID = /* glsl */`
uniform usampler2D uGrid;
const ivec2 WI=ivec2(${WORLD_W},${WORLD_H}); const vec2 WS=vec2(${WORLD_W}.,${WORLD_H}.);
uvec2 cell(ivec2 c){ if(c.x<0||c.y<0||c.x>=WI.x||c.y>=WI.y) return uvec2(${M.BEDROCK}u,0u); return texelFetch(uGrid,c,0).rg; }
bool isIn(uint m,uint k){ return ((k>>m)&1u)==1u; }
const uint FG=${mask(FG)},POW=${mask(POWDER)},LIQ=${mask(LIQ)},BLOCK=${mask(BLOCK)};
`;
const HASH = /* glsl */`
float hc(ivec2 p){ uint h=uint(p.x)*374761393u+uint(p.y)*668265263u; h=(h^(h>>13u))*1274126177u; return float((h^(h>>16u))&65535u)/65535.; }
`;
/** sRGB-ish palette colour of each material, indexed by id */
const PAL = `const vec3 PAL[26]=vec3[26](${MATS.map((m) => `vec3(${m.color.map((c) => c.toFixed(3)).join(',')})`).join(',')});\n`;

export const FULL_VS = `#version 300 es
out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
/** same, but flips: used when drawing to the canvas */
export const FINAL_VS = `#version 300 es
out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=vec2(p.x,1.-p.y); gl_Position=vec4(p*2.-1.,0.,1.); }`;

/** gaussian weights */
const GAUSS = 'const float GS[13]=float[13](1.00000,0.77492,0.36059,0.10076,0.01691,0.00170,0.00010,0.00000,0.00000,0.00000,0.00000,0.00000,0.00000);const float GL[13]=float[13](1.00000,0.98620,0.94592,0.88241,0.80060,0.70645,0.60629,0.50606,0.41082,0.32436,0.24908,0.18602,0.13512);const float GM[13]=float[13](1.00000,0.90213,0.66232,0.39574,0.19243,0.07615,0.02453,0.00643,0.00137,0.00024,0.00003,0.00000,0.00000);\n';
/** separable blur of grid occupancy → smooth fields at cell resolution.
 *  T0: solid(σ1.4) solid(σ6) liquid(σ1.4) smoke(σ2.2) — T1: fire(σ1.4) heat(σ6) steam(σ2.2) toxic gas(σ2.2) */
export const FIELD_H_FS = HEAD + GRID + GAUSS + /* glsl */`
layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); a=vec4(0.); b=vec4(0.); float ws=0.,wl=0.,wm=0.;
  for(int i=-12;i<=12;i++){ uint m=cell(c+ivec2(i,0)).r; int k=abs(i); float s=GS[k],l=GL[k],g=GM[k]; ws+=s; wl+=l; wm+=g; if(m==0u) continue;
    if(isIn(m,FG)){ if(m!=${M.GRAIN}u&&m!=${M.PLANK}u){ a.r+=s; a.g+=l; } }
    else if(isIn(m,LIQ)){ a.b+=s; if(m==${M.LAVA}u) b.g+=l*.8; }
    else if(m==${M.FIRE}u){ b.r+=s; b.g+=l; } else if(m==${M.SMOKE}u) a.a+=g; else if(m==${M.STEAM}u) b.b+=g; else if(m==${M.GAS}u) b.a+=g; }
  a/=vec4(ws,wl,ws,wm); b/=vec4(ws,wl,wm,wm); }`;
export const FIELD_V_FS = HEAD + GAUSS + /* glsl */`
uniform sampler2D uA,uB; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); ivec2 hi=textureSize(uA,0)-1; a=vec4(0.); b=vec4(0.); float ws=0.,wl=0.,wm=0.;
  for(int i=-12;i<=12;i++){ ivec2 q=clamp(c+ivec2(0,i),ivec2(0),hi); int k=abs(i); float s=GS[k],l=GL[k],g=GM[k]; ws+=s; wl+=l; wm+=g;
    a+=texelFetch(uA,q,0)*vec4(s,l,s,g); b+=texelFetch(uB,q,0)*vec4(s,l,g,g); }
  a/=vec4(ws,wl,ws,wm); b/=vec4(ws,wl,wm,wm); }`;

/** G-buffer outputs are premultiplied. gA: albedo(sRGB), coverage=foreground. gN: world normal xy, gloss. gE: emissive (scaled by EMS) */
const GOUT = (ems: number): string => /* glsl */`
layout(location=0) out vec4 gA; layout(location=1) out vec4 gN; layout(location=2) out vec4 gE;
const float EMS=${ems.toFixed(4)};
`;

export const TERRAIN_FS = (ems: number): string => HEAD + GRID + HASH + GOUT(ems) + VIEW_GLSL + /* glsl */`
in vec2 vUv;
uniform sampler2D uF0,uF1,uN,uPar; uniform sampler2DArray uMC,uMN; uniform int uLay[32]; uniform int uBack; uniform int uBiome; uniform float uT;
uniform vec3 uWall; uniform vec3 uDeep; /* interior tint */
float bx(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
/* distance to the nearest opening in the back wall (negative = see-through) */
float opening(vec2 w){ vec2 G=uBiome==2?vec2(128.,104.):vec2(140.,112.); if(uBiome==0) G=vec2(168.,176.); vec2 id=floor(w/G); vec2 l=fract(w/G)*G-G*.5; float h=hc(ivec2(id)+77); float rag=(texture(uN,w/90.).r-.5);
  float d; if(uBiome==0){ d=max(abs(l.x)-66.,-l.y-6.); d=min(d,length(l+vec2(0.,6.))-66.); d=max(d,l.y-72.); }
  else if(uBiome==1){ d=max(abs(l.x)-31.,-l.y-4.); d=min(d,length(l+vec2(0.,4.))-31.); d=max(d,l.y-40.); if(h<.40) d=60.; else if(h>.74) d=length(l*vec2(.75,1.))-38.+rag*46.; }
  else if(uBiome==2){ d=length(l)-34.; if(h<.40) d=60.; else if(h>.76) d=length(l*vec2(.72,1.))-36.+rag*42.; }
  else { d=bx(l,vec2(36.,26.))-3.; if(h<.40) d=60.; else if(h>.76) d=length(l*vec2(.72,1.))-36.+rag*44.; }
  return max(d,bx(l,G*.5-14.)-6.); }
void main(){
  vec2 w=toWorld(vUv); ivec2 c=ivec2(floor(w)); uvec2 g=cell(c); uint m=g.r;
  vec2 fuv=w/WS; vec4 F=texture(uF0,fuv);
  vec2 px=vec2(1.,0.)/WS.x, py=vec2(0.,1.)/WS.y;
  vec4 fx1=texture(uF0,fuv+px),fx0=texture(uF0,fuv-px),fy1=texture(uF0,fuv+py),fy0=texture(uF0,fuv-py);
  vec2 gs=vec2(fx1.r-fx0.r,fy1.r-fy0.r), gl=vec2(fx1.g-fx0.g,fy1.g-fy0.g);
  vec4 big=texture(uN,w/610.); vec2 muv=w/128.;
  if(isIn(m,FG)){
    int L=uLay[int(m)]; vec4 mc=texture(uMC,vec3(muv,float(L))), mn=texture(uMN,vec3(muv,float(L)));
    vec3 col=mc.rgb; vec2 tn=mn.xy*2.-1.; float gloss=mn.b; float r=hc(c); float aux=float(g.g); float em=0.;
    col*=.72+.56*big.r; col*=.72+.56*mn.a;                 /* macro variation, cavities */
    bool pw=isIn(m,POW); vec2 N;
    if(pw){ float t=m==${M.GRAIN}u?r:aux/255.; col*=.78+.44*mix(r,t,.6); vec2 q=fract(w)-.5; N=tn*.6+q*.75-gs*1.6-gl*2.; }
    else { N=tn*1.15-gs*2.1-gl*2.6; if(m!=${M.METAL}u&&aux>1.){ float dm=clamp(aux/60.,0.,1.); float ck=smoothstep(.10*dm+.02,.0,abs(texture(uN,w/38.).a-.5)); col*=1.-.65*ck*dm; } }
    float depth=smoothstep(.62,1.,F.g);
    if(m==${M.PLANK}u||m==${M.GRAIN}u) depth=0.;
    float top=clamp(gs.y*1.6,0.,1.), rimc=smoothstep(.93,.55,F.r);
    col*=1.+.40*top+.22*rimc;
    col=mix(col,uDeep*(.70+1.9*dot(col,vec3(.333))),depth*.74);
    if(m==${M.GRAIN}u){ float tw=pow(.5+.5*sin(uT*(2.+4.*r)+r*60.),14.); em=(.30+mc.a*.28+tw*2.2)*(1.-.45*smoothstep(.55,.95,F.g)); gE=vec4(vec3(1.,.70,.20)*em*EMS,1.); }
    else if(m==${M.CRYSTAL}u){ float pu=.75+.25*sin(uT*1.3+w.x*.05+w.y*.03); gE=vec4(col*col*mc.a*1.5*pu*(1.-depth*.7)*EMS,1.); }
    else if(m==${M.ICE}u) gE=vec4(vec3(.05,.10,.13)*(1.-depth)*EMS,1.);
    else if(m==${M.COAL}u||m==${M.WOOD}u||m==${M.MOSS}u){ float ht=texture(uF1,fuv).r; float em2=smoothstep(.05,.5,ht)*smoothstep(.40,.62,texture(uN,w/26.+vec2(0.,uT*.12)).r); gE=vec4(vec3(1.,.28,.05)*em2*1.4*EMS,1.); }
    else gE=vec4(0.,0.,0.,1.);
    if(m==${M.GLASS}u){ float edge=clamp(length(gs)*1.6,0.,1.); vec3 par=texture(uPar,vUv+N*.012).rgb; col=mix(col*.55,vec3(.75,1.,.95),edge*.6); gE.rgb+=par*par*.55*EMS+vec3(.02,.05,.05)*edge*EMS; }
    float l2=dot(N,N); if(l2>.86) N*=sqrt(.86/l2);
    gA=vec4(clamp(col,0.,1.),1.); gN=vec4(N*.5+.5,gloss,1.); return;
  }
  /* ── back wall ── */
  vec2 bw=w-uCam.xy*.10; vec4 mc=texture(uMC,vec3(bw/128.,float(uBack))), mn=texture(uMN,vec3(bw/128.,float(uBack)));
  float d=opening(bw); vec3 col=mc.rgb*(.50+.62*big.a); col=mix(vec3(dot(col,vec3(.33))),col,.72)*uWall; vec2 N=(mn.xy*2.-1.)*.95; float gloss=mn.b; vec3 E=vec3(1.,.26,.05)*mc.a*(.7+.5*sin(uT*1.7+bw.x*.1))*1.3;
  float ao=1.-.62*smoothstep(.0,.62,F.g); ao*=1.-.55*smoothstep(.05,.8,texture(uF0,fuv+vec2(-1.5,-5.)/WS).r); col*=mix(.55,1.,mn.a);
  if(d<7.){ float e=.7; vec2 gd=vec2(opening(bw+vec2(e,0.))-d,opening(bw+vec2(0.,e))-d)/e; float rim=smoothstep(7.,5.8,d)*smoothstep(-.4,.4,d); /* moulding around the opening */
    vec3 rc=uBiome==0?vec3(.47,.32,.17):uBiome==1?vec3(.62,.45,.29):uBiome==2?vec3(.32,.42,.42):vec3(.36,.27,.26); float prof=sin(clamp(d/6.,0.,1.)*6.283)*.55;
    col=mix(col,rc*(.6+.6*big.r+.25*(texture(uN,bw/20.).r)),rim*.85); N=mix(N,gd*prof,rim); gloss=mix(gloss,uBiome==0?.8:.3,rim);
    if(d<0.){ float k=smoothstep(.5,-.5,d); vec3 par=texture(uPar,vUv).rgb; par*=par*.62; float sh=smoothstep(0.,-9.,d+2.*gd.y); par*=.45+.55*sh; float bar=1.;
      if(uBiome==3){ float b=abs(mod(bw.x,9.)-4.5)-1.; bar=smoothstep(-.3,.3,b); } else if(uBiome==2){ vec2 G=vec2(128.,104.); vec2 l=fract(bw/G)*G-G*.5; bar=smoothstep(.6,1.2,min(abs(l.x),abs(l.y))); }
      col=mix(col,mix(vec3(.16,.14,.15),sqrt(par)*.10,bar),k); N=mix(N,vec2(0.),k); E=mix(E,par*bar,k); gloss*=1.-k*bar; }
  }
  gA=vec4(clamp(col*ao,0.,1.)*1.,0.); gN=vec4(N*.5+.5,gloss*.8,0.); gE=vec4(E*mix(ao,1.,step(d,0.))*EMS,0.);
}`;

/** liquids, fire, gases: blended over sprites so submerged things look submerged */
export const MEDIUM_FS = (ems: number): string => HEAD + GRID + HASH + PAL + GOUT(ems) + VIEW_GLSL + /* glsl */`
in vec2 vUv; uniform sampler2D uF0,uF1,uN; uniform float uT;
void main(){
  vec2 w=toWorld(vUv); ivec2 c=ivec2(floor(w)); uvec2 g=cell(c); uint m=g.r; vec2 fuv=w/WS;
  vec3 A=vec3(0.),E=vec3(0.); vec2 N=vec2(0.); float a=0.,gloss=0.;
  vec4 F1=texture(uF1,fuv), F0=texture(uF0,fuv); vec2 fr=fract(w);
  if(isIn(m,LIQ)){
    uint up=cell(c-ivec2(0,1)).r; bool surf=!isIn(up,LIQ)&&!isIn(up,FG)&&F0.b>.36;
    float dp=0.; for(int i=2;i<=14;i+=4) dp+=isIn(cell(c-ivec2(0,i)).r,LIQ)?.25:0.;
    vec4 n1=texture(uN,w/vec2(58.,34.)+vec2(uT*.030,uT*.017)), n2=texture(uN,w/vec2(41.,23.)-vec2(uT*.041,-uT*.013));
    vec2 rip=vec2(n1.r-n2.r,n1.a-n2.a); A=PAL[m]; a=.62; gloss=.97; N=rip*1.6-vec2(0.,surf?.55:0.);
    vec2 gq=vec2(texture(uF0,fuv+vec2(1.,0.)/WS).b-texture(uF0,fuv-vec2(1.,0.)/WS).b,texture(uF0,fuv+vec2(0.,1.)/WS).b-texture(uF0,fuv-vec2(0.,1.)/WS).b); N-=gq*.9;
    if(m==${M.WATER}u){ float ca=pow(1.-abs(n1.r+n2.a-1.),9.); A=mix(vec3(.20,.56,.66),vec3(.045,.15,.27),dp); a=mix(.40,.60,dp); A+=vec3(.25,.42,.40)*ca*(1.-.6*dp); E=vec3(.05,.16,.18)*ca*(1.-dp*.7)*.5+vec3(.004,.014,.020); }
    else if(m==${M.OIL}u){ float ir=n1.r*3.+w.x*.03+uT*.1; A=mix(vec3(.19,.145,.20),.5+.5*cos(6.283*(ir+vec3(0.,.33,.67))),surf?.45:.12); a=.90; E=vec3(.05,.045,.06)*(surf?1.:.12); }
    else if(m==${M.ACID}u){ vec2 bq=w*.22+vec2(0.,uT*.7); float bu=smoothstep(.30,.18,abs(texture(uN,bq/16.).g-.25)); A=mix(vec3(.62,.92,.18),vec3(.22,.45,.06),dp); a=.80; E=vec3(.30,.80,.06)*(.12+.34*bu+(surf?.8:0.))*(1.-.45*dp); }
    else if(m==${M.ICHOR}u){ float v=smoothstep(.06,.0,abs(n1.r-n2.r)); A=mix(vec3(.55,.12,.33),vec3(.22,.03,.14),dp); a=.88; E=vec3(.75,.06,.30)*(.05+.35*v); }
    else if(m==${M.LAVA}u){ vec2 q=w/vec2(74.,46.)+vec2(uT*.012,-uT*.006); vec4 k=texture(uN,q); vec4 k2=texture(uN,w/29.+vec2(k.r*.5-uT*.02,k.a*.5)); float hot=k.r*.65+k2.r*.6; float cr=smoothstep(.50,.78,hot); a=1.; gloss=.25; A=vec3(.20,.07,.05);
      E=mix(vec3(.42,.035,.008),vec3(1.9,.52,.07),cr)+vec3(1.6,1.0,.30)*smoothstep(.78,1.0,hot); float sk=smoothstep(.02,.10,abs(k2.a-.5)); E*=mix(.55,1.,sk)*(1.-.40*dp); N=vec2(k2.r-.5,k2.a-.5)*1.4; if(surf) E+=vec3(1.7,.85,.22); }
    if(surf&&m!=${M.LAVA}u){ float wave=.42+.22*sin(w.x*.55+uT*3.)+.12*sin(w.x*1.3-uT*4.3); float ln=smoothstep(wave+.35,wave-.05,fr.y); vec3 hi=m==${M.WATER}u?vec3(.75,.95,.97):A*2.2+.12; A=mix(A,hi,ln*.8); a=mix(a,.95,ln*.8); if(m==${M.WATER}u) E+=vec3(.05,.13,.14)*ln; }
  }
  /* electricity crawling over conductors */
  if((m==${M.WATER}u||m==${M.METAL}u||m==${M.ICHOR}u)&&g.g>0u){ float q=min(1.,float(g.g)/12.); vec2 j=vec2(hc(ivec2(int(uT*18.),1)),hc(ivec2(int(uT*18.),2))); float n=texture(uN,w/31.+j).r,n2=texture(uN,w/17.-j).a; float arc=smoothstep(.045,.0,abs(n-.5))+.7*smoothstep(.04,.0,abs(n2-.5)); vec3 ec=vec3(.45,.85,1.)*(.20+2.6*arc)*q; E+=ec; if(m==${M.METAL}u){ A=vec3(.5,.7,.8)*.2; a=.2; } }
  /* gases: thickness from blurred cells, warped by turbulence */
  vec2 tb=(texture(uN,w/62.+vec2(uT*.03,uT*.07)).ra-.5); vec2 q2=fuv+tb*vec2(13.,11.)/WS; vec4 s0=texture(uF0,q2), s1=texture(uF1,q2);
  float solid=isIn(m,FG)?0.:1.; float puff=texture(uN,w/44.+vec2(-uT*.02,uT*.10)).r;
  float sm=clamp(s0.a*1.5*(.45+1.1*puff),0.,.86)*solid, st=clamp(s1.b*1.25*(.3+1.2*puff),0.,.62)*solid, gs=clamp(s1.a*1.25*(.35+1.1*puff),0.,.58)*solid;
  float ga=1.-(1.-sm)*(1.-st)*(1.-gs);
  if(ga>.004){ vec3 gc=(vec3(.23,.20,.235)*sm+vec3(.72,.80,.84)*st+vec3(.50,.62,.18)*gs)/max(sm+st+gs,1e-3); vec2 e=vec2(2.5,0.);
    vec2 gn=vec2(texture(uN,(w+e)/44.+vec2(-uT*.02,uT*.10)).r-puff,texture(uN,(w+e.yx)/44.+vec2(-uT*.02,uT*.10)).r-puff)*-3.2; E=E*(1.-ga)+vec3(.10,.15,.012)*gs; A=mix(A*a,gc,ga)/max(1.-(1.-a)*(1.-ga),1e-3); A=clamp(A,0.,1.); N=mix(N,gn,ga); gloss*=1.-ga; a=1.-(1.-a)*(1.-ga); }
  /* flames */
  vec2 fw=(texture(uN,vec2(w.x/27.,w.y/36.+uT*.95)).ra-.5)*vec2(5.,7.); float fd=texture(uF1,fuv+(fw+vec2(0.,1.2))/WS).r*solid; float core=m==${M.FIRE}u?.16+.22*hc(c+ivec2(0,int(uT*20.))):0.;
  float fl=fd*(.65+.9*texture(uN,vec2(w.x/19.,w.y/31.+uT*1.5)).a)+core*fd*1.4;
  if(fl>.03){ float t=smoothstep(.05,1.05,fl); vec3 fc=mix(vec3(.75,.07,.015),vec3(1.8,.52,.07),smoothstep(0.,.55,t)); fc=mix(fc,vec3(1.75,.98,.28),smoothstep(.55,1.,t)); float fa=smoothstep(.0,.35,t); E+=fc*fa*.72; A=mix(A,vec3(.35,.15,.06),fa); a=max(a,fa*.45); }
  if(a<.004&&dot(E,vec3(1.))<.004) discard;
  float l2=dot(N,N); if(l2>.8) N*=sqrt(.8/l2);
  gA=vec4(clamp(A,0.,1.)*a,a); gN=vec4((N*.5+.5)*a,gloss*a,a); gE=vec4(E*EMS,a);
}`;

/** instanced uber-primitive for sprites and SDF shapes */
export const INST_VS = HEAD + VIEW_GLSL + /* glsl */`
layout(location=0) in vec4 a0; layout(location=1) in vec4 a1; layout(location=2) in vec2 a2; layout(location=3) in vec4 aC; layout(location=4) in vec4 aP;
uniform float uPx; out vec2 vW; out vec2 vT; flat out vec4 v0; flat out vec4 v1; flat out vec2 vR; flat out vec4 vC; flat out vec4 vP; flat out int vK;
void main(){ int k=int(a2.y+.5); vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.; vK=k; v0=a0; v1=a1; vC=aC; vP=aP; vR=vec2(cos(a2.x),sin(a2.x)); vT=vec2(0.); vec2 p;
  if(k==0){ vec2 l=q*a0.zw; p=a0.xy+vec2(vR.x*l.x-vR.y*l.y,vR.y*l.x+vR.x*l.y); vT=mix(a1.xy,a1.zw,q*.5+.5); }
  else if(k==2){ vec2 l=q*(a0.zw+uPx); p=a0.xy+vec2(vR.x*l.x-vR.y*l.y,vR.y*l.x+vR.x*l.y); }
  else if(k==6){ p=mix(a0.xy-uPx,a0.zw+uPx,q*.5+.5); }
  else if(k==3){ vec2 lo=min(min(a0.xy,a0.zw),a1.xy)-uPx,hi=max(max(a0.xy,a0.zw),a1.xy)+uPx; p=mix(lo,hi,q*.5+.5); }
  else { float r=k==1?max(a1.x,a1.y)+uPx:k==4?a1.x:a1.x*2.5+uPx; vec2 d=a0.zw-a0.xy; float l=length(d); vec2 u=l>1e-4?d/l:vec2(1.,0.); vec2 n=vec2(-u.y,u.x); p=(q.x<0.?a0.xy-u*r:a0.zw+u*r)+n*q.y*r; }
  vW=p; gl_Position=vec4(toUv(p)*2.-1.,0.,1.); }`;

export const INST_FS = (ems: number): string => HEAD + GRID + GOUT(ems) + /* glsl */`
uniform float uPx; uniform sampler2D uAA,uAN,uAG; uniform highp sampler2D uSeg;
in vec2 vW; in vec2 vT; flat in vec4 v0; flat in vec4 v1; flat in vec2 vR; flat in vec4 vC; flat in vec4 vP; flat in int vK;
void main(){ vec3 col=vC.rgb; float a=vC.a; vec2 N=vec2(0.); float gloss=.18; vec3 E=vec3(0.); float glow=vP.y*2.; float d=0.;
  if(vK==0){ vec4 t=texture(uAA,vT); if(t.a<.01) discard; a*=t.a; col*=t.rgb/t.a; vec4 n=texture(uAN,vT); N=n.xy*2.-1.; N*=sign(v0.zw); N=vec2(vR.x*N.x-vR.y*N.y,vR.y*N.x+vR.x*N.y); gloss=n.z; E=texture(uAG,vT).rgb; E*=E*glow*2.; }
  else {
    if(vK==1){ vec2 p=vW-v0.xy,b=v0.zw-v0.xy; float r1=v1.x,r2=v1.y; float L2=dot(b,b); float h=L2>1e-6?clamp(dot(p,b)/L2,0.,1.):0.;
      if(L2>1e-6){ float L=sqrt(L2),k=(r1-r2)/L; h=clamp(h+k*length(p-b*dot(p,b)/L2)/L*-1.,0.,1.); } /* tapered: slide foot point along the slope */
      vec2 o=p-b*h; float r=mix(r1,r2,h); float l=length(o); d=l-r; N=o/max(r,1e-3); }
    else if(vK==2){ vec2 l=vW-v0.xy; vec2 p=vec2(vR.x*l.x+vR.y*l.y,-vR.y*l.x+vR.x*l.y); float ro=min(v1.x,min(v0.z,v0.w)); vec2 q=abs(p)-v0.zw+ro; d=length(max(q,0.))+min(max(q.x,q.y),0.)-ro;
      vec2 gq=max(q.x,q.y)>0.?normalize(max(q,1e-4)):(q.x>q.y?vec2(1.,0.):vec2(0.,1.)); float bw=max(ro,min(v0.z,v0.w)*.55); float f=clamp(1.+d/bw,0.,1.); vec2 nl=gq*sign(p)*f*f*.85; N=vec2(vR.x*nl.x-vR.y*nl.y,vR.y*nl.x+vR.x*nl.y); }
    else if(vK==6){ /* filled path: winding number for inside, nearest edge for AA, inverse-cube edge average for a rounded normal without creases */
      int o=int(v1.x+.5),n=int(v1.y+.5),wn=0; float m=1e9,W=1e-6; vec2 S=vec2(0.);
      for(int i=0;i<n;i++){ int j=o+i; vec4 s=texelFetch(uSeg,ivec2(j&1023,j>>10),0); vec2 e=s.zw-s.xy,q=vW-s.xy; float ee=dot(e,e),h=clamp(dot(q,e)/max(ee,1e-9),0.,1.); vec2 r=e*h-q; float d2=dot(r,r); m=min(m,d2);
        float l=sqrt(d2)+.03,w=sqrt(ee)/(l*l*l); S+=r/l*w; W+=w;
        bool up=s.y<=vW.y,un=s.w<=vW.y; if(up!=un){ float c=e.x*q.y-e.y*q.x; if(up){ if(c>0.) wn++; } else if(c<0.) wn--; } }
      d=wn!=0?-sqrt(m):sqrt(m); N=S/W*(wn!=0?.86:-.86)*v1.z; }
    else { vec2 A=v0.xy,B=v0.zw,C=v1.xy; vec2 e0=B-A,e1=C-B,e2=A-C; float s=sign(e0.x*e2.y-e0.y*e2.x); vec2 p0=vW-A,p1=vW-B,p2=vW-C;
      float d0=s*(p0.x*e0.y-p0.y*e0.x)/max(length(e0),1e-4),d1=s*(p1.x*e1.y-p1.y*e1.x)/max(length(e1),1e-4),d2=s*(p2.x*e2.y-p2.y*e2.x)/max(length(e2),1e-4); d=-min(d0,min(d1,d2)); N=normalize((A+B+C)/3.-vW+vec2(1e-3))*-.22; }
    a*=clamp(.5-d/uPx,0.,1.); if(a<.004) discard; float mt=vP.z; gloss=mix(.18,.95,mt); if(vP.w>.5) N=vec2(0.);
    if(vK!=6) col*=1.-.10*clamp(1.+d*.6,0.,1.)*(1.-vP.w); E=col*col*glow;
  }
  float fl=vP.x; col=mix(col,vec3(1.),fl); E=mix(E,vec3(1.6),fl*fl);
  float l2=dot(N,N); if(l2>.92) N*=sqrt(.92/l2);
  gA=vec4(clamp(col,0.,1.)*a,a); gN=vec4((N*.5+.5)*a,gloss*a,a); gE=vec4(E*a*EMS,a); }`;

export const ADD_FS = (hdr: number): string => HEAD + /* glsl */`
in vec2 vW; in vec2 vT; flat in vec4 v0; flat in vec4 v1; flat in vec2 vR; flat in vec4 vC; flat in vec4 vP; flat in int vK; uniform float uPx; out vec4 o;
void main(){ vec2 p=vW-v0.xy,b=v0.zw-v0.xy; float L=dot(b,b); float h=L>1e-6?clamp(dot(p,b)/L,0.,1.):0.; float l=length(p-b*h); float k; vec3 c=vC.rgb*vC.rgb;
  if(vK==4){ float t=clamp(1.-l/max(v1.x,1e-3),0.,1.); k=t*t*(.35+.65*t*t); } else { float w=max(v1.x*.5,uPx*.5); float core=clamp(1.-(l-w)/uPx,0.,1.); float ha=clamp(1.-l/(v1.x*2.5+uPx),0.,1.); k=core+ha*ha*.30; c=mix(c,vec3(1.),core*.35*clamp(v1.y,0.,1.)); }
  o=vec4(c*k*v1.y*${hdr.toFixed(4)},0.); }`;

/** 1D polar shadow maps: column = angle, row = light. Exact DDA over the cell grid. depth/r packed in RG. */
export const SHADOW_FS = HEAD + GRID + /* glsl */`
uniform vec4 uL[32]; uniform float uAng; out vec4 o;
void main(){ vec4 L=uL[int(gl_FragCoord.y)]; float a=gl_FragCoord.x/uAng*6.2831853; vec2 d=vec2(cos(a),sin(a)); vec2 inv=1./max(abs(d),1e-5); vec2 st=vec2(d.x<0.?-1.:1.,d.y<0.?-1.:1.);
  ivec2 c=ivec2(floor(L.xy)); vec2 f=L.xy-vec2(c); vec2 tm=vec2(d.x<0.?f.x:1.-f.x,d.y<0.?f.y:1.-f.y)*inv; float t=0.; bool open=false; float hit=L.z;
  for(int i=0;i<520;i++){ bool s=isIn(cell(c).r,BLOCK); if(s){ if(open||t>7.){ hit=t; break; } } else open=true;
    if(tm.x<tm.y){ t=tm.x; tm.x+=inv.x; c.x+=int(st.x); } else { t=tm.y; tm.y+=inv.y; c.y+=int(st.y); } if(t>=L.z) break; }
  float v=clamp(hit/L.z,0.,1.)*255.; o=vec4(floor(v)/255.,fract(v),0.,1.); }`;

export const LIGHT_VS = HEAD + VIEW_GLSL + /* glsl */`
layout(location=0) in vec4 l0; layout(location=1) in vec4 l1; layout(location=2) in vec4 l2; out vec2 vW; flat out vec4 A; flat out vec4 B; flat out vec4 D;
void main(){ vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.; vW=l0.xy+q*l0.z; A=l0; B=l1; D=l2; gl_Position=vec4(toUv(vW)*2.-1.,0.,1.); }`;
/** l0: x,y,r,z  l1: rgb(linear)*i, shadow row or -1  l2: cone cos, cone dir xy, volumetric */
export const LIGHT_FS = (hdr: number): string => HEAD + /* glsl */`
in vec2 vW; flat in vec4 A; flat in vec4 B; flat in vec4 D; uniform sampler2D uA,uNm,uSh; uniform int uTaps; uniform float uFog; uniform sampler2D uN; uniform float uT; out vec4 o;
float dep(int x,int row,int n){ vec4 t=texelFetch(uSh,ivec2((x+n)%n,row),0); return (t.r*255.+t.g)/255.; }
void main(){ vec2 L=A.xy-vW; float d=length(L); float q=d/A.z; if(q>=1.) discard; vec2 dir=L/max(d,1e-3);
  ivec2 p=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(uA,p,0), n4=texelFetch(uNm,p,0); float win=1.-q*q; win*=win; float att=win/(1.+5.*q*q)*mix(.42,1.,smoothstep(2.,46.,d));
  if(D.x>-1.){ float cc=dot(-dir,D.yz); att*=smoothstep(D.x-.10,D.x+.10,cc); } if(att<.0015) discard;
  float sh=1.; if(B.w>=0.){ int n=textureSize(uSh,0).x,row=int(B.w); float ang=atan(-L.y,-L.x)/6.2831853*float(n); if(ang<0.) ang+=float(n);
    float pen=mix(1.2,7.,a.a); float spread=max(1.,float(n)*2.6/(6.2831853*max(d,6.))); sh=0.; float ws=0.; int R=uTaps;
    for(int i=-R;i<=R;i++){ float x=ang+float(i)/float(max(R,1))*spread*1.5-.5; float fx=floor(x); float t=x-fx; float w=1.-.55*abs(float(i))/float(R+1);
      float s0=dep(int(fx),row,n)*A.z,s1=dep(int(fx)+1,row,n)*A.z; float k0=exp(-max(0.,d-s0-.8)/pen),k1=exp(-max(0.,d-s1-.8)/pen); sh+=mix(k0,k1,t)*w; ws+=w; } sh/=ws; }
  vec2 nx=n4.xy*2.-1.; vec3 N=vec3(nx,sqrt(max(.04,1.-dot(nx,nx)))); float z=A.w+(1.-a.a)*13.; vec3 Lv=normalize(vec3(L,z)); float nl=dot(N,Lv); float df=clamp((nl+.12)/1.12,0.,1.);
  vec3 alb=a.rgb*a.rgb; float g=n4.b; vec3 H=normalize(Lv+vec3(0.,0.,1.)); float sp=pow(max(dot(N,H),0.),mix(6.,72.,g))*(.06+2.0*g*g)*step(0.,nl); vec3 sc=mix(vec3(.55),alb*2.4+.12,smoothstep(.5,.9,g));
  float fog=uFog*(1.-.75*a.a)*(.55+.9*texture(uN,vW/170.+vec2(uT*.012,uT*.005)).r)*D.w*smoothstep(0.,.04,n4.b);
  o=vec4(B.rgb*att*sh*(alb*df*3.0+sc*sp*.8+fog)*${hdr.toFixed(4)},0.); }`;

/** ambient + emissive + wide indirect */
export const BASE_FS = (ems: number, hdr: number): string => HEAD + VIEW_GLSL + /* glsl */`
in vec2 vUv; uniform sampler2D uA,uNm,uE,uInd,uF0; uniform vec3 uAmb,uSky; out vec4 o;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(uA,p,0),n=texelFetch(uNm,p,0); vec3 e=texelFetch(uE,p,0).rgb/${ems.toFixed(4)}; vec3 ind=texture(uInd,vUv).rgb/${ems.toFixed(4)};
  vec2 F=texture(uF0,toWorld(vUv)/vec2(${WORLD_W}.,${WORLD_H}.)).rg; float inside=smoothstep(.55,.98,F.g)*a.a; vec3 alb=a.rgb*a.rgb; vec2 N=n.xy*2.-1.;
  vec2 gi=vec2(dot(textureOffset(uInd,vUv,ivec2(2,0)).rgb-textureOffset(uInd,vUv,ivec2(-2,0)).rgb,vec3(1.)),dot(textureOffset(uInd,vUv,ivec2(0,2)).rgb-textureOffset(uInd,vUv,ivec2(0,-2)).rgb,vec3(1.)));
  float gl=length(gi); float dirl=gl>1e-4?1.+.9*dot(N,gi/gl)*min(1.,gl/(dot(ind,vec3(1.))*${ems.toFixed(4)}+.02)*2.):1.;
  float up=.5-.5*N.y; vec3 amb=mix(uAmb,uSky,up*up); amb*=mix(.80,1.25,a.a)*(1.-.45*inside);
  vec3 c=alb*(amb+ind*2.3*max(dirl,.1)*(1.-.85*inside)); c+=e; o=vec4(c*${hdr.toFixed(4)},1.); }`;

/** 4-tap box downsample; uThr>0 applies a soft bright-pass on the first level */
export const DOWN_FS = HEAD + /* glsl */`
in vec2 vUv; uniform sampler2D uS; uniform vec2 uTx; uniform float uThr; out vec4 o;
vec3 s(vec2 d){ vec3 c=texture(uS,vUv+d*uTx).rgb; if(uThr>0.){ float l=max(c.r,max(c.g,c.b)); c*=min(l,4.*uThr)/max(l,1e-4); float k=max(0.,l-uThr); c*=k/(l+uThr*.6+1e-4); } return c; }
void main(){ o=vec4((s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.25,1.); }`;
export const UP_FS = HEAD + /* glsl */`
in vec2 vUv; uniform sampler2D uS; uniform vec2 uTx; uniform float uK; out vec4 o;
void main(){ vec3 c=texture(uS,vUv).rgb*4.; for(int i=0;i<4;i++){ vec2 d=vec2(i<2?1.:-1.,(i&1)==0?1.:-1.); c+=texture(uS,vUv+d*uTx).rgb; c+=texture(uS,vUv+(i<2?vec2(d.y,0.):vec2(0.,d.y))*uTx*1.4).rgb*2.; } o=vec4(c/16.*uK,1.); }`;

export const TRAIL_FS = HEAD + /* glsl */`
in vec2 vUv; uniform sampler2D uS,uP; uniform float uK; out vec4 o; void main(){ o=vec4(mix(texture(uS,vUv).rgb,texture(uP,(vUv-.5)*.996+.5).rgb,uK),1.); }`;

export const FINAL_FS = (hdr: number): string => HEAD + GRID + VIEW_GLSL + /* glsl */`
in vec2 vUv; out vec4 o;
uniform sampler2D uS,uBl,uTr,uF0,uF1,uN; uniform vec2 uSz,uOut,uSnap; uniform float uT,uRew,uHurt,uLow,uChr,uFlash,uDesat,uBoss,uWet,uFade,uSlow,uBloom; uniform bool uCrt; uniform vec3 uFlashC,uTintS,uTintH; uniform vec4 uShk[6]; uniform int uNS;
vec3 smp(vec2 uv){ vec2 t=uv*uSz-.5; vec2 f=fract(t); vec2 k=max(uOut/uSz,1.); f=clamp((f-.5)*k+.5,0.,1.); return texture(uS,(floor(t)+f+.5)/uSz).rgb; }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec2 uv=vUv; float asp=uOut.x/uOut.y;
  if(uCrt){ vec2 c=uv*2.-1.; c*=1.+vec2(.022,.030)*c.yx*c.yx; uv=c*.5+.5; }
  if(uRew>0.){ float ln=floor(uv.y*90.); float j=texture(uN,vec2(ln*.137,floor(uT*22.)*.071)).b; float band=smoothstep(.55,1.,sin(uv.y*7.-uT*9.)); uv.x+=(j-.5)*.022*uRew*(step(.80,j)+band*.7); uv.y+=.0022*uRew*sin(uT*31.); }
  if(uWet>0.) uv+=vec2(sin(uv.y*21.+uT*2.1),cos(uv.x*17.+uT*1.7))*.0024*uWet;
  vec2 w=toWorld(uv); float wpx=1./(uCam.z*2.);
  float ab=.0;
  for(int i=0;i<uNS;i++){ vec4 s=uShk[i]; vec2 d=w-s.xy; float l=length(d); float x=(l-s.z)/(5.+s.z*.13); float k=exp(-x*x)*s.w; uv-=normalize(vec2(uRot.x*d.x-uRot.y*d.y,uRot.y*d.x+uRot.x*d.y)+1e-4)*k*vec2(1.,asp)*.020*(x*.5+.8); ab+=abs(k); }
  vec2 fuv=w/WS; float heat=texture(uF1,fuv+vec2(0.,9.)/WS).g; vec4 F=texture(uF0,fuv);
  if(heat>.01){ vec2 n=texture(uN,vec2(w.x/26.,w.y/34.+uT*.55)).ra-.5; uv+=n*min(heat*1.6,.8)*(1.-.6*F.r)*vec2(1.,asp)*3.4*wpx; }
  if(isIn(cell(ivec2(floor(w))).r,LIQ)&&F.b>.3){ vec2 n=texture(uN,w/47.+vec2(uT*.05,uT*.031)).ra-.5; uv+=n*vec2(1.,asp)*4.5*wpx*smoothstep(.3,1.,F.b)*(1.-uWet*.4); }
  uv+=uSnap;
  vec2 cd=vUv-.5; float cr=(uChr*.0045+uHurt*.006+uRew*.004+.00035+ab*.0022); vec2 co=cd*cr*(1.+dot(cd,cd)*2.);
  vec3 c; if(cr>.0005){ c=vec3(smp(uv+co).r,smp(uv).g,smp(uv-co).b); } else c=smp(uv);
  if(uRew>0.) c=mix(c,max(c,texture(uTr,uv).rgb*.9),uRew*.75);
  c+=texture(uBl,uv).rgb*uBloom; c*=${(1 / hdr).toFixed(3)};
  c*=1.18; c=aces(c*1.05); c=sqrt(c);
  float l=dot(c,vec3(.299,.587,.114)); c=mix(c,c*mix(uTintS,uTintH,smoothstep(.08,.65,l)),.85); c=mix(vec3(l),c,1.10); 
  c=mix(c,vec3(l),clamp(uDesat+uSlow*.30+uLow*.25,0.,1.));
  if(uWet>0.) c=mix(c,c*vec3(.55,.92,1.05)+vec3(0.,.012,.02),uWet*.7);
  if(uRew>0.){ float lr=pow(l,.72); vec3 tl=mix(vec3(.05,.20,.24),vec3(.66,1.,.93),smoothstep(0.,.8,lr))*(.30+1.05*lr); c=mix(c,tl,uRew*.72); c*=1.-.13*uRew*step(.5,fract(gl_FragCoord.y/4.)); c+=vec3(.10,.55,.50)*uRew*.10*smoothstep(.97,1.,sin(vUv.y*5.-uT*7.)); }
  vec2 v=cd*vec2(min(1.,asp*.72),min(1.,1.3/asp))*2.; float vg=dot(v,v); c*=1.-.42*smoothstep(.35,1.75,vg);
  c+=vec3(.14,.55,.62)*uSlow*.10*smoothstep(.4,1.6,vg);
  float edge=smoothstep(.25,1.5,vg); c=mix(c,vec3(.75,.05,.08)*(.35+l),clamp(edge*(uHurt*.85+uLow*(.28+.20*sin(uT*5.))),0.,.9)); c=mix(c,c*vec3(1.12,.80,.84)+vec3(.05,0.,.015)*edge,uBoss*.6);
  c+=(texture(uN,gl_FragCoord.xy/256.+vec2(fract(uT*7.13),fract(uT*3.71))).b-.5)*.030*(1.-.5*l);
  if(uCrt){ c*=.90+.10*sin(gl_FragCoord.y*3.14159*.5); c*=vec3(.97,1.03,.97)+.05*cos(gl_FragCoord.x*2.094+vec3(0.,2.1,4.2)); vec2 q=abs(uv*2.-1.); c*=smoothstep(1.002,.994,max(q.x,q.y)); c*=1.08; }
  c=mix(c,uFlashC,clamp(uFlash,0.,1.)); c*=1.-clamp(uFade,0.,1.); o=vec4(clamp(c,0.,1.),1.); }`;
