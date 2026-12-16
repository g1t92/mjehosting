const MJE_URL='https://npeumtdkuywfhpbjvkxu.supabase.co', MJE_KEY='sb_publishable_h65KPPNIlHeTpB5u5Ha5yw_m1sFnHcS';
let token=sessionStorage.getItem('mje-preview-token')||'';
async function request(path,method='GET',body,auth=true,prefer='return=minimal'){
 const headers={apikey:MJE_KEY,'Content-Type':'application/json'};
 if(prefer)headers.Prefer=prefer;
 if(auth&&token)headers.Authorization='Bearer '+token;
 const r=await fetch(MJE_URL+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 if(!r.ok)throw Error('Request failed ('+r.status+'). Check authorization or input.');
 return r.status===204?null:await r.text().then(t=>t?JSON.parse(t):null);
}
const db=(table,query='',method='GET',body,prefer)=>request('/rest/v1/'+table+query,method,body,true,prefer);
async function staff(){if(!token)return false;try{return (await db('mje_staff','?select=user_id')).length===1}catch{return false}}
async function login(email,password){const data=await request('/auth/v1/token?grant_type=password','POST',{email,password},false);token=data.access_token; if(!await staff()){token='';throw Error('This account is not authorized for MJE staff access.')} sessionStorage.setItem('mje-preview-token',token)}
async function logout(){try{await request('/auth/v1/logout','POST')}catch{}token='';sessionStorage.removeItem('mje-preview-token');location.reload()}
async function register(form,role){if(!await staff())throw Error('Pilot access requires an authorized staff login.');const f=new FormData(form);const [saved]=await db('mje_participants','?select=id','POST',{role,...(role==='host'?form.readSpouse():{}),first_name:String(f.get('first')).trim(),last_name:String(f.get('last')).trim(),email:String(f.get('email')).trim().toLowerCase(),phone:String(f.get('phone')).trim(),neighborhood:f.get('area'),shabbat_observance:f.get('shabbat_observance')||null,kosher_kitchen:f.get('kosher_kitchen')||null,spouse_name:f.get('spouse_name')?.trim()||null,connection:f.get('connection')?.trim()||null,email_consent:f.get('email_consent')==='on',sms_consent:f.get('sms_consent')==='on',share_consent:role==='guest'&&f.get('share_consent')==='on'},'return=representation');return saved.id;}

function shiftDate(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0,10);
}
