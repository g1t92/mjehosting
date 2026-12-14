const $=id=>document.getElementById(id), status=t=>{$('status').textContent=t};
let historyEvents=[],participants=[],responses=[],matches=[],week='';
const q=s=>encodeURIComponent(s);
function el(tag,text,parent){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(parent)parent.append(n);return n}
function button(parent,label,fn){const b=el('button',label,parent);b.onclick=()=>run(fn,b);return b}
async function run(fn,b){if(b)b.disabled=true;try{await fn()}catch(e){status(e.message);if(b){let msg=el('p',e.message,b.parentElement);msg.setAttribute('role','alert');msg.style.cssText='color:#a12727;flex-basis:100%;margin:6px 0'}}finally{if(b)b.disabled=false}}
function nextSaturday(){const d=new Date(new Date().toLocaleDateString('en-US',{timeZone:'America/New_York'}));d.setDate(d.getDate()+(6-d.getDay()+7)%7);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
async function openWorkspace(){if(!await staff())return;$('loginform').hidden=true;$('workspace').hidden=false;$('week').value=nextSaturday();await load();navigateDirectory()}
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
  for (const [target, label, value, meals] of entries) {
    const tile = el('a', undefined, stats);
    tile.href = '#'+target;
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
function setReturnLink(back, weekly) {
  back.textContent=weekly?'Back to weekly dashboard':'Back to overview';
  back.href=weekly?'#weekly-dashboard':'#participant-summary';
}
function directoryGroup(parent, id, label, weekly=false) {
  const group=el('section',undefined,parent);
  group.id=id;
  group.tabIndex=-1;
  group.className='directory-group'+(weekly?'':' panel');
  const header=el('div',undefined,group);
  header.className='row';
  const heading=el(weekly?'h3':'h2',label,header);
  heading.id=id+'-title';
  group.setAttribute('aria-labelledby',heading.id);
  setReturnLink(el('a',undefined,header),weekly);
  return group;
}

// Filter existing cards in place so navigating never reloads data or resets inputs.
function filterDirectory() {
  for (const filters of document.querySelectorAll('.directory-filters')) {
    const group=filters.parentElement;
    const links=[...filters.querySelectorAll('a')];
    const current=links.find(link=>link.hash===location.hash)||links[0];
    setReturnLink(group.querySelector('.row a'),current!==links[0]);
    for(const link of links) {
      if(link===current) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
    let shown=0;
    for(const row of group.querySelectorAll('.task')) {
      row.hidden=current!==links[0] && !row.classList.contains(current.id);
      if(!row.hidden) shown++;
    }
    const empty=group.querySelector('.empty');
    empty.hidden=shown>0;
    empty.textContent=current===links[0]?'No approved '+group.id+' yet.':'No '+current.textContent.toLowerCase()+' for this Shabbat.';
  }
}
function navigateDirectory() {
  filterDirectory();
  const target=$(location.hash.slice(1));
  if(!target || $('workspace').hidden) return;
  if(target.id==='weekly-links'){
    target.scrollIntoView();
    return;
  }
  const section=target.closest('.directory-group,#participant-summary,#weekly-dashboard');
  if(!section || (target!==section && !target.matches('.directory-filters a'))) return;
  section.focus({preventScroll:true});
  section.scrollIntoView();
}
window.addEventListener('hashchange',navigateDirectory);

function render(){
  const root=$('directory');
  root.replaceChildren();
  const approvedHosts=participants.filter(p=>p.role==='host' && p.status==='approved');
  const approvedGuests=participants.filter(p=>p.role==='guest' && p.status==='approved');
  weeklyLinks.render(week, [...approvedHosts,...approvedGuests], responses);
  const groups=[
    ['hosts','Approved hosts',approvedHosts],
    ['guests','Approved guests',approvedGuests],
    ['pending','Pending vetting',participants.filter(p=>p.status==='pending')]
  ];
  renderStats('participant-stats',groups.map(([id,label,people])=>[id,label,people.length]));
  const rejected=participants.filter(p=>p.status==='rejected');
  if(rejected.length)groups.push(['rejected','Rejected and deactivated',rejected]);
  const date = new Date(week+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  $('weekly-title').textContent='Weekly dashboard · '+date;
  const seatMetric=(target,label,count)=>{
    const meals=['friday','lunch'].map(meal=>approvedHosts.reduce((sum,p)=>sum+count(p,meal),0));
    return [target,label,meals[0]+meals[1],meals];
  };
  const weeklyStats=[
    seatMetric('offered-seats','Offered seats',(p,meal)=>response(p.id)[field(meal)]),
    seatMetric('available-seats','Available seats',remaining),
    ['guest-requests','Guest requests',approvedGuests.reduce((n,p)=>n+response(p.id).friday_seats+response(p.id).lunch_seats,0)],
    ['suggested-matches','Suggested matches',matches.filter(x=>x.status==='suggested').length],
    ['approved-matches','Approved matches',matches.filter(x=>x.status==='approved').length]
  ];
  renderStats('weekly-stats',weeklyStats);
  for (const [id,label,people] of groups) {
    const panel=directoryGroup(root,id,label);
    const empty=el('p','No participants awaiting review.',panel);
    empty.className='empty';
    empty.hidden=people.length>0;
    if(id==='hosts' || id==='guests'){
      const filters=el('nav',undefined,panel);
      filters.className='directory-filters';
      filters.setAttribute('aria-label',label+' filters');
      el('a','All '+id,filters).href='#'+id;
      const choices=id==='hosts' ? ['offered-seats','available-seats'] : ['guest-requests'];
      for (const [key,title] of weeklyStats) {
        if(!choices.includes(key)) continue;
        const option=el('a',title,filters);
        option.id=key;
        option.href='#'+key;
      }
      el('small','Shabbat · '+date,filters);
      panel.append(empty);
    }
    for (const p of people) {
      const role=p.role;
      const item=el('div',undefined,panel);
      item.className='task';
      item.id='participant-'+p.id;
      item.tabIndex=-1;
      if(response(p.id).friday_seats || response(p.id).lunch_seats)
        item.classList.add(role==='host'?'offered-seats':'guest-requests');
      if(role==='host' && (remaining(p,'friday')>0 || remaining(p,'lunch')>0))
        item.classList.add('available-seats');
      const details=el('div',undefined,item);el('strong',name(p)+' — '+(p.status==='approved'?'':role+' · ')+p.status,details);el('p',p.neighborhood+' | '+p.email+' | '+p.phone,details);if(p.connection)el('p',p.connection,details);const vet=el('div',undefined,details);vet.style.cssText='display:flex;flex-wrap:wrap;gap:12px;margin:12px 0 16px;align-items:center';for(const s of ['approved','rejected','pending'].filter(s=>s!==p.status))button(vet,({approved:'Approve',rejected:'Reject',pending:'Return to pending'})[s],async()=>{const updated=await db('mje_participants','?id=eq.'+q(p.id)+'&status=eq.'+q(p.status),'PATCH',{status:s},'return=representation');if(!Array.isArray(updated)||updated.length!==1||updated[0].status!==s)throw Error('Status was not saved. Sign out and back in, then retry.');await load();status(name(p)+' — '+s);$('participant-'+p.id)?.focus();});button(vet,'Edit details',async()=>{const values={};for(const [k,label] of [['first_name','First name'],['last_name','Last name'],['email','Email'],['phone','Phone'],['neighborhood','Neighborhood']]){const v=prompt(label,p[k]);if(v===null)return;if(!v.trim())throw Error('Fields cannot be empty');values[k]=v.trim()}await db('mje_participants','?id=eq.'+q(p.id),'PATCH',values);await load()});button(vet,'Deactivate',async()=>{if(!confirm('Deactivate this participant and cancel their active matches?'))return;await db('mje_participants','?id=eq.'+q(p.id),'PATCH',{status:'rejected',email_consent:false,sms_consent:false});await load()});const del=button(vet,'Delete permanently',async()=>{if(!confirm('Permanently delete '+name(p)+'? This removes their registration, weekly responses, invitations, matches and communication history. This cannot be undone.'))return;const deleted=await db('rpc/mje_delete_participant','','POST',{p_id:p.id},'return=representation');if(deleted!==true)throw Error('Participant was not deleted. Refresh and try again.');await load();status('Participant permanently deleted.');});del.style.cssText='background:#fff;color:#a12727;border:1px solid #a12727';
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
  if(role==='guest' && (reply?.friday_seats || reply?.lunch_seats))
    el('p','Requested · '+[reply.friday_seats && 'Friday dinner',reply.lunch_seats && 'Shabbat lunch'].filter(Boolean).join(' and '),details);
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
  await load()})}
  }
  filterDirectory();
  const out=$('matches');
  out.replaceChildren();
  for(const state of ['suggested','approved']) {
    const label=state==='suggested'?'Suggested matches':'Approved matches';
    const group=directoryGroup(out,state+'-matches',label+' · '+date,true);
    const rows=matches.filter(x=>x.status===state);
    if(!rows.length) el('p','No '+label.toLowerCase()+' for this Shabbat.',group);
    for(const x of rows) {
      const p=person(x.guest_id),h=person(x.host_id),row=el('div',undefined,group);
      row.className='panel';
      const meal=x.meal==='friday'?'Friday dinner':'Shabbat lunch';
      el('strong',name(p)+' → '+name(h)+' · '+meal,row);
      if(x.status==='approved'&&p?.share_consent&&p.status==='approved'&&h?.status==='approved')el('p','Host handoff: '+name(p)+' · '+p.phone,row);
      if(x.status==='suggested')button(row,'Approve',async()=>{await db('mje_matches','?id=eq.'+q(x.id),'PATCH',{status:'approved'});await load()});
      button(row,'Cancel',async()=>{await db('mje_matches','?id=eq.'+q(x.id),'PATCH',{status:'cancelled'});await load()});
    }
  }
}
$('generate').onclick=()=>run(async()=>{await load();let count=0;for(const p of participants.filter(p=>p.role==='guest'&&p.status==='approved'&&p.share_consent)){for(const m of ['friday','lunch']){if(response(p.id)[field(m)]!==1||matches.some(x=>x.guest_id===p.id&&x.meal===m))continue;const h=participants.filter(h=>h.role==='host'&&remaining(h,m)>0).sort((a,b)=>Number(b.neighborhood===p.neighborhood)-Number(a.neighborhood===p.neighborhood)||remaining(b,m)-remaining(a,m))[0];if(!h)continue;const payload={shabbat:week,guest_id:p.id,host_id:h.id,meal:m,status:'suggested'};await db('mje_matches','','POST',payload);matches.push(payload);count++}}await load();status(count+' suggestions created. Review before sharing.')},$('generate'));
run(openWorkspace);
