// The same stroke lifts the old pigment and deposits it on the next scene.
const stroke = /* glsl */ `
uniform bool carry;
uniform sampler2D previous;
float sweep(vec2 point){
 vec2 p=point-vec2(.5,.61);
 float ripple=.033*sin(19.*p.x+8.*p.y)+.018*sin(31.*p.y-9.*p.x);
 // Around the couple, along the road, up the slope, then out from the moon.
 float order=.6-.51*length(p)+.20*p.x;
 if(chapter==3.)order=.51-.68*p.y+.21*p.x;
 if(chapter==4.)order=.5+.55*p.x+.56*p.y;
 if(chapter==5.)order=.23+.9*length(p*vec2(size.x/size.y,1.));
 return clamp(order+ripple,.27,.73);
}
`;

export const vertexShader = /* glsl */ `
attribute vec4 pigment,meta;
varying vec4 tint,info;
varying vec3 world,norm;
uniform highp sampler2D poses;
uniform float clock,pose,moment,chapter;
#ifdef INK
uniform float progress,closing,focus,transition;
uniform vec2 size;
uniform sampler2D image,sketch;
${stroke}
uniform int marks;
varying vec4 pigmentInk;
#endif
void main(){
 #ifdef CONTACT
 if(meta.x<.5||pigment.a==11.||pigment.a==9.){gl_Position=vec4(2.,2.,2.,1.);return;}
 #endif
 vec3 p=position;vec3 N=normal/24.;
 if(meta.x>.5){
   int a=int(floor(pose)),b=min(a+1,textureSize(poses,0).y-1),k=3*int(meta.x);
   float f=fract(pose);
   vec4 X=mix(texelFetch(poses,ivec2(k,a),0),texelFetch(poses,ivec2(k,b),0),f);
   vec4 Y=mix(texelFetch(poses,ivec2(k+1,a),0),texelFetch(poses,ivec2(k+1,b),0),f);
   vec4 Z=mix(texelFetch(poses,ivec2(k+2,a),0),texelFetch(poses,ivec2(k+2,b),0),f);
   vec4 src=vec4(p,1.);
   p=vec3(dot(src,X),dot(src,Y),dot(src,Z));
   N=vec3(dot(X.xyz,N),dot(Y.xyz,N),dot(Z.xyz,N));
   if(pigment.a==11.&&chapter!=2.&&chapter!=3.)p.xy+=.027*vec2(sin(clock*2.7+p.z*4.5),cos(clock*1.9+p.z*5.))*(1.-smoothstep(.3,1.7,p.z));
   if(chapter==0.)p.x+=.016*sin(clock*1.86+position.y*1.1)*p.z;
   if(chapter==1.&&pigment.a==9.)p.xy+=.37*vec2(sin(clock+p.z),cos(clock*1.54+p.z));
 }else if(pigment.a==1.||pigment.a==9.){
   float w=sin(clock*1.72+p.x*1.32+p.z*2.7)+.52*cos(2.46*clock+p.y*.92+p.z*3.1);
   p.xy+=w*vec2(.024,.009)*smoothstep(-2.,1.4,p.z);
 }else if(pigment.a==7.&&p.z>3.1){p.z+=.021*sin(clock*1.3+p.x*1.2+p.y);}
 norm=N;world=p;tint=vec4(pow(pigment.rgb/255.,vec3(2.)),pigment.a);info=meta/vec4(1.,32.,32.,1024.);
 #ifdef REFLECTED
 p.z=-p.z;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 #ifdef INK
 // The ink comes from the moving mesh, so it follows the camera even on pause.
 vec2 uv=gl_Position.xy/gl_Position.w*.5+.5;
 vec2 dst=uv;
 vec2 paper=uv-vec2(.5,.61);
 float wide=smoothstep(.62,1.36,size.x/size.y);
 float reach=length(paper*vec2(mix(1.88,2.53,wide),2.76));
 vec3 roll=fract(vec3(float(gl_VertexID))*vec3(.754877,.56984,.43015));
 vec4 seen=textureLod(image,uv,0.);
 float travel=length(p-cameraPosition);
 float loose=smoothstep(.42,1.,reach)*(1.-smoothstep(.9,1.17,reach));
 float start=smoothstep(.0,.256,progress-.05*roll.y)*(1.-smoothstep(.01,.95,closing));
 float lift=sin(start*3.14159);
 float visible=1.-smoothstep(.005,.095,(travel-seen.a)/max(.1,focus));
 float life=fract(roll.y+clock*(.085+.064*roll.x));
 float wind=life*life*loose;
 vec2 toss=vec2(.32*(roll.x-.5),.19*(roll.z-.4)+.05*sin(clock+roll.x*9.));
 vec4 mark=vec4(.5+.28*(roll.z-.5),.045+.07*roll.x,.25,1.);
 if(start<1.&&marks>0){
   int i=int((uint(gl_VertexID)*2654435761u)%uint(marks));
   mark=texelFetch(sketch,ivec2(i%256,i/256),0);
 }
 uv=mix(mark.xy,clamp(uv,-.2,1.2),start);
 uv+=lift*vec2((roll.x-.5)*.32,.15*roll.z+.035*sin(6.28*mark.x));
 uv+=wind*(paper*.36+toss)*start;
 float alpha=visible*(loose*.62*sin(life*3.14159)+lift*.68)*(1.-transition);
 alpha*=1.-smoothstep(1.,1.14,reach);
 alpha*=smoothstep(.21,.35,uv.y+lift*.3)*(1.-smoothstep(.91,1.,uv.y));
 if(gl_Position.w<=0.)alpha=0.;
 float depart=1.-smoothstep(.025,.42,start);
 alpha=mix(alpha,mark.a*.39*smoothstep(0.,.06,start),depart);
 alpha*=mix(.48,1.,max(wide,smoothstep(.55,1.,start)));

 gl_PointSize=clamp(size.y/715.,.95,2.1)*(1.+1.8*roll.z*roll.z+lift);
 vec3 hue=mix(vec3(.31,.18,.09),sqrt(max(tint.rgb,vec3(0.))),.66);
 if(max(seen.r,max(seen.g,seen.b))>1.38){
   // Keep moonlit dots silver and the string lights amber.
   hue=chapter==4.&&seen.b>seen.r?vec3(.82,.91,1.):vec3(1.,.67,.24);
 }
 hue=mix(hue,mark.z*vec3(1.26,1.,.78),depart);
 if(carry&&gl_Position.w>0.){
   vec2 flow=chapter==5.?paper*.52:chapter==4.?vec2(.19,.09):chapter==3.?vec2(-.035,-.1):-paper*.37;
   vec2 src=dst-flow-.22*(roll.xy-.5);
   vec4 old=textureLod(previous,src,0.);
   float phase=1.-transition-sweep(dst)+.14*(roll.z-.5);
   float t=smoothstep(-.2,.20,phase);
   float sail=4.*t*(1.-t);
   float density=old.a*(1.-smoothstep(.68,1.13,reach))*sail;
   vec2 arc=vec2(.048*sin(roll.z*6.28+dst.y*12.),.025+.061*roll.x);
   vec2 path=mix(src,dst,t)+arc*sail;
   density*=smoothstep(.26,.39,path.y)*(1.-smoothstep(.91,1.,path.y));
   if(old.a>.01)uv=mix(path,uv,smoothstep(.6,1.,t));
   gl_PointSize+=sail*roll.z;
   hue=mix(hue,old.rgb/max(.01,old.a),density*(1.-t));
   alpha=max(alpha*t,density*mix(.31,.59,wide)*(.42+.58*visible));
 }
 gl_Position=vec4(uv*2.-1.,0.,1.);
 pigmentInk=vec4(hue,alpha);
 #endif
}
`;

export const reflection = /* glsl */ `
varying vec3 world,norm;
varying vec4 tint,info;
void main(){
 if(world.z<.025||tint.a==11.)discard;
 vec3 N=normalize(norm);
 float back=max(0.,dot(N,normalize(vec3(-.6,.5,.75))));
 vec3 paint=tint.rgb*(vec3(.22,.14,.25)+vec3(1.,.57,.25)*back);
 if(tint.a==15.||tint.a==3.||tint.a==14.)paint=vec3(5.5,2.5,.74);
 gl_FragColor=vec4(paint,1.);
}
`;

export const veil = /* glsl */ `
varying vec3 world,norm;
varying vec4 tint;
uniform float night;
void main(){
 vec3 n=normalize(norm);
 float edge=pow(1.-abs(dot(n,normalize(cameraPosition-world))),2.);
 float light=.5+.5*abs(dot(n,normalize(vec3(-.4,.8,.35))));
 vec3 color=mix(vec3(.99,.84,.72),vec3(1.42,.72,.45),night);
 gl_FragColor=vec4(color*(.58*light+edge*.82),.165+edge*.52);
}
`;

export const fragmentShader = /* glsl */ `
varying vec3 world,norm;
varying vec4 tint,info;
uniform vec3 sun;
uniform sampler2D shade,floorLight;
uniform vec2 size;
uniform mat4 lightPV,footprint;
uniform sampler2D contact;
float groundShadow(vec3 p){
 vec3 at=(footprint*vec4(p,1.)).xyz*.5+.5;
 float fade=1.-smoothstep(.39,.49,max(abs(at.x-.5),abs(at.y-.5)));
 vec2 mask=textureLod(contact,at.xy,1.9).rg;
 vec2 penumbra=textureLod(contact,at.xy,3.48).rg;
 vec2 density=mix(mask,penumbra,.58);
 float h=(at.z-density.y/max(.001,density.x))*64.;
 return density.x*smoothstep(-.1,.26,h)*(1.-smoothstep(2.8,4.5,h))*fade;
}
uniform float clock,progress,chapter,night,moment,day;
float shadow(vec3 p,float nl){
 vec3 l=(lightPV*vec4(p,1.)).xyz*.5+.5;
 if(max(abs(l.x-.5),abs(l.y-.5))>.498)return .8;
 float resolution=float(textureSize(shade,0).x);
 float r=0.;vec2 xy=l.xy*resolution-.5;
 vec2 a=(floor(xy)+.5)/resolution;
 float z=l.z-(.00017+.00042*(1.-nl));
 vec2 e=vec2(1./resolution,0.);
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
  vec2 k=a+float(i)*e.xy+float(j)*e.yx;
  r+=smoothstep(z-.00026,z+.00026,texture2D(shade,k).x);
 }
 return r/9.;
}
float sat(float v){return clamp(v,0.,1.);}
void main(){
 vec3 p=world;
 vec3 eye=cameraPosition-p;
 float dst=length(eye);
 vec3 E=normalize(eye);
 vec3 N=length(norm)>.13?normalize(norm):normalize(cross(dFdx(p),dFdy(p)));
 if(dot(N,E)<0.)N=-N;
 float kind=tint.w;vec3 col=tint.rgb;
 float nl=max(0.,dot(N,sun));float occ=info.y;
 bool person=info.x>.5;
 bool leaf=kind==1.||kind==9.;
 float ao=person||leaf?(.24+.76*pow(occ,.76)):(.47+.53*occ);
 float sh=mix(shadow(p+N*.017,nl),info.z,person?.12:leaf?.60:.10);
 vec3 fill=mix(vec3(.47,.269,.226),vec3(.60,.71,1.05),N.z*.5+.5);
 vec3 lit=fill*ao*.69+vec3(1.,.675,.45)*(1.44*nl*sh+.07);
 if(leaf)lit+=vec3(.52,.39,.09)*pow(max(0.,dot(-E,sun)),3.)*occ;
 float facing=pow(1.-sat(dot(N,E)),3.);
 float glint=pow(max(0.,dot(normalize(E+sun),N)),kind==6.?64.:22.);
 vec3 rgb=col*lit;
 rgb+=vec3(1.,.79,.49)*glint*sh*(kind==6.?1.45:leaf?.055:.115);
 rgb+=vec3(1.,.63,.37)*facing*ao*(leaf?.065:.105)*(.3+.7*nl);
 float wash=0.;
 if(p.y>-.6&&p.y<3.7&&p.z<5.7){
   vec3 d=p-vec3(mod(p.x+1.39,3.8)+p.x-1.9,2.13,1.8);
   wash=1./(1.+3.*dot(d,d));
 }
 float l=clamp(p.x,-10.3,5.39);
 vec3 r=p-vec3(l,clamp(p.y,-2.69,2.41),3.49);
 if(chapter==0.)rgb+=col*vec3(1.,.621,.344)*(wash*1.48+.92/(1.+dot(r,r))+.185*float(person));
 if(kind==2.){
  float w=sin(p.x*4.+p.y*2.+clock)+.6*cos(p.x*3.-p.y*5.+clock*.8);
  rgb=vec3(.026,.38,.396)*(.95+.22*w)+vec3(1.,.7,.32)*pow(max(.0,w*.64),14.);
 }
 if(kind==3.)rgb=vec3(4.95,2.62,1.25)*(.64+.36*smoothstep(-1.,1.,clock*3.+p.x+7.))*(1.+.09*sin(p.x*24.+clock*2.));
 if(kind==8.)rgb=vec3(2.3,.96,.29);
 if(kind==4.)rgb+=vec3(.017,.077,.087)+vec3(.45,.32,.23)*pow(1.-abs(dot(N,E)),4.);
 if(kind==7.)rgb+=vec3(.24,.172,.12);
 if(kind==5.)rgb=col*.94+vec3(.02,.026,.067);
 if(chapter==1.){
   rgb*=vec3(1.04,1.065,1.04);
   if(p.y<33.&&p.x<8.5){
    vec3 pane=vec3(7.23,mod(p.y-8.9+1.74,3.48)+p.y-1.74,2.4)-p;
    rgb+=col*(vec3(.39,.253,.107)/(.53+dot(pane,pane))+.08);
   }
   if(person&&p.y>38.)rgb+=col*vec3(.21,.17,.14);
 }
 if(chapter==2.||chapter==3.){
  float spec=pow(sat(dot(normalize(E+sun),N)),45.);
  if(person)rgb+=col*vec3(.15,.16,.179)+(.11+.4*facing)*vec3(.34,.34,.41)*smoothstep(.05,.4,dot(col,vec3(.3,.6,.1)))+spec*.46;
  if(chapter==3.)rgb*=vec3(.84,.72,.84);
 }
 if(kind==12.)rgb=vec3(5.2,1.86,.11)*(.06+smoothstep(-.4,.22,sin(clock*8.15+p.x*.03)));
 if(kind==13.)rgb=vec3(1.7,.048,.03);
 if(kind==15.)rgb=vec3(5.94,3.42,1.65);
 if(chapter==4.){
   float R=length(p.xy),rise=pow(sat(N.z),.7);
   float center=1.-smoothstep(1.5,8.5,R);
   vec3 warm=vec3(1.46,.75,.41)*(.28+.7*sat(dot(N,normalize(vec3(-2.,-3.,3.2)))));
   vec3 rim=vec3(.34,.34,1.)*pow(sat(dot(N,normalize(vec3(2.2,2.4,1.)))),1.5);
   vec3 edge=vec3(1.,.48,.21)*pow(sat(dot(N,normalize(vec3(-.2,1.7,1.22)))),2.5);
   vec3 light=(warm+rim+edge*1.28)*(.32+.68*center)+vec3(.08,.069,.18);
   vec3 party=col*(light*(.63+.37*ao)+.065)+facing*(vec3(.198,.13,.11)*(.13+.87*center));
   if(kind==16.||R>15.){
    party=col*vec3(.072,.059,.166)*(.43+.64*rise);
    party+=col*vec3(1.,.43,.154)*.66*exp(-abs(p.x)*.34-max(0.,p.y-7.)*.076);
   }
   if(kind==17.&&abs(p.z)<.04){
    vec2 plank=mat2(.707,.707,-.707,.707)*p.xy;
    float grain=sin(plank.y*138.+2.4*sin(plank.x*4.+plank.y*22.));
    vec2 uv=gl_FragCoord.xy/size;
    float graze=1.-abs(E.z);
    vec2 width=vec2(1.24,2.7)*(1.+graze*1.1)/size;
    vec3 gleam=vec3(0.);
    for(int i=-3;i<=3;i++){
      float t=float(i);
      gleam+=textureLod(floorLight,uv+width*vec2(sin(2.4*t+plank.x*5.),t+.15*grain),1.75).rgb*(4.-abs(t));
    }
    float liquid=smoothstep(1.,2.3,moment)*(1.-smoothstep(9.,10.,moment));
    party*=.78+.03*grain;
    party+=gleam*(.005+.022*graze)*liquid;
   }
   if(kind==17.||abs(p.z)<.14&&R<7.){
    vec2 l=normalize(E.xy+.00001);
    float shone=exp(-length(p.xy-vec2(-.5,1.9)+l*.99)*.7);
    party+=vec3(.82,.36,.15)*shone+.17*vec3(.46,.51,1.)*exp(-length(p.xy-vec2(3.2,-2.))*.61);
    party*=.72+.28*sh;
   }
   if(kind==10.){
    // Light the far side of the sphere. A little earthshine keeps the outline for the cut to the plate.
    float phase=dot(N,normalize(vec3(-.52,.84,-.23)));
    vec3 silver=vec3(1.04,1.29,1.63)*(.76+.34*sat(phase));
    vec3 earthshine=vec3(.027,.019,.074)+vec3(.018,.016,.033)*sat(-phase);
    party=mix(earthshine,silver,smoothstep(-.05,.09,phase));
   }
   if(kind==3.||kind==8.||kind==15.)party=vec3(6.,3.27,1.41);
   if(kind==14.)party=vec3(2.1,1.07,.46)*(.86+.31*sin(clock*3.1+p.y*5.12));
   if(info.w>.62&&info.w<1.&&kind!=14.)party+=vec3(.62,.27,.12);
   if(person&&R<3.5){
    float silk=pow(sat(dot(N,normalize(E+vec3(-.73,.47,.68)))),18.);
    float hem=smoothstep(-.02,.23,p.z);
    vec3 champagne=vec3(1.,.51,.25);
    vec3 lace=vec3(.45,.53,1.);
    party+=col*(.10*champagne+.084*lace);
    party+=facing*(champagne*.27*sat(-N.x)+lace*.17*sat(N.x));
    party+=vec3(1.,.79,.59)*silk*(.024+.15*col.b);
    party*=.61+.39*hem;
   }
   rgb=mix(rgb,party,night);
 }
 if(chapter==5.){
  rgb=rgb*vec3(.89,.94,1.01)+col*vec3(.22,.174,.128)*(.47+.53*ao);
  if(kind==7.)rgb+=vec3(.3,.19,.09);
 }
 if(chapter!=4.){
    float wrap=sat(.55+.45*dot(N,sun));
    float scatter=sat(dot(E,-sun));
    vec3 honey=vec3(1.,.52,.22);
    if(leaf)rgb+=honey*(.08+.6*scatter*scatter)*occ*(.35+.65*facing);
    if(person)rgb+=honey*(.085*col*wrap+.19*facing*wrap);
    if(chapter==0.||chapter==1.||chapter==5.){
      float splash=.5+.5*sin(2.9*p.x+2.56*p.y+.47*sin(.66*clock+p.y)+.77*sin(p.x*5.2-p.y*2.));
      rgb+=honey*col*(.16*splash+.06)*sh*nl;
      rgb*=mix(vec3(.76,.81,.94),vec3(1.035,.98,.92),sh);
    }
 }
 if(!person && !leaf && kind!=15. && kind!=14.){
   rgb*=1.-vec3(.71,.68,.63)*groundShadow(p)*smoothstep(.21,.77,N.z);
 }
 float fog=1.-exp(-.008*max(dst-14.,0.));
 vec3 mist=mix(vec3(.22,.132,.22),vec3(1.04,.538,.455),smoothstep(20.,172.,dst));
 if(chapter==1.||chapter==5.){
    float layers=smoothstep(18.,102.,dst);
    mist=mix(vec3(.32,.48,.62),vec3(1.,.734,.518),layers);
    float raking=1.-smoothstep(-.23,.26,normalize(p-cameraPosition).z);
    fog+=smoothstep(23.,115.,dst)*.21*raking;
    if(kind==5.)rgb*=mix(vec3(.53,.64,.84),vec3(1.12,.98,.78),layers);
 }
 if(chapter==3.) {
    float height=smoothstep(-35.,19.,p.z);
    rgb+=vec3(.23,.077,.052)*smoothstep(30.,114.,dst)*height;
 }
 if(chapter==3.)mist=vec3(.215,.118,.24);
 if(chapter==4.){
   mist=mix(vec3(.326,.137,.166),vec3(.024,.012,.048),night);
   if(kind==10.||kind==14.||kind==15.)fog*=.08;
 }
 rgb=mix(rgb,mist,fog*.79);
 // Paint the moon at the same depth as its patch of sky.
 if(chapter==4.&&kind==10.)dst=147.;
 gl_FragColor=vec4(rgb,dst);
}
`;

export const flat = /* glsl */ `
varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

export const sky = /* glsl */ `
varying vec2 coord;uniform vec3 direction,across,upward;uniform float chapter,night,day;
float star(vec2 p){
 return 1.-smoothstep(.0003,.0023,length(p));
}
void main(){
 vec3 dir=normalize(direction+across*(coord.x-.5)+upward*(coord.y-.5));
 float v=dir.z;
 vec3 c=mix(vec3(1.15,.525,.328),vec3(1.2,.60,.37),smoothstep(-.4,.01,v));
 c=mix(c,vec3(.75,.337,.42),smoothstep(-.04,.18,v));c=mix(c,vec3(.22,.22,.52),smoothstep(.10,.51,v));
 float d=distance(dir,normalize(vec3(.96,-.41,.09)));
 c+=vec3(1.,.43,.16)*(.053/(.045+d*d)+1.8*(1.-smoothstep(.023,.026,d)));
 vec3 daylight=mix(vec3(1.31,1.11,.84),vec3(.32,.68,.96),smoothstep(-.09,.34,v));
 c=mix(c,daylight,day);
 if(chapter!=4.){
   float drift=sin(11.*dir.x+3.*dir.y)+.28*sin(37.*dir.x-25.*dir.y);
   float streak=exp(-45.*abs(v-.15-.019*drift));
   streak+=.31*exp(-37.*abs(v-.255+.024*drift));
   c+=vec3(.35,.26,.18)*streak;
   c+=vec3(.42,.18,.04)*exp(-16.*abs(v));
 }
 float depth=180.;
 if(chapter==4.){
  vec3 dusk=mix(vec3(.157,.044,.074),vec3(.012,.012,.066),smoothstep(.03,.38,v));
  dusk=mix(dusk,vec3(.003,.004,.023),smoothstep(.35,.68,v));
  float moon=distance(dir,normalize(vec3(47.,132.,54.)-cameraPosition));
  vec2 sky=dir.xz-vec2(.32,.265);
  float stars=star(sky-vec2(.054,.039))+.54*star(sky-vec2(.072,.02))+.82*star(sky+vec2(.076,.008));
  stars+=.44*star(sky+vec2(.042,-.051))+.72*star(sky-vec2(.082,-.036));
  dusk+=vec3(.79,.93,1.13)*stars;
  c=mix(c,dusk+vec3(.028,.042,.12)*exp(-19.*moon),night);
  // Keep a pool of indigo around the moon. The rest of the sky is paper.
  depth-=night*33.*(1.-smoothstep(.065,.32,moon));
 }
 gl_FragColor=vec4(c,depth);
}
`;

export const glow = /* glsl */ `
varying vec2 coord;
uniform sampler2D image;
uniform vec2 size;
uniform vec3 direction,across,upward;
uniform mat4 lightPV;
uniform sampler2D shade;
uniform vec3 sun;
uniform float chapter;

// Integrate scattered sunlight along the visible part of the camera ray.
vec3 air(vec3 p){
 if(chapter==3.||chapter==4.)return vec3(0.);
 vec3 ray=normalize(p);
 float span=min(length(p),25.);
 vec3 start=(lightPV*vec4(cameraPosition,1.)).xyz*.5+.5;
 vec3 stepLight=(lightPV*vec4(ray*span,0.)).xyz*.5/14.;
 float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
 float scatter=0.;
 for(int i=0;i<14;i++){
   vec3 spot=start+(float(i)+jitter)*stepLight;
   float inside=1.-smoothstep(.44,.50,max(abs(spot.x-.5),abs(spot.y-.5)));
   scatter+=inside*step(spot.z,texture2D(shade,spot.xy).x);
 }
 float forward=pow(max(0.,dot(ray,sun)),4.);
 float strength=chapter==0.?1.36:chapter==5.?.8:1.04;
 return vec3(1.,.594,.286)*strength*scatter*span*(.00029+.00163*forward);
}
vec3 point(vec2 uv){
 vec3 ray=direction+across*(uv.x-.5)+upward*(uv.y-.5);
 return normalize(ray)*textureLod(image,uv,0.).a;
}
vec3 slope(vec3 center,vec2 stepUV){
 vec3 a=point(coord+stepUV)-center,b=center-point(coord-stepUV);
 return dot(a,a)<dot(b,b)?a:b;
}
void main(){
 vec2 px=1./size;
 vec3 P=point(coord);
 vec3 N=normalize(cross(slope(P,vec2(px.x,0.)),slope(P,vec2(0.,px.y))));
 float radius=clamp(length(P)*.025,.19,.72);
 vec2 stepUV=px*clamp(radius*size.y/(length(P)*length(upward)),5.,45.);
 float ao=0.;
 vec2 d=vec2(.83,.56);
 if(length(P)<33.)for(int i=0;i<12;i++){
    d=mat2(-.737,.675,-.675,-.737)*d;
    vec3 delta=point(coord+d*(float(i)+.75)/12.*stepUV)-P;
    float dist=length(delta);
    ao+=max(0.,dot(N,delta)/max(.001,dist)-.13)*(1.-smoothstep(.12,1.52,dist/radius));
 }
 vec3 c=vec3(0.);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
   vec3 r=textureLod(image,coord+vec2(float(x),float(y))*2.4*px,1.).rgb;
   c+=max(r-.8,vec3(0.));
 }
 gl_FragColor=vec4(c/9.+air(P),clamp(ao*.14,0.,.63)*(1.-smoothstep(12.,33.,length(P))));
}
`;

export const finish = /* glsl */ `
varying vec2 coord;
uniform vec2 size;
uniform sampler2D image,soft;
uniform float progress,focus,chapter,night,closing,transition;
${stroke}
float grain(vec2 a){vec3 p=fract(a.xyx*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float value(vec3 c){return dot(c,vec3(.28,.58,.14));}
float line(vec4 c, vec2 offset){
 vec4 n=texture2D(image,coord+offset/size);
 return min(.92,abs(n.a-c.a)*8./max(c.a,1.)+abs(value(n.rgb)-value(c.rgb))*1.15);
}
vec3 film(vec3 x){return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
 vec2 uv=coord;vec4 base=texture2D(image,uv);
 vec2 p=uv-.5;
 float g=grain(gl_FragCoord.xy);
 float H=size.y;float A=size.x/H;
 float blur=clamp(abs(base.a-focus)/max(.6,base.a)*mix(5.25,2.6,smoothstep(8.,33.,focus)),0.,8.)*(H/770.);
 blur*=1.+.83*night*(1.-smoothstep(5.,11.,focus));
 blur*=.32+.68*smoothstep(.04,.31,progress);
 float level=clamp(log2(max(1.,blur*.52)),0.,2.55);
 vec3 c=textureLod(image,uv,level).rgb;
 vec2 d=vec2(1.,0.);float w=1.;
 for(int i=0;i<16;i++){
  d=mat2(-.737,.675,-.675,-.737)*d;
  vec4 sample4=textureLod(image,uv+d*sqrt((float(i)+1.)/16.)*(blur+.5)/size,level);
  float gap=abs(base.a-sample4.a)/max(.5,min(base.a,sample4.a));
  float q=1.-.9*smoothstep(.15,.75,gap)*(1.-smoothstep(.9,3.1,blur));
  float hot=smoothstep(.77,3.7,sample4.r)*smoothstep(.6,4.,blur);
  q*=1.+1.24*hot;
  c+=sample4.rgb*q;w+=q;
 }
 c/=w;
 // Blend several radii so each lantern has one soft halo as it moves.
 vec3 light=textureLod(soft,uv,1.).rgb*.29 + textureLod(soft,uv,2.2).rgb*.39 + textureLod(soft,uv,3.6).rgb*.32;
 float occlusion=texture2D(soft,uv).a*.4;
 vec2 spread=vec2(2.35,1.1)/size;
 occlusion+=.15*(texture2D(soft,uv+spread).a+texture2D(soft,uv-spread).a+
   texture2D(soft,uv+vec2(spread.y,-spread.x)).a+texture2D(soft,uv-vec2(spread.y,-spread.x)).a);
 c*=1.-occlusion*vec3(.87,.94,.99);
 c+=light*(.82+.42*night);
 if(chapter==4.){
   c+=vec3(.006,.003,.009)*night*(.5+uv.y);
 }
 c*=1.02-.56*dot(p,p);
 c=pow(film(c*.76),vec3(.5));
 c=mix(vec3(value(c)),c,1.066);
 c=c*vec3(1.016,.981,1.008)+vec3(.012,.002,.024);
 float density=1.-smoothstep(.06,.68,value(c));
 c=mix(c,c*vec3(.83,.90,1.04)+vec3(.006,.009,.022),density);
 c+=vec3(.032,.012,-.022)*smoothstep(.46,.96,value(c));

 // Paint the nearby forms first. Let the distant ones break up into ink.
 float narrow=1.-smoothstep(.62,1.36,A);
 vec2 centre=vec2(.5,.62-.02*narrow);
 vec2 offset=(uv-centre)*vec2(mix(2.53,1.88,narrow),2.76);
 float edge=line(base,vec2(.96,.2))+line(base,vec2(-.66,-.83))+line(base,vec2(.12,1.1));
 float pencil=clamp(edge*.62,0.,1.);
 float ink=1.-value(c);
 float farAway=smoothstep(1.04,2.55,base.a/max(.4,focus));
 float nearby=1.-smoothstep(.28,.73,base.a/max(.4,focus));
 float brush=.034*sin(uv.x*29.+uv.y*4.+sin(uv.y*23.))+.036*cos(uv.x*11.-uv.y*26.)+.024*sin(uv.x*55.-uv.y*37.);
 float fleck=grain(floor(gl_FragCoord.xy*.51));
 float distanceToRim=length(offset)+brush+.25*farAway+.24*nearby-.16*pencil;
 float fill=1.-smoothstep(.47,1.06,distanceToRim+.13*(fleck-.5));
 fill*=1.-smoothstep(149.,179.,base.a);
 float fringe=4.*fill*(1.-fill);
 float hatch=smoothstep(.7,.94,.5+.5*sin(dot(gl_FragCoord.xy,vec2(1.11,1.39))+2.*fleck));
 float entrance=smoothstep(.002,.29,progress)*(1.-closing);
 float dotInk=(.25+.75*ink)*step(1.-fill*.6,g);
 float alpha=mix(fill, dotInk,fringe*.50);
 alpha=max(alpha,pencil*(1.-smoothstep(.67,1.26,distanceToRim))*.54);
 float print=clamp(pencil+.18*ink*hatch+.66*step(1.-ink*ink*.3,g),0.,1.);
 float vivid=smoothstep(.13,.81,fill)*entrance;
 vec3 sepia=mix(vec3(.36,.215,.12),c,.35);
 vec3 paint=mix(sepia,c,vivid);
 alpha=mix(fill*print,alpha,entrance)*smoothstep(.083,.26,progress)*(1.-closing);
 alpha*=smoothstep(.225,.36,uv.y)*(1.-smoothstep(.93,1.,uv.y));
 alpha*=smoothstep(.0,.105,uv.x)*(1.-smoothstep(.895,1.,uv.x));
 vec4 wash=vec4((paint+(g-.5)*.018)*alpha,alpha);
 if(carry){
   vec4 old=texture2D(previous,uv);
   float phase=1.-transition-sweep(uv)+.08*(fleck-.5)+.042*(g-.5);
   float erase=1.-smoothstep(-.19,.04,phase);
   float draw=smoothstep(-.04,.19,phase);
   float trace=1.-smoothstep(.025,.18,abs(phase));
   vec4 outline=vec4(sepia,1.)*fill*(.45*pencil+.39*print);
   wash=old*erase+wash*draw+outline*trace*(1.-erase-draw);
 }else if(transition>0.)wash=mix(wash,texture2D(previous,uv),transition);
 gl_FragColor=wash;
}
`;

export const ink = /* glsl */ `
varying vec4 pigmentInk;
void main(){
 float drop=1.-smoothstep(.16,.50,length(gl_PointCoord-.5));
 gl_FragColor=vec4(pigmentInk.rgb,pigmentInk.a*drop);
}
`;
