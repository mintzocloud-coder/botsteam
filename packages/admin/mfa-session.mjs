/** Server-side evidence of a successful official second-factor verification, bound to one session. */
export const mfaSessionMigration=`
CREATE TABLE IF NOT EXISTS identity.mfa_session_proofs (
 session_id uuid PRIMARY KEY REFERENCES identity.session(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES identity."user"(id) ON DELETE CASCADE,
 verified_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,
 CHECK(expires_at>verified_at)
);
REVOKE ALL ON identity.mfa_session_proofs FROM PUBLIC;
`;
const time=clock=>{const value=clock();return value instanceof Date?value.getTime():value;};
function mergedHeaders(request,response){
 const headers=new Headers(request.headers),cookies=new Map();
 for(const part of (headers.get('cookie')??'').split(';')){const i=part.indexOf('=');if(i>0)cookies.set(part.slice(0,i).trim(),part.slice(i+1).trim());}
 for(const set of response.headers.getSetCookie()){const part=set.split(';')[0],i=part.indexOf('=');if(i>0){const name=part.slice(0,i),value=part.slice(i+1);if(!value||/;\s*max-age=0(?:;|$)/i.test(set))cookies.delete(name);else cookies.set(name,value);}}
 headers.set('cookie',[...cookies].map(([k,v])=>`${k}=${v}`).join('; '));return headers;
}
export function createMfaSessionHandler({auth,db,clock=()=>new Date()}){
 return async request=>{
 const challenge=request.method==='POST'&&/\/two-factor\/(verify-totp|verify-backup-code)$/.test(new URL(request.url).pathname);
 const response=await auth.handler(request);
 if(!challenge||!response.ok)return response;
 const now=time(clock);if(!Number.isFinite(now))return Response.json({error:{code:'mfa_proof_unavailable'}},{status:503});
 try{
 const session=await auth.api.getSession({headers:mergedHeaders(request,response),query:{disableCookieCache:true}});
 if(!session?.session?.id||!session?.user?.id||session.user.twoFactorEnabled!==true||new Date(session.session.expiresAt).getTime()<=now)return Response.json({error:{code:'mfa_session_required'}},{status:401});
 const result=await db.query(`INSERT INTO identity.mfa_session_proofs(session_id,user_id,verified_at,expires_at)
 SELECT s.id,s.user_id,$3,LEAST(s.expires_at,$4::timestamptz) FROM identity.session s JOIN identity."user" u ON u.id=s.user_id
 WHERE s.id=$1 AND s.user_id=$2 AND s.expires_at>$3 AND u.two_factor_enabled=true
 ON CONFLICT(session_id) DO UPDATE SET user_id=EXCLUDED.user_id,verified_at=EXCLUDED.verified_at,expires_at=EXCLUDED.expires_at RETURNING session_id`,[session.session.id,session.user.id,new Date(now).toISOString(),new Date(now+300000).toISOString()]);
 if(result.rows.length!==1)return Response.json({error:{code:'mfa_session_required'}},{status:401});
 return response;
 }catch{return Response.json({error:{code:'mfa_proof_unavailable'}},{status:503});}
 };
}
export async function hasFreshMfaProof({db,sessionId,userId,clock=()=>new Date(),maxAgeMs=300000}){
 const now=time(clock);if(!sessionId||!userId||!Number.isFinite(now)||!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>300000)return false;
 const rows=(await db.query(`SELECT p.session_id FROM identity.mfa_session_proofs p
 JOIN identity.session s ON s.id=p.session_id AND s.user_id=p.user_id JOIN identity."user" u ON u.id=p.user_id
 WHERE p.session_id=$1 AND p.user_id=$2 AND u.two_factor_enabled=true AND s.expires_at>$3
 AND p.expires_at>$3 AND p.verified_at<=$3 AND p.verified_at>$4`,[sessionId,userId,new Date(now).toISOString(),new Date(now-maxAgeMs).toISOString()])).rows;
 return rows.length===1;
}
