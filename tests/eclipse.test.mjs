import assert from 'node:assert/strict';
import test from 'node:test';
import {scienceModule} from './module.mjs';
const m=await scienceModule(),earth=m.WORLDS[0];
const settings={sunAzDeg:90,sunElevDeg:45,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1};
const q={width:15,height:19,layers:96,discSamples:16,steps:48};
const close=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const centre=[0,1,0],origin=[0,0,0],distance=4e5,radius=.00465;
const blocker=(sep,ratio=1)=>({
  position:[distance*Math.sin(sep*radius),distance*Math.cos(sep*radius),0],
  radiusKm:distance*Math.sin(radius)*ratio
});

test('solar limb darkening preserves the integrated stellar spectrum',()=>{
 const cap=m.incidentDisc(centre,radius,96,true);
 for(let i=0;i<m.BANDS;i++) {
   const power=cap.reduce((sum,p)=>sum+p.limb[i]*p.weight*m.dot(centre,p.dir),0);
   close(power,1,1e-12);
 }
 assert.ok(m.limbRadiance(.1,m.solarExponent(440))<m.limbRadiance(.1,m.solarExponent(650)));
 assert.ok(m.limbRadiance(1,m.solarExponent(550))>1.24);
});

test('finite stellar aperture agrees with independent circular segment and annulus integrals',()=>{
 for(const sep of [0,.1,.5,1,1.5,1.95,2]) {
   const b=blocker(sep);
   const expected=1-(2*Math.acos(sep/2)-.5*sep*Math.sqrt(4-sep*sep))/Math.PI;
   const {transmission}=m.visibleDisc(centre,radius,false,{bodies:[b,b]},origin);
   close(transmission[0],expected,3e-6);
 }
 const cover=m.visibleDisc(centre,radius,true,{bodies:[blocker(0,.8)]},origin);
 for(let i=0;i<m.BANDS;i++){
   // Unocculted annulus, projected radius 0.8 to 1, radial variable mu.
   const expected=(1-.8**2)**(1+m.SOLAR_LIMB[i]/2);
   close(cover.transmission[i],expected,1e-6);
 }
 assert.ok(cover.transmission[8]<cover.transmission[32]);
});

test('ring transmission depends on incidence, gaps and whether the ring is in front',()=>{
 const ring={normal:[0,1,0],origin:[100000,1,0]};
 close(m.ringTransmission(ring,origin,centre),Math.exp(-1.5),1e-12);
 close(m.ringTransmission(ring,origin,[Math.sqrt(.75),.5,0]),Math.exp(-3),1e-12);
 close(m.ringTransmission(ring,origin,[0,-1,0]),1,0);
 close(m.ringTransmission({...ring,origin:[133500,1,0]},origin,centre),1,0);
});

test('Dallas contact times and the terrestrial pole use a geodetic observer',()=>{
 // Local eclipse ephemeris at 32.78° N, 96.8° W. Times in seconds from 18:40 UTC.
 let begin,end,peak,closest=Infinity;
 for(let second=0;second<=300;second++) {
   const date=new Date(Date.parse('2024-04-08T18:40:00Z')+second*1000).toISOString();
   const a=m.observe(earth,{date,latitude:32.78,longitude:-96.8,mode:'ephemeris'});
   const sun=m.direction(a.sunAzDeg,a.sunElevDeg),moon=a.bodies[0];
   const separation=Math.acos(m.dot(sun,m.unit(moon.position)));
   const moonRadius=Math.asin(moon.radiusKm/m.length(moon.position));
   const sunRadius=Math.asin(m.SUN_KM/(a.distanceAU*m.AU_KM));
   if(separation<closest) {closest=separation;peak=second;}
   if(separation+sunRadius<moonRadius) {begin??=second;end=second;}
   close(a.ringNormal[0],0,1e-10);
   close(a.ringNormal[1],Math.sin(32.78*m.DEG),1e-10);
 }
 close(begin,39,2);close(peak,157,2);close(end,275,2);
});

test('Dallas eclipse suppresses the direct beam while light crosses the umbra',()=>{
 const snapshot=minutes=>{
   const date='2024-04-08T18:'+minutes+':00Z';
   const a=m.observe(earth,{date,latitude:32.78,longitude:-96.8,mode:'ephemeris'});
   const world={...earth,distanceAU:a.distanceAU};
   const opt={...settings,sunElevDeg:a.sunElevDeg,sunAzDeg:a.sunAzDeg,shadow:m.shadowGeometry(world,a)};
   return {world,opt,s:m.computeSky(world,opt)};
 };
 const partial=snapshot('23'),total=snapshot('43'),later=snapshot('59');
 assert.ok(partial.s.starTransmission>.2&&partial.s.starTransmission<.3);
 assert.ok(partial.s.directLux>20000&&later.s.directLux>0);
 assert.equal(total.s.directLux,0);assert.equal(total.s.starTransmission,0);
 const sky=m.computeTransport(total.world,total.opt,q);
 assert.ok(sky.lux>.1&&sky.lux<20,sky.lux);
 assert.ok(sky.fullAzimuth&&sky.multipleLux>sky.singleLux);
 const y=(x,row)=>m.luminance(sky.radiance.subarray(4*(row*sky.width+x),4*(row*sky.width+x)+3));
 const zenith=y(0,q.height-1);
 assert.ok(y(0,4)>2*zenith);
 assert.ok(Math.abs(y(7,4)-y(21,4))>.1*zenith);
 close(y(0,4),y(28,4),1e-4);
});
