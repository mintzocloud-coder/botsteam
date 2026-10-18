/** Adapt pg.Pool. Each transaction owns one checked-out connection until rollback/commit. */
export function pgPoolAdapter(pool) {
 if(typeof pool?.connect!=='function'||typeof pool.query!=='function') throw new Error('pg.Pool required');
 return {
  query:(text,params)=>pool.query(text,params),
  transaction:async work=>{
   const client=await pool.connect();let started=false,discardError;
   try {await client.query('BEGIN');started=true;const result=await work({query:(text,params)=>client.query(text,params)});await client.query('COMMIT');return result;}
   catch(error) {if(started)try{await client.query('ROLLBACK');}catch(rollbackError){discardError=rollbackError;}else discardError=error;throw error;}
   finally {client.release(discardError);}
  }
 };
}
