// Explicit UTC evidence avoids guessing a local instant during DST gaps or folds.
const utc = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) throw Error('explicit UTC timestamp required');
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value.replace(/Z$/, value.includes('.') ? 'Z' : '.000Z')) throw Error('invalid UTC timestamp');
  return time;
};
const interval = row => {const start=utc(row.start),end=utc(row.end);if(end<=start)throw Error('invalid interval');return {start,end};};
const merge = rows => rows.sort((a,b)=>a.start-b.start).reduce((out,row)=>{const last=out.at(-1);if(last&&row.start<=last.end)last.end=Math.max(last.end,row.end);else out.push({...row});return out;},[]);
export function calendarProposal(input, calendar) {
  const ids=input.participants?.map(p=>p.id);
  if(!ids?.length||ids.some((id,i)=>typeof id!=='string'||!id||input.participants[i].verified!==true)||new Set(ids).size!==ids.length)throw Error('verified unique participants required');
  if(!Number.isInteger(input.durationMinutes)||input.durationMinutes<1||input.durationMinutes>1440)throw Error('invalid duration');
  if(!Array.isArray(input.availability)||!input.availability.length||input.availability.length>1000||!Array.isArray(calendar)||calendar.length>1000)throw Error('bounded explicit availability required');
  const window=interval(input.window), duration=input.durationMinutes*60000;
  const availability=input.availability.map((row,index)=>{if(!ids.includes(row.participantId))throw Error('unknown availability participant');return {...interval(row),participantId:row.participantId,index};});
  const busy=calendar.map((row,index)=>{if(typeof row.id!=='string'||!row.id||!Array.isArray(row.participantIds)||!row.participantIds.length||row.participantIds.some(id=>!ids.includes(id)))throw Error('calendar identity required');return {...interval(row),id:row.id,index};});
  let common=[window];
  for(const id of ids){const available=merge(availability.filter(r=>r.participantId===id));common=merge(common.flatMap(a=>available.map(b=>({start:Math.max(a.start,b.start),end:Math.min(a.end,b.end)})).filter(r=>r.end>r.start)));}
  for(const block of busy){common=common.flatMap(slot=>block.start>=slot.end||block.end<=slot.start?[slot]:[{start:slot.start,end:Math.min(slot.end,block.start)},{start:Math.max(slot.start,block.end),end:slot.end}].filter(r=>r.end>r.start));}
  const format=new Intl.DateTimeFormat('en-GB',{timeZone:input.timezone,dateStyle:'full',timeStyle:'long'});
  const candidates=common.filter(r=>r.end-r.start>=duration).slice(0,20).map(slot=>({start:new Date(slot.start).toISOString(),end:new Date(slot.start+duration).toISOString(),localStart:format.format(slot.start),localEnd:format.format(slot.start+duration),availabilityIndexes:availability.filter(a=>a.start<slot.start+duration&&a.end>slot.start).map(a=>a.index)}));
  return {status:candidates.length?'candidates':'no-common-availability',timezone:input.timezone,candidates,consideredCalendar:busy.map(b=>({id:b.id,index:b.index})),availabilityIndexes:availability.map(a=>a.index),window:{start:new Date(window.start).toISOString(),end:new Date(window.end).toISOString()},durationMinutes:input.durationMinutes};
}
export function eventConflicts(input, calendar=[]) {
  const proposed=interval(input);
  if(!Array.isArray(calendar)||calendar.length>1000)throw Error('bounded calendar required');
  return calendar.map((row,index)=>({...interval(row),index,id:row.id??null})).filter(row=>row.start<proposed.end&&row.end>proposed.start).map(row=>({calendarIndex:row.index,calendarId:row.id,overlapStart:new Date(Math.max(row.start,proposed.start)).toISOString(),overlapEnd:new Date(Math.min(row.end,proposed.end)).toISOString()}));
}
