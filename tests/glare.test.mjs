import test from 'node:test';
import assert from 'node:assert/strict';
import {scienceModule} from './module.mjs';
const m=await scienceModule(),earth=m.WORLDS[0],moon=m.WORLDS.find(w=>w.id==='moon');
const options={sunElevDeg:45,sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:true,exposure:1};
const source=(w,opts={},terrain=false)=>m.stellarGlare(w,m.computeSky(w,{...options,...opts}),terrain);
const close=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b}`);

test('general disability glare uses degrees and projects the illuminance normal to gaze',()=>{
 close(m.veilingRatio(1,0),15.395938,1e-6);
 close(m.veilingRatio(30,0),.008087725,1e-9);
 assert.equal(m.veilingRatio(90,0),0);
 assert.equal(m.veilingRatio(92,1),0);
 assert.ok(m.veilingRatio(90,1)>0);
 assert.ok(m.veilingRatio(.001,0)<11000);
});

// Independent integration around the stellar centre, rather than gaze.
function sampledCap(beta,radius){
 const n=384,k=320;
 let sum=0;
 for(let i=0;i<n;i++){
  const c=1-(1-Math.cos(radius*m.DEG))*(i+.5)/n;
  const x=Math.cos(beta*m.DEG)*c,y=Math.sin(beta*m.DEG)*Math.sqrt(1-c*c);
  for(let j=0;j<k;j++){
   const a=Math.acos(x+y*Math.cos(Math.PI*(j+.5)/k))/m.DEG;
   sum+=m.veilingRatio(a,0);
  }
 }
 return sum/(n*k);
}
test('extended-source glare handles the solar limb, an enlarged M dwarf and the front hemisphere edge',()=>{
 for(const [beta,r] of [[0,.25],[.25,.25],[.35,.25],[.7,.7],[1.8,1.5],[90,1.5]]){
   const integral=sampledCap(beta,r);
   close(m.veilingRatio(beta,r)/integral,1,.0008);
 }
 for(const radius of [.0002,.25,.67,10,85]){
  const {values:t,origin,span}=m.glareTable(radius);
  assert.ok(t.every(v=>Number.isFinite(v)&&v>=0));
  for(const delta of [.1,.5,5,46]){
   const d=delta+radius-origin;
   const u=(t.length-1)*(.5+.5*Math.sign(d)*Math.log1p(Math.abs(d)*m.GLARE_SCALE)/span),i=Math.floor(u);
   const interpolated=t[i]+(t[i+1]-t[i])*(u-i);
   close(interpolated/m.veilingRatio(delta+radius,radius),1,.004);
  }
 }
});
test('glare follows the spectrum, brightness and refraction of direct sunlight',()=>{
 const s=m.computeSky(earth,options),g=m.stellarGlare(earth,s,true);
 for(let i=0;i<3;i++)close(g.illumination[i]*g.centre[1]/s.directHorizontalRGB[i],1,.0002);
 assert.ok(g.radiusDeg>0&&g.radiusDeg<s.starAngularDeg/2);
 assert.ok(Math.asin(g.centre[1])/m.DEG>options.sunElevDeg);
 const distant=source({...moon,distanceAU:moon.distanceAU*2}),near=source(moon);
 close(m.luminance(near.illumination)/m.luminance(distant.illumination),4,.0001);
 close(near.radiusDeg/distant.radiusDeg,2,.0001);
});
test('an obscured star, fixed camera and isolated airglow produce no ocular halo',()=>{
 assert.equal(source(earth,{sunElevDeg:-10}),null);
 assert.equal(source(m.WORLDS.find(w=>w.id==='venus')),null);
 assert.equal(source(earth,{eyeAdapted:false}),null);
 assert.equal(source(earth,{airglow:'only'}),null);
 const hill={sunElevDeg:.5,sunAzDeg:135};
 assert.ok(source(moon,hill));
 assert.equal(source(moon,hill,true),null);
 const geometry={mode:'ephemeris',date:'2024-04-08T18:43:00Z',latitude:32.78,longitude:-96.8};
 const eclipse=minutes=>{
  const a=m.observe(earth,{...geometry,date:geometry.date.replace(':43:',':'+minutes+':')});
  const w={...earth,distanceAU:a.distanceAU};
  return source(w,{sunElevDeg:a.sunElevDeg,sunAzDeg:a.sunAzDeg,shadow:m.shadowGeometry(w,a)});
 };
 assert.equal(eclipse(43),null);
 const crescent=eclipse(40);
 assert.ok(crescent&&m.luminance(crescent.illumination)>0&&m.luminance(crescent.illumination)<10000);
});
