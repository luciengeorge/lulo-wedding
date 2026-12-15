export const vertexShader = /* glsl */ `
attribute vec4 pigment,meta;
varying vec4 tint,info;
varying vec3 world,norm;
uniform highp sampler2D poses;
uniform float clock,pose,moment,chapter;
void main(){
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
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`;

export const fragmentShader = /* glsl */ `
varying vec3 world,norm;
varying vec4 tint,info;
uniform vec3 sun;
uniform sampler2D shade;
uniform mat4 lightPV;
uniform float clock,progress,chapter,night,moment,day;
float shadow(vec3 p,float nl){
 vec3 l=(lightPV*vec4(p,1.)).xyz*.5+.5;
 if(max(abs(l.x-.5),abs(l.y-.5))>.498)return .8;
 float resolution=float(textureSize(shade,0).x);
 float r=0.;vec2 xy=l.xy*resolution-.5;vec2 uv=fract(xy);
 vec2 a=(floor(xy)+.5)/resolution;
 float z=l.z-(.00017+.00042*(1.-nl));
 vec2 e=vec2(1./resolution,0.);
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
  vec2 k=a+float(i)*e.xy+float(j)*e.yx;
  r+=step(z,texture2D(shade,k).x);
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
 if(kind==11.){
   float dots=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
   if(dots>.224+.45*pow(1.-sat(dot(N,E)),3.))discard;
 }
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
   if(kind==17.||abs(p.z)<.14&&R<7.){
    vec2 l=normalize(E.xy+.00001);
    float shone=exp(-length(p.xy-vec2(-.5,1.9)+l*.99)*.7);
    party+=vec3(.82,.36,.15)*shone+.17*vec3(.46,.51,1.)*exp(-length(p.xy-vec2(3.2,-2.))*.61);
    party*=.72+.28*sh;
   }
   if(kind==10.)party=vec3(4.,2.8,1.88);
   if(kind==3.||kind==8.||kind==15.)party=vec3(6.,3.27,1.41);
   if(kind==14.)party=vec3(2.1,1.07,.46)*(.86+.31*sin(clock*3.1+p.y*5.12));
   if(info.w>.62&&info.w<1.&&kind!=14.)party+=vec3(.62,.27,.12);
   rgb=mix(rgb,party,night);
 }
 if(chapter==5.){
  rgb=rgb*vec3(.89,.94,1.01)+col*vec3(.22,.174,.128)*(.47+.53*ao);
  if(kind==7.)rgb+=vec3(.3,.19,.09);
 }
 float fog=1.-exp(-.008*max(dst-14.,0.));
 vec3 mist=mix(vec3(.22,.132,.22),vec3(1.04,.538,.455),smoothstep(20.,172.,dst));
 if(chapter==1.||chapter==5.)mist=mix(vec3(.39,.44,.49),vec3(.89,.79,.64),smoothstep(30.,131.,dst));
 if(chapter==3.)mist=vec3(.215,.118,.24);
 if(chapter==4.){
   mist=mix(vec3(.326,.137,.166),vec3(.024,.012,.048),night);
   if(kind==10.||kind==14.||kind==15.)fog*=.08;
 }
 rgb=mix(rgb,mist,fog*.79);
 gl_FragColor=vec4(rgb,dst);
}
`;

export const flat = /* glsl */ `
varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

export const sky = /* glsl */ `
varying vec2 coord;uniform vec3 direction,across,upward;uniform float chapter,night,day;
void main(){
 vec3 dir=normalize(direction+across*(coord.x-.5)+upward*(coord.y-.5));
 float v=dir.z;
 vec3 c=mix(vec3(1.15,.525,.328),vec3(1.2,.60,.37),smoothstep(-.4,.01,v));
 c=mix(c,vec3(.75,.337,.42),smoothstep(-.04,.18,v));c=mix(c,vec3(.22,.22,.52),smoothstep(.10,.51,v));
 float d=distance(dir,normalize(vec3(.96,-.41,.09)));
 c+=vec3(1.,.43,.16)*(.053/(.045+d*d)+1.8*(1.-smoothstep(.023,.026,d)));
 vec3 daylight=mix(vec3(1.31,1.11,.84),vec3(.32,.68,.96),smoothstep(-.09,.34,v));
 c=mix(c,daylight,day);
 if(chapter==4.){
  vec3 dusk=mix(vec3(.157,.044,.074),vec3(.012,.012,.066),smoothstep(.03,.38,v));
  dusk=mix(dusk,vec3(.003,.004,.023),smoothstep(.35,.68,v));
  float moon=distance(dir,normalize(vec3(47.,132.,54.)-cameraPosition));
  c=mix(c,dusk+vec3(.087,.054,.041)*exp(-17.*moon),night);
 }
 gl_FragColor=vec4(c,180.);
}
`;

export const glow = /* glsl */ `
varying vec2 coord;uniform sampler2D image;uniform vec2 size;
void main(){vec3 c=vec3(0.);for(int x=-2;x<=2;x++)for(int y=-2;y<=2;y++){
 vec3 r=texture2D(image,coord+vec2(float(x),float(y))*1.92/size).rgb;
 c+=max(r-.875,vec3(0.));}gl_FragColor=vec4(c*.04,1.);
}
`;

export const finish = /* glsl */ `
varying vec2 coord;
uniform vec2 size;
uniform sampler2D image,soft;
uniform float progress,focus,clock,chapter,night,closing,transition;uniform sampler2D previous;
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
 float blur=clamp(abs(base.a-focus)/max(.6,base.a)*mix(3.5,2.2,smoothstep(12.,37.,focus)),0.,6.)*(H/740.);
 blur*=.32+.68*smoothstep(.04,.31,progress);
 vec3 c=base.rgb;
 vec2 d=vec2(1.,0.);float w=1.;
 for(int i=0;i<13;i++){
  d=mat2(-.737,.675,-.675,-.737)*d;
  vec4 sample4=texture2D(image,uv+d*sqrt((float(i)+1.)/13.)*(blur+.55)/size);
  float q=mix(1.,.04,smoothstep(.6,1.3,base.a/sample4.a)*smoothstep(.0,.47,1.-sample4.a/base.a)*(1.-smoothstep(.7,3.,blur)));
  c+=sample4.rgb*q;w+=q;
 }
 c/=w;
 vec3 light=vec3(0.);
 for(int i=0;i<10;i++){
  d=mat2(-.737,.675,-.675,-.737)*d;light+=texture2D(soft,uv+d*(float(i)*2.65+.6)/size).rgb;
 }
 c+=light*(.071+.05*night);
 c*=1.02-.56*dot(p,p);
 c=pow(film(c*.76),vec3(.5));
 c=mix(vec3(value(c)),c,1.066);
 c=c*vec3(1.016,.972,1.008)+vec3(.012,.002,.024);
 if(progress<.52){
   float edge=line(base,vec2(.96,.2))+line(base,vec2(-.66,-.83))+line(base,vec2(.12,1.1));
   float r=grain(floor(gl_FragCoord.xy*.49));
   vec3 paper=vec3(.977,.951,.899)+.012*(g-.5)+.008*(r-.5);
   float dark=clamp(1.03-value(c),0.,1.);
   float hatch=smoothstep(.7,.95,.5+.5*sin(dot(gl_FragCoord.xy,vec2(1.11,1.39))+2.*r));
   float stipple=step(1.-dark*dark*.19,g);
   float ink=clamp(edge*.42+dark*(.078+.18*hatch)+stipple*.34,0.,1.);
   float alive=1.-smoothstep(20.,51.,base.a-focus);
   vec2 zone=vec2((uv.x-.5)*mix(1.24,1.65,smoothstep(.8,2.,A)),(uv.y-.249)*2.78);
   float mask=1.-smoothstep(.53,1.03,length(zone)+.064*(r-.5));
   float hand=smoothstep(.046,.22,progress);
   mask*=smoothstep(.059,.166,uv.y)*(1.-smoothstep(.424,.493,uv.y));
   mask=mix(mask,1.,hand);
   vec3 pencil=mix(paper,vec3(.338,.236,.158),ink*alive*mask);
   pencil=mix(pencil,c,mask*alive*(.026+.25*hand));
   float flow=length(vec2((uv.x-.47)*.76,uv.y-.36))+.09*sin(uv.x*9.+uv.y*7.)+.026*(r-.5);
   flow+=.043*sin(uv.x*13.+uv.y*4.)+.032*cos(uv.y*18.-uv.x*10.)+.017*sin(49.*uv.y+uv.x*31.);
   float reveal=smoothstep(.042,.218,progress-flow*.184);
   pencil+=vec3(.18,.088,.022)*smoothstep(1.1,2.8,base.r)*hand;
   c=mix(pencil,c,reveal);
 }
 if(closing>.0){
   float edge=line(base,vec2(.96,.2))+line(base,vec2(-.66,-.83))+line(base,vec2(.12,1.1));
   float r=grain(floor(gl_FragCoord.xy*.49));
   vec3 paper=vec3(.977,.951,.899)+.013*(g-.5)+.008*(r-.5);
   float dark=clamp(1.03-value(c),0.,1.);
   float hatch=smoothstep(.7,.95,.5+.5*sin(dot(gl_FragCoord.xy,vec2(1.11,1.39))+2.*r));
   float ink=clamp(edge*.5+dark*(.11+.22*hatch)+step(1.-dark*dark*.16,g)*.34,0.,1.);
   float wash=smoothstep(0.,.75,closing-.23+.54*length(p)+.014*(g-.5));
   float fade=1.-smoothstep(.24,.70,length(p)); vec3 drawn=mix(paper,vec3(.32,.174,.104),fade*ink);
   c=mix(c,mix(drawn,c,.127*fade),wash);
 }
 if(transition>0.){
   vec3 old=texture2D(previous,uv).rgb;
   c=mix(c,old,transition)+vec3(.066,.029,.012)*sin(transition*3.14159);
 }
 gl_FragColor=vec4(c+(g-.5)*.012,1.);
}
`;
