const paths={
 explore:'<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 3v6m8-6v6M4 11h16"/>',ticket:'<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 7v10"/>',teams:'<circle cx="9" cy="9" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-14a3 3 0 0 1 0 6m2 3a5 5 0 0 1 2 5"/>',spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',folder:'<path d="M3 6h7l2 2h9v11H3z"/>',shield:'<path d="m12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0z"/><circle cx="12" cy="10" r="2"/>',bell:'<path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4zm5 4h4"/>'
};
const icon=name=>'<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">'+paths[name]+'</svg></span>';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const nations=campuses.map(([code,name])=>[code,code+' · '+name]);
const opts=(items,selected)=>items.map(item=>{
  const [value,label]=Array.isArray(item)?item:[item,item];
  return '<option value="'+esc(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+esc(label)+'</option>';
}).join('');
const button=(label,action,id='',style='',attributes='')=>'<button type="button" class="btn '+style+'" data-action="'+esc(action)+'" data-id="'+esc(id)+'" '+attributes+'>'+label+'</button>';
const empty=message=>'<p class="empty">'+esc(message)+'</p>';
let state, role='';
async function request(path, body){
  const options=body===undefined?{}:{method:'POST',headers:{'X-Eventlane-Request':'1'},body};
  if(body!==undefined && !(body instanceof FormData)){
    options.headers['Content-Type']='application/json';
    options.body=JSON.stringify(body);
  }
  const response=await fetch('/api/'+path,options);
  if(!response.ok){
    const result=await response.json().catch(()=>({}));
    throw Error(result.detail||'The request could not be completed.');
  }
  return response.json();
}
async function refresh(){
  state=await request('state');
  role=state.role;
}
async function mutate(path,body){
  await request(path,body);
  await refresh();
  render();
}
let postLogin='dashboard';
let pendingEvent='';
let filters={search:'',category:'',university:'',when:''};
let calendar={day:today,mode:'Month',category:'',university:'',mine:false};
let campusCode='UKM', campusPeriod='Upcoming', listMode=false;
let mapCleanup=()=>{};
let noticeTimer;
const main=document.querySelector('main'),dialog=document.querySelector('dialog');
const route=()=>location.hash.slice(1)||'discover';
const eventById=id=>state.events.find(event=>event.id===id);
const published=()=>state.events.filter(event=>event.status==='Published');
const live=()=>published().filter(event=>event.date>=today);
const byDate=(a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time);
const available=event=>Math.max(0,event.capacity-event.occupied-Number(state.registrations[event.id]==='Registered'));
const timestamp=()=>new Date().toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'});
const status=(value)=>'<span class="tag '+({Published:'status',Registered:'status',Attended:'status',Submitted:'pending','Needs amendments':'pending',Waitlisted:'pending',Rejected:'rejected'}[value]||'')+'">'+esc(value)+'</span>';

function toast(message){
  const node=document.getElementById('toast');node.textContent=message;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{node.textContent='';},4000);
}
function go(page){if(route()===page)render();else location.hash=page;}
function showDialog(title,body){
  dialog.innerHTML='<div class="row dialog-head"><h2 id="dialog-title">'+esc(title)+'</h2>'+button('Close','close','','compact')+'</div>'+body;
  if(!dialog.open)dialog.showModal();
}
function pageTitle(title,summary,action=''){
  return '<div class="intro"><div><h1>'+title+'</h1><p>'+esc(summary)+'</p></div>'+action+'</div>';
}
const links={
 discover:['Discover','explore'],dashboard:['Dashboard','explore'],calendar:['Calendar','calendar'],
 registrations:['My events','ticket'],teams:['Find a teammate','teams'],navigator:['E-Navigator','spark'],
 profile:['My portfolio','user'],organiser:['Organiser portal','folder'],admin:['Admin review','shield']
};
function navGroup(label,pages,page){
  return '<nav class="nav-group" aria-label="'+label+'"><p class="nav-label">'+label+'</p>'+pages.map(key=>{
    const [name,glyph]=links[key];
    return '<a class="nav-link'+(key===page?' active':'')+'" href="#'+key+'"'+(key===page?' aria-current="page"':'')+'>'+icon(glyph)+name+'</a>';
  }).join('')+'</nav>';
}
function renderChrome(page){
  document.getElementById('navigation').innerHTML=navGroup('Explore',[...(role==='student'?['dashboard']:[]),'discover','calendar','registrations'],page)
  +navGroup('Student tools',['teams','navigator','profile'],page)+navGroup('Workspaces',['organiser','admin'],page);
  document.getElementById('crumb').textContent=links[page]?.[0]||'Demo sign in';
  document.getElementById('account').innerHTML=role
    ?button(icon('bell'),'notifications','','compact','aria-label="Notifications"')+'<span class="tag">'+(role==='student'?'Demo student':'Demo administrator')+'</span>'+button('Sign out','signout','','compact')
    :button('Sign in','login','dashboard','primary compact');
}
function render(){
  mapCleanup();mapCleanup=()=>{};
  const page=route();
  renderChrome(page);
  const studentPages=['dashboard','registrations','teams','navigator','profile','organiser'];
  if(studentPages.includes(page)&&role!=='student'){
    main.innerHTML=pageTitle(links[page][0],'Open this workspace with the simulated student account.')+loginPanel('student',page);return;
  }
  if(page==='admin'&&role!=='admin'){
    main.innerHTML=pageTitle('Administrator review','Use the separate simulated administrator account to review student proposals.')+loginPanel('admin','admin');return;
  }
  const renderers={discover:discover,dashboard:dashboard,calendar:calendarPage,registrations:registrations,teams:teamsPage,navigator:navigatorPage,profile:profilePage,organiser:organiserPage,admin:adminPage,login:()=>loginPanel('student','dashboard')};
  (renderers[page]||discover)();
}
function loginPanel(wanted,page){
  const label=wanted==='admin'?'administrator':'student';
  return '<section class="panel stack"><h2>Demo '+label+' access</h2><p class="muted">Use the sample account. No personal information or university password is needed.</p><div>'+button('Continue as demo '+label,'enter',wanted,'primary','data-page="'+esc(page)+'"')+'</div></section>';
}
function matches(event,settings){
  const query=(settings.search||'').trim().toLowerCase();
  return (!settings.category||event.category===settings.category)
    &&(!settings.university||event.university===settings.university)
    &&(!settings.when||event.date===settings.when)
    &&(!query||[event.title,event.description,event.category,event.venue,...campus(event.university).slice(0,3)].join(' ').toLowerCase().includes(query));
}
function eventCard(event){
  const cap=campus(event.university);
  const past=event.date<today;
  return '<article class="card"><div class="poster" style="--poster:'+colors[event.category]+'"><strong>'+esc(event.title)+'</strong></div><div class="card-body"><div class="row"><span class="tag">'+esc(event.category)+'</span>'+status(past?'Ended':event.date===today?'Today':available(event)?'Open':'Waitlist')+'</div><h3>'+esc(event.title)+'</h3><small>'+esc(cap[0])+' · '+esc(cap[2])+'</small><small>'+dateText(event.date)+' · '+esc(event.time)+' MYT</small><div class="actions">'+button('View event','details',event.id,'compact')+'</div></div></article>';
}
const cards=events=>'<div class="cards">'+(events.length?events.map(eventCard).join(''):empty('No events match this view.'))+'</div>';
function discover(){
  const filtered=live().filter(event=>matches(event,filters)).sort(byDate);
  const selected=campus(campusCode);
  const day=filters.when||today;
  const areaEvents=live().filter(event=>event.university===campusCode
    &&matches(event,{...filters,when:campusPeriod==='Upcoming'?filters.when:''})
    &&(campusPeriod==='Upcoming'||(campusPeriod==='Selected day'?event.date===day:event.date>=day&&event.date<=offset(day,6)))).sort(byDate);
  const mapButtons=[['+','zoom-in','Zoom in'],['−','zoom-out','Zoom out'],['⟳','rotate','Rotate map'],['◒','tilt','Tilt map'],['⌂','reset','Reset map']].map(([label,id,title])=>'<button class="btn compact" type="button" data-map="'+id+'" aria-label="'+title+'" title="'+title+'">'+label+'</button>').join('');
  main.innerHTML='<div class="intro"><div><div class="eyebrow">Malaysia’s university event network</div><h1>Discover <span class="accent">campus events.</span></h1><p>Find events, meet teammates and explore universities across Malaysia.</p></div><div class="countbox"><b>'+campuses.length+'</b> campuses on the map</div></div>'
  +'<div class="toolbar"><label class="search">'+icon('search')+'<input id="event-search" aria-label="Search events" placeholder="Search events, campuses or interests" value="'+esc(filters.search)+'"></label><select aria-label="Category" data-filter="category">'+opts([['','All categories'],...categories],filters.category)+'</select><select aria-label="State or campus" data-filter="university">'+opts([['','All states'],...campuses.map(item=>[item[0],item[2]])],filters.university)+'</select><input type="date" aria-label="Event date" data-filter="when" value="'+esc(filters.when)+'">'+(filters.when?button('Clear date','clear-date','','compact'):'')+'</div>'
  +'<section class="map-shell" aria-label="University event map"><div class="map-head"><strong>'+icon('pin')+' Malaysia campus map</strong>'+button(listMode?'Show 3D map':'Campus list','map-mode','','compact')+'</div><div class="map-body">'
  +(listMode?'<div class="panel stack">'+campuses.map(([code,name,stateName])=>button(esc(code+' · '+name+' · '+stateName),'campus',code,'compact','aria-pressed="'+String(code===campusCode)+'"')).join('')+'</div>':'<div class="map-stage"><canvas tabindex="0" aria-label="Perspective campus map. Use arrow keys to pan or use Campus list."></canvas><div class="pins"></div><div class="map-controls">'+mapButtons+'</div><span class="map-credit">Made with Natural Earth</span></div>')
  +'<div class="campus-panel"><span class="tag">'+esc(selected[2])+'</span><h3>'+esc(selected[1])+'</h3><label>Campus<select id="campus-choice">'+opts(nations,campusCode)+'</select></label><label>Show events<select id="campus-period">'+opts(['Upcoming','Selected day','Selected week'],campusPeriod)+'</select></label><div class="campus-events">'+(areaEvents.length?areaEvents.slice(0,4).map(event=>button(esc(event.title),'details',event.id,'compact')).join(''):'<small>No matching campus events.</small>')+'</div></div></div></section>'
  +'<div class="section-title"><h2>Upcoming and ongoing</h2><small>'+filtered.length+' '+(filtered.length===1?'event':'events')+'</small></div>'+cards(filtered);
  if(!listMode){
    const counts=Object.fromEntries(campuses.map(([code])=>[code,filtered.filter(event=>event.university===code).length]));
    mapCleanup=mountCampusMap(main.querySelector('.map-stage'),campusCode,counts,code=>{campusCode=code;render();main.querySelector('#campus-choice')?.focus();});
  }
}
function dashboard(){
  const events=live().sort(byDate);
  const highlight=eventById(pendingEvent);
  main.innerHTML=pageTitle('Student <span class="accent">dashboard</span>','Welcome back, '+state.profile.name+'.',button('Explore the campus map','go','discover','primary'))
  +(highlight?.status==='Published'&&highlight.date>=today?'<div class="banner row">You were invited to '+esc(highlight.title)+button('Open invitation','details',highlight.id,'compact')+'</div>':'')
  +'<div class="section-title"><h2>Ongoing today</h2></div>'+cards(events.filter(event=>event.date===today))
  +'<div class="section-title"><h2>Upcoming events</h2>'+button('My events','go','registrations','','')+'</div>'+cards(events.filter(event=>event.date>today));
}
function showEvent(id){
  const event=eventById(id);
  if(event?.status!=='Published')return;
  const registration=state.registrations[id];
  const open=event.date>=today&&event.deadline>=today;
  const label=registration&&registration!=='Attended'?'Cancel '+(registration==='Waitlisted'?'waitlist place':'registration'):available(event)?'Register for event':'Join waitlist';
  showDialog(event.title,'<div class="stack"><div class="inline">'+status(event.category)+(registration?status(registration):'')+'</div><p>'+esc(event.description)+'</p><div class="two"><div><small>University</small><p>'+esc(campus(event.university)[1])+'</p></div><div><small>Association</small><p>'+esc(event.association)+'</p></div><div><small>When</small><p>'+dateText(event.date)+' · '+esc(event.time)+' MYT</p></div><div><small>Venue</small><p>'+esc(event.venue)+'</p></div><div><small>Registration deadline</small><p>'+dateText(event.deadline)+'</p></div><div><small>Seats available</small><p>'+available(event)+' / '+event.capacity+'</p></div><div><small>Eligibility</small><p>'+esc(event.eligibility)+'</p></div><div><small>Fee</small><p>'+(event.fee?'RM '+Number(event.fee).toFixed(2):'Free')+'</p></div></div><p class="note">Contact · '+esc(event.contact)+'</p><div class="actions">'+(open?button(label,'registration',id,'primary'):'<span class="tag">Registration closed</span>')+button(state.saved.includes(id)?'Remove bookmark':'Bookmark','bookmark',id)+'</div></div>');
}
function registrations(){
  const events=published().sort(byDate);
  const list=(items,withStatus)=>items.length?items.map(event=>'<article class="panel row"><div><h3>'+esc(event.title)+'</h3><small>'+dateText(event.date)+' · '+esc(event.university)+'</small></div><div class="inline">'+(withStatus?status(state.registrations[event.id]):'')+button('View event','details',event.id,'compact')+'</div></article>').join(''):empty('Nothing here yet.');
  main.innerHTML=pageTitle('My events','Review registrations, waitlist places, participation history and bookmarks.')
  +'<div class="section-title"><h2>Upcoming registrations</h2></div><div class="stack">'+list(events.filter(event=>event.date>=today&&state.registrations[event.id]),true)+'</div>'
  +'<div class="section-title"><h2>Participation history</h2></div><div class="stack">'+list(events.filter(event=>event.date<today&&state.registrations[event.id]),true)+'</div>'
  +'<div class="section-title"><h2>Bookmarks</h2></div><div class="stack">'+list(events.filter(event=>state.saved.includes(event.id)),false)+'</div>';
}
function calendarPage(){
  const anchor=calendar.day, isoMonth=anchor.slice(0,7), first=isoMonth+'-01';
  const weekStart=offset(anchor,-((new Date(anchor+'T12:00:00Z').getUTCDay()+6)%7));
  const start=calendar.mode==='Month'?offset(first,-((new Date(first+'T12:00:00Z').getUTCDay()+6)%7)):calendar.mode==='Week'?weekStart:anchor;
  const items=published().filter(event=>matches(event,calendar)&&(!calendar.mine||state.registrations[event.id])).sort(byDate);
  const total={Day:1,Week:7,Month:42}[calendar.mode];
  const monthName=new Intl.DateTimeFormat('en-MY',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(anchor+'T12:00:00Z'));
  const days=Array.from({length:total},(_,index)=>{
    const date=offset(start,index);
    const events=items.filter(event=>event.date===date);
    const deadlines=items.filter(event=>event.deadline===date&&event.date!==date);
    return '<div class="day"><small>'+(total===42?Number(date.slice(-2)):dateText(date))+'</small>'
      +events.map(event=>button(esc(event.title),'details',event.id,'compact')).join('')
      +deadlines.map(event=>button('Deadline · '+esc(event.title),'details',event.id,'compact')).join('')+'</div>';
  }).join('');
  main.innerHTML=pageTitle('Event calendar','See approved campus events and registration deadlines.')
  +'<div class="toolbar">'+['Day','Week','Month'].map(mode=>button(mode,'calendar-mode',mode,'compact','aria-pressed="'+String(calendar.mode===mode)+'"')).join('')
  +'<select aria-label="Calendar university" data-cal="university">'+opts([['','All campuses'],...nations],calendar.university)+'</select><select aria-label="Calendar category" data-cal="category">'+opts([['','All categories'],...categories],calendar.category)+'</select><label class="choice"><input type="checkbox" data-cal="mine" '+(calendar.mine?'checked':'')+'> My registrations</label></div>'
  +'<section class="panel"><div class="row dialog-head"><h2>'+(total===42?monthName:total===7?dateText(start)+' to '+dateText(offset(start,6)):dateText(start))+'</h2><div class="inline">'+button('Previous','calendar-step','-1','compact')+button('Today','calendar-today','','compact')+button('Next','calendar-step','1','compact')+'</div></div>'
  +(total>1?'<div class="calendar-grid">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=>'<div class="weekday">'+day+'</div>').join('')+days+'</div>':days)+'</section>';
}
const field=(label,html,full=false)=>'<label class="field'+(full?' full':'')+'">'+label+html+'</label>';
const input=(name,value='',attrs='')=>'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'>';
function teamsPage(query=''){
  const shown=teammates.filter(person=>Object.values(person).join(' ').toLowerCase().includes(query.toLowerCase()));
  main.innerHTML=pageTitle('Find a teammate','Explore sample student profiles by university, skill or interest.')
  +'<form class="toolbar" data-form="team-search"><label class="search">'+icon('search')+'<input name="query" aria-label="Search teammates" value="'+esc(query)+'" placeholder="Search skills or interests"></label><button class="btn">Search</button></form><div class="cards">'
  +(shown.length?shown.map(person=>'<article class="panel stack"><span class="tag">'+esc(person.university)+'</span><h3>'+esc(person.name)+'</h3><p>'+esc(person.skills)+'</p><small>'+esc(person.interest)+'</small><div>'+button(state.invites.includes(person.id)?'Withdraw invitation':'Send demo invitation','invite',person.id,'compact')+'</div></article>').join(''):empty('No matching teammates.'))+'</div>';
}
function profilePage(){
  const profile=state.profile;
  main.innerHTML=pageTitle('My portfolio','Manage the sample interests and skills used by Eventlane.')
  +'<form class="panel stack" data-form="profile"><div class="fields">'
  +field('Name',input('name',profile.name,'required maxlength="80"'))
  +field('University','<select name="university">'+opts(nations,profile.university)+'</select>')
  +field('Interests',input('interests',profile.interests,'maxlength="180"'))
  +field('Skills',input('skills',profile.skills,'maxlength="180"'))
  +field('Achievements and portfolio notes','<textarea name="portfolio" maxlength="1000">'+esc(profile.portfolio)+'</textarea>',true)
  +'</div><label class="choice"><input type="checkbox" name="visible" '+(profile.visible?'checked':'')+'> Make my demo portfolio visible</label><div><button class="btn primary">Save portfolio</button></div></form>';
}
function navigatorPage(){
  const plan=state.roadmap;
  const interestWords=(state.profile.interests+' '+(plan?.goal||'')).toLowerCase().split(/[^a-z]+/).filter(word=>word.length>3);
  const score=event=>interestWords.filter(word=>(event.title+' '+event.category+' '+event.description).toLowerCase().includes(word)).length+Number(event.university===state.profile.university);
  const recommended=live().filter(event=>!state.registrations[event.id]).sort((a,b)=>score(b)-score(a)||byDate(a,b)).slice(0,3);
  main.innerHTML=pageTitle('E-Navigator','Set a goal and explore simulated recommendations from published events.')
  +'<section class="panel stack"><h2>Personal roadmap</h2><form class="toolbar" data-form="roadmap"><label class="field search">Your goal'+input('goal',plan?.goal||'','required maxlength="160" placeholder="Example: Join a university hackathon"')+'</label><button class="btn primary">'+(plan?'Update roadmap':'Create roadmap')+'</button>'+(plan?button('Delete roadmap','delete-roadmap','','danger'):'')+'</form>'
  +(plan?'<ol class="timeline">'+plan.steps.map((step,index)=>'<li><label class="choice"><input type="checkbox" data-step="'+index+'" '+(step.done?'checked':'')+'> '+esc(step.title)+'</label></li>').join('')+'</ol>':'<p class="muted">Create a roadmap to start tracking milestones.</p>')+'</section>'
  +'<div class="section-title"><h2>Recommended events</h2><span class="tag">Simulated recommendations</span></div>'+cards(recommended);
}
function organiserPage(){
  const proposals=state.events.filter(event=>event.owner==='demo-student');
  main.innerHTML=pageTitle('Organiser portal','Create a proposal, attach a sample kertas kerja and follow its review.',button('New event proposal','proposal','','primary'))
  +'<div class="stack">'+(proposals.length?proposals.map(event=>'<article class="panel stack"><div class="row"><div><h3>'+esc(event.title)+'</h3><small>'+esc(event.university)+' · '+dateText(event.date)+'</small></div>'+status(event.status)+'</div>'
  +(event.reviewNote?'<p class="note">Reviewer feedback · '+esc(event.reviewNote)+'</p>':'')
  +'<div class="actions">'+button('View proposal','proposal-view',event.id,'compact')
  +(event.status==='Needs amendments'?button('Edit and resubmit','proposal',event.id,'primary compact'):'')
  +(event.status==='Published'?button('View event','details',event.id,'compact'):'')+'</div></article>').join(''):empty('You have no event proposals yet.'))+'</div>';
}
function proposalForm(id){
  const old=eventById(id)||{};
  showDialog(id?'Amend event proposal':'New event proposal','<form class="stack" data-form="proposal" data-id="'+esc(id)+'"><div class="fields">'
  +field('Event title',input('title',old.title,'required maxlength="90"'),true)
  +field('University','<select name="university">'+opts(nations,old.university||state.profile.university)+'</select>')
  +field('Category','<select name="category">'+opts(categories,old.category)+'</select>')
  +field('Student association',input('association',old.association,'required maxlength="100"'))
  +field('Venue',input('venue',old.venue,'required maxlength="100"'))
  +field('Event date',input('date',old.date||offset(today,7),'type="date" required min="'+today+'"'))
  +field('Event time (MYT)',input('time',old.time||'10:00','type="time" required'))
  +field('Registration deadline',input('deadline',old.deadline||offset(today,6),'type="date" required min="'+today+'"'))
  +field('Capacity',input('capacity',old.capacity||'40','type="number" min="1" max="5000" required'))
  +field('Fee (RM)',input('fee',old.fee||'0','type="number" min="0" max="5000" step=".01" required'))
  +field('Contact',input('contact',old.contact||'Demo organiser','required maxlength="100"'))
  +field('Eligibility',input('eligibility',old.eligibility||'All Malaysian university students','required maxlength="160"'),true)
  +field('Event description','<textarea name="description" required maxlength="1200">'+esc(old.description)+'</textarea>',true)
  +field('Sample kertas kerja (PDF or DOCX, ≤ 5 MB)','<input name="paper" type="file" accept=".pdf,.docx" '+(old.paper?'':'required')+'>'+(old.paper?'<small>Current sample · '+esc(old.paper)+'</small>':''),true)
  +'</div><p class="note">Use a fictional proposal. The Python server stores the attachment for administrator review.</p><p class="note" data-error role="alert"></p><div><button class="btn primary">Submit for review</button></div></form>');
}
function downloadControl(event){
  return event.fileKey||event.sampleBrief?button('Download kertas kerja','download-paper',event.id,'compact'):'';
}
function proposalView(id){
  const event=eventById(id);
  if(!event?.owner||!(role==='admin'||(role==='student'&&event.owner==='demo-student')))return;
  const details=[['Organiser',event.organiser||event.association],['Association',event.association],['University',campus(event.university)[1]],['Category',event.category],['Venue',event.venue],['Event date',dateText(event.date)+' · '+event.time+' MYT'],['Registration deadline',dateText(event.deadline)],['Capacity',event.capacity],['Fee',event.fee?'RM '+event.fee:'Free'],['Eligibility',event.eligibility],['Contact',event.contact]];
  showDialog(event.title,'<div class="stack"><div>'+status(event.status)+'</div><p>'+esc(event.description)+'</p><div class="two">'+details.map(([label,value])=>'<div><small>'+label+'</small><p>'+esc(value)+'</p></div>').join('')+'</div><h3>Kertas kerja</h3><p>'+esc(event.paper)+'</p>'
  +(event.sampleBrief?'<p style="white-space:pre-line">'+esc(event.sampleBrief)+'</p>':'')+(downloadControl(event)||'<p class="note">This earlier submission recorded the filename only.</p>')
  +'<h3>Review history</h3><ol class="timeline">'+event.history.map(log=>'<li>'+esc(log.action)+' · '+esc(log.at)+(log.by?' · '+esc(log.by):'')+(log.reason?'<p>'+esc(log.reason)+'</p>':'')+'</li>').join('')+'</ol>'
  +(role==='admin'&&event.status==='Submitted'?button('Record decision','review',id,'primary'):'')+'</div>');
}
let reviewFilter='';
function adminPage(){
  const all=state.events.filter(event=>event.owner);
  const proposals=all.filter(event=>!reviewFilter||event.status===reviewFilter).reverse();
  main.innerHTML=pageTitle('Administrator review','Oversee submissions from event organisers across all campuses.')
  +'<div class="toolbar"><label>Review status <select id="review-filter">'+opts([['','All statuses'],'Submitted','Needs amendments','Approved','Rejected','Published'],reviewFilter)+'</select></label><small>'+proposals.length+' proposals</small></div>'
  +'<div class="stack">'+(proposals.length?proposals.map(event=>'<article class="panel stack"><div class="row"><div><h3>'+esc(event.title)+'</h3><small>'+esc(event.association)+' · '+esc(event.university)+'</small></div>'+status(event.status)+'</div><div class="actions">'+button('Review proposal','proposal-view',event.id,'compact')+downloadControl(event)
  +(event.status==='Approved'?button('Publish event','publish',event.id,'primary compact'):'')+'</div></article>').join(''):empty('No proposals match this status.'))+'</div>';
}
function review(id){
  const event=eventById(id);
  if(role!=='admin'||event?.status!=='Submitted')return;
  showDialog('Decision · '+event.title,'<form class="stack" data-form="review" data-id="'+esc(id)+'">'
  +field('Decision','<select name="decision">'+opts(['Approved','Needs amendments','Rejected'],'Approved')+'</select>')
  +field('Reason or feedback','<textarea name="reason" maxlength="1000" placeholder="Required for amendments or rejection"></textarea>')
  +'<p role="alert" data-error class="note"></p><div><button class="btn primary">Record decision</button></div></form>');
}

function requireStudent(id){
  if(role==='student')return true;
  pendingEvent=id;postLogin='dashboard';
  showDialog('Sign in to continue',loginPanel('student','dashboard'));
  return false;
}
async function changeRegistration(id){
  if(!requireStudent(id))return;
  await mutate('student/registration',{id});
  showEvent(id);
}
const actions={
  close:()=>dialog.close(),
  go:id=>go(id),
  login:id=>{postLogin=id;showDialog('Student sign in',loginPanel('student',id));},
  enter:async (id,button)=>{
    await request('session/'+id,{});await refresh();
    if(dialog.open)dialog.close();
    go(id==='admin'?'admin':button.dataset.page||postLogin);
  },
  signout:async ()=>{await request('session/logout',{});await refresh();pendingEvent='';go('discover');},
  details:showEvent,
  registration:changeRegistration,
  bookmark:async id=>{if(requireStudent(id)){await mutate('student/bookmark',{id});showEvent(id);}},
  'clear-date':()=>{filters.when='';render();},
  'map-mode':()=>{listMode=!listMode;render();},
  campus:code=>{campusCode=code;render();document.querySelector('#campus-choice')?.focus();},
  'calendar-mode':id=>{calendar.mode=id;render();},
  'calendar-today':()=>{calendar.day=today;render();},
  'calendar-step':id=>{
    const direction=Number(id);
    if(calendar.mode==='Month'){
      const next=new Date(calendar.day.slice(0,7)+'-01T12:00:00Z');next.setUTCMonth(next.getUTCMonth()+direction);calendar.day=next.toISOString().slice(0,10);
    }else calendar.day=offset(calendar.day,direction*(calendar.mode==='Week'?7:1));
    render();
  },
  notifications:()=>showDialog('Notifications',role==='student'&&state.notes.length?'<div class="stack">'+state.notes.map(note=>'<div class="panel"><p>'+esc(note.message)+'</p><small>'+esc(note.at)+'</small></div>').join('')+'</div>':empty('No notifications for this account.')),
  proposal:id=>{if(role==='student')proposalForm(id);},
  'proposal-view':proposalView,
  'download-paper':id=>{location.href='/api/proposals/'+encodeURIComponent(id)+'/attachment';},
  review,
  publish:id=>mutate('proposals/'+encodeURIComponent(id)+'/review',{decision:'Published'}),
  invite:id=>mutate('student/invite',{id}),
  'delete-roadmap':()=>showDialog('Delete roadmap','<div class="actions">'+button('Confirm deletion','confirm-delete','','danger')+'</div>'),
  'confirm-delete':async ()=>{await mutate('student/delete-roadmap',{});dialog.close();}
};
document.addEventListener('click',async event=>{
  const target=event.target.closest('[data-action]');
  if(!target)return;
  target.disabled=true;
  try{await actions[target.dataset.action]?.(target.dataset.id,target);}
  catch(error){toast(error.message);}
  finally{target.disabled=false;}
});
document.addEventListener('input',event=>{
  if(event.target.id!=='event-search')return;
  const value=event.target.value, cursor=event.target.selectionStart;
  filters.search=value;render();
  const search=document.getElementById('event-search');search.focus();search.setSelectionRange(cursor,cursor);
});
document.addEventListener('change',event=>{
  const target=event.target;
  if(target.id==='review-filter'){reviewFilter=target.value;render();return;}
  if(target.dataset.filter){
    filters[target.dataset.filter]=target.value;
    if(target.dataset.filter==='university'&&target.value)campusCode=target.value;
  }else if(target.dataset.cal){
    calendar[target.dataset.cal]=target.type==='checkbox'?target.checked:target.value;
  }else if(target.id==='campus-choice')campusCode=target.value;
  else if(target.id==='campus-period')campusPeriod=target.value;
  else if(target.dataset.step!==undefined&&role==='student'&&state.roadmap){
    mutate('student/milestone',{index:Number(target.dataset.step),done:target.checked}).catch(error=>{toast(error.message);render();});return;
  }else return;
  const selector=target.id?'#'+target.id:target.dataset.filter?'[data-filter="'+target.dataset.filter+'"]':'[data-cal="'+target.dataset.cal+'"]';
  render();document.querySelector(selector)?.focus();
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!form.dataset.form)return;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const kind=form.dataset.form;
  if(kind==='team-search'){teamsPage(data.query);return;}
  const submit=event.submitter;
  if(submit?.disabled)return;
  if(submit)submit.disabled=true;
  try{
    if(kind==='proposal'){
      const fields=new FormData(form);
      if(form.dataset.id)fields.set('id',form.dataset.id);
      await mutate('proposals',fields);dialog.close();
    }else if(kind==='review'){
      await mutate('proposals/'+encodeURIComponent(form.dataset.id)+'/review',data);dialog.close();
    }else{
      await mutate('student/'+kind,data);
    }
    toast('Saved.');
  }catch(error){
    const box=form.querySelector('[data-error]');
    if(box)box.textContent=error.message;else toast(error.message);
  }finally{if(submit)submit.disabled=false;}
});
document.querySelector('.skip').addEventListener('click',event=>{
  event.preventDefault();
  main.focus();
});
window.addEventListener('hashchange',()=>{if(!state)return;render();main.focus({preventScroll:true});window.scrollTo(0,0);});
async function start(){
await refresh();
const invitation=new URLSearchParams(location.search).get('event');
if(invitation&&eventById(invitation)?.status==='Published'){
  pendingEvent=invitation;
  if(!location.hash)location.hash='dashboard';
}
if(route()==='login'&&role==='student')location.hash='dashboard';
render();
}
start().catch(error=>toast(error.message));
