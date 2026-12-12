import test from 'node:test';
import assert from 'node:assert/strict';
import {scienceModule} from './module.mjs';
const m=await scienceModule();
const earth=m.WORLDS[0],mars=m.WORLDS.find(w=>w.id==='mars');
const o={sunElevDeg:90,sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1,airglow:'only'};
const q={width:12,height:12,steps:32,layers:48,discSamples:12};
const sky=(w,extra={})=>m.computeTransport(w,{...o,...extra},q);
const y=(t,x=0,row=t.height-1)=>m.luminance(t.radiance.slice((row*t.width+x)*4,(row*t.width+x)*4+3));
const near=(a,b,r=1e-6)=>assert.ok(Math.abs(a/b-1)<r,a+' vs '+b);

test('a one-rayleigh oxygen line conserves photon energy across the 10 nm grid',()=>{
 const one=m.emissionLines([557.7,1]);
 near(one.reduce((a,b)=>a+b,0)*10,2.8345e-10,.001);
 near(m.xyz(one)[1],1.93e-7,.004);
 for(const nm of [360,388.5,557.7,589.6,630,830]) {
  const energy=m.emissionLines([nm,300]).reduce((a,b,i)=>a+b*(i===0||i===m.BANDS-1?5:10),0);
  near(energy,m.rayleighRadiance(nm,300),1e-12);
 }
});

test('oxygen dayglow scales with excitation and inverse square, sodium and nightglow do not follow the UV knob',()=>{
 const quiet=sky(earth,{uvScale:0}), normal=sky(earth),active=sky(earth,{uvScale:10});
 assert.ok(quiet.lux>0 && normal.lux>quiet.lux);
 near(active.lux-quiet.lux,10*(normal.lux-quiet.lux));
 near(sky({...earth,distanceAU:2}).lux,normal.lux/4);
 near(y(normal),.00172,.05);
 const night=sky(earth,{sunElevDeg:-35});
 assert.ok(y(night)>.00010 && y(night)<.00016);
 near(night.lux,sky(earth,{sunElevDeg:-35,uvScale:100}).lux);
 assert.ok(y(night,0,4)>y(night));
 assert.ok(y(night,0,0)<y(night)); // extinguished by the very long horizon path
 const dusk=sky(earth,{sunElevDeg:-9,uvScale:0});
 assert.ok(y(dusk,0,4)>y(dusk,q.width-1,4)*2); // sodium layer crosses Earth's shadow
 assert.ok(y(sky(earth,{sunElevDeg:-6,uvScale:0}))>2*y(night));
});

test('isolated emission, full transport and reflected light count airglow once',()=>{
 const only=sky(earth), on=sky(earth,{airglow:'on'}), off=sky(earth,{airglow:'off'});
 near(only.lux,only.airglowLux);
 near(only.lux,on.lux-off.lux,1e-5);
 near(only.lux,on.airglowLux);
 assert.ok(on.airglowLux < on.lux*1e-6);
 assert.equal(only.singleLux+only.multipleLux,0);
 assert.equal(off.airglowLux,0);
 const second={name:'synthetic',direction:m.direction(20,30),radiusRad:.004,spectrum:m.stellarSpectrum(earth.star,1).map(v=>v*1e-6)};
 const extra=sky(earth,{airglow:'on',illuminants:[second]});
 near(extra.airglowLux,on.airglowLux);
 near(sky(earth,{illuminants:[second]}).lux,only.lux);
 const state=m.computeSky(earth,o);
 assert.equal(state.directLux,0);
 assert.ok(state.discRadiance.every(v=>v===0));
});

test('Mars CO₂ dayglow needs light and unsupported mixtures never inherit an Earth night sky',()=>{
 assert.equal(m.glowModel(mars),'mars');
 const noon=sky(mars), night=sky(mars,{sunElevDeg:-40});
 assert.ok(y(noon)>.0007 && y(noon)<.0012);
 assert.equal(night.lux,0);
 assert.equal(sky(mars,{uvScale:0}).lux,0);
 near(sky(mars,{uvScale:3}).lux,3*noon.lux);
 for (const w of [m.WORLDS.find(w=>w.id==='clear-ammonia'), {...earth,gases:{h2:1}}, {...earth,pressureBar:0}]) assert.equal(m.glowModel(w),null);
});
