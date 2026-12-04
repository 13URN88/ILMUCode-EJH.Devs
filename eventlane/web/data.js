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
let teammateLoad = null;
let roadmapLoad = null;
const campus = code => campuses.find(item=>item[0]===code);
function unauthorized(response){
  if(response.status===401)window.dispatchEvent(new Event('eventlane:unauthorized'));
}
async function get(path){
  const response=await fetch('/api/'+path);
  if(!response.ok){
    unauthorized(response);
    const error=new Error(response.status===401?'Your session has expired. Sign in again.':'Could not load data.');
    error.status=response.status;
    throw error;
  }
  return response.json();
}
function setBootstrap(data){
  campuses = data.campuses.map(row=>[row.campus_code,row.name,row.state,Number(row.longitude),Number(row.latitude)]);
  categories = data.categories;
}
async function loadTeammates(){
  if(teammateLoad)return teammateLoad;
  teammateLoad=(async()=>{
  const [rows,invites] = await Promise.all([get('teammates'),get('invitations')]);
  teammates = rows.map(row=>({id:row.teammate_id,name:row.display_name,university:row.campus_code,skills:row.skills||'',interest:row.interests||''}));
  state.invites=Object.keys(invites||{});
  })();
  try{return await teammateLoad;}
  catch(error){teammateLoad=null;throw error;}
}
async function loadRoadmap(){
  if(!roadmapLoad){
    roadmapLoad=get('roadmap').then(roadmap=>{
      state.roadmap=roadmap;
      return roadmap;
    }).catch(error=>{
      roadmapLoad=null;
      throw error;
    });
  }
  return roadmapLoad;
}
function clearRoadmap(){
  roadmapLoad=null;
}
function clearTeammates(){
  teammates=[];
  teammateLoad=null;
}
async function api(path,payload){
  const response = await fetch('/api/'+path,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(()=>({}));
  if(!response.ok){
    if(!['session','signup','session/end'].includes(path))unauthorized(response);
    const error=new Error(typeof result.detail==='string'?result.detail:'Check the submitted values.');
    error.status=response.status;
    throw error;
  }
  return result;
}
async function fetchState(){
  try{return await get('state');}
  catch(error){if(error.status===401)return null;throw error;}
}
