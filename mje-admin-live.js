const $=id=>document.getElementById(id), status=t=>{$('status').textContent=t};
let historyEvents=[],participants=[],responses=[],matches=[],week='';
const q=s=>encodeURIComponent(s);
function el(tag,text,parent){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(parent)parent.append(n);return n}
function button(parent,label,fn){const b=el('button',label,parent);b.onclick=()=>run(fn,b);return b}
async function run(fn,b){if(b)b.disabled=true;try{await fn()}catch(e){status(e.message);if(b){let msg=el('p',e.message,b.parentElement);msg.setAttribute('role','alert');msg.style.cssText='color:#a12727;flex-basis:100%;margin:6px 0'}}finally{if(b)b.disabled=false}}
function nextSaturday(){const d=new Date(new Date().toLocaleDateString('en-US',{timeZone:'America/New_York'}));d.setDate(d.getDate()+(6-d.getDay()+7)%7);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
async function openWorkspace(){if(!await staff())return;$('loginform').hidden=true;$('workspace').hidden=false;$('week').value=nextSaturday();await load()}
$('loginform').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);run(async()=>{await login(f.get('email'),f.get('password'));e.target.reset();await openWorkspace()},e.target.querySelector('button'))};
$('logout').onclick=logout;$('refresh').onclick=()=>run(load,$('refresh'));
async function load(){if(!await staff())throw Error('Sign in again.');const selected=$('week').value;if(!selected||new Date(selected+'T12:00:00Z').getUTCDay()!==6)throw Error('Choose a Saturday.'); await db('mje_weeks','?on_conflict=shabbat','POST',{shabbat:selected},'resolution=ignore-duplicates,return=minimal');const results=await Promise.all([db('mje_participants','?select=*&order=created_at.desc'),db('mje_responses','?shabbat=eq.'+q(selected)),db('mje_matches','?shabbat=eq.'+q(selected)+'&status=neq.cancelled'),pilotHistory.list().catch(()=>null)]);if(selected!==$('week').value)throw Error('Load the selected week first.');week=selected;[participants,responses,matches,historyEvents]=results;render();status('Week loaded: '+week)}
const person=id=>participants.find(p=>p.id===id), response=id=>responses.find(r=>r.participant_id===id)||{friday_seats:0,lunch_seats:0};
const field=m=>m==='friday'?'friday_seats':'lunch_seats';
const used=(id,m)=>matches.filter(x=>x.host_id===id&&x.meal===m).length;
function remaining(p,m){return p.status==='approved'?response(p.id)[field(m)]-used(p.id,m):0}
function name(p){return p?p.first_name+' '+p.last_name:'Unknown participant'}
function renderStats(id, entries) {
  const stats = $(id);
  stats.replaceChildren();
  for (const [label, value, meals] of entries) {
    const tile = el('div', undefined, stats);
    tile.className = 'stat';
    el('small', label, tile);
    el('strong', String(value), tile);
    if (meals) {
      const breakdown=el('div',undefined,tile);
      breakdown.className='meal-counts';
      el('span','Friday dinner · '+meals[0],breakdown);
      el('span','Shabbat lunch · '+meals[1],breakdown);
    }
  }
}
function render(){
  const root=$('directory');
  root.replaceChildren();
  const approvedHosts=participants.filter(p=>p.role==='host' && p.status==='approved');
  const approvedGuests=participants.filter(p=>p.role==='guest' && p.status==='approved');
  weeklyLinks.render(week, [...approvedHosts,...approvedGuests], responses);
  renderStats('participant-stats', [
    ['Approved hosts',approvedHosts.length],
    ['Approved guests',approvedGuests.length],
    ['Pending vetting',participants.filter(p=>p.status==='pending').length]
  ]);
  const date = new Date(week+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  $('weekly-title').textContent='Weekly dashboard · '+date;
  const seatMetric=(label,count)=>{
    const meals=['friday','lunch'].map(meal=>approvedHosts.reduce((sum,p)=>sum+count(p,meal),0));
    return [label,meals[0]+meals[1],meals];
  };
  renderStats('weekly-stats', [
    seatMetric('Offered seats',(p,meal)=>response(p.id)[field(meal)]),
    seatMetric('Available seats',remaining),
    ['Guest requests',approvedGuests.reduce((n,p)=>n+response(p.id).friday_seats+response(p.id).lunch_seats,0)],
    ['Suggested matches',matches.filter(x=>x.status==='suggested').length],
    ['Approved matches',matches.filter(x=>x.status==='approved').length]
  ]);
  for(const role of ['host','guest']){const panel=el('section',undefined,root);panel.className='panel';el('h2',role==='host'?'Hosts':'Guests',panel);for(const p of participants.filter(x=>x.role===role)){const item=el('div',undefined,panel);item.className='task';const details=el('div',undefined,item);el('strong',name(p)+' — '+p.status,details);el('p',p.neighborhood+' | '+p.email+' | '+p.phone,details);if(p.connection)el('p',p.connection,details);const vet=el('div',undefined,details);vet.style.cssText='display:flex;flex-wrap:wrap;gap:12px;margin:12px 0 16px;align-items:center';for(const s of ['approved','rejected','pending'].filter(s=>s!==p.status))button(vet,({approved:'Approve',rejected:'Reject',pending:'Return to pending'})[s],async()=>{const updated=await db('mje_participants','?id=eq.'+q(p.id)+'&status=eq.'+q(p.status),'PATCH',{status:s},'return=representation');if(!Array.isArray(updated)||updated.length!==1||updated[0].status!==s)throw Error('Status was not saved. Sign out and back in, then retry.');await load();status(name(p)+' — '+s);});button(vet,'Edit details',async()=>{const values={};for(const [k,label] of [['first_name','First name'],['last_name','Last name'],['email','Email'],['phone','Phone'],['neighborhood','Neighborhood']]){const v=prompt(label,p[k]);if(v===null)return;if(!v.trim())throw Error('Fields cannot be empty');values[k]=v.trim()}await db('mje_participants','?id=eq.'+q(p.id),'PATCH',values);await load()});button(vet,'Deactivate',async()=>{if(!confirm('Deactivate this participant and cancel their active matches?'))return;await db('mje_participants','?id=eq.'+q(p.id),'PATCH',{status:'rejected',email_consent:false,sms_consent:false});await load()});const del=button(vet,'Delete permanently',async()=>{if(!confirm('Permanently delete '+name(p)+'? This removes their registration, weekly responses, invitations, matches and communication history. This cannot be undone.'))return;const deleted=await db('rpc/mje_delete_participant','','POST',{p_id:p.id},'return=representation');if(deleted!==true)throw Error('Participant was not deleted. Refresh and try again.');await load();status('Participant permanently deleted.');});del.style.cssText='background:#fff;color:#a12727;border:1px solid #a12727';
const events=historyEvents?.filter(event=>event.participant_id===p.id);
if(!events)el('p','Email history unavailable. Reload the week to retry.',details);
else if(events.length){
 const panel=el('section',undefined,details);
 panel.style.cssText='background:#f1f6f6;padding:14px;border-radius:8px;overflow-wrap:anywhere';
 el('h3','Test email history',panel);
 for(const event of events)pilotHistory.show(panel,event);
}
const reply=responses.find(r=>r.participant_id===p.id);
if(p.status==='approved'){
  el('p',!reply?'Awaiting weekly response':reply.friday_seats||reply.lunch_seats?'Weekly response saved':'Unavailable this week',details);
  if(role==='host' && reply)el('p','Available seats · Friday dinner '+remaining(p,'friday')+' of '+reply.friday_seats+
    ' · Shabbat lunch '+remaining(p,'lunch')+' of '+reply.lunch_seats,details);
  if(reply?.notes)el('p','Notes · '+reply.notes,details);
}
const availability=el('div',undefined,details);availability.style.cssText='display:flex;flex-wrap:wrap;align-items:end;gap:16px;margin:16px 0';const inputs={};for(const m of ['friday','lunch']){const l=el('label',m==='friday'?'Friday seats':'Lunch seats',availability),i=el('input',undefined,l);l.style.cssText='display:flex;flex-direction:column;gap:6px';i.style.cssText='width:100px;min-height:42px;padding:8px;border:1px solid #bdcbd0;border-radius:8px';i.type='number';i.min=0;i.max=role==='host'?30:1;i.value=response(p.id)[field(m)];inputs[m]=i}button(availability,'Save weekly response',async()=>{if($('week').value!==week)throw Error('Load the selected week first.');const a=Number(inputs.friday.value),b=Number(inputs.lunch.value);if(!inputs.friday.checkValidity()||!inputs.lunch.checkValidity()||!Number.isInteger(a)||!Number.isInteger(b))throw Error('Invalid seat count');
  const values={friday_seats:a,lunch_seats:b};
  // A participant may have submitted a response since the dashboard loaded.
  const saved=reply
    ? await db('mje_responses','?participant_id=eq.'+q(p.id)+'&shabbat=eq.'+q(week)
        +'&updated_at=eq.'+q(reply.updated_at)+'&friday_seats=eq.'+reply.friday_seats
        +'&lunch_seats=eq.'+reply.lunch_seats,'PATCH',values,'return=representation')
    : await db('mje_responses','?on_conflict=participant_id,shabbat','POST',
        {participant_id:p.id,shabbat:week,...values},'resolution=ignore-duplicates,return=representation');
  if(!saved?.length)throw Error('The response changed. Load the week again before editing.');
  await load()})}}const out=$('matches');out.replaceChildren();for(const x of matches){const p=person(x.guest_id),h=person(x.host_id),row=el('div',undefined,out);row.className='panel';el('strong',name(p)+' → '+name(h)+' | '+x.meal+' | '+x.status,row);if(x.status==='approved'&&p?.share_consent&&p.status==='approved'&&h?.status==='approved')el('p','Host handoff: '+name(p)+' · '+p.phone,row);if(x.status==='suggested')button(row,'Approve',async()=>{await db('mje_matches','?id=eq.'+q(x.id),'PATCH',{status:'approved'});await load()});button(row,'Cancel',async()=>{await db('mje_matches','?id=eq.'+q(x.id),'PATCH',{status:'cancelled'});await load()})}if(!matches.length)el('p','No matches for this week.',out)}
$('generate').onclick=()=>run(async()=>{await load();let count=0;for(const p of participants.filter(p=>p.role==='guest'&&p.status==='approved'&&p.share_consent)){for(const m of ['friday','lunch']){if(response(p.id)[field(m)]!==1||matches.some(x=>x.guest_id===p.id&&x.meal===m))continue;const h=participants.filter(h=>h.role==='host'&&remaining(h,m)>0).sort((a,b)=>Number(b.neighborhood===p.neighborhood)-Number(a.neighborhood===p.neighborhood)||remaining(b,m)-remaining(a,m))[0];if(!h)continue;const payload={shabbat:week,guest_id:p.id,host_id:h.id,meal:m,status:'suggested'};await db('mje_matches','','POST',payload);matches.push(payload);count++}}await load();status(count+' suggestions created. Review before sharing.')},$('generate'));
run(openWorkspace);
