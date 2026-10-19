import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelayHost} from './relay-host.mjs';
const org='00000000-0000-4000-8000-000000000001';
test('explicit trusted tenant discovery is deduplicated; relays run sequentially',async()=>{
 const seen=[];const host=createRelayHost({listOrganizations:async()=>[org,org],relays:{tasks:async p=>{seen.push(['tasks',p]);return {accepted:1};},staff:async p=>{seen.push(['staff',p]);return {accepted:0};}}});
 assert.deepEqual(await host.runOnce(),[{organizationId:org,relay:'tasks',result:{accepted:1}},{organizationId:org,relay:'staff',result:{accepted:0}}]);assert.deepEqual(seen.map(x=>x[0]),['tasks','staff']);assert.deepEqual(seen[0][1],{organization_id:org});
});
test('abort interrupts sleep and does not start another relay after cancellation',async()=>{
 const controller=new AbortController();let calls=0;const host=createRelayHost({intervalMs:3600000,listOrganizations:async()=>[org],relays:{first:async()=>{calls++;controller.abort();},second:async()=>{calls++;}}});await host.run({signal:controller.signal});assert.equal(calls,1);
 const sleeping=new AbortController();let started;const ready=new Promise(r=>{started=r;});const loop=createRelayHost({intervalMs:3600000,listOrganizations:async()=>[org],relays:{one:async()=>{started();}}});const running=loop.run({signal:sleeping.signal});await ready;sleeping.abort();await running;
});
test('failures propagate; invalid discovery never reaches relay; overlapping runs rejected',async()=>{
 let calls=0;const invalid=createRelayHost({listOrganizations:async()=>['not-a-tenant'],relays:{one:async()=>{calls++;}}});await assert.rejects(invalid.runOnce(),/discovery/);assert.equal(calls,0);
 const broken=createRelayHost({listOrganizations:async()=>[org],relays:{one:async()=>{throw Error('unavailable');}}});await assert.rejects(broken.run({signal:new AbortController().signal}),/unavailable/);
 let release;const pending=new Promise(r=>{release=r;});const host=createRelayHost({listOrganizations:async()=>{await pending;return [];},relays:{one:async()=>{}}});const first=host.runOnce();await assert.rejects(host.runOnce(),/already active/);release();await first;
});
