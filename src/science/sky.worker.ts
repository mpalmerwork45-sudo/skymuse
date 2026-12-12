import { loadTwilight } from './twilight';
import { computeTransport } from './transport';
import type { WorldSpec } from './worlds';
import type { SkyOptions } from './atmosphere';
// Keep the optional, atmosphere-specific acceleration table out of the
// main bundle. A solver fallback also supports offline sessions.
const terrestrial=fetch(new URL('./data/earth-twilight.bin',import.meta.url))
  .then(async response=>response.ok&&loadTwilight(new Uint8Array(await response.arrayBuffer())))
  .catch(()=>false);
self.onmessage=async(event:MessageEvent<{id:number;world:WorldSpec;options:SkyOptions}>)=>{
  try {
    if(event.data.world.densityProfile==='us76'&&event.data.options.sunElevDeg<0)await terrestrial;
    const result=computeTransport(event.data.world,event.data.options);
    self.postMessage({id:event.data.id,result});
  } catch(error) { self.postMessage({id:event.data.id,error:String(error)}); }
};
