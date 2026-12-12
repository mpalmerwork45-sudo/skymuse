import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {scienceModule} from './module.mjs';

const m=await scienceModule(),earth=m.WORLDS[0];
const options={sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1};
const q={width:13,height:19,steps:48,layers:64,discSamples:12};
const sky=(sunElevDeg,w=earth,extra={})=>m.computeTransport(w,{...options,sunElevDeg,...extra},q);
function value(t,x=0,y=q.height-1) {
 const i=(t.width*y+x)*4;
 return m.luminance(t.radiance.subarray(i,i+3));
}

test('twilight crosses the planet shadow and approaches the physical nightglow',()=>{
 let previous=Infinity;
 // Near sea level, Maryland photopic measurements, Koomen et al. 1952.
 for(const [e,reference] of [[-6,.6458],[-9,.01615],[-12,.001292],[-15,.000431],[-18,null]]) {
   const t=sky(e),zenith=value(t);
   assert.ok(t.lux<previous);
   previous=t.lux;
   if(reference)assert.ok(Math.abs(zenith/reference-1)<(e===-15?.7:.3),e+'° zenith '+zenith);
   if(e>=-12)assert.ok(value(t,0,6)>value(t,12,6)*2);
   if(e===-12) {
     assert.ok(t.multipleLux>t.singleLux*5);
     assert.ok(t.lux>.005&&t.lux<.011);
   }
   if(e===-18)assert.ok(zenith>.0001&&zenith<.0002);
 }
});

test('cached twilight uses the atmospheric inputs and responds linearly to illumination',async()=>{
 const buffer=await readFile(new URL('../src/science/data/earth-twilight.bin',import.meta.url));
 const key=buffer.subarray(0,buffer.indexOf(10)).toString();
 const keyFor=w=>m.twilightKey(w,m.computeSky(w,{...options,sunElevDeg:-12}),m.getLookup(w));
 assert.equal(keyFor(earth),key);
 for(const w of m.WORLDS.filter(w=>w.group==='Earth variants'))assert.equal(keyFor(w),key);
 assert.notEqual(keyFor({...earth,groundAlbedo:.9}),key);
 assert.equal(m.loadTwilight(buffer.subarray(0,100)),false);
 const a=sky(-12,earth,{airglow:'off'}),b=sky(-12,{...earth,star:{...earth.star,radiusSun:.5}},{airglow:'off'});
 assert.ok(Math.abs(a.lux/b.lux-4)<.1);
 assert.ok(a.multipleLux>0);
 const vacuum={...earth,pressureBar:0,aerosol:{...earth.aerosol,density:0},ozoneDU:0};
 assert.equal(sky(-12,vacuum,{airglow:'off'}).multipleLux,0);
});

test('the live spherical calculation reproduces the denser reference table',()=>{
 const lookup=m.getLookup(earth),rho=m.reflectance(earth.surfaceColor,earth.groundAlbedo);
 const state=m.computeSky(earth,{...options,sunElevDeg:-12});
 const live=m.twilightField(earth,state,lookup,rho,false);
 const reference=m.twilightField(earth,state,lookup,rho);
 for(const [y,z] of [[22,0],[28,4],[32,6],[38,8]]) {
   const index=(z*61+y)*m.BANDS;
   for(const i of [8,19,30]){
     const value=live.field.mean[index+i],expected=reference.field.mean[index+i];
     assert.ok(Math.abs(value/expected-1)<.2,'mean intensity '+[z,y,i,value/expected]);
   }
 }
});
