// Server-backed data loader. All events, campuses, categories and teammates
// come from the Supabase database through the FastAPI backend.
const colors = {'Technology':'#5939a4','Career':'#145e64','Culture':'#863f68','Community':'#3b583e','Sports':'#824d2a','Research':'#3c4f80'};
const colorFor = name => colors[name]||'#3c4f80';
const dateFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'});
const displayDate = new Intl.DateTimeFormat('en-MY',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
let today = dateFormat.format(new Date());
function offset(day, amount) {
  const date = new Date(day+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}
const dateText = day => displayDate.format(new Date(day+'T12:00:00Z'));
let campuses = [];
let categories = [];
let teammates = [];
const campus = code => campuses.find(item=>item[0]===code);
async function loadBootstrap(){
  const response = await fetch('/api/bootstrap');
  if(!response.ok) throw new Error('bootstrap failed');
  const data = await response.json();
  campuses = data.campuses.map(row=>[row.campus_code,row.name,row.state,Number(row.longitude),Number(row.latitude)]);
  categories = data.categories;
}
async function loadTeammates(){
  const response = await fetch('/api/teammates');
  if(!response.ok) return;
  const rows = await response.json();
  teammates = rows.map(row=>({id:row.teammate_id,name:row.display_name,university:row.campus_code,skills:row.skills||'',interest:row.interests||''}));
}
async function api(path,payload){
  const response = await fetch('/api/'+path,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(typeof result.detail==='string'?result.detail:'Check the submitted values.');
  return result;
}
async function fetchState(){
  const response = await fetch('/api/state');
  if(response.status===401) return null;
  if(!response.ok) throw new Error('state failed');
  return response.json();
}
