export const MAX_AUDIO_BYTES=5*1024*1024;
export const MAX_AUDIO_MS=60000;
/** Capture is memory-only. Cancellation also releases a permission granted after cancellation. */
export function createAudioCapture({mediaDevices=globalThis.navigator?.mediaDevices,Recorder=globalThis.MediaRecorder,onState=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let generation=0,stream,recorder,timer,chunks=[],bytes=0,resolve,reject;
 const release=()=>{clearTimer(timer);stream?.getTracks().forEach(t=>t.stop());stream=undefined;};
 function cancel(){generation++;if(recorder?.state==='recording')recorder.stop();release();chunks=[];bytes=0;resolve?.(null);resolve=reject=undefined;onState('idle');}
 async function start(consent){if(consent!==true)throw Error('Explicit microphone consent required');cancel();const current=generation;if(!mediaDevices?.getUserMedia||!Recorder)throw Error('Microphone capture unavailable on this device');onState('requesting');let acquired;try{acquired=await mediaDevices.getUserMedia({audio:true});}catch(e){if(current===generation)onState('idle');throw e;}if(current!==generation){acquired.getTracks().forEach(t=>t.stop());return null;}stream=acquired;
 const mime=['audio/webm','audio/ogg','audio/mp4'].find(t=>Recorder.isTypeSupported(t));if(!mime){release();throw Error('No supported audio recording format');}
 try{recorder=new Recorder(stream,{mimeType:mime});}catch(e){release();onState('idle');throw e;}const result=new Promise((yes,no)=>{resolve=yes;reject=no;});
 recorder.ondataavailable=e=>{if(current!==generation||!e.data?.size)return;bytes+=e.data.size;if(bytes>MAX_AUDIO_BYTES){const fail=reject;resolve=undefined;cancel();fail?.(Error('Recording exceeded 5 MiB; record a shorter clip'));return;}chunks.push(e.data);};
 recorder.onerror=()=>{const fail=reject;resolve=undefined;cancel();fail?.(Error('Microphone recording failed'));};
 recorder.onstop=()=>{if(current!==generation)return;release();const blob=new Blob(chunks,{type:mime});chunks=[];resolve?.(blob.size?blob:null);resolve=reject=undefined;onState('recorded');};
 try{recorder.start(250);}catch(e){release();onState('idle');resolve=reject=undefined;throw e;}timer=setTimer(()=>stop(),MAX_AUDIO_MS);onState('recording');return result;
 }
 function stop(){if(recorder?.state==='recording'){onState('stopping');recorder.stop();release();}}
 return {start,stop,cancel};
}
