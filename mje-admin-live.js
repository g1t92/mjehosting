const $=id=>document.getElementById(id), status=t=>{$('status').textContent=t};
let participants=[],responses=[],matches=[],week='';
const q=s=>encodeURIComponent(s);
function el(tag,text,parent){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(parent)parent.append(n);return n}
function button(parent,label,fn){const b=el('button',label,parent);b.onclick=()=>run(fn,b);return b}
async function run(fn,b){if(b)b.disabled=true;try{await fn()}catch(e){status(e.message);if(b){let msg=el('p',e.message,b.parentElement);msg.setAttribute('role','alert');msg.style.cssText='color:#a12727;flex-basis:100%;margin:6px 0'}}finally{if(b)b.disabled=false}}
// The pilot displays Friday. Existing records, RPCs and invitations use
// the Saturday of that same weekend. Calendar arithmetic stays in UTC.
function nextFriday(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=type=>parts.find(x=>x.type===type).value;
  const today=part('year')+'-'+part('month')+'-'+part('day');
  return shiftDate(today,(5-new Date(today+'T00:00:00Z').getUTCDay()+7)%7);
}
function selectedWeek(){
  const friday=$('week').value;
  if(!friday || new Date(friday+'T00:00:00Z').getUTCDay()!==5)return '';
  return shiftDate(friday,1);
}
async function openWorkspace(){if(!await staff())return;$('loginform').hidden=true;$('workspace').hidden=false;$('week').value=nextFriday();await openStaffView()}
$('loginform').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);run(async()=>{await login(f.get('email'),f.get('password'));e.target.reset();await openWorkspace()},e.target.querySelector('button'))};
$('logout').onclick=logout;$('refresh').onclick=()=>run(load,$('refresh'));
async function load(){if(!await staff())throw Error('Sign in again.');const selected=selectedWeek();if(!selected)throw Error('Choose a Friday.'); await db('mje_weeks','?on_conflict=shabbat','POST',{shabbat:selected},'resolution=ignore-duplicates,return=minimal');const results=await Promise.all([listParticipants(),db('mje_responses','?shabbat=eq.'+q(selected)),db('mje_matches','?shabbat=eq.'+q(selected)+'&status=neq.cancelled')]);if(selected!==selectedWeek())throw Error('Load the selected week first.');week=selected;[participants,responses,matches]=results;render();status('Week of Friday, '+shiftDate(week,-1)+' loaded.')}
const person=id=>participants.find(p=>p.id===id), response=id=>responses.find(r=>r.participant_id===id)||{friday_seats:0,lunch_seats:0};
const field=m=>m==='friday'?'friday_seats':'lunch_seats';
const used=(id,m)=>matches.filter(x=>x.host_id===id&&x.meal===m).reduce((n,x)=>n+(x.party_size||1),0);
function needsSeat(p,meal){
  return response(p.id)[field(meal)]>0 &&
    !matches.some(x=>x.guest_id===p.id && x.meal===meal);
}
function remaining(p,m){return p.status==='approved'?response(p.id)[field(m)]-used(p.id,m):0}
function name(p){return p?householdName(p):'Unknown participant'}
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
    setReturnLink(group.querySelector('.row a'),true);
    for(const link of links) {
      if(link===current) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
    let shown=0;
    for(const row of group.querySelectorAll('.task')) {
      row.hidden=!row.classList.contains(current.id);
      if(!row.hidden) shown++;
    }
    const empty=group.querySelector('.empty');
    empty.hidden=shown>0;
    empty.textContent=current.id==='guest-requests'?'No guest requests for this Shabbat.':current.id.endsWith('-waiting')?'No responses outstanding.':'No '+current.textContent.toLowerCase()+' for this Shabbat.';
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
async function openStaffView() {
  if ($('workspace').hidden) return;
  const views=new Map([
    ['#host-directory',['host','']],['#guest-directory',['guest','']],
    ['#hosts',['host','approved']],['#guests',['guest','approved']],
    ['#pending',['participant','pending']]
  ]);
  const [role,filter]=views.get(location.hash)||[];
  const reporting=location.hash==='#analytics';
  $('analytics').hidden=!reporting;
  $('people-directory').hidden=!role;
  $('dashboard-view').hidden=!!role||reporting;
  $('status').hidden=!!role||reporting;
  for(const id of ['host','guest','dashboard','analytics']) $(id+'-nav').removeAttribute('aria-current');
  if(reporting){
    peopleDirectory.close();
    $('comm_panel').hidden=true;
    $('analytics-nav').setAttribute('aria-current','page');
    return analyticsView.open($('analytics'),$('week').value);
  }
  if(role!=='participant') $((role||'dashboard')+'-nav').setAttribute('aria-current','page');
  if(role){
    const pending=peopleDirectory.loadPeople(role,filter);
    $('people-heading').focus({preventScroll:true});
    $('people-directory').scrollIntoView();
    await pending;
    return;
  }
  const changed=peopleDirectory.close();
  if(!week || changed) {
    await load();
    peopleDirectory.refreshed();
  }
  if(!$('dashboard-view').hidden)navigateDirectory();
}
window.addEventListener('hashchange',()=>run(openStaffView));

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

  const date = new Date(shiftDate(week,-1)+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  $('weekly-title').textContent='Weekly dashboard · '+date;
  const mealMetric=(target,label,people,count)=>{
    const meals=['friday','lunch'].map(meal=>people.reduce((sum,p)=>sum+count(p,meal),0));
    return [target,label,meals[0]+meals[1],meals];
  };
  const weeklyStats=[
    mealMetric('offered-seats','Offered seats',approvedHosts,(p,meal)=>response(p.id)[field(meal)]),
    mealMetric('available-seats','Available seats',approvedHosts,remaining),
    mealMetric('guest-requests','Total guest requests',approvedGuests,(p,meal)=>response(p.id)[field(meal)]),
    mealMetric('remaining-requests','Remaining guest requests',approvedGuests,(p,m)=>needsSeat(p,m)?response(p.id)[field(m)]:0),
    ['suggested-matches','Pending approval',matches.filter(x=>x.status==='suggested').length],
    ['approved-matches','Approved matches',matches.filter(x=>x.status==='approved').length]
  ];
  renderStats('weekly-stats',weeklyStats);
  for (const [role,label,people] of [
    ['host','Host availability',approvedHosts],['guest','Guest requests',approvedGuests]
  ]) {
    const panel=directoryGroup(root,role+'-responses',label+' · '+date,true);
    const filters=el('nav',undefined,panel);
    filters.className='directory-filters';
    filters.setAttribute('aria-label',label+' filters');
    const choices=role==='host'?[['offered-seats','Offered seats'],['available-seats','Available seats']]:[['guest-requests','Total guest requests'],['remaining-requests','Remaining guest requests']];
    choices.push([role+'-all',role==='host'?'All hosts':'All guests'],[role+'-declines','Declines'],[role+'-waiting','Awaiting response']);
    for (const [key,title] of choices) {
      const option=el('a',title,filters);
      option.id=key;
      option.href='#'+key;
    }
    el('p',undefined,panel).className='empty';
    for (const p of people) {
      const reply=responses.find(r=>r.participant_id===p.id);
      const item=el('div',undefined,panel);
      item.className='task '+role+'-all';
      item.id='participant-'+p.id;
      item.tabIndex=-1;
      if(!reply)item.classList.add(role+'-waiting');
      else if(!reply.friday_seats && !reply.lunch_seats)item.classList.add(role+'-declines');
      else item.classList.add(role==='host'?'offered-seats':'guest-requests');
      if(role==='host' && (remaining(p,'friday')>0 || remaining(p,'lunch')>0))
        item.classList.add('available-seats');
      if(role==='guest' && ['friday','lunch'].some(meal=>needsSeat(p,meal)))
        item.classList.add('remaining-requests');
      const details=el('div',undefined,item);
      el('strong',name(p),details);
      el('div',p.neighborhood,details).className='muted';
      renderWeeklyResponse(details,p,reply,date);
    }
  }
  filterDirectory();
  renderMatchingBoard(approvedHosts,approvedGuests,date);
  const out=$('matches');
  out.replaceChildren();
  for(const state of ['suggested','approved']) {
    const label=state==='suggested'?'Pending approval':'Approved matches';
    const group=directoryGroup(out,state+'-matches',label+' · '+date,true);
    const rows=matches.filter(x=>x.status===state);
    if(!rows.length) el('p','No '+label.toLowerCase()+' for this Shabbat.',group);
    for(const x of rows) {
      const p=person(x.guest_id),h=person(x.host_id),row=el('div',undefined,group);
      row.className='panel';
      const meal=x.meal==='friday'?'Friday dinner':'Shabbat lunch';
      el('strong',name(p)+(x.party_size===2?' + '+(person(x.companion_id)?name(person(x.companion_id)):x.companion_name)+' (2 seats)':'')+' → '+name(h)+' · '+meal,row);
      if(x.status==='approved'&&p?.share_consent&&p.status==='approved'&&h?.status==='approved'){
        const handoff=el('div',undefined,row);
        handoff.style.cssText='margin:12px 0;padding:12px;border:1px solid #d9e4e1;border-radius:8px';
        el('strong','Host contact',handoff);
        el('p',name(h)+' · '+(h.phone||'No phone')+' · '+(h.email||'No email'),handoff);
        el('strong','Matched guest',handoff);
        el('p',name(p)+' · '+(p.phone||'No phone')+' · '+(p.email||'No email')+' · '+meal,handoff);
        const subject='MJE Shabbat Connections — '+meal+' — '+date;
        const draft='Hi '+h.first_name+',\n\nThank you for hosting this Shabbat! We matched you with '+name(p)+(x.party_size===2?' and one companion (2 seats)':'')+' for '+meal+' (weekend of '+date+'). Please reach out to your guest directly at '+p.phone+' to coordinate the meal.\n\nThank you!\nThe MJE Team';
        const actions=el('div',undefined,handoff);
        actions.style.cssText='display:flex;flex-wrap:wrap;gap:12px;align-items:center';
        if(h.email&&h.email_consent&&/^[^\s@,:;?]+@[^\s@,:;?]+\.[^\s@,:;?]+$/.test(h.email)){
          if(p.phone?.trim())hostEmailButton(actions,x.id);
          const a=el('a','Draft host email',actions);
          a.href='mailto:'+encodeURIComponent(h.email)+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(draft);
        }
        const phone=(h.phone||'').replace(/[^\d+]/g,'');
        if(h.sms_consent&&/^\+?\d{7,15}$/.test(phone)){
          const a=el('a','Text host',actions);
          a.href='sms:'+phone+'?body='+encodeURIComponent(draft);
        }
        button(actions,'Copy handoff message',async()=>{await navigator.clipboard.writeText(draft);status('Handoff message copied. Review before sending.')});
        el('p','Staff-initiated only. Review before sending; only Draft and Text links open your own messaging app. Respect contact preferences.',handoff).className='muted';
      }
      participantTools.attendance(row,x);
      if(x.status==='suggested'){
        el('p','Pilot administrator approval sends eligible host and guest emails to the test inbox only.',row).className='muted';
        button(row,'Approve',async()=>{
          if(week!==selectedWeek())throw Error('Load the selected week before approving.');
          let result;
          try {
            result=await request('/functions/v1/mje-host-email','POST',{match:x.id,action:'approve'},true,'');
          } catch {
            await load();
            status('Could not confirm approval. Check the refreshed match and test email history.');
            return;
          }
          await load();
          status('Match approved. Test emails — host: '+result.host+', guest: '+result.guest+'.');
        });
      }
      button(row,'Cancel',async()=>{await db('mje_matches','?id=eq.'+q(x.id),'PATCH',{status:'cancelled'});await load()});
    }
  }
}
let matchingMeal = 'friday';
function renderMatchingBoard(hosts, guests, date) {
  const board = $('matching-board');
  board.replaceChildren();
  el('h3', 'Make a match · ' + date, board);
  el(
    'p',
    'Choose a meal, then select one guest and one host. Saving reserves a seat. Approve the pair below to start email delivery.',
    board,
  );
  const meals = el('div', undefined, board);
  const columns = el('div', undefined, board);
  columns.className = 'pair-columns';
  const summary = el('p', undefined, board);
  summary.setAttribute('role', 'status');
  let host, guest;
  const picker=el('label','Link the approved companion',board);
  picker.className='companion-picker';
  const companion=el('select',undefined,picker);
  const prior=el('div',undefined,board);
  const size=()=>guest?response(guest.id)[field(matchingMeal)]:1;
  const linkNeeded=()=>size()===2&&response(guest.id).companion_kind==='guest';
  let version=0;
  const save = button(board, 'Save for approval', async () => {
    if (!week || week !== selectedWeek())
      throw Error('Load the selected week before matching.');
    const payload = {
      shabbat: week,
      guest_id: guest.id,
      ...(linkNeeded()?{companion_id:companion.value}:{}),
      host_id: host.id,
      meal: matchingMeal,
      status: 'suggested',
    };
    const pair = name(guest) + ' → ' + name(host);
    board.inert = true;
    try {
      await db('mje_matches', '', 'POST', payload);
      await load();
      $('matching-board').querySelector('[role=status]').textContent =
        pair + ' saved for approval.';
    } catch {
      await load();
      $('matching-board').querySelector('[role=status]').textContent =
        'Could not confirm this pair. Check the refreshed matches and remaining seats.';
    } finally {
      board.inert = false;
    }
  });
  function refresh() {
    host = guest = null;
    columns.replaceChildren();
    const meal = matchingMeal;
    const available = hosts.filter((p) => remaining(p, meal) > 0);
    const waiting = guests.filter(p=>needsSeat(p,meal));
    function update() {
      const tooSmall=host&&remaining(host,meal)<size();
      picker.hidden=!linkNeeded();
      save.disabled=!(guest&&host)||tooSmall||(linkNeeded()&&!companion.value);
      for(const input of columns.querySelectorAll('[name=pair-host]')){
        input.disabled=remaining(person(input.value),meal)<size();
      }
      summary.textContent = tooSmall?'Choose a host with room for two.':
        guest && host
          ? name(guest) + ' → ' + name(host)
          : guest
            ? 'Choose a host for ' + name(guest)
            : host
              ? 'Choose a guest for ' + name(host)
              : '';
      const revision=++version;
      prior.replaceChildren();
      if(guest&&host){
        const ids=[guest.id,...(linkNeeded()&&companion.value?[companion.value]:[])];
        participantTools.history('host_id=eq.'+q(host.id)+'&status=eq.approved&shabbat=lt.'+q(week)+'&or=(guest_id.in.('+ids.join(',')+'),companion_id.in.('+ids.join(',')+'))').then(rows=>{
          if(revision!==version)return;
          const past=rows.filter(r=>r.status==='approved'&&r.shabbat<week);
          if(past.length){
            const flag=el('details',undefined,prior);flag.className='repeat-warning';
            el('summary','Repeat pairing · '+past.length+' previous matches with this host. Most recent: '+shiftDate(past[0].shabbat,-1),flag);
            for(const previous of past)el('p',shiftDate(previous.shabbat,previous.meal==='friday'?-1:0)+' · '+(previous.meal==='friday'?'Dinner':'Lunch'),flag);
          }
          else el('small','No previous approved matches together.',prior);
        }).catch(()=>{if(revision===version)prior.textContent='History unavailable.'});
      }
    }
    companion.onchange=update;
    for (const [role, title, people] of [
      ['guest', 'Unmatched guests', waiting],
      ['host', 'Available hosts', available],
    ]) {
      const list = el('fieldset', undefined, columns);
      el('legend', title + ' (' + people.length + ')', list);
      if (!people.length)
        el(
          'p',
          role === 'guest' ? 'No unmatched requests.' : 'No seats available.',
          list,
        );
      for (const p of people) {
        const card = el('label', undefined, list);
        const choice = el('input', undefined, card);
        choice.type = 'radio';choice.value=p.id;
        choice.name = 'pair-' + role;
        choice.disabled = role === 'guest' && !p.share_consent;
        choice.onchange = () => {
          if (role === 'host') host = p;
          else {
            guest=p;
            companion.replaceChildren();el('option','Choose the matching profile',companion).value='';
            for(const other of guests.filter(g=>g.id!==guest.id&&g.share_consent&&!response(g.id)[field(meal)]&&!matches.some(m=>m.meal===meal&&(m.guest_id===g.id||m.companion_id===g.id)))){
              el('option',name(other)+' · '+other.neighborhood,companion).value=other.id;
            }
          }
          update();
        };
        const details = el('div', undefined, card);
        el('strong', name(p), details);
        el(
          'div',
          p.neighborhood || 'Neighborhood unspecified',
          details,
        ).className = 'muted';
        if (role === 'host')
          el('div', 'Open seats: ' + remaining(p, meal), details);
        if(role==='guest'&&response(p.id)[field(meal)]===2)el('div','2 seats · '+response(p.id).companion_name+' ('+response(p.id).companion_kind+')',details);
        if (response(p.id).notes) el('div', response(p.id).notes, details);
        if (choice.disabled) el('div', 'Sharing consent missing', details);
      }
    }
    update();
  }
  for (const [key, label] of [
    ['friday', 'Friday dinner'],
    ['lunch', 'Shabbat lunch'],
  ]) {
    const tab = el('button', label, meals);
    tab.setAttribute('aria-pressed', String(key === matchingMeal));
    tab.onclick = () => {
      if (key === matchingMeal) return;
      matchingMeal = key;
      for (const item of meals.children)
        item.setAttribute('aria-pressed', String(item === tab));
      refresh();
    };
  }
  refresh();
}
run(openWorkspace);

function hostEmailButton(actions, match) {
  const call = (action, ticket) =>
    request(
      '/functions/v1/mje-host-email',
      'POST',
      { match, action, ticket },
      true,
      '',
    );
  const note = el('span', 'Test inbox only', actions);
  note.setAttribute('role', 'status');
  function describe(result) {
    const labels = {
      accepted: 'Test accepted by Resend',
      failed: 'Test rejected',
      sending: 'Sending or awaiting review',
      unknown: 'Outcome unknown — check Resend before retrying',
    };
    return (
      labels[result.status] +
      ' · ' +
      new Date(result.timestamp).toLocaleString()
    );
  }
  const open = button(actions, 'Send host email', async () => {
    note.textContent = 'Checking test access and consent…';
    let preview;
    try {
      preview = await call('preview');
    } catch {
      note.textContent =
        'Preview unavailable. Check pilot administrator access and consent.';
      return;
    }
    if (!open.isConnected) return;
    note.textContent = preview.status ? describe(preview) : 'Test inbox only';
    const dialog = el('dialog', undefined, document.body);
    dialog.style.cssText =
      'max-width:min(32rem,85vw);border:1px solid #d9e4e1;border-radius:12px;overflow-wrap:anywhere';
    dialog.setAttribute('aria-label', 'Host email preview');
    dialog.onclose = () => dialog.remove();
    el('h2', 'Host email preview', dialog);
    el(
      'p',
      'Test only · To ' +
        preview.to +
        ' · The host will not receive this email.',
      dialog,
    );
    el('strong', preview.subject, dialog);
    el('p', preview.body, dialog).style.whiteSpace = 'pre-wrap';
    if (preview.status) el('p', describe(preview), dialog);
    const cancel = el('button', 'Cancel', dialog);
    cancel.onclick = () => dialog.close();
    if (preview.action) {
      const label = {
        send: 'Confirm test send',
        resend: 'Confirm test resend',
        retry: 'Confirm test retry',
      }[preview.action];
      const confirm = el('button', label, dialog);
      confirm.onclick = async () => {
        if (confirm.disabled) return;
        confirm.disabled = true;
        dialog.close();
        open.disabled = true;
        note.textContent = 'Sending test…';
        try {
          const result = await call(preview.action, preview.ticket);
          note.textContent = describe(result);
          if (result.status === 'accepted')
            open.textContent = 'Resend host email';
        } catch {
          note.textContent =
            'Could not confirm result. Reopen preview to check status.';
        } finally {
          open.disabled = false;
        }
      };
    }
    dialog.showModal();
  });
}
