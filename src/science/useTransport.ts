import {useEffect,useRef,useState} from 'react';
import type {WorldSpec} from './worlds';
import type {SkyOptions} from './atmosphere';
import type {TransportResult} from './transport';
import type {AstronomyState,Observation} from './astronomy';

interface SceneSnapshot {sceneCut:number;astronomy:AstronomyState;observation:Observation;}
interface Request {world:WorldSpec;options:SkyOptions;key:string;scene:SceneSnapshot;}
export function useTransport(world:WorldSpec,options:SkyOptions,scene:SceneSnapshot){
 const [completed,setCompleted]=useState<(Request&{result:TransportResult})|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState<string|null>(null);
 const worker=useRef<Worker|null>(null),serial=useRef(0),running=useRef(false),pending=useRef<(Request&{id:number})|null>(null);
 const active=useRef<Request|null>(null);
 // Ten daylight/low-star combinations fit in under a megabyte. Key by
 // physical inputs so toggling haze or moving the star never reuses a
 // different field. Camera controls stay live when revisiting a host.
 const compared=useRef(new Map<string,TransportResult>());
 const key=JSON.stringify([world,options.sunElevDeg,options.sunAzDeg,options.aerosolScale,options.absorptionOn,options.observerHeightKm,options.refractionOn,options.shadow,options.illuminants,options.airglow,options.uvScale,options.nightFrame]);
 useEffect(()=>{
  const w=new Worker(new URL('./sky.worker.ts',import.meta.url),{type:'module'});worker.current=w;
  const send=()=>{if(pending.current){active.current=pending.current;w.postMessage(pending.current);pending.current=null;running.current=true;}};
  w.onmessage=e=>{
   running.current=false;
   const cache=compared.current;
   if(active.current?.scene.observation.mode==='comparison'&&e.data.result){
    cache.set(active.current.key,e.data.result);
    if(cache.size>10)cache.delete(cache.keys().next().value!);
   }
   if(e.data.id===serial.current){
    if(e.data.error)setError(e.data.error);else if(active.current){setCompleted({result:e.data.result,...active.current});setError(null);}
    setBusy(false);
   }send();
  };
  w.onerror=e=>{setError(e.message);setBusy(false);running.current=false;};
  return()=>{w.terminate();worker.current=null;running.current=false;};
 },[]);
 useEffect(()=>{
  serial.current++;
  const request={id:serial.current,world,options,key,scene};
  const saved=compared.current.get(key);
  if(saved){
   pending.current=null;
   setCompleted({...request,result:saved});setError(null);setBusy(false);
   return;
  }
  pending.current=request;setError(null);setBusy(true);
  // Coalesce slider input; one calculation runs and only the latest waits.
  const timer=setTimeout(()=>{if(!running.current&&worker.current&&pending.current){active.current=pending.current;worker.current.postMessage(pending.current);pending.current=null;running.current=true;}},100);
  return()=>clearTimeout(timer);
 },[key]);
 return {result:completed?.result??null,completed,current:completed?.key===key,busy:busy||(!error&&completed?.key!==key),error};
}
