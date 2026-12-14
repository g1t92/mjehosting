(()=>{
const $c=id=>document.getElementById(id);
let templates=[], current=null, dirty=false;
const fields=['subject','body','cta_label','cta_url','status'];
const samples={first_name:'Alex',shabbat_date:'December 19, 2026',meal:'Friday night dinner',guest_matches:'Example guest — Friday night dinner — 212-555-0100',host_registration_url:'[Host registration link — pending launch]',guest_registration_url:'[Guest registration link — pending launch]',weekly_url:'[Personalized weekly link — not yet active]'};
const fill=s=>s.replace(/\{\{(\w+)\}\}/g,(m,k)=>samples[k]??m);
const val=k=>$c('comm_'+k).value;
const message=s=>{$c('comm_statusmsg').textContent=s};
function preview(){ $c('comm_preview_subject').textContent=fill(val('subject'));$c('comm_preview_body').textContent=fill(val('body'));$c('comm_preview_cta').textContent=fill(val('cta_label'));$c('comm_preview_cta').hidden=!val('cta_label');$c('comm_preview_url').textContent=fill(val('cta_url')); }
const testButton=$c('comm_test');
const testStatus=$c('comm_test_status');
let sending=false;
function updateTestButton(){
 testButton.disabled=sending || !current || $c('comm_save').disabled;
 testButton.textContent=sending?'Sending…':'Send test email';
}
testButton.onclick=async()=>{
 if(sending || testButton.disabled || !current)return;
 if(dirty){
  testStatus.textContent='Save your changes before sending a test email.';
  return;
 }
 const template=current;
 sending=true;
 updateTestButton();
 testStatus.textContent='Sending test email for '+template.title+'…';
 try{
  if(!await staff() || !token){
   testStatus.textContent='Staff access could not be verified. Check your connection and sign in again.';
   return;
  }
  // The function allows no REST Prefer header and chooses the recipient server-side.
  const result=await request('/functions/v1/mje-test-email','POST',{template_id:template.id},true,null);
  testStatus.textContent=result?.accepted===true
   ? 'Test email for '+template.title+' accepted for delivery to the test inbox.'
   : 'Test email was not accepted. Check the saved template and test email configuration.';
 }catch{
  testStatus.textContent='Could not confirm the test email for '+template.title+'. Check the test inbox and your connection before retrying.';
 }finally{
  sending=false;
  updateTestButton();
 }
};
function choose(id){if(dirty&&!confirm('Discard unsaved template edits?')){$c('comm_select').value=current.id;return}current=templates.find(t=>t.id===id);updateTestButton();if(!sending)testStatus.textContent="";if(!current)return;for(const k of fields)$c('comm_'+k).value=current[k];dirty=false;preview();message('');}
async function loadTemplates(){if(!await staff())throw Error('Staff sign-in required.');templates=await db('mje_email_templates','?select=*&order=sort_order.asc');const select=$c('comm_select');select.replaceChildren();for(const category of [...new Set(templates.map(t=>t.category))]){const group=document.createElement('optgroup');group.label=category;for(const t of templates.filter(t=>t.category===category)){const o=document.createElement('option');o.value=t.id;o.textContent=t.title+' · '+t.status;group.append(o)}select.append(group)}if(templates.length){select.value=templates.find(t=>t.id===current?.id)?.id||templates[0].id;dirty=false;choose(select.value)}else{current=null;updateTestButton()}}
$c('comm_open').onclick=async()=>{if(!await staff()){message('Sign in again.');return} $c('comm_panel').hidden=false;try{await loadTemplates();$c('comm_panel').scrollIntoView({behavior:'smooth',block:'start'})}catch(e){message(e.message)}};
$c('comm_select').onchange=e=>choose(e.target.value);
for(const k of fields)$c('comm_'+k).addEventListener('input',()=>{dirty=true;preview()});
$c('comm_form').onsubmit=async e=>{e.preventDefault();if(!current)return;const b=$c('comm_save');b.disabled=true;updateTestButton();if(!sending)testStatus.textContent="";try{const payload=Object.fromEntries(fields.map(k=>[k,val(k)]));payload.updated_at=new Date().toISOString();const result=await db('mje_email_templates','?id=eq.'+encodeURIComponent(current.id)+'&updated_at=eq.'+encodeURIComponent(current.updated_at),'PATCH',payload,'return=representation');if(!Array.isArray(result)||result.length!==1)throw Error('Save conflict or access denied. Reload the library before editing again.');current=result[0];dirty=false;await loadTemplates();message('Saved successfully.')}catch(e){message(e.message)}finally{b.disabled=false;updateTestButton()}};
$c('comm_copy').onclick=async()=>{try{await navigator.clipboard.writeText('Subject: '+val('subject')+'\n\n'+val('body')+(val('cta_label')?'\n\n'+val('cta_label')+': '+val('cta_url'):''));message('Draft copied with personalization placeholders. Replace them before sending.')}catch(e){message('Clipboard unavailable. Select and copy the text manually.')}};
})();