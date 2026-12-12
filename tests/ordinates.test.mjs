import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {scienceModule} from './module.mjs';

const m=await scienceModule();
const references=JSON.parse(await readFile(new URL('../docs/sky-realism-audit/disort-reference.json',import.meta.url)));

test('layer solver agrees with 64-stream DISORT for gas, aerosol, thick-cloud and reflecting cases',()=>{
 for(const c of references) {
  const {rayleigh:r,aerosol:h,g,albedo,ssa,elevation,isotropic}=c;
  const mu=Math.sin(elevation*m.DEG),n=256,tau=r+h,dt=tau/n,T=Math.exp(-dt/mu);
  const layers=Array.from({length:n},(_,j)=>({
    tau:dt,rayleigh:r/n,aerosol:h*ssa/n,cloud:0,mu,beam:(1-T)*mu/dt*T**(n-1-j),thermal:0,
  }));
  const heights=layers.map((_,i)=>i+.5);
  const field=m.solveOrdinates(layers,heights,albedo,albedo*mu*Math.exp(-tau/mu),isotropic,g,0,1);
  const out=new Float64Array(1);
  for(let j=0;j<n;j++){
    const k=Math.exp(-dt*j)*(-Math.expm1(-dt)/dt);
    m.addDiffuse(field,heights[j],1,r/n,h*ssa/n,0,k,out,0);
    out[0]+=k*layers[j].beam*(r/n*m.phaseR(mu,isotropic)+h*ssa/n*m.phaseHG(mu,g));
  }
  assert.ok(Math.abs(field.flux/c.flux-1)<(g<.8?.001:.02));
  assert.ok(Math.abs(out[0]/c.radiance-1)<(g<.8?.001:.035));
 }
});

test('discrete scattering conserves uniform incident intensity and recovers a black surface in a vacuum',()=>{
 const layer={tau:1,rayleigh:.2,aerosol:.5,cloud:.3,mu:1,beam:0,thermal:0};
 const field=m.solveOrdinates([layer,layer],[.5,1.5],0,0,.05,.65,.85,6);
 for(const {matrix} of [field.molecular,field.particles,field.cloud]){
   const size=Math.sqrt(matrix.length/field.orders);
   for(let i=0;i<size;i++){
     const sum=matrix.slice(i*size,(i+1)*size).reduce((a,b)=>a+b,0);
     assert.ok(Math.abs(sum-1)<1e-8);
   }
 }
 const vacuum={...layer,tau:0,rayleigh:0,aerosol:0,cloud:0};
 const surface=m.solveOrdinates([vacuum,vacuum],[.5,1.5],0,Math.PI,0,0,0,1);
 assert.equal(surface.flux,0);
 const n=surface.intensity.length/4;
 assert.ok(surface.intensity.slice(0,n).every(v=>v===0));
 assert.ok(surface.intensity.slice(n,n*2).every(v=>v===1));
});
