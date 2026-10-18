import { z } from 'zod';
export const revisionSchema=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const moneySchema=z.strictObject({amount_minor:z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),currency:z.string().regex(/^[A-Z]{3}$/)});
export const commandSchema=z.strictObject({command_id:z.uuid(),idempotency_key:z.string().min(1).max(200),expected_revision:revisionSchema.optional(),correlation_id:z.uuid(),payload:z.record(z.string(),z.json())});
export const eventSchema=z.strictObject({event_id:z.uuid(),event_type:z.string().min(1),schema_version:z.literal(1),organization_id:z.uuid(),aggregate_id:z.uuid(),aggregate_revision:revisionSchema,occurred_at:z.iso.datetime(),received_at:z.iso.datetime(),actor_ref:z.string().min(1),correlation_id:z.uuid(),causation_id:z.uuid(),payload:z.record(z.string(),z.json()),evidence_refs:z.array(z.string())});
export class DomainError extends Error { constructor(code,message,retry_class='permanent-denial'){super(message);this.code=code;this.retry_class=retry_class;} }
const normalizeId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)?x.toLowerCase():x;
export function assertPrincipal(session,organizationId=session?.organization_id){
 organizationId=normalizeId(organizationId);
 if(!session?.user_id)throw new DomainError('UNAUTHENTICATED','Authentication required');
 const membership=session.memberships?.find(m=>normalizeId(m.organization_id)===organizationId&&m.status==='active');
 if(!membership)throw new DomainError('FORBIDDEN','Organization access denied');
 return Object.freeze({user_id:normalizeId(session.user_id),email:session.email,email_verified:session.email_verified===true,organization_id:organizationId,role:membership.role,product_rights:Object.freeze([...(membership.product_rights??[])]),capabilities:Object.freeze([...(membership.capabilities??[])])});
}
export function responseError(error,requestId){return {error:{code:error instanceof DomainError?error.code:'INTERNAL_ERROR',message:error instanceof DomainError?error.message:'An internal error occurred',retry_class:error instanceof DomainError?error.retry_class:'permanent-denial',safe_next_action:error instanceof DomainError&&error.code==='UNAUTHENTICATED'?'sign-in':'review-request'},request_id:requestId};}
