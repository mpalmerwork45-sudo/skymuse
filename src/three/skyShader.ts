import * as THREE from 'three';
import { LINE_MIN_POWER, LINE_STEPS_PER_OCTAVE, LINE_ROWS } from '../science/absorption';
import type { WorldSpec } from '../science/worlds';
import type { SkyState } from '../science/atmosphere';
import type { TransportResult } from '../science/transport';
import type { AstronomyState } from '../science/astronomy';
import { BANDS, BAND_RGB, reflectance } from '../science/spectrum';
import { atmosphereGeometry, densities, direction, DEG } from '../science/geometry';
import { logDensityGradient } from '../science/vertical';
import { SOLAR_LIMB } from '../science/disc';
import { ROD_WEIGHT } from '../science/vision';
import { companionShadow } from '../science/lighting';

export const fullScreenVertex=`varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
export const projectionGLSL=`
const float PI=3.141592653589793;
uniform vec2 uResolution;
uniform vec3 uForward,uRight,uUp;
uniform float uFov,uYaw;
uniform bool uFisheye;
vec3 rayDirection(vec2 uv){
 vec2 p=uv*2.-1.;
 if(uFisheye){p*=uResolution/min(uResolution.x,uResolution.y)/.86;
  float theta=length(p)*PI*.5,az=atan(p.x,p.y)+uYaw;
  return vec3(sin(theta)*sin(az),cos(theta),-sin(theta)*cos(az));}
 p.x*=uResolution.x/uResolution.y;
 return normalize(uForward+(uRight*p.x+uUp*p.y)*tan(uFov*.5));
}
float fisheyeMask(vec2 uv){return uFisheye?step(length((uv*2.-1.)*uResolution/min(uResolution.x,uResolution.y)/.86),1.):1.;}
`;
// The fourth spectral component is scotopic luminance until final output.
// CIE 191 supplies the field-dependent luminance weighting. The chromatic
// fade and retention of bright resolved sources are display approximations.
export const visionGLSL=`
uniform float uNight;
vec3 nightVision(vec4 signal,float rods) {
 if(rods<=0.)return signal.rgb;
 float y=dot(signal.rgb,vec3(.2126,.7152,.0722));
 float m=1.-rods,k=rods*(683./1700.);
 float mesopic=(m*y+k*signal.a)/(m+k);
 return vec3(mesopic)+m*(signal.rgb-vec3(y));
}
`;
const fragment=`precision highp float;
varying vec2 vUv;
${projectionGLSL}
${visionGLSL}
uniform sampler2D uNightSky;
uniform vec2 uNightSize;
uniform sampler2D uSky,uColumns,uSpectral,uBodyReflectance,uLineDepth;
uniform sampler2D uRefractionForward,uRefractionInverse;
uniform vec2 uRefractionMin;
uniform float uRefractionSize,uRefractionGain,uRefractionGradient;
uniform float uSkyWidth,uSkyHeight,uSunRadius,uRadius,uHeight,uTemperature;
uniform vec3 uSun;
uniform vec4 uGroundDiffuse;
uniform vec4 uProfiles;
uniform vec3 uGasProfile;
uniform vec2 uGaussianPeak;
uniform bool uTerrain,uRings,uFullAzimuth,uSolarLimb,uTransit,uTotality;
uniform int uGroundLightCount;
uniform vec4 uGroundLights[13];
uniform vec4 uGroundLighting[13];
uniform vec3 uRingNormal,uRingOrigin;
uniform int uBodyCount;
uniform vec4 uBodies[12];
uniform float uBodyShadow[12];
float sq(float x){return x*x;}
vec2 horizontal(vec3 d){float l=length(d.xz);return l>1e-8?d.xz/l:vec2(1.,0.);}
float escapedRay(vec3 apparent,out vec3 geometric,out vec3 offset){
 float e=asin(clamp(apparent.y,-1.,1.));
 float t=sqrt(clamp((e-uRefractionMin.x)/(PI*.5-uRefractionMin.x),0.,1.));
 vec4 path=texture2D(uRefractionForward,vec2((t*(uRefractionSize-1.)+.5)/uRefractionSize,.5));
 vec2 h=horizontal(apparent);geometric=vec3(h.x*cos(path.r),sin(path.r),h.y*cos(path.r));
 offset=vec3(h.x*path.g,path.b,h.y*path.g);
 return e>=uRefractionMin.x?path.a:0.;
}
vec4 apparentSource(vec3 geometric){
 float e=asin(clamp(geometric.y,-1.,1.));
 if(e<uRefractionMin.y)return vec4(geometric,0.);
 float t=sqrt(clamp((e-uRefractionMin.y)/(PI*.5-uRefractionMin.y),0.,1.));
 vec4 path=texture2D(uRefractionInverse,vec2((t*(uRefractionSize-1.)+.5)/uRefractionSize,.5));
 vec2 h=horizontal(geometric);
 return vec4(h.x*cos(path.r),sin(path.r),h.y*cos(path.r),path.b>.5?path.g:0.);
}
vec2 skyUV(vec3 d){
 float az=atan(d.x,-d.z),sunAz=atan(uSun.x,-uSun.z);
 float relative=mod(az-sunAz+2.*PI,2.*PI);
 float coordinate=uFullAzimuth?relative/(2.*PI):min(relative,2.*PI-relative)/PI;
 float h=sqrt(max(0.,asin(clamp(d.y,-1.,1.)))/(PI*.5));
 return vec2((coordinate*(uSkyWidth-1.)+.5)/uSkyWidth,(h*(uSkyHeight-1.)+.5)/uSkyHeight);
}
struct Path {vec4 cols;float pairs;};
Path column(vec3 d){
 float h=sqrt(max(0.,asin(clamp(d.y,-1.,1.)))/(PI*.5));
 float x=(h*(uSkyHeight-1.)+.5)/uSkyHeight;
 return Path(texture2D(uColumns,vec2(x,.25)),texture2D(uColumns,vec2(x,.75)).r);
}
float transmission(float x,Path path){
 vec4 ext=texture2D(uSpectral,vec2(x,.125));
 float pairs=texture2D(uSpectral,vec2(x,.875)).x*path.pairs;
 float m=path.cols.x*exp2(${-LINE_MIN_POWER}.);
 float row=log2(max(m,1.))*${LINE_STEPS_PER_OCTAVE}.;
 float lines=texture2D(uLineDepth,vec2(x,(row+.5)/${LINE_ROWS}.)).r*min(1.,m);
 return exp(-dot(ext,path.cols)-pairs-lines);
}
vec4 spectralLight(Path cols,bool disc,float mu,bool unresolvedTransit){
 vec4 c=vec4(0.);
 for(int i=0;i<48;i++){
  float x=(float(i)+.5)/48.;
  vec4 light=texture2D(uSpectral,vec2(x,disc?.625:.375));
  vec4 params=texture2D(uSpectral,vec2(x,.875));
  if(unresolvedTransit)light*=params.b;
  else if(disc&&uSolarLimb&&mu>=0.)light*=(1.+.5*params.g)*pow(mu,params.g);
  c+=light*transmission(x,cols);
 }return c*uRefractionGain;
}
float angle(vec3 a,vec3 b){return atan(length(cross(a,b)),dot(a,b));}
vec4 reflectedBody(Path cols,int body){
 vec4 c=vec4(0.);
 for(int i=0;i<48;i++){
  float x=(float(i)+.5)/48.;
  vec4 light=texture2D(uSpectral,vec2(x,.375));
  float rho=texture2D(uBodyReflectance,vec2(x,(float(body)+.5)/12.)).r;
  c+=light*rho*transmission(x,cols);
 }return c*uRefractionGain;
}
float coverage(float separation,float radius,float pixel){
 // Small objects use a unit-integral Gaussian PSF, preserving total angular flux.
 if(radius<pixel*.75){float sigma=pixel*.55;return sq(radius)/(2.*sq(sigma))*exp(-.5*sq(separation/sigma));}
 return 1.-smoothstep(radius-pixel*.5,radius+pixel*.5,separation);
}
float sphere(vec3 relative,vec3 d,float radius){
 float b=dot(relative,d),perp=length(cross(relative,d));
 if(perp>=radius)return -1.;
 float q=sqrt(max(0.,radius*radius-perp*perp));
 float t=-b-q;return t>0.?t:(-b+q>0.?-b+q:-1.);
}
// Sample the intersection of a pixel with the exposed photosphere. This
// avoids multiplying unrelated coverage estimates at a pair of close rims.
vec2 crescent(vec3 ray,vec3 dx,vec3 dy,vec3 offset){
 float exposed=0.,cosine=0.;
 for(int j=0;j<8;j++)for(int k=0;k<8;k++){
  vec3 d=normalize(ray+dx*((float(j)+.5)/8.-.5)+dy*((float(k)+.5)/8.-.5));
  float r=length(cross(d,uSun))/sin(uSunRadius);
  if(r>=1.)continue;
  bool blocked=false;
  for(int i=0;i<12;i++){
   if(i>=uBodyCount)break;
   vec3 p=uBodies[i].xyz-offset;
   if(dot(p,d)>0.&&length(cross(p,d))<uBodies[i].w){blocked=true;break;}
  }
  if(!blocked){exposed+=1.;cosine+=sqrt(1.-r*r);}
 }
 return vec2(exposed/64.,cosine/max(1.,exposed));
}
// Solar white-light corona. Use November & Koutchmy in the measured inner
// region, blending into the Baumbach K + F profile beyond it.
float corona(float r) {
 float inner=3.670/pow(r,18.)+1.939/pow(r,7.8)+.0551/pow(r,2.5);
 float outer=2.565/pow(r,17.)+1.425/pow(r,7.)+.0532/pow(r,2.5);
 return 1e-6*mix(inner,outer,smoothstep(1.5,1.7,r))*(1.-smoothstep(8.,15.,r));
}
float terrainHeight(vec2 p){
 if(!uTerrain)return 0.;
 float taper=1.-exp(-dot(p,p)/.03);
 return taper*(.012*sin(p.x*4.1)*sin(p.y*3.2)+.004*sin(p.x*19.2+p.y*7.1));
}
// Height and horizontal gradient of the same surface. Grazing rays
// need the local slope: using only a global slope bound can stall at a
// near miss and let light leak through a more distant hillside.
vec3 surfaceShape(vec2 p){
 float r2=dot(p,p),s=sqrt(max(.001,uRadius*uRadius-r2));
 vec3 shape=vec3(-r2/(uRadius+s),-p/s);
 if(!uTerrain)return shape;
 float x=p.x*4.1,z=p.y*3.2,q=dot(p,vec2(19.2,7.1));
 float sx=sin(x),sz=sin(z),env=exp(-r2/.03);
 float wave=.012*sx*sz+.004*sin(q);
 vec2 grad=.012*vec2(4.1*cos(x)*sz,3.2*sx*cos(z))+.004*cos(q)*vec2(19.2,7.1);
 return shape+vec3((1.-env)*wave,(1.-env)*grad+wave*(2./.03)*env*p);
}
float surfaceY(vec2 p){float r2=dot(p,p);return -r2/(uRadius+sqrt(max(0.,uRadius*uRadius-r2)))+terrainHeight(p);}
vec3 bendOffset(vec3 ray,float distance){
 vec3 acceleration=vec3(0.,uRefractionGradient,0.)-ray*(uRefractionGradient*ray.y);
 return ray*distance+.5*acceleration*distance*distance;
}
vec3 rayPoint(vec3 ray,float distance){return vec3(0.,uHeight,0.)+bendOffset(ray,distance);}
float terrainHit(vec3 ray,float escaped){
 // Local quadratic ray/sphere geometry is accurate over the terrain's 35 km
 // extent. Atmospheric and celestial paths use the full spherical integrator.
 float a=.5*(1./uRadius+uRefractionGradient)*(1.-ray.y*ray.y),b=ray.y;
 float dis=b*b-4.*a*uHeight,base=-1.;
 if(abs(a)<1e-12){if(b<0.)base=-uHeight/b;}
 else if(dis>=0.){
  float q=-.5*(b+(b>=0.?1.:-1.)*sqrt(dis));
  float t1=q/a,t2=abs(q)>1e-20?uHeight/q:-1.;
  if(t1>0.)base=t1;if(t2>0.&&(base<0.||t2<base))base=t2;
 }
 // A dense surface layer (especially Venus) can bend a grazing ray
 // downward. The local parabola then also predicts a spurious second
 // crossing thousands of km away, even on an escaping sky ray.
 // Only the spherical trace can decide whether that ray returns.
 if(escaped>.5||base>35.)base=-1.;
 if(!uTerrain)return base;
 if(ray.y>.08&&base<0.)return -1.;
 vec3 acceleration=vec3(0.,uRefractionGradient,0.)-ray*(uRefractionGradient*ray.y);
 float t=0.;
 for(int j=0;j<144;j++){
  vec3 v=ray+acceleration*t,p=vec3(0.,uHeight,0.)+t*(ray+.5*t*acceleration);
  vec3 shape=surfaceShape(p.xz);
  float h=p.y-shape.x;
  if(h<.000002)return t;
  // The terrain cannot rise by more than 16 m above the reference
  // surface. An outward, escaping ray above it has cleared the hills.
  if(escaped>.5&&p.y>.016&&v.y>=0.)return -1.;
  float slope=v.y-dot(shape.yz,v.xz);
  // Bound the curvature of the sine terms by 2.01 per km. The near
  // taper contributes at most 2.4 per km, negligible past 0.6 km.
  // Step to the first zero of h + slope*s - curvature*s²/2.
  float curvature=(dot(p.xz,p.xz)<.36?4.6:2.15)*max(1.,dot(v,v))+2.*abs(uRefractionGradient);
  float root=sqrt(slope*slope+2.*curvature*h);
  float advance=slope<0.?2.*h/(root-slope):(slope+root)/curvature;
  t+=clamp(.98*advance,.00001,.5);
  if(t>35.)break;
 }return base;
}
float terrainShadow(vec3 p,vec3 light){
 if(light.y<-.1)return 0.;
 float t=.002;
 for(int j=0;j<24;j++){
  vec3 q=p+bendOffset(light,t);
  if(q.y<surfaceY(q.xz))return 0.;
  t+=.005*pow(1.45,float(j));
 }return 1.;
}
Path foregroundColumn(vec3 ray,float distance){
 vec4 c=vec4(0.);float pairs=0.;
 for(int j=0;j<24;j++){
  float a=distance*sq(float(j)/24.),b=distance*sq(float(j+1)/24.);
  vec3 p=rayPoint(ray,(a+b)*.5);
  // Rationalise the radial height correction to retain metre-scale offsets.
  float r=uRadius+p.y,xz2=dot(p.xz,p.xz);
  float h=max(0.,p.y+xz2/(sqrt(r*r+xz2)+r));
  // Nearby terrain uses the terrestrial lapse rate or the local
  // logarithmic density gradient. The Venus terrain is only metres high.
  float gas=uGasProfile.z>0.?pow(max(0.,1.-6.5*h/288.15),34.163195/6.5-1.):exp(h*uGasProfile.z);
  pairs+=(b-a)*gas*gas*uGasProfile.y;
  c+=(b-a)*vec4(gas*uGasProfile.x,exp(-h/uProfiles.y)/uProfiles.y,
    uGaussianPeak.x*exp(-.5*sq((h-25.)/8.)),
    uGaussianPeak.y*exp(-.5*sq((h-uProfiles.z)/uProfiles.w)));
 }return Path(c,pairs);
}
vec3 lightCap(vec3 centre,float radius,int i,int n){
 float pair=floor(float(i)*.5);
 float c=1.-(1.-cos(radius))*(pair+.5)/(float(n)*.5),ss=sqrt(max(0.,1.-c*c));
 vec3 a=normalize(cross(abs(centre.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),centre)),b=cross(centre,a);
 float phi=pair*2.39996323+mod(float(i),2.)*PI;
 return c*centre+ss*(cos(phi)*a+sin(phi)*b);
}
vec3 capSample(int i,int n){return lightCap(uSun,uSunRadius,i,n);}
float bodyLighting(vec3 point,vec3 normal,int self){
 float light=0.;
 for(int i=0;i<16;i++){
  vec3 d=capSample(i,16);
  float shadow=sphere(point-uRingOrigin,d,uRadius)>0.?0.:1.;
  for(int j=0;j<12;j++){
   if(j>=uBodyCount)break;
   if(j!=self&&sphere(point-uBodies[j].xyz,d,uBodies[j].w)>0.)shadow=0.;
  }
  light+=max(0.,dot(normal,d))*shadow;
 }return light/16.*2./(1.+cos(uSunRadius));
}
vec2 ringBand(float r){
 if(r<74658.||r>136775.)return vec2(0.);
 if(r>=117580.&&r<122170.)return vec2(.08,.35);
 if(r>=133410.&&r<133740.)return vec2(0.);
 if(r>=136480.&&r<136520.)return vec2(0.);
 if(r<92000.)return vec2(.15,.3);
 if(r<117580.)return vec2(1.5,.65);
 return vec2(.5,.55);
}
void main(){
 if(fisheyeMask(vUv)<.5){gl_FragColor=vec4(0.,0.,0.,1.);return;}
 vec3 ray=rayDirection(vUv);vec4 sky=texture2D(uSky,skyUV(ray));
 vec3 geometric,offset;float visible=escapedRay(ray,geometric,offset);
 Path cols=column(ray);vec3 dx=dFdx(geometric),dy=dFdy(geometric);float pixel=sqrt(length(cross(dx,dy)));
 float hit=terrainHit(ray,visible),opacity=0.;
 vec4 light=sky;
 if(hit>=0.){
  vec3 p=rayPoint(ray,hit);
  vec2 gradient=surfaceShape(p.xz).yz;
  vec3 normal=normalize(vec3(-gradient.x,1.,-gradient.y));
  float diffuseFactor=.5*(1.+normal.y);vec4 direct=vec4(0.);
  for(int l=0;l<13;l++){
   if(l>=uGroundLightCount)break;
   if(max(max(uGroundLighting[l].r,uGroundLighting[l].g),uGroundLighting[l].b)<=0.)continue;
   float beam=0.,flatBeam=0.;
   int samples=l==0?16:4;
   for(int i=0;i<16;i++){if(i>=samples)break;vec4 source=apparentSource(lightCap(uGroundLights[l].xyz,uGroundLights[l].w,i,samples));vec3 d=source.xyz;
    flatBeam+=source.a*max(0.,d.y);beam+=source.a*max(0.,dot(normal,d))*terrainShadow(p,d);}
   direct+=uGroundLighting[l]*beam/max(flatBeam,1e-8);
  }
  light=uGroundDiffuse*diffuseFactor+direct;
  // Numerical finite-path extinction on the local quadratic ray; homogeneous source-function
  // approximation for nearby terrain inscattering (documented separately).
  Path localCols=foregroundColumn(ray,hit);
  vec4 trans=vec4(0.),norm=vec4(0.),fraction=vec4(0.);
  for(int i=0;i<48;i++){float x=(float(i)+.5)/48.;vec4 e0=texture2D(uSpectral,vec2(x,.375));
   float tr=transmission(x,localCols);
   norm+=e0;trans+=e0*tr;fraction+=e0*(1.-tr)/max(1.-transmission(x,cols),1e-9);}
  trans=clamp(trans/max(norm,vec4(.000001)),0.,1.);
  light=light*trans+sky*clamp(fraction/max(norm,vec4(.000001)),0.,1.);opacity=1.;
 }else if(visible>.5){
  float separation=angle(geometric,uSun);
  float disc=coverage(separation,uSunRadius,pixel);
  bool unresolved=uSunRadius<.75*pixel;
  float mu=unresolved?-1.:sqrt(max(0.,1.-sq(sin(separation)/sin(uSunRadius))));
  if(uTotality)disc=0.;
  else if(separation<uSunRadius+pixel&&!unresolved&&(uBodyCount>0||(uSolarLimb&&abs(separation-uSunRadius)<pixel))){
   vec2 arc=crescent(geometric,dx,dy,offset);disc=arc.x;mu=arc.y;
  }
  float r=separation/uSunRadius;
  if(uSolarLimb&&r>=1.&&r<15.&&!unresolved)
    light+=spectralLight(cols,true,1.,false)*corona(r);
  float nearest=1e30;
  for(int i=0;i<12;i++){
   if(i>=uBodyCount)break;
   vec3 centre=uBodies[i].xyz,relative=centre-offset;float radius=uBodies[i].w,dist=length(relative);
   float sep=angle(geometric,relative/dist),ar=asin(radius/dist),cover=coverage(sep,ar,pixel);
   if(cover<1e-7||dist>=nearest)continue;
   if(unresolved&&!uTransit)disc*=1.-clamp(cover,0.,1.);
   float t=sphere(-relative,geometric,radius);
   // Antialiased pixels just outside the limb use the tangent normal. A
   // face-on fallback would fabricate a bright rim and excess integrated light.
   // Work relative to the body centre rather than subtracting two large
   // positions after a distant intersection. This preserves limb normals.
   vec3 perpendicular=cross(geometric,cross(relative,geometric));
   vec3 normal=normalize(-perpendicular-geometric*sqrt(max(0.,radius*radius-dot(perpendicular,perpendicular))));
   vec3 surfacePoint=centre+radius*normal;
   float phase=bodyLighting(surfacePoint,normal,i);
   if(ar<pixel*.75){float a=acos(clamp(dot(-centre/dist,uSun),-1.,1.));phase=2./3.*(sin(a)+(PI-a)*cos(a))/PI*uBodyShadow[i];}
   vec4 colour=reflectedBody(cols,i)*phase;
   light=mix(light,sky+colour,clamp(cover,0.,1.));opacity=max(opacity,clamp(cover,0.,1.));nearest=dist;
  }
  if(disc>1e-8) {
   light+=spectralLight(cols,true,mu,unresolved&&uTransit)*disc;
   opacity=max(opacity,min(1.,disc));
  }
  if(uRings){
   float denom=dot(geometric,uRingNormal),t=dot(uRingOrigin-offset,uRingNormal)/denom;
   if(abs(denom)>1e-7&&t>0.&&t<nearest){
    vec3 p=offset+geometric*t;vec2 band=ringBand(length(p-uRingOrigin));
    float alpha=1.-exp(-band.x/max(abs(denom),1e-6));
    float lit=0.;
    for(int i=0;i<16;i++){vec3 d=capSample(i,16);if(sphere(p-uRingOrigin,d,uRadius)<0.)lit+=max(0.,dot(uRingNormal,d)*sign(-denom));}
    vec4 colour=spectralLight(cols,false,-1.,false)*vec4(1.,.96,.88,.95)*band.y*lit/16.;
    light=mix(light,sky+colour,alpha);opacity=max(opacity,alpha);
   }
  }
 }else opacity=1.;
 if(uNightSize.x>1.&&opacity<1.){
  float az=dot(ray.xz,ray.xz)>1e-12?atan(ray.x,-ray.z):0.;
  vec2 coordinate=vec2(fract(az/(2.*PI)),asin(clamp(ray.y,0.,1.))*2./PI);
  vec2 uv=(coordinate*(uNightSize-1.)+.5)/uNightSize;
  light+=(1.-opacity)*texture2D(uNightSky,uv);
 }
 // A resolved bright moon or sun still stimulates cones in a dark field.
 float localRods=uNight*(1.-smoothstep(.05,5.,dot(light.rgb,vec3(.2126,.7152,.0722))));
 gl_FragColor=vec4(nightVision(light,localRods),opacity);
}
`;
export function createSkyMaterial(){
 const uniforms={
  uResolution:{value:new THREE.Vector2(1280,800)},uForward:{value:new THREE.Vector3(1,0,0)},uRight:{value:new THREE.Vector3(0,0,1)},uUp:{value:new THREE.Vector3(0,1,0)},uFov:{value:60*DEG},uYaw:{value:0},uFisheye:{value:false},
  uNightSize:{value:new THREE.Vector2(1,1)},
  uNightSky:{value:new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType)},
  uSky:{value:new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType)},
  uColumns:{value:new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType)},
  uLineDepth:{value:new THREE.DataTexture(new Float32Array(BANDS*LINE_ROWS),BANDS,LINE_ROWS,THREE.RedFormat,THREE.FloatType)},
  uSpectral:{value:new THREE.DataTexture(new Float32Array(BANDS*4*4),BANDS,4,THREE.RGBAFormat,THREE.FloatType)},
  uBodyReflectance:{value:new THREE.DataTexture(new Float32Array(BANDS*12*4),BANDS,12,THREE.RGBAFormat,THREE.FloatType)},
  uRefractionForward:{value:new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType)},
  uRefractionInverse:{value:new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType)},
  uRefractionMin:{value:new THREE.Vector2()},uRefractionSize:{value:1},uRefractionGain:{value:1},uRefractionGradient:{value:0},
  uSkyWidth:{value:1},uSkyHeight:{value:1},uSun:{value:new THREE.Vector3()},uSunRadius:{value:.00465},uRadius:{value:6371},uHeight:{value:.0017},uTemperature:{value:288},
  uNight:{value:0},uGroundDiffuse:{value:new THREE.Vector4()},uTerrain:{value:true},uFullAzimuth:{value:false},
  uGroundLightCount:{value:0},uGroundLights:{value:Array.from({length:13},()=>new THREE.Vector4())},uGroundLighting:{value:Array.from({length:13},()=>new THREE.Vector4())},
  uProfiles:{value:new THREE.Vector4(8.4,1.2,3,1)},uGaussianPeak:{value:new THREE.Vector2()},
  uGasProfile:{value:new THREE.Vector3()},
  uSolarLimb:{value:false},uTransit:{value:false},uTotality:{value:false},
  uRings:{value:false},uRingNormal:{value:new THREE.Vector3()},uRingOrigin:{value:new THREE.Vector3()},uBodyCount:{value:0},
  uBodies:{value:Array.from({length:12},()=>new THREE.Vector4())},uBodyShadow:{value:Array.from({length:12},()=>1)},
 };
 for(const tex of [uniforms.uSky.value,uniforms.uColumns.value,uniforms.uSpectral.value,uniforms.uLineDepth.value,uniforms.uRefractionForward.value,uniforms.uRefractionInverse.value]){tex.needsUpdate=true;tex.minFilter=THREE.LinearFilter;tex.magFilter=THREE.LinearFilter;}
 uniforms.uBodyReflectance.value.needsUpdate=true;
 const material=new THREE.ShaderMaterial({uniforms,vertexShader:fullScreenVertex,fragmentShader:fragment,depthTest:false,depthWrite:false});
 return {uniforms,material};
}
export type SkyUniforms=ReturnType<typeof createSkyMaterial>['uniforms'];
export function updateSkyUniforms(u:SkyUniforms,w:WorldSpec,s:SkyState,a:AstronomyState){
 if(u.uRefractionForward.value.image.data!==s.refraction.forward){
  u.uRefractionForward.value.dispose();u.uRefractionInverse.value.dispose();
  u.uRefractionForward.value=new THREE.DataTexture(s.refraction.forward,s.refraction.size,1,THREE.RGBAFormat,THREE.FloatType);
  u.uRefractionInverse.value=new THREE.DataTexture(s.refraction.inverse,s.refraction.size,1,THREE.RGBAFormat,THREE.FloatType);
  for(const texture of [u.uRefractionForward.value,u.uRefractionInverse.value]){texture.minFilter=THREE.LinearFilter;texture.magFilter=THREE.LinearFilter;texture.needsUpdate=true;}
 }
 u.uRefractionMin.value.set(s.refraction.minElevation,s.refraction.inverseMinElevation);u.uRefractionSize.value=s.refraction.size;
 u.uRefractionGain.value=s.refraction.gain;u.uRefractionGradient.value=s.refraction.gradient;
 u.uSun.value.fromArray(direction(s.sunAzDeg,s.sunElevDeg));u.uSunRadius.value=s.starAngularDeg*DEG/2;
 u.uRadius.value=w.radiusKm;u.uHeight.value=s.observerHeightKm??.0017;u.uTemperature.value=w.temperatureK;
 const profiles=atmosphereGeometry(w,s.refractionOn!==false);
 u.uProfiles.value.set(profiles.gasH,profiles.aerosolH,profiles.cloudCentre,profiles.cloudSigma);
 const seaLevel=densities(profiles,0);
 u.uGasProfile.value.set(seaLevel[0],seaLevel[4],profiles.densityProfile==='us76'?1:logDensityGradient(profiles,0));
 u.uGaussianPeak.value.set(densities(profiles,profiles.ozoneCentre)[2],densities(profiles,profiles.cloudCentre)[3]);
 const data=new Float32Array(BANDS*16);
 for(let i=0;i<BANDS;i++){
  data.set(s.optics.extinction[i].subarray(0,4),i*4);
  data[(3*BANDS+i)*4]=s.optics.extinction[i][4];
  data[(3*BANDS+i)*4+1]=s.solarLimb?SOLAR_LIMB[i]:0;
  data[(3*BANDS+i)*4+2]=s.starThroughput[i];
  data[(BANDS+i)*4+3]=s.spectrum[i]*ROD_WEIGHT[i]/Math.PI;
  data[(2*BANDS+i)*4+3]=s.discRadiance[i]*ROD_WEIGHT[i];
  for(let c=0;c<3;c++) {data[(BANDS+i)*4+c]=s.spectrum[i]*BAND_RGB[i][c]/Math.PI;data[(2*BANDS+i)*4+c]=s.discRadiance[i]*BAND_RGB[i][c];}
 }
 u.uLineDepth.value.image.data=s.optics.lines.depth;u.uLineDepth.value.needsUpdate=true;
 u.uSpectral.value.image.data=data;u.uSpectral.value.needsUpdate=true;
 u.uSolarLimb.value=s.solarLimb;
 u.uTransit.value=!!s.shadow?.bodies.length;
 u.uTotality.value=u.uTransit.value&&s.starTransmission===0;
 u.uRings.value=!!w.rings&&s.airglow!=='only';u.uRingNormal.value.fromArray(a.ringNormal);u.uRingOrigin.value.fromArray(a.ringOrigin);
 u.uRingOrigin.value.y-=u.uHeight.value;
 u.uBodyCount.value=s.airglow==='only'?0:Math.min(12,a.bodies.length);
 const bodyData=new Float32Array(BANDS*12*4);
 a.bodies.slice(0,12).forEach((b,i)=>{
  u.uBodies.value[i].set(b.position[0],b.position[1]-u.uHeight.value,b.position[2],b.radiusKm);
  const rho=reflectance(b.colour,b.albedo);
  u.uBodyShadow.value[i]=companionShadow(b,w,a,direction(s.sunAzDeg,s.sunElevDeg),s.starAngularDeg*DEG/2);
  for(let band=0;band<BANDS;band++)bodyData[(i*BANDS+band)*4]=rho[band];
 });
 u.uBodyReflectance.value.image.data=bodyData;u.uBodyReflectance.value.needsUpdate=true;
}
export function bindTransport(u:SkyUniforms,r:TransportResult){
 u.uSky.value.dispose();u.uColumns.value.dispose();u.uNightSky.value.dispose();
 const bg=r.background;
 u.uNightSize.value.set(bg?.width??1,bg?.height??1);
 u.uNightSky.value=new THREE.DataTexture(bg?.pixels??new Float32Array(4),bg?.width??1,bg?.height??1,THREE.RGBAFormat,THREE.FloatType);
 u.uSky.value=new THREE.DataTexture(r.radiance,r.width,r.height,THREE.RGBAFormat,THREE.FloatType);
 u.uColumns.value=new THREE.DataTexture(r.columns,r.height,2,THREE.RGBAFormat,THREE.FloatType);
 for(const tex of [u.uSky.value,u.uColumns.value,u.uNightSky.value]){tex.minFilter=THREE.LinearFilter;tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;}
 u.uSkyWidth.value=r.width;u.uSkyHeight.value=r.height;
 u.uFullAzimuth.value=r.fullAzimuth;u.uGroundLightCount.value=Math.min(13,r.groundLights.length);
 r.groundLights.slice(0,13).forEach((l,i)=>{u.uGroundLights.value[i].set(...l.direction,l.radiusRad);u.uGroundLighting.value[i].set(...l.rgb,l.scotopic);});
 u.uGroundDiffuse.value.set(...r.groundDiffuseRGB,r.groundDiffuseScotopic);
}
