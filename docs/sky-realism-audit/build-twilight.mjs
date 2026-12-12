// Rebuild the fast path for unmodified Earth and the four star comparisons.
// Store angular moments of incident diffuse light per unit irradiance.
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {scienceModule} from '../../tests/module.mjs';
const m=await scienceModule(false),earth=m.WORLDS[0];
const sky=m.computeSky(earth,{sunElevDeg:-12,sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1});
const lookup=m.getLookup(earth),rho=m.reflectance(earth.surfaceColor,earth.groundAlbedo);
const key=m.twilightKey(earth,sky,lookup);
const field=m.solveTwilight(earth,sky,lookup,rho,20,16,18);
const data=Buffer.alloc(5*field.mean.length);
for(let j=0;j<field.mean.length;j++) {
  const k=5*j,value=field.mean[j];
  assert.ok(value>=0&&value<=1);
  const code=Math.max(0,65535+Math.round(1024*Math.log2(value)));
  data.writeUInt16BE(code,k);
  for(const [i,moment] of [field.xx,field.yy,field.xy].entries()) {
    const c=value?Math.round(moment[j]/value*180):0;
    assert.ok(Math.abs(c)<=127);
    data[k+2+i]=128+c;
  }
}
const file=Buffer.concat([Buffer.from(key+'\n'),data]);
assert.ok(m.loadTwilight(file));
await writeFile(new URL('../../src/science/data/earth-twilight.bin',import.meta.url),file);
console.log(file.length,'bytes written');
