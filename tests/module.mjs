import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
export async function scienceModule(precomputed=true){
 const paths=['worlds','nightSky','glare','gases','spectrum','vision','rayleigh','absorption','airglow','geometry','disc','vertical','twilight','ordinates','atmosphere','twoStream','transport','astronomy','customWorld','habitableZone','refraction','lighting'];
 const contents=paths.map(p=>`export * from './src/science/${p}.ts';`).join('\n');
 const b=await build({stdin:{contents,resolveDir:new URL('..',import.meta.url).pathname},bundle:true,write:false,format:'esm',platform:'node'});
 const m=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
 if(precomputed)m.loadTwilight(await readFile(new URL('../src/science/data/earth-twilight.bin',import.meta.url)));
 m.loadPioneer(await readFile(new URL('../src/science/data/pioneer.bin',import.meta.url)));
 return m;
}
