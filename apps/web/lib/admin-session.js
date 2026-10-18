/** Only the isolated admin audience can establish an operator session in this UI. */
export function verifiedAdminSession(result){const session=result?.data??result;if(!session||typeof session.userId!=='string'||!session.userId.trim()||session.audience!=='botsteam-super-admin')throw Error('A separate, server-verified admin session is required.');return session;}
export function domainResult(result,admin=false){return admin&&result&&typeof result==='object'&&!Object.hasOwn(result,'data')?{data:result}:result;}
