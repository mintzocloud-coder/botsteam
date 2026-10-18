import {Agent} from '@mastra/core/agent';
import {boundedAnalysis} from './governance.mjs';
/** Instantiate per activity; no Mastra scheduler or durable workflow persistence. */
export async function analyzeWithMastra({model,messages,context,instructions='Analyze only supplied evidence. Return uncertainty explicitly.'}){
 return boundedAnalysis(context,async limits=>{
 const agent=new Agent({id:'chief-analysis',name:'Chief AI',model,instructions,tools:{}});
 const result=await agent.generate(messages,{maxSteps:limits.maxSteps});
 return {text:result.text,usage:result.usage,modelVersion:context.modelVersion,routeVersion:context.routeVersion};
 });
}
