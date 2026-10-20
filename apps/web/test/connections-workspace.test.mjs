import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionAction,connectionRevision,connectionEvidence,currentConnectionHealth,authorizationLink,runConnectionAction,connectionError} from '../lib/connections-workspace.js';
const row={id:'connection',state:'connected',revision:'0'};
test('connection controls preserve exact revision and existing endpoint contracts',async()=>{
 assert.deepEqual(connectionAction(row,'test'),{path:'connection-tests',body:{connection_id:'connection',revision:'0'}});
 assert.deepEqual(connectionAction(row,'refresh'),{path:'connections/connection/reconnect',body:{action:'refresh',revision:'0'}});
 assert.deepEqual(connectionAction(row,'reconnect'),{path:'connections/connection/reconnect',body:{}});
 assert.deepEqual(connectionAction(row,'revoke'),{path:'connections/connection/revoke',body:{}});
 for(const revision of [undefined,-1,NaN,'1.5',{},''])assert.equal(connectionRevision({...row,revision}),null);
 assert.throws(()=>connectionAction({...row,revision:undefined},'test'),/revision/);
 assert.throws(()=>connectionAction({...row,state:'requires-reauthorization'},'refresh'),/authorization/);
 const calls=[];const request=async(...args)=>{calls.push(args);return args.length===1?{data:[row]}:{data:{health:'healthy'}};};
 await runConnectionAction(request,row,'refresh');assert.deepEqual(calls,[['connections'],['connections/connection/reconnect','POST',{action:'refresh',revision:'0'}]]);
 let writes=0;await assert.rejects(runConnectionAction(async(...args)=>{if(args.length>1)writes++;return {data:[{...row,revision:'1'}]};},row,'test'),/changed/);assert.equal(writes,0);
});
test('health and authorization labels never promote fixtures or stale evidence',()=>{
 assert.equal(currentConnectionHealth({...row,health:{revision:'1',outcome:'healthy'}}),'Current health has not been checked');
 assert.equal(currentConnectionHealth({...row,health:{revision:'0',outcome:'healthy'}}),'Healthy at last check');
 assert.match(connectionEvidence('fixture'),/unverified/);assert.equal(connectionEvidence('arbitrary'),'Unverified');
 assert.equal(authorizationLink({data:{authorization_url:'javascript:alert(1)'}}),null);assert.equal(authorizationLink({data:{authorization_url:'https://user:secret@provider.test'}}),null);assert.equal(authorizationLink({data:{authorization_url:'https://provider.test/oauth'}}),'https://provider.test/oauth');
});

test('provider error details are never exposed',()=>{assert.equal(connectionError(Error('private-token-secret')), 'Connection request unavailable. Reload connections or contact your administrator.');assert.match(connectionError(Error('connection_revision_conflict')),/changed/);});
