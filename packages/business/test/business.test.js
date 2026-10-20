import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessWorkspace} from '../src/index.js';
const setup=()=>new BusinessWorkspace({tenantId:'fixture-tenant',clock:()=>new Date('2026-10-18T00:00:00Z')});
const source={id:'upload-1',revision:1,authorized:true};
test('CRM imports, deduplicates exact email, holds ambiguity and separates outreach',()=>{
 const w=setup(); const r=w.importLeads(source,[{id:'a',name:'A',email:'A@example.com'},{id:'b',name:'A',email:'a@example.com'},{id:'c',name:'A'}]);
 assert.equal(r.leads.length,1);assert.equal(r.duplicates.length,1);assert.equal(r.review.length,1);
 const draft=w.planLead(r.leads[0].id,1,{stage:'qualified',assignee:'sales',dueAt:'2026-10-19T00:00:00Z'});
 assert.equal(draft.followUp.assignee,'sales');assert.equal(w.dispatch(draft.id).state,'held');
 assert.throws(()=>w.planLead(r.leads[0].id,2,{stage:'won',assignee:'sales',dueAt:'2026-10-19T00:00:00Z'}),/version/);
});
test('marketing retains provenance and requires explicit recipient consent',()=>{
 const w=setup(); const d=w.campaign(source,{audience:'buyers',goal:'repeat',brandRules:['friendly'],channel:'email',recipients:[{id:'a',consent:false}],scheduledAt:'2026-10-19T00:00:00Z',budget:{minor:0,currency:'INR'},claims:[{text:'Cotton',sourceId:'upload-1'}],assets:[{id:'asset',sourceId:'upload-1'}]});
 assert.equal(d.payload.claims[0].sourceId,'upload-1');assert.ok(d.issues.includes('RECIPIENT_CONSENT_REQUIRED'));assert.equal(w.dispatch(d.id).state,'held');
});
test('support maps exact order/customer, redacts and escalates refund and missing facts',()=>{
 const w=setup();const d=w.support(source,{id:'case',customerId:'c',orderId:'o',request:'refund',email:'private@x.com'},[{id:'o',customerId:'c',status:'delivered',asOf:'2026-10-17T00:00:00Z'}],[],{canViewPii:false});
 assert.equal(d.payload.case.email,'[REDACTED]');assert.ok(d.issues.includes('FINANCIAL_ACTION_BLOCKED'));assert.ok(d.issues.includes('POLICY_FACTS_MISSING'));
 assert.throws(()=>w.support(source,{customerId:'x',orderId:'o'},[{id:'o',customerId:'c'}],[],{}),/customer/);
});
test('office detects conflicts, ambiguous participants and stale document revisions',()=>{
 const w=setup(); const d=w.office(source,{kind:'event',timezone:'Asia/Kolkata',start:'2026-10-19T01:30:00Z',end:'2026-10-19T02:30:00Z',participants:[{id:'r',verified:true}],title:'Review'},[{start:'2026-10-19T02:00:00Z',end:'2026-10-19T03:00:00Z'}]);
 assert.ok(d.issues.includes('CALENDAR_CONFLICT'));assert.throws(()=>w.office(source,{kind:'document',timezone:'UTC',resourceId:'doc',expectedRevision:1,currentRevision:2,acl:['r'],participants:[{id:'r',verified:true}],before:'a',after:'b'}),/version/);
});
test('finance uses integer minor units, shows missing costs, duplicate refs and currency separation',()=>{
 const w=setup(); const r=w.finance(source,{period:'2026-10',taxBasis:'gross',rows:[{id:'1',reference:'a',kind:'revenue',minor:1000,currency:'INR',actual:true},{id:'2',reference:'b',kind:'fee',minor:100,currency:'INR',actual:true},{id:'3',reference:'b',kind:'fee',minor:100,currency:'INR',actual:true},{id:'4',reference:'u',kind:'revenue',minor:20,currency:'USD',actual:false}]});
 assert.equal(r.totals.INR.actualNetMinor,900);assert.equal(r.totals.USD.estimatedNetMinor,20);assert.equal(r.anomalies[0].rowId,'3');assert.ok(r.uncertainties.includes('COSTS_MISSING'));assert.throws(()=>w.finance(source,{period:'x',taxBasis:'gross',rows:[{id:'1',minor:1.5,currency:'INR'}]}),/minor/);
});
test('all four industry workflows compute source-backed outcomes and next action',()=>{
 const w=setup();for(const [industry,rows,expected] of [['wholesale',[{id:'q1',supplier:'a',minor:200,currency:'INR'},{id:'q2',supplier:'b',minor:100,currency:'INR'}],'q2'],['manufacturing',[{id:'s',available:2,ordered:4}],'s'],['agency',[{id:'c',client:'a',spendMinor:100,clicks:5}],'c'],['services',[{id:'appt',customerId:'c',endsAt:'2026-10-17T00:00:00Z'}],'appt']]){
 const d=w.industry(source,{industry,confirmed:true,goal:'follow up',rows,nextAt:'2026-10-19T00:00:00Z'});assert.equal(d.payload.outcome[0].id,expected);assert.equal(d.payload.nextAction.dueAt,'2026-10-19T00:00:00Z');assert.equal(d.state,'draft');}
});
test('tenant isolation, immutable drafts and unauthorized source fail closed',()=>{const w=setup();assert.throws(()=>w.importLeads({...source,authorized:false},[]),/authorized/);const d=w.campaign(source,{audience:'a',goal:'g',brandRules:['x'],channel:'email',recipients:[],scheduledAt:'2026-10-19T00:00:00Z',budget:{minor:0,currency:'INR'},claims:[],assets:[]});assert.throws(()=>w.read(d.id,'other'),/tenant/);d.payload.goal='tampered';assert.equal(w.read(d.id,'fixture-tenant').payload.goal,'g');assert.ok(w.audit().length);});
test('checkpoint restores exact draft/evidence, rejects cross-tenant state',()=>{const w=setup();const d=w.industry(source,{industry:'services',confirmed:true,goal:'follow up',rows:[{id:'a',endsAt:'2026-10-17T00:00:00Z'}],nextAt:'2026-10-19T00:00:00Z'});const state=JSON.parse(JSON.stringify(w.snapshot()));const restored=new BusinessWorkspace({tenantId:'fixture-tenant',snapshot:state});assert.deepEqual(restored.read(d.id,'fixture-tenant'),d);assert.throws(()=>new BusinessWorkspace({tenantId:'other',snapshot:state}),/tenant/);});
test('provenance, timezone and incompatible quote currencies reject invalid analysis',()=>{const w=setup();assert.throws(()=>w.industry(source,{industry:'wholesale',confirmed:true,goal:'compare',nextAt:'2026-10-19T00:00:00Z',rows:[{id:'a',supplier:'a',minor:1,currency:'USD'},{id:'b',supplier:'b',minor:1,currency:'INR'}]}),/currency/);assert.throws(()=>w.office(source,{timezone:'Not/AZone'}),/time zone/i);assert.throws(()=>w.campaign(source,{audience:'a',goal:'g',brandRules:['x'],channel:'email',scheduledAt:'2026-10-19T00:00:00Z',budget:{minor:0,currency:'INR'},claims:[{text:'claim',sourceId:'unknown'}],assets:[],recipients:[]}),/provenance/);});
test('adversarial snapshot checksum/audit source and nested support PII are rejected or redacted',()=>{const w=setup();const d=w.support(source,{id:'c',customerId:'x',orderId:'o',contact:{email:'secret',phone:'123'}},[],[],{canViewPii:false});assert.equal(d.payload.case.contact.email,'[REDACTED]');let state=w.snapshot();state.records[0].payload.case.id='changed';assert.throws(()=>new BusinessWorkspace({tenantId:'fixture-tenant',snapshot:state}),/checksum/);state=w.snapshot();state.events[0].tenantId='other';assert.throws(()=>new BusinessWorkspace({tenantId:'fixture-tenant',snapshot:state}),/audit/);});
test('calendar proposals require explicit availability for everyone and reject invalid dates',()=>{const w=setup();const input={kind:'schedule',timezone:'UTC',participants:[{id:'a',verified:true},{id:'b',verified:true}],durationMinutes:30,window:{start:'2026-10-19T01:00:00Z',end:'2026-10-19T03:00:00Z'},availability:[{participantId:'a',start:'2026-10-19T01:00:00Z',end:'2026-10-19T03:00:00Z'}]};const d=w.office(source,input);assert.equal(d.payload.analysis.status,'no-common-availability');assert.deepEqual(d.payload.analysis.candidates,[]);assert.throws(()=>w.office(source,{...input,window:{start:'2026-02-30T01:00:00Z',end:'2026-03-03T03:00:00Z'}}),/invalid UTC/);assert.throws(()=>w.office(source,input,[{start:input.window.start,end:input.window.end}]),/calendar identity/);});
