import type { BiomeId } from '../core/types';
import { VIEW_GLSL } from './shaders';

const COMMON = /* glsl */`#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uN; uniform float uT; uniform vec2 uAnchor; uniform float uFogBeat;
${VIEW_GLSL}
vec4 N(vec2 p){ return texture(uN,p/256.); }
float h1(float x){ return fract(sin(x*127.1+3.7)*43758.5453); }
float aa(float d,float w){ return smoothstep(w,-w,d); }
float bx(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
/* gear SDF: teeth, rim, hub and five spokes */
float gear(vec2 p,float r,float n,float rot){ float l=length(p); if(l>r*1.05) return l-r; float a=atan(p.y,p.x)+rot; float t=smoothstep(-.35,.35,cos(a*n)); float d=l-r*(.87+.13*t);
  float w=6.2831853/5.; float b=mod(a,w)-.5*w; float sp=abs(l*sin(b))-r*.07; float hole=max(max(l-r*.66,r*.25-l),-sp); return max(max(d,-hole),-(l-r*.09)); }
/* silhouette with soft top-left rim light */
vec3 sil(vec3 c,vec3 body,vec3 rim,float d,float dl,float w){ float m=aa(d,w); float r=clamp((dl-d)*.5,0.,1.); return mix(c,body+rim*r,m); }
`;

const BODY: Record<BiomeId, string> = {
  hub: /* glsl */`
vec3 bg(vec2 s,vec2 cam){
  vec2 c=cam-uAnchor; vec2 p=s+c*.06; vec3 warm=vec3(1.,.55,.2);
  vec3 col=mix(vec3(.030,.022,.050),vec3(.075,.045,.060),smoothstep(-130.,130.,p.y)); float gl=exp(-dot(p*vec2(.009,.007),p*vec2(.009,.007))*1.2); col+=warm*gl*.16;
  col*=.8+.5*N(p*.7+vec2(uT*.6,0.)).r;
  { vec2 q=s+c*.09; for(int i=0;i<4;i++){ float f=float(i); vec2 g=vec2(-170.+f*118.+20.*sin(f*3.),-70.+75.*mod(f,2.)); float r=34.+13.*mod(f*2.,3.); float w=uT*.09*(mod(f,2.)<.5?1.:-1.); float d=gear(q-g,r,14.+2.*f,w), d2=gear(q-g+vec2(1.3,1.6),r,14.+2.*f,w); col=sil(col,vec3(.050,.034,.044),vec3(.17,.095,.05),d,d2,1.); } }
  { vec2 q=s+c*.16+vec2(0.,10.); float ay=abs(q.y); float t=clamp(ay/125.,0.,1.); float w=7.+104.*pow(sin(t*1.5708),1.6); if(ay>125.) w=111.; float d=abs(q.x)-w; float in_=aa(d,1.)*step(ay,128.);
    float n=N(q*1.5).r; vec3 gc=col*.8+vec3(.035,.05,.055); col=mix(col,gc,in_);
    float topS=q.y+68.+6.*exp(-q.x*q.x*.0009)*-1.+abs(q.x)*-.06; float sa=in_*step(q.y,0.)*smoothstep(-.8,.8,q.y+72.-8.*exp(-q.x*q.x*.002)); 
    float pile=q.y-(118.-62.*exp(-abs(q.x)*.022)); float sb=in_*smoothstep(-.8,.8,pile)*step(0.,q.y); float grain=N(q*5.+vec2(0.,-uT*9.*step(q.y,0.))).b;
    vec3 sand=mix(vec3(.42,.24,.07),vec3(.85,.55,.18),.35+.4*n+.25*grain); float sh=1.-.55*smoothstep(0.,1.,abs(q.x)/max(w,1.)); col=mix(col,sand*sh*.75,max(sa,sb));
    float st=smoothstep(1.7,.5,abs(q.x+.4*sin(q.y*.2+uT*3.)))*step(-8.,q.y)*step(pile,0.); col+=vec3(1.,.66,.22)*st*(.55+.45*N(vec2(q.x*3.,q.y*2.-uT*70.)).b);
    float rim=exp(-abs(d+1.)*.55)*step(ay,127.); col+=vec3(.55,.62,.6)*rim*.33; col+=vec3(.8,.75,.6)*exp(-abs(q.x+w*.72)*.45)*.16*in_*smoothstep(10.,40.,ay);
    float cap=min(bx(q-vec2(0.,-133.),vec2(122.,7.)),bx(q-vec2(0.,133.),vec2(122.,7.))); cap=min(cap,abs(abs(q.x)-116.)>3.2?1e3:ay-130.); float cl=smoothstep(-7.,2.,mod(q.y+140.,133.)-6.); col=mix(col,mix(vec3(.11,.065,.03),vec3(.42,.26,.10),(.5+.5*N(q*2.).r)*(.35+.65*cl)),aa(cap,.8)); col+=warm*.10*exp(-max(cap,0.)*.12); }
  { vec2 q=s+c*.34; float id=floor(q.x/150.); vec2 l=vec2(mod(q.x,150.)-75.,q.y+20.); float ar=max(-max(abs(l.x)-52.,-( l.y+38.)),-(length(l-vec2(0.,-38.))-52.)); ar=min(ar,1e3); float d=min(max(-(length(vec2(l.x,min(l.y+38.,0.)))-52.),-1e3),1e3); col=mix(col,vec3(.026,.018,.032)+warm*.02*N(q).r,aa(-(length(vec2(l.x,min(l.y+38.,0.)))-56.)*1.,1.)); col+=warm*.05*exp(-abs(length(vec2(l.x,min(l.y+38.,0.)))-56.)*.6); 
    vec2 L=l-vec2(0.,-78.); float ch=smoothstep(.9,.3,abs(L.x))*step(L.y,0.); col*=1.-.6*ch; float b=length(L*vec2(1.,.8)); col+=warm*(1.6*smoothstep(4.,1.,b)+.35*exp(-b*.09))*(.9+.1*sin(uT*3.+id*9.)); }
  return col; }`,
  amber: /* glsl */`
vec3 bg(vec2 s,vec2 cam){ vec2 c=cam-uAnchor; vec3 col; vec3 gold=vec3(1.,.62,.24);
  { vec2 p=s+c*.05; col=mix(vec3(.115,.070,.048),vec3(.036,.024,.044),smoothstep(-150.,130.,p.y+40.*N(p*.4).r)); col+=gold*.10*exp(-dot((p-vec2(40.,-70.))*.008,(p-vec2(40.,-70.))*.008)); col*=.7+.7*N(p*.9+vec2(uT*.8,uT*.2)).r; }
  { vec2 p=s+c*.08; for(int i=0;i<2;i++){ float f=float(i); vec2 g=vec2(-230.+f*430.,60.-f*150.); float d=abs(length(p-g)-230.); col+=vec3(.5,.58,.5)*(.10*exp(-d*.25)+.045*exp(-d*.03)); } }
  { vec2 p=s+c*.13; float k=floor(p.x/170.); for(int i=0;i<2;i++){ float id=k+float(i)-.0; float r=30.+34.*h1(id); vec2 g=vec2(id*170.+60.*h1(id+9.),-70.+160.*h1(id+4.)); float w=uT*.12*(mod(id,2.)<.5?1.:-1.); float n=12.+floor(8.*h1(id+2.)); float d=gear(p-g,r,n,w),d2=gear(p-g+vec2(-1.4,1.7),r,n,w); col=sil(col,vec3(.070,.044,.038),vec3(.24,.14,.06),d,d2,1.1); } }
  { vec2 p=s+c*.2; float k=floor(p.x/76.); float x=mod(p.x,76.)-38.+20.*(h1(k)-.5); float on=step(.42,h1(k+7.)); float w=1.2+2.2*h1(k+3.); float st=smoothstep(w+1.,w*.3,abs(x+.7*sin(p.y*.05+uT)))*on; float n=N(vec2(p.x*2.2,p.y*.9-uT*85.)).b*.5+.5*N(vec2(p.x*3.,p.y*.35-uT*60.)).r; col+=gold*st*n*.42; col+=gold*on*.03*exp(-abs(x)*.12); }
  { vec2 p=s+c*.28; float id=floor(p.x/128.); vec2 l=vec2(mod(p.x,128.)-64.,mod(p.y+70.*h1(id*1.7),190.)-95.); float br=(N(p*1.4).r-.5)*13.; float hole=length(vec2(l.x,min(l.y+18.,0.)))-38.-br*.5; hole=max(hole,l.y-66.); float dd=-hole; dd=max(dd,-(l.y+92.+br)); vec2 l2=l+vec2(-1.6,1.8); float h2=max(length(vec2(l2.x,min(l2.y+18.,0.)))-38.-br*.5,l2.y-66.); col=sil(col,vec3(.047,.030,.036)*(.7+.6*N(p*3.).r),vec3(.17,.095,.045),dd,max(-h2,-(l2.y+92.+br)),1.2); }
  col+=gold*.035*N(s*.6+c*.4+vec2(uT*4.,uT*1.4)).a*smoothstep(-90.,110.,s.y);
  return col; }`,
  drowned: /* glsl */`
vec3 bg(vec2 s,vec2 cam){ vec2 c=cam-uAnchor; vec3 col; vec3 teal=vec3(.25,.75,.78);
  { vec2 p=s+c*.05; col=mix(vec3(.050,.130,.150),vec3(.012,.026,.048),smoothstep(-140.,120.,p.y+30.*N(p*.4).r)); float a=p.x*.9+p.y*.42; float ray=N(vec2(a*.55+uT*1.2,3.)).r*N(vec2(a*1.4-uT*1.6,90.)).a; col+=teal*smoothstep(.16,.5,ray)*.30*smoothstep(130.,-130.,p.y); }
  { vec2 p=s+c*.1; float id=floor(p.x/64.); float x=mod(p.x,64.)-32.; float w=11.+9.*h1(id); float m=aa(abs(x)-w,1.); float sh=sqrt(max(0.,1.-x*x/(w*w))); vec3 b=vec3(.022,.052,.066)*(.35+1.1*sh*(.6+.4*sin(x*.2+1.)))+vec3(.03,.09,.10)*smoothstep(.75,1.,1.-abs(x+w*.45)/w)*.7; float fl=smoothstep(3.6,3.,abs(mod(p.y+90.*h1(id+3.),88.)-44.)); m=max(m,aa(abs(x)-w-3.,1.)*fl); b*=1.+.7*fl; col=mix(col,b,m*.92); }
  { vec2 p=s+c*.17; float id=floor(p.x/118.); float x=mod(p.x,118.)-59.+30.*(h1(id)-.5); float on=step(.35,h1(id+5.)); float w=5.+8.*h1(id+2.); float st=smoothstep(w+2.,w-2.5,abs(x+1.2*sin(p.y*.06+uT*1.4)))*on; float n=N(vec2(p.x*2.4,p.y*.5-uT*46.)).r*.7+.5*N(vec2(p.x*4.,p.y*.7-uT*75.)).b; col+=teal*st*(.05+.26*n*n); col+=teal*on*.025*exp(-abs(x)*.06); }
  { vec2 p=s+c*.27; float k=floor(p.y/104.); float y=mod(p.y,104.)-52.+24.*(h1(k)-.5); float r=8.+5.*h1(k+1.); float j=smoothstep(5.,4.2,abs(mod(p.x+60.*h1(k+4.),92.)-46.)); r+=j*2.4; float v=y/r; float sh=sqrt(max(0.,1.-v*v)); vec3 b=vec3(.016,.034,.044)*(.35+sh)+vec3(.05,.12,.13)*smoothstep(.6,1.,1.-abs(v+.55)*1.6)*(.6+.6*N(p*2.).r); b=mix(b,b*vec3(1.5,.8,.5),smoothstep(.5,.7,N(p*.8).a)); col=mix(col,b,aa(abs(y)-r,.9));
    float id=floor(p.x/210.); vec2 l=vec2(mod(p.x,210.)-105.,mod(p.y+99.*h1(id),260.)-130.); float R=length(l); float wr=abs(R-24.)-3.; float sp=max(abs(sin(atan(l.y,l.x)*1.5+uT*.04))*R-2.2,R-24.); col=mix(col,vec3(.022,.034,.038)+vec3(.06,.05,.03)*smoothstep(.2,1.,-l.y/24.),aa(min(min(wr,sp),R-5.),1.)*step(.4,h1(id+8.))); }
  col+=teal*.03*N(s*.7+c*.4+vec2(uT*2.5,-uT)).a*smoothstep(-60.,110.,s.y);
  return col; }`,
  kiln: /* glsl */`
vec3 bg(vec2 s,vec2 cam){ vec2 c=cam-uAnchor; vec3 col; vec3 hot=vec3(1.,.30,.06);
  { vec2 p=s+c*.05; float sm=N(p*.8+vec2(uT*1.5,uT*5.)).r; col=mix(vec3(.036,.018,.030),vec3(.21,.050,.022),smoothstep(-120.,140.,p.y+90.*(sm-.5))); col*=.55+.9*sm; }
  { vec2 p=s+c*.1; float id=floor(p.x/92.); vec2 l=vec2(mod(p.x,92.)-46.,p.y+50.*(h1(id)-.5)); float tw=17.+7.*h1(id+2.); float bodyD=min(bx(l-vec2(0.,70.),vec2(36.,58.)),max(abs(l.x)-tw+min(0.,l.y)*-.03,-l.y-150.*h1(id+1.)-30.)); vec3 b=vec3(.045,.018,.022)*(.6+.7*N(p*2.5).r); b+=hot*.05*smoothstep(-30.,10.,l.x)*0.+hot*.09*smoothstep(12.,0.,-bodyD)*step(l.x,0.)*.5; col=mix(col,b,aa(bodyD,1.));
    vec2 m=l-vec2(0.,72.); float mo=max(length(vec2(m.x,min(m.y,0.)))-17.,m.y-20.); float fl=.7+.5*N(vec2(p.x*2.,p.y*1.5+uT*38.)).r; float bars=.25+.75*smoothstep(.8,1.6,abs(mod(m.x+3.5,7.)-3.5)); vec3 gl=mix(hot,vec3(1.,.72,.25),smoothstep(-12.,20.,m.y)); col=mix(col,gl*fl*1.25*bars,aa(mo,1.)); col+=hot*.32*exp(-max(mo,0.)*.055)*fl; }
  { vec2 p=s+c*.18; float k=floor(p.x/210.); for(int i=0;i<2;i++){ float id=k+float(i); float r=26.+26.*h1(id+.5); vec2 g=vec2(id*210.+80.*h1(id+7.),-60.+80.*h1(id+5.)); float w=uT*.2*(mod(id,2.)<.5?1.:-1.); float d=gear(p-g,r,14.,w),d2=gear(p-g+vec2(0.,-1.9),r,14.,w); col=sil(col,vec3(.028,.013,.018),vec3(.30,.075,.02),d,d2,1.1); } }
  { vec2 p=s+c*.28; float id=floor(p.x/58.); float x=mod(p.x,58.)-29.+22.*(h1(id)-.5)+2.2*sin(uT*.5+id+p.y*.008); float len=-120.+190.*h1(id+3.); float on=step(.38,h1(id+6.)); float yy=mod(p.y,11.)-5.5; float ln=abs(length(vec2(x*1.45,max(abs(yy)-2.4,0.)))-2.6)-.75; float alt=max(abs(x)-.7,abs(mod(p.y+5.5,11.)-5.5)-3.2); float dc=min(ln,alt); float en=c.y*.28+len; col=mix(col,vec3(.02,.010,.014)+hot*.05*step(x,0.),aa(dc,.6)*on*step(s.y,len)); vec2 hk=vec2(x,s.y-len-5.); col=mix(col,vec3(.02,.010,.014),aa(max(abs(length(hk)-5.)-1.3,-hk.x-3.5+hk.y*.0),.6)*on);
    float bm=abs(mod(p.y+30.,170.)-85.)-7.; float ho=max(abs(abs(mod(p.x,28.)-14.)-14.+7.)-4.,abs(mod(p.y+30.,170.)-85.)-3.6); col=mix(col,vec3(.026,.014,.018)+hot*.07*smoothstep(4.,7.,mod(p.y+30.,170.)-85.),aa(max(bm,-ho),.9)); }
  for(int i=0;i<2;i++){ float f=.24+.2*float(i); vec2 p=s+c*f+vec2(7.*sin(uT*.6+s.y*.03),uT*(16.+9.*float(i))); vec2 g=floor(p/26.); vec2 l=fract(p/26.)*26.-13.; float h=h1(g.x*7.1+g.y*13.7+float(i)); vec2 q=vec2(h-.5,h1(h*91.)-.5)*18.; col+=vec3(1.,.42,.1)*step(.6,h)*smoothstep(1.3,.2,length(l-q))*(.5+.5*sin(uT*5.+h*40.)); }
  return col; }`,
};

export const parallaxFS = (b: BiomeId): string => COMMON + BODY[b] + /* glsl */`
void main(){ vec2 s=toWorld(vUv)-uCam.xy; vec3 c=bg(s*1.65,uCam.xy); o=vec4(sqrt(max(c,0.)),1.); }`;
