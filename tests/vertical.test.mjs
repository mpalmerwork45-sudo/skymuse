import assert from 'node:assert/strict';
import test from 'node:test';
import {scienceModule} from './module.mjs';

const m=await scienceModule();
const earth=m.WORLDS[0];
test('terrestrial density agrees with the U.S. Standard Atmosphere at geometric heights',()=>{
 // U.S. Standard Atmosphere 1976, Table I. kg/m³.
 for(const [km,density] of [[0,1.225],[10,.41351],[20,.088910],[30,.01841],[40,.003996],[50,.001027],[80,.00001846]]) {
   const actual=m.airDensityRatio(km)*1.225;
   assert.ok(Math.abs(actual/density-1)<.001,km+' km, got '+actual);
 }
 assert.equal(earth.standardAir,true);
 assert.ok(m.WORLDS.filter(w=>w.group==='Earth variants').every(w=>w.standardAir));
 assert.equal(m.WORLDS.find(w=>w.id==='mars').standardAir,false);
});

test('the gas and squared density integrate consistently along vertical rays',()=>{
 const g=m.atmosphereGeometry(earth);
 for(const km of [.001,1.573,10.7,20,31.514,60]) {
   const exact=m.verticalColumn(g,km,g.top);
   const ray=m.pathColumns(g,[0,g.radius+km,0],[0,1,0],400);
   for(const i of [0,4])assert.ok(Math.abs(ray[i]/exact[i]-1)<2e-5,km+' km, column '+i);
   assert.ok(exact[4]<exact[0]);
 }
 // The isothermal comparison case has too many molecules at 40 km.
 assert.ok(m.overhead(g,40)<.4*Math.exp(-40/g.gasH));
 const base=m.makeOptics({...earth,standardAir:false},{aerosolScale:1,absorptionOn:true});
 const air=m.makeOptics(earth,{aerosolScale:1,absorptionOn:true});
 const ratio=2*g.gasH*m.AIR_PAIR_KM/m.AIR_COLUMN_KM**2;
 assert.ok(Math.abs(air.lines.pairs[22]/base.lines.pairs[22]-ratio)<1e-9);
});

test('editing Earth’s illumination alone retains its density profile',()=>{
 const draft=m.draftFromWorld(earth);
 draft.distanceAU='1.5';
 assert.equal(m.resolveCustomWorld(draft).world.standardAir,true);
 draft.temperatureK='250';
 assert.equal(m.resolveCustomWorld(draft).world.standardAir,false);
});
