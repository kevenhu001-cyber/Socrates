/**
 * 这个世界里只有一种物质：同一批点。
 * 每个点带着固定的 (u, v)，被依次挤出成 点 → 线 → 面 → 体 → 四维。
 */
export const NQ = 24; // 问号骨架控制点
export const NN = 12; // 地图节点
export const NT = 8; // 指针尾迹
export const NP = 6; // 琴弦拨动
export const NL = 13; // 地图连线

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

/** 色带取自官网主图：奋进号背后的地球大气边缘 */
const LIMB = `
vec3 limb(float h){
  vec3 c=mix(vec3(.0,.20,.36),vec3(.10,.44,.70),smoothstep(0.,.18,h));
  c=mix(c,vec3(.41,.73,.96),smoothstep(.18,.40,h));
  c=mix(c,vec3(.93,.88,.80),smoothstep(.40,.58,h));
  c=mix(c,vec3(.86,.52,.26),smoothstep(.58,.76,h));
  c=mix(c,vec3(.78,.31,.05),smoothstep(.76,1.,h));
  return c;
}
`;

const TERRAIN = `
uniform vec4 uN[${NN}];
uniform vec3 uGnd;
uniform float uT;
uniform float uPlaneY;
float hgt(vec2 p){
  float h=.13*sin(p.x*.85+.6)*cos(p.y*.95)+.07*sin(p.x*1.9-p.y*1.4+1.3)
         +.022*sin(p.x*2.6+uT*.5)*sin(p.y*2.2-uT*.4);
  for(int i=0;i<${NN};i++){vec2 d=p-uN[i].xy;h+=uN[i].z*exp(-dot(d,d)*2.6);}
  vec2 g=p-uGnd.xy;h+=uGnd.z*exp(-dot(g,g)*1.7);
  return h;
}
`;

export const POINTS_VS = `${HEAD}
layout(location=0) in vec2 aUV;
layout(location=1) in vec4 aR;
uniform mat4 uP,uV;
uniform vec3 uCam;
uniform float uS,uPx,uAsp,uIntro,uBright,uDotR,uDecay;
uniform vec3 uQ[${NQ}];
uniform vec3 uDot;
uniform vec3 uLine;            // y, shift, length
uniform float uFan;            // 右侧的可能性张开多少，每答一轮就收紧
uniform vec4 uPl[${NP}];       // x0, amp, age, 1 = 问号脉冲
uniform vec3 uHold;            // x, deflect, on
uniform vec2 uPulse;           // x, strength
uniform mat3 uRot;
uniform vec3 uTor;             // x, y, scale
uniform vec2 uA4;
uniform vec4 uGap;             // u, v, radius, open
uniform vec4 uTr[${NT}];       // x, y, energy, radius
uniform vec2 uDof;             // focus, aperture
uniform float uQW;             // ribbon width
uniform vec4 uWave;            // 中心 xyz, 已过去的时间
uniform vec2 uDotV;            // 点的速度，用来拖出彗尾
uniform vec3 uHole;            // 白点所在处不画点：ndc x, y, r
out vec4 vC;
out float vSoft;
const float PI=3.14159265;
const float TAU=6.2831853;
${LIMB}
${TERRAIN}
float sat(float x){return clamp(x,0.,1.);}
float ez(float t){t=sat(t);return t*t*t*(t*(t*6.-15.)+10.);}
float loc(float f,float d,float k){return sat(f*(1.+k)-d*k);}

vec3 flow(vec3 p,float t){
  return vec3(sin(p.y*1.7+t)+cos(p.z*1.3-t*.7),
              sin(p.z*1.5+t*.8)+cos(p.x*1.9+t*.6),
              sin(p.x*1.6-t*.9)+cos(p.y*1.4+t))*.5
        +vec3(sin(p.y*3.9-t*1.3),sin(p.z*3.4+t*1.1),sin(p.x*3.7+t*.9))*.22;
}

/* 问号：一条会翻转的绸带 */
vec3 qp(float s){
  float x=sat(s)*float(${NQ - 1});
  int i=int(min(floor(x),float(${NQ - 2})));
  float f=x-float(i);
  vec3 a=uQ[max(i-1,0)],b=uQ[i],c=uQ[i+1],d=uQ[min(i+2,${NQ - 1})];
  return .5*(2.*b+(c-a)*f+(2.*a-5.*b+4.*c-d)*f*f+(-a+3.*b-3.*c+d)*f*f*f);
}
vec3 question(vec2 uv,float e){
  float s=1.-(1.-uv.x)*e;
  vec3 c=qp(s);
  vec3 t=normalize(qp(min(s+.012,1.))-qp(max(s-.012,0.))+vec3(1e-5));
  vec3 b=normalize(cross(t,vec3(0.,0.,1.)));
  float tw=.95*sin(uv.x*4.6-.5+uT*.24)+.4*sin(uv.x*9.5-uT*.33);
  vec3 d=cos(tw)*b+sin(tw)*vec3(0.,0.,1.);
  vec3 n=cross(t,d);
  float v=uv.y-.5;
  float w=uQW*(.55+.5*sin(uv.x*3.0+.25))*mix(.25,1.,smoothstep(0.,.10,uv.x));
  float rip=.045*sin(uv.x*26.+v*7.+uT*.9)+.03*sin(uv.x*13.-v*11.-uT*.6);
  return c+d*v*w+n*rip*uQW*1.4;
}
vec3 shell(vec4 r){
  float a=r.x*TAU+uT*(.25+r.z*.5),z=r.y*2.-1.;
  float q=sqrt(1.-z*z);
  float k=1.06+pow(r.z,2.4)*2.9;
  return uDot+vec3(cos(a)*q,sin(a)*q,z)*uDotR*k-vec3(uDotV,0.)*r.z*r.z*(.4+r.w);
}

float str(float x){
  float y=.02*sin(x*.9+uT*.7)+.012*sin(x*2.1-uT*1.1);
  for(int i=0;i<${NP};i++){
    vec4 k=uPl[i];if(k.w>.5) continue;float d=sqrt((x-k.x)*(x-k.x)+.03);
    y+=k.y*exp(-k.z*1.45)*exp(-d*d/(.3+k.z*8.))*cos(d*3.1-k.z*19.);
  }
  return y+uHold.y*uHold.z*exp(-(sqrt((x-uHold.x)*(x-uHold.x)+.004)-.063)*1.05);
}
vec3 string1(vec2 uv,vec4 r){
  float x=(uv.x-.5+(r.x-.5)*.004)*uLine.z;
  float v=uv.y-.5;
  float a=abs(v)*2.;
  float op=smoothstep(-1.6,5.6,x)*uFan;
  float loose=mix(a*a*a,a,op);
  float sx=x+uLine.y;
  float ph=v*7.5;
  float y=str(x)*(1.+loose*.45);
  y+=v*.012+loose*(.30*sin(sx*.55+uT*.32+ph)*(.55+.45*sin(sx*.23-uT*.17))+.10*sin(sx*1.35-uT*.45+ph*1.7));
  float tw=sx*.46+uT*.17+v*1.3;
  y+=op*(v*1.75*cos(tw)+.16*sin(sx*.9-uT*.3+v*6.));
  float z=loose*.7*cos(sx*.55+uT*.32+ph)+op*v*1.9*sin(tw);
  return vec3(x,y+uLine.x,z);
}

const float PL=15.;
const float PW=8.6;
vec3 plane(vec2 uv,float a,float b){
  float x=(uv.x-.5)*PL,z=(uv.y-.5)*PW-.55*a;
  return vec3(x,uPlaneY+hgt(vec2(x,z))*b,z*a);
}

/* 面卷成环面：先沿 v 卷成管，再沿 u 首尾相接 */
const float TR=1.41421356;
vec3 cliff(float be,float V,vec2 a){
  vec4 p=vec4(sin(be),cos(be),cos(V),sin(V))*.70710678;
  float ca=cos(a.x),sa=sin(a.x),cb=cos(a.y),sb=sin(a.y);
  p=vec4(p.x*ca-p.w*sa,p.y*cb-p.z*sb,p.y*sb+p.z*cb,p.x*sa+p.w*ca);
  vec3 q=p.xyz/max(1.0005-p.w,.02);
  float l=length(q);
  return q/(1.+max(l-3.4,0.)*.22);
}
vec3 roll(vec2 uv,float f){
  float S=uTor.z;
  float k1=max(ez(f/.62),.002),k2=max(ez((f-.26)/.7),.002);
  float sh=ez((f-.3)/.7);
  float vv=uv.y+uv.x*sh;
  float W=mix(PW,TAU*S,k1),L=mix(PL,TAU*TR*S,k2);
  float al=TAU*k1*(vv-.5),ry=W/(TAU*k1);
  float x0=(uv.x-.5)*PL,z0=(uv.y-.5)*PW-.55;
  float h=(uPlaneY+hgt(vec2(x0,z0)))*(1.-ez(f/.5));
  float yy=ry*(1.-cos(al))-S*k1+h,z=ry*sin(al)-.55*(1.-k1);
  float be=TAU*k2*(uv.x-.5),R=L/(TAU*k2);
  vec3 p=vec3((R+yy)*sin(be),(R+yy)*cos(be)-R+TR*S*k2,z);
  vec3 q=cliff(TAU*(uv.x-.5),TAU*vv+PI*.5,vec2(0.))*S;
  p=mix(p,q,smoothstep(.8,1.,f));
  return uRot*p+vec3(uTor.xy,0.)*k2;
}
vec3 torus(vec2 uv,vec2 a){
  return uRot*(cliff(TAU*(uv.x-.5),TAU*(uv.y+uv.x)+PI*.5,a)*uTor.z)+vec3(uTor.xy,0.);
}
vec3 stars(vec4 r){
  return vec3((r.x-.5)*22.,(r.y-.42)*12.,-3.-r.z*9.);
}

vec3 body(vec2 uv,vec4 r){
  float s=uS;
  if(s<1.){
    float g=ez(loc(s,1.-uv.x,.35));
    float e=(1.-g)*uIntro;
    vec3 q=question(uv,e);
    return mix(q,shell(r),max(smoothstep(.55,1.,g),1.-smoothstep(0.,.3,uIntro)));
  }
  if(s<2.) return mix(shell(r),string1(uv,r),ez(loc(s-1.,abs(uv.x-.5)*2.,.55)));
  if(s<3.){
    float f=s-2.;
    float a=ez(loc(f,abs(uv.y-.5)*2.,.25)),b=ez((f-.25)/.75);
    vec3 l=string1(uv,r),p=plane(uv,a,b);
    return mix(l,p,ez(f/.7));
  }
  if(s<4.) return roll(uv,s-3.);
  if(s<5.) return torus(uv,uA4);
  if(s<6.) return mix(torus(uv,uA4),stars(r),ez(loc(s-5.,r.w,.6)));
  return mix(stars(r),question(uv,1.),ez(loc(s-6.,r.w,.4)));
}

void main(){
  vec4 r=aR;vec2 uv=aUV;float s=uS;
  // 主体函数只在循环里出现一次：法线用差分求得，同时让着色器保持小巧、编译更快
  bool solid=(s<.95||s>2.25);
  bool shaded=(solid&&s<5.9)||s>6.1;
  float su=uv.x>.5?-1.:1.,sv=uv.y>.5?-1.:1.;
  vec3 q3[3];
  for(int k=0;k<3;k++){
    if(k>0&&!shaded) break;
    vec2 o=k==1?vec2(.004*su,0.):k==2?vec2(0.,.012*sv):vec2(0.);
    q3[k]=body(uv+o,r);
  }
  vec3 p=q3[0];
  float lit=1.,heat=0.,al=1.,back=1.;
  vec3 nrm=vec3(0.,0.,1.);

  if(shaded){
    vec3 pu=q3[1]-p,pv=q3[2]-p;
    vec3 n=cross(pu,pv)*su*sv;float ln=length(n);
    n=ln>1e-10?n/ln:vec3(0.,0.,1.);
    nrm=n;
    vec3 V=normalize(uCam-p);
    float fd=dot(n,V);
    vec3 nn=fd<0.?-n:n;
    float df=max(dot(nn,normalize(vec3(.62,.66,.42))),0.);
    float l=mix(.05,.11,smoothstep(3.2,4.,s))+.26*sin(PI*sat(s-3.))+1.25*pow(df,2.2)+.42*pow(1.-abs(fd),3.);
    float k=smoothstep(2.25,3.,s)*(1.-smoothstep(5.3,5.9,s));
    if(s<1.) k=1.-smoothstep(.5,.95,s);
    if(s>6.) k=smoothstep(6.3,7.,s);
    lit=mix(1.,l,k);
    if(s>3.7&&s<6.) back=mix(1.,fd<0.?.34:1.,smoothstep(3.6,4.,s));
  }

  /* 2D：等高线 */
  float wp=1.-sat(abs(s-3.)*1.6);
  if(wp>0.){
    vec2 g=vec2((uv.x-.5)*PL,(uv.y-.5)*PW-.55);
    float h=hgt(g);
    float ct=abs(fract(h*6.5)-.5)*2.;
    lit+=wp*(smoothstep(.80,1.,ct)*(.35+h*.75)+h*.16);
    for(int i=0;i<${NN};i++){vec2 d=g-uN[i].xy;heat=max(heat,uN[i].w*exp(-dot(d,d)*2.4)*wp);}
    vec2 gd=g-uGnd.xy;heat=max(heat,uGnd.z*1.5*exp(-dot(gd,gd)*2.2)*wp);
    al*=mix(1.,smoothstep(0.,.13,uv.y)*smoothstep(0.,.1,uv.x)*smoothstep(1.,.9,uv.x),wp);
  }

  /* 0D：点的周围有一层薄薄的大气 */
  float w0=1.-sat(abs(s-1.)*2.6);
  if(w0>0.){
    float q=length(p-uDot)/uDotR;
    heat=max(heat,w0*sat(1.05-(q-1.)*.36)*.96);
    al*=mix(1.,.35+.65*sat(1.6-(q-1.)*.5),w0);
  }

  /* 1D：沿着弦跑的一次脉冲 */
  float w1=1.-sat(abs(s-2.)*2.);
  if(w1>0.){
    float d=p.x-uPulse.x;
    heat=max(heat,w1*uPulse.y*exp(-d*d*(d>0.?9.:.9)));
    al*=mix(1.,.6+.4*sin((p.x+uLine.y)*1.7)*sin((p.x+uLine.y)*.6+1.),w1*.5);
    float lo=abs(uv.y-.5)*2.,fo=smoothstep(-1.6,5.6,p.x)*uFan;
    al*=1.+w1*(4.2*lo*lo*lo*(.5+.5*sin((p.x+uLine.y)*.8+uv.y*9.-uT*.2))+fo*(2.6+2.6*sin(uv.y*21.+(p.x+uLine.y)*.7-uT*.25)));
  }

  /* 3D：漏洞 */
  float wg=1.-sat(abs(s-4.)*2.2);
  if(wg>0.&&uGap.w>.001){
    vec2 d=vec2(fract(uv.x-uGap.x+.5)-.5,fract(uv.y+uv.x-uGap.y+.5)-.5);
    float q=length(d)+.012*sin(atan(d.y,d.x)*7.+1.)+.008*sin(atan(d.y,d.x)*13.);
    float in1=(1.-smoothstep(uGap.z*.86,uGap.z,q))*uGap.w*wg;
    float rim=smoothstep(uGap.z*1.55,uGap.z,q)*(1.-in1)*uGap.w*wg;
    vec3 out1=normalize(p-vec3(uTor.xy,0.)+1e-4);
    p+=out1*in1*(.10+r.x*r.x*1.1)+flow(p*1.6+r.xyz*4.,uT*.3)*in1*.35;
    float edge=(q-uGap.z)/.007;edge=exp(-edge*edge)*uGap.w*wg;
    al*=1.-in1*.95;heat=max(heat,max(rim*.9,edge));lit+=rim*1.1+edge*2.4;back=mix(back,1.,max(rim,edge));
  }

  /* 4D：遗忘 */
  float w4=1.-sat(abs(s-5.)*1.8);
  if(w4>0.){
    // 成片剥落：阈值是一张平滑的噪声，剥落的边缘发光
    float vv=uv.y+uv.x;
    float nz=.5+.27*sin(TAU*uv.x*2.+1.3+1.4*sin(TAU*vv))+.23*sin(TAU*(vv*2.-uv.x)+.7);
    float th=sat(nz)*.82+r.z*.09,dk=uDecay*1.06;
    float e=smoothstep(th,th+.15,dk)*w4;
    p+=flow(p*.7+r.xyz*3.,uT*.18)*e*1.5+vec3(0.,.25,0.)*e*r.x;
    al*=1.-.82*e;
    float ed=smoothstep(th-.13,th,dk)*(1.-smoothstep(th,th+.12,dk));
    heat=max(heat,ed*w4*.95);lit+=ed*w4*.5;
  }

  /* 每一次关键动作，都在物质里荡开一圈 */
  if(uWave.w<2.6&&s>2.4&&s<5.6){
    float d=length(p-uWave.xyz)-uWave.w*3.4;
    float b=exp(-d*d*13.)*exp(-uWave.w*1.5);
    vec3 dir=mix(vec3(0.,1.,0.),normalize(p-vec3(uTor.xy,0.)+1e-4),smoothstep(3.2,3.8,s));
    p+=dir*b*.17;heat=max(heat,b*1.15);lit+=b*.9;
  }
  /* 问号：从点出发，沿着笔画向上跑的脉冲 */
  if(s<.9||s>6.2){
    for(int i=0;i<${NP};i++){
      vec4 k=uPl[i];if(k.w<.5) continue;
      float d=(uv.x-(1.06-k.z*.62))/.05;
      float b=k.y*exp(-d*d*(d>0.?.22:1.))*exp(-k.z*.8);
      heat=max(heat,b);lit+=b*1.1;p+=nrm*b*.07;
    }
  }

  /* 浮尘 */
  bool dust=r.w>.93;
  if(dust&&(s<.98||s>2.4)){
    p+=flow(p*.9+r.xyz*5.,uT*.12)*(.18+r.x*r.x*1.5);al*=.8;lit=max(lit,.45);
  }else p+=flow(p*2.1+r.xyz*.6,uT*.4)*.008;

  float mid=s-floor(s);
  p+=flow(p*1.1+r.xyz*1.4,uT*.3)*sin(mid*PI)*(s>1.&&s<2.?.05:.12)*(r.y*r.y);

  vec4 vp=uV*vec4(p,1.);
  vec4 c0=uP*vp;vec2 nd=c0.xy/max(c0.w,.001);
  float touch=0.;
  for(int i=0;i<${NT};i++){
    vec2 d=(nd-uTr[i].xy)*vec2(uAsp,1.);
    float q=uTr[i].z*exp(-dot(d,d)/(uTr[i].w*uTr[i].w));
    float l=length(d);
    vp.xy+=(l>1e-4?d/l:vec2(0.))*q*.30*(.35+r.x);
    vp.z+=q*.5*(r.y-.25);
    touch=max(touch,q);
  }
  heat=max(heat,touch*1.05);

  gl_Position=uP*vp;
  float dist=max(-vp.z,.2);
  float coc=abs(dist-uDof.x)*uDof.y;
  float s0=.0074*(dust?1.5:1.)*(.8+.5*r.z);
  float sz=s0+coc*.022;
  float en=max((s0*s0)/(sz*sz),.012);
  gl_PointSize=clamp(sz*uPx/dist,1.,46.);

  float A0=.62,A1=.0065,A2=.11,A3=.62,A4=.62,A5=.60,A6=1.,A7=.58;
  float as=s<1.?mix(A0,A1,smoothstep(.55,1.,s)):s<2.?mix(A1,A2,ez(s-1.)):s<3.?mix(A2,A3,ez((s-2.)*1.2)):
           s<4.?mix(A3,A4,s-3.):s<5.?mix(A4,A5,s-4.):s<6.?mix(A5,A6,s-5.):mix(A6,A7,s-6.);
  if(uIntro<1.&&s<1.) as=mix(A1,as,smoothstep(.15,.6,uIntro));
  if(s>5.) {
    float st=s<6.?ez((s-5.)*1.4):1.-ez((s-6.)*1.6);
    al*=mix(1.,step(r.z,.16)*(.35+.65*r.x)*(.7+.3*sin(uT*(1.+r.y*2.)+r.x*20.)),st);
    en=mix(en,1.,st);
  }
  float far=1.-smoothstep(9.,17.,dist)*(s>5.?0.:1.);
  if(s>=4.&&s<6.) al*=1.-smoothstep(2.6,4.6,length(p-vec3(uTor.xy,0.)))*(1.-sat(s-5.)); 
  heat=sat(heat);
  vec3 col=mix(vec3(.90,.93,.95),limb(heat)*1.55,smoothstep(.03,.24,heat));
  float a=as*al*back*lit*en*far*uBright*(1.+heat*1.4);
  vec2 hd=(gl_Position.xy/max(gl_Position.w,.001)-uHole.xy)*vec2(uAsp,1.);
  a*=smoothstep(uHole.z*.94,uHole.z*1.03+1e-4,length(hd));
  vC=vec4(col,a);
  vSoft=sat(coc*3.2);
}`;

export const POINTS_FS = `${HEAD}
in vec4 vC;in float vSoft;out vec4 o;
void main(){
  vec2 q=gl_PointCoord*2.-1.;float d=dot(q,q);
  if(d>1.) discard;
  float a=mix(smoothstep(1.,.35,d),(1.-d)*(1.-d)*1.6,vSoft);
  o=vec4(vC.rgb*vC.a*a,0.);
}`;

export const LINKS_VS = `${HEAD}
layout(location=0) in vec4 aL; // x, z, t, link
uniform mat4 uP,uV;
uniform float uS,uPx,uShow;
uniform float uAct[${NL}];
out vec4 vC;out float vSoft;
${LIMB}
${TERRAIN}
void main(){
  float a=uAct[int(aL.w+.5)];
  float y=uPlaneY+hgt(aL.xy)+.035+.05*sin(aL.z*3.14159);
  vec4 vp=uV*vec4(aL.x,y,aL.y,1.);
  gl_Position=uP*vp;
  float dist=-vp.z;
  float draw=step(aL.z,uShow*1.2-aL.w*.012);
  float run=pow(.5+.5*sin(aL.z*16.-uT*4.5),6.);
  gl_PointSize=max((.0095+.011*a)*uPx/dist,1.5);
  vec3 c=mix(vec3(.86,.9,.93),limb(.30+run*.62)*1.7,a);
  vC=vec4(c,(.30+a*(.45+.7*run))*draw*(1.-abs(uS-3.)*2.2));
  vC.a=max(vC.a,0.);
  vSoft=0.;
}`;

export const QUAD_VS = `${HEAD}
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;

/** 白点放大成行星：圆内是已知，圆外是未知，薄薄一层大气是两者的交界 */
export const SUN_FS = `${HEAD}
uniform vec3 uSun;uniform vec2 uRes;uniform float uT,uDpr,uAir;
out vec4 o;
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  float d=length(p-uSun.xy)-uSun.z;
  float ins=smoothstep(.8,-.8,d);
  float H=clamp(uSun.z*.55,14.*uDpr,185.*uDpr);
  float x=(p.x-uSun.x)/uRes.x;
  float warm=exp(-x*x*1.5);
  float h=max(d,0.)/H;
  h*=1.+.018*sin(x*9.+uT*.25)+.012*sin(x*23.-uT*.2);
  vec3 c=vec3(.93,.93,.92);
  c=mix(c,vec3(.94,.80,.64),smoothstep(0.,.02,h));
  c=mix(c,mix(vec3(.84,.66,.50),vec3(.88,.46,.17),warm),smoothstep(.015,.07,h));
  c=mix(c,mix(vec3(.72,.50,.36),vec3(.74,.28,.05),warm),smoothstep(.07,.15,h));
  c=mix(c,vec3(.90,.84,.76),smoothstep(.15,.27,h)*mix(.35,1.,warm));
  c=mix(c,vec3(.47,.76,.98),smoothstep(.24,.44,h));
  c=mix(c,vec3(.13,.46,.72),smoothstep(.42,.80,h));
  c=mix(c,vec3(.0,.21,.36),smoothstep(.75,1.5,h));
  c=mix(c,vec3(.0,.06,.12),smoothstep(1.4,2.5,h));
  float a=exp(-h*1.15)*(1.-smoothstep(1.6,3.4,h))*uAir;
  vec3 moon=vec3(.925,.933,.933);
  vec3 col=mix(c*a,moon,ins);
  o=vec4(col,mix(a*.9,1.,ins));
}`;
