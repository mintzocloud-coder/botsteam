'use client';
import {useEffect,useRef,useState} from 'react';
import {createBrowserVoiceClient} from '../lib/live-voice.js';
export default function LiveVoice({voice}){
 const [consent,setConsent]=useState(false),[state,setState]=useState('idle'),[caption,setCaption]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const client=useRef(null),epoch=useRef(0);
 useEffect(()=>{
  let mounted=true;client.current=createBrowserVoiceClient({origin:window.location.origin,onState:value=>{if(mounted)setState(value);},onCaption:text=>{if(mounted)setCaption(value=>(value+text).slice(-10000));},onError:message=>{if(mounted)setError(message);}});
  const stop=()=>{epoch.current++;void client.current.cancel();if(mounted){setConsent(false);setBusy(false);setCaption('');}};
  const hidden=()=>{if(document.visibilityState!=='visible')stop();};
  const page=()=>stop();document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',page);
  return()=>{mounted=false;epoch.current++;document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',page);void client.current.cancel();client.current=null;};
 },[voice?.id,voice?.revision]);
 async function run(work){const attempt=epoch.current;setBusy(true);setError('');try{await work();}catch(e){if(attempt===epoch.current)setError(e.message||'Live voice unavailable.');}finally{if(attempt===epoch.current)setBusy(false);}}
 const active=['requesting-microphone','connecting','listening','receiving'].includes(state),available=voice&&!['linked','cancelled'].includes(voice.state);
 return <section aria-label="Real-time voice"><h3>Live conversation</h3><p>Use this saved voice session for streaming microphone audio, captions and spoken responses. Captions are unreviewed and do not submit messages or actions.</p>{!available?<p>Load an active persisted voice session above before starting.</p>:<><p>Session {voice.id} · revision {voice.revision}</p><label><input type="checkbox" checked={consent} disabled={busy||active} onChange={e=>setConsent(e.target.checked)}/>I consent to sending live microphone audio to the authorized voice provider and playing its response in this browser.</label><button disabled={!consent||busy||active} onClick={()=>run(async()=>{setCaption('');await client.current.start({voice,consent});})}>Start live microphone</button><button disabled={busy||state!=='listening'} onClick={()=>run(()=>client.current.finishInput())}>Finish speaking</button><button disabled={busy||!['listening','receiving'].includes(state)} onClick={()=>run(()=>client.current.interrupt())}>Interrupt response</button><button disabled={!active&&!busy} onClick={()=>{epoch.current++;setBusy(false);setConsent(false);setCaption('');void client.current?.cancel();}}>Stop microphone and playback</button></>}<p role="status">Live transport: {state}</p><h4>Unreviewed live captions</h4><p aria-live="polite">{caption||'No live captions received.'}</p>{error&&<p role="alert">{error}</p>}<p>Missing provider or session authorization holds the stream. Review and confirm a saved transcript in the separate transcript workflow to create a guarded draft; live captions do not imply an executed action.</p></section>;
}
