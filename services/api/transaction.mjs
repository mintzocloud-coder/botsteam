/** Normalize a PGlite transaction or a node-postgres Pool. Never issue BEGIN via Pool.query. */
export function transactionalDatabase(db){
 if(typeof db?.transaction==='function')return db;
 if(typeof db?.connect!=='function')throw new Error('A transaction-capable database or pg.Pool is required');
 return {transaction:async work=>{const client=await db.connect();try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}};
}
