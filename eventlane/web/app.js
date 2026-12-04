const paths={
 explore:'<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 3v6m8-6v6M4 11h16"/>',ticket:'<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 7v10"/>',teams:'<circle cx="9" cy="9" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-14a3 3 0 0 1 0 6m2 3a5 5 0 0 1 2 5"/>',spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',folder:'<path d="M3 6h7l2 2h9v11H3z"/>',shield:'<path d="m12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0z"/><circle cx="12" cy="10" r="2"/>',bell:'<path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4zm5 4h4"/>'
};
const icon=name=>'<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">'+paths[name]+'</svg></span>';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const opts=(items,selected)=>items.map(item=>{
  const [value,label]=Array.isArray(item)?item:[item,item];
  return '<option value="'+esc(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+esc(label)+'</option>';
}).join('');
const button=(label,action,id='',style='',attributes='')=>{
  const saving=isActionSaving(action,id);
  return '<button type="button" class="btn '+style+(saving?' is-saving':'')+'" data-action="'+esc(action)+'" data-id="'+esc(id)+'" '+(saving?'disabled aria-busy="true" ':'')+attributes+'>'+(saving?'<span class="button-spinner" aria-hidden="true"></span>':'')+label+'</button>';
};
const empty=message=>'<p class="empty">'+esc(message)+'</p>';
const emptyState={events:[],registrations:{},saved:[],roadmap:null,profile:{name:'',university:'',interests:'',skills:'',portfolio:'',visible:false},notes:[],invites:[]};
let state=structuredClone(emptyState);
let role='';
let loginMode='login';
let postLogin='discover';
let pendingEvent='';
let filters={search:'',category:'',university:'',when:''};
let calendar={day:today,mode:'Month',category:'',university:'',mine:false};
let campusCode='', campusPeriod='Upcoming', listMode=false;
let mapCleanup=()=>{};
let noticeTimer;
const main=document.querySelector('main'),dialog=document.querySelector('dialog');
const route=()=>location.hash.slice(1)||'discover';
const eventById=id=>state.events.find(event=>event.id===id);
const published=()=>state.events.filter(event=>event.status==='Published');
const live=()=>published().filter(event=>event.date>=today);
const byDate=(a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time);
const available=event=>Math.max(0,event.capacity-event.occupied-Number(state.registrations[event.id]==='Registered'));
const status=(value)=>'<span class="tag '+({Published:'status',Registered:'status',Attended:'status',Approved:'status',Submitted:'pending','Needs amendments':'pending',Waitlisted:'pending',Rejected:'rejected'}[value]||'')+'">'+esc(value)+'</span>';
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
 login:['Sign in','user'],
 discover:['Discover','explore'],event:['Event details','ticket'],calendar:['Calendar','calendar'],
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
  const signedOut=!role;
  document.getElementById('navigation').innerHTML=signedOut
    ?navGroup('Account',['login'],page)
    :navGroup('Explore',['discover','calendar','registrations'],page)
    +navGroup('Student tools',['teams','navigator','profile'],page)+navGroup('Workspaces',['organiser','admin'],page);
  document.getElementById('crumb').textContent=links[page]?.[0]||'Sign in';
  document.getElementById('account').innerHTML=signedOut
    ?'<span class="tag">Not signed in</span>'
    :button(icon('bell'),'notifications','','compact','aria-label="Notifications"')+'<span class="tag">'+esc(state.profile.name||'Signed in')+'</span>'+button('Sign out','signout','','compact');
}
async function render(){
  mapCleanup();mapCleanup=()=>{};
  if(route()==='dashboard')history.replaceState(null,'',location.pathname+location.search+(pendingEvent?'#event':'#discover'));
  const page=route();
  // Authentication gate: the whole site is only reachable after sign-in.
  if(!role){
    if(page!=='login'){
      postLogin=['discover','calendar','registrations','teams','navigator','profile','organiser','admin','event'].includes(page)?page:'discover';
      history.replaceState(null,'',location.pathname+'#login');
    }
    renderChrome('login');
    loginPage();
    return;
  }
  if(page==='event' && pendingEvent){renderChrome('event');if(role==='student')eventPage(pendingEvent);else main.innerHTML=loginPanel('login','event');return;}
  renderChrome(page);
  const studentPages=['registrations','teams','navigator','profile','organiser'];
  if(studentPages.includes(page)&&role!=='student'){
    main.innerHTML=pageTitle(links[page][0],'Sign in with your student account to open this workspace.')+loginPanel('login',page);return;
  }
  if(page==='admin'&&role!=='admin'){
    main.innerHTML=pageTitle('Administrator review','Sign in with an administrator account to review event proposals.')+loginPanel('login','admin');return;
  }
  const renderers={discover:discover,calendar:calendarPage,registrations:registrations,teams:teamDirectory,navigator:navigatorPage,profile:profilePage,organiser:organiserPage,admin:adminPage,login:loginPage};
  await (renderers[page]||discover)();
}
function loginPanel(wanted,page){
  const mode=wanted==='signup'||loginMode==='signup'?'signup':'login';
  return '<section class="panel stack login-panel"><h2>'+(mode==='signup'?'Create an account':'Sign in')+'</h2>'
  +'<form class="stack" data-form="'+mode+'" data-page="'+esc(page)+'">'
  +(mode==='signup'?field('Display name',input('display_name','','required maxlength="80" autocomplete="name"'),true):'')
  +field('Email',input('email','','type="email" required autocomplete="email"'),true)
  +field('Password','<input name="password" type="password" required minlength="6" autocomplete="'+(mode==='signup'?'new-password':'current-password')+'">',true)
  +'<p role="alert" data-error class="note"></p><div><button class="btn primary">'+(mode==='signup'?'Create account':'Sign in')+'</button></div></form>'
  +'<p class="note">'+(mode==='signup'?'Already have an account? ':'New to Eventlane? ')+button(mode==='signup'?'Sign in':'Create an account','login-mode',mode==='signup'?'login':'signup','','linkish')+'</p>'
  +'</section>';
}

function loginPage(){
  main.innerHTML=pageTitle('Welcome to Eventlane','Sign in to explore university events across Malaysia, or create an account to get started.')
  +'<div class="login-layout">'+loginPanel(loginMode,'discover')+'</div>'
  +'<div class="section-title"><h2>Why Eventlane?</h2></div>'
  +'<div class="cards"><article class="card"><div class="poster" style="--poster:#5939a4"><strong>Discover</strong></div><div class="card-body"><h3>Events from every campus</h3><small>Filter upcoming events by category, state and date across all Malaysian universities.</small></div></article>'
  +'<article class="card"><div class="poster" style="--poster:#3b583e"><strong>Teams</strong></div><div class="card-body"><h3>Find teammates</h3><small>Join or host a team for hackathons, sports and creative events.</small></div></article>'
  +'<article class="card"><div class="poster" style="--poster:#3c4f80"><strong>Navigate</strong></div><div class="card-body"><h3>Plan your journey</h3><small>Track registrations, bookmarks and personal goals in one place.</small></div></article></div>';
}
function matches(event,settings){
  const query=(settings.search||'').trim().toLowerCase();
  return (!settings.category||event.category===settings.category)
    &&(!settings.university||event.university===settings.university)
    &&(!settings.when||event.date===settings.when)
    &&(!query||[event.title,event.description,event.category,event.venue,...(campus(event.university)||[]).slice(0,3)].join(' ').toLowerCase().includes(query));
}
function eventCard(event){
  const cap=campus(event.university)||[event.university,event.university,''];
  const past=event.date<today;
  return '<article class="card"><div class="poster" style="--poster:'+colorFor(event.category)+'"><strong>'+esc(event.title)+'</strong></div><div class="card-body"><div class="row"><span class="tag">'+esc(event.category)+'</span>'+status(past?'Ended':event.date===today?'Today':available(event)?'Open':'Waitlist')+'</div><h3>'+esc(event.title)+'</h3><small>'+esc(cap[0])+' · '+esc(cap[2])+'</small><small>'+dateText(event.date)+' · '+esc(event.time)+' MYT</small><div class="actions">'+eventLink(event)+'</div></div></article>';
}
const cards=events=>'<div class="cards">'+(events.length?events.map(eventCard).join(''):empty('No events match this view.'))+'</div>';
function discover(){
  const filtered=live().filter(event=>matches(event,filters)).sort(byDate);
  if(!campusCode&&campuses.length)campusCode=state.profile.university||campuses[0][0];
  const mapButtons=[['+','zoom-in','Zoom in'],['−','zoom-out','Zoom out'],['⟳','rotate','Rotate map'],['◒','tilt','Tilt map'],['⌂','reset','Reset map']].map(([label,id,title])=>'<button class="btn compact" type="button" data-map="'+id+'" aria-label="'+title+'" title="'+title+'">'+label+'</button>').join('');
  main.innerHTML='<div class="intro"><div><div class="eyebrow">Malaysia’s university event network</div><h1>Discover <span class="accent">campus events.</span></h1><p>Find events, meet teammates and explore universities across Malaysia.</p></div><div class="countbox"><b>'+campuses.length+'</b> campuses on the map</div></div>'
  +'<div class="toolbar"><label class="search">'+icon('search')+'<input id="event-search" aria-label="Search events" placeholder="Search events, campuses or interests" value="'+esc(filters.search)+'"></label><select aria-label="Category" data-filter="category">'+opts([['','All categories'],...categories],filters.category)+'</select><select aria-label="State or campus" data-filter="university">'+opts([['','All states'],...campuses.map(item=>[item[0],item[2]])],filters.university)+'</select><input type="date" aria-label="Event date" data-filter="when" value="'+esc(filters.when)+'">'+(filters.when?button('Clear date','clear-date','','compact'):'')+'</div>'
  +'<section class="map-shell" aria-label="University event map"><div class="map-head"><strong>'+icon('pin')+' Malaysia campus map</strong>'+button(listMode?'Show 3D map':'Campus list','map-mode','','compact')+'</div><div class="map-body">'
  +(listMode?'<div class="panel stack">'+campuses.map(([code,name,stateName])=>button(esc(code+' · '+name+' · '+stateName),'campus',code,'compact','aria-pressed="'+String(code===campusCode)+'"')).join('')+'</div>':'<div class="map-stage"><canvas tabindex="0" aria-label="Perspective campus map. Use arrow keys to pan or use Campus list."></canvas><div class="pins"></div><div class="map-controls">'+mapButtons+'</div><span class="map-credit">Made with Natural Earth</span></div>')
  +'</div></section>'
  +'<div class="section-title"><h2>Upcoming and ongoing</h2><small>'+filtered.length+' '+(filtered.length===1?'event':'events')+'</small></div>'+cards(filtered);
  installCampusPreview(campusCode);
  if(!listMode){
    const counts=Object.fromEntries(campuses.map(([code])=>[code,filtered.filter(event=>event.university===code).length]));
    mapCleanup=mountCampusMap(main.querySelector('.map-stage'),campusCode,counts,code=>{campusCode=code;render();});
  }
}
// --- Event detail and team pop-outs ---------------------------------------
const eventPopout=document.getElementById('event-popout');
const teamPopout=document.getElementById('team-popout');
let popoutEventId='';

function closeTeamPopout(){
  if(teamPopout.open)teamPopout.close();
  teamPopout.wasOpen=false;
  // Move the event detail pop-out back to its right-edge position.
  eventPopout.classList.remove('popout-shift');
  if(eventPopout.open)eventPopout.focus();
}

function closePopouts(){
  if(eventPopout.open)eventPopout.close();
  if(teamPopout.open)teamPopout.close();
  popoutEventId='';
  if(dialog.open)dialog.close();
}

function showEventPopout(id){
  const event=eventById(id);
  if(event?.status!=='Published')return;
  popoutEventId=id;
  const registration=state.registrations[id];
  const open=event.date>=today&&event.deadline>=today;
  const label=registration&&registration!=='Attended'?'Cancel '+(registration==='Waitlisted'?'waitlist place':'registration'):available(event)?'Register for event':'Join waitlist';
  const cap=campus(event.university)||[event.university,event.university,''];
  eventPopout.classList.remove('popout-shift');
  eventPopout.innerHTML='<div class="popout-head"><h2 id="event-popout-title">'+esc(event.title)+'</h2>'+button('Close','close-popouts','','compact')+'</div>'
  +'<div class="stack"><div class="inline">'+status(event.category)+(registration?status(registration):'')+'</div><p>'+esc(event.description)+'</p><div class="two"><div><small>University</small><p>'+esc(cap[1])+'</p></div><div><small>Association</small><p>'+esc(event.association)+'</p></div><div><small>When</small><p>'+dateText(event.date)+' · '+esc(event.time)+' MYT</p></div><div><small>Venue</small><p>'+esc(event.venue)+'</p></div><div><small>Registration deadline</small><p>'+dateText(event.deadline)+'</p></div><div><small>Seats available</small><p>'+available(event)+' / '+event.capacity+'</p></div><div><small>Eligibility</small><p>'+esc(event.eligibility)+'</p></div><div><small>Fee</small><p>'+(event.fee?'RM '+Number(event.fee).toFixed(2):'Free')+'</p></div></div><p class="note">Contact · '+esc(event.contact)+'</p>'
  +'<div class="popout-actions">'+(open?button(label,'registration',id,'primary'):'<span class="tag">Registration closed</span>')+button('Team','open-team-popout',id)+button(state.saved.includes(id)?'Remove bookmark':'Bookmark','bookmark',id)+'</div></div>';
  if(!eventPopout.open)eventPopout.showModal();
  eventPopout.focus();
}

function showTeamPopout(){
  if(!popoutEventId)return;
  const event=eventById(popoutEventId);
  if(!event){teamPopout.close();return;}
  // Shift the detail pop-out toward the centre-right and open teams on the left.
  eventPopout.classList.add('popout-shift');
  const teams=teamRecords().filter(t=>t.event===popoutEventId);
  teamPopout.innerHTML='<div class="popout-head"><h2 id="team-popout-title">Teams · '+esc(event.title)+'</h2>'+button('Close','close-team-popout','','compact')+'</div>'
  +'<p class="note">'+dateText(event.date)+' · '+esc(event.venue)+'</p>'
  +'<div class="tm-grid" style="grid-template-columns:1fr">'+(teams.length?teams.map(teamCard).join(''):empty('No teams yet.'))+'</div>'
  +'<div class="popout-actions">'+teamButton('+ Host a team','popout-host',event.id)+'</div>';
  if(!teamPopout.open)teamPopout.showModal();
  teamPopout.focus();
}

function renderTeamPopoutHost(eventId){
  const e=eventById(popoutEventId||eventId);
  if(!e){showTeamPopout();return;}
  teamPopout.innerHTML='<div class="popout-head"><h2 id="team-popout-title">Host a team</h2>'+button('Close','close-team-popout','','compact')+teamButton('‹ Teams','back')+'</div>'
  +'<form id="team-create" class="stack"><label>Event<select name="event">'+opts(live().sort(byDate).map(x=>[x.id,x.title]),e.id)+'</select></label><label>Team name<input name="name" maxlength="60" placeholder="e.g. Team ByteBandits" required></label><label>Team size needed</label><div class="tm-step">'+teamButton('−','minus')+'<input aria-label="Team size" name="capacity" type="number" min="2" max="20" value="3" required>'+teamButton('+','plus')+'</div><fieldset><legend>Roles / skills you need</legend>'+['UI/UX','Backend','Frontend','Video','Sports','Research'].map(s=>'<label class="tm-chip"><input type="checkbox" name="skill" value="'+s+'">'+s+'</label>').join('')+'</fieldset><label>Short description<textarea required name="about" maxlength="500" placeholder="What are you building? What kind of teammates do you need?"></textarea></label><fieldset><legend>Who can join</legend><label class="tm-chip"><input type="radio" name="policy" value="open" checked>Anyone</label><label class="tm-chip"><input type="radio" name="policy" value="request">Request to join</label></fieldset><button class="tm-btn">Create team</button></form>';
}

function renderTeamPopoutDetail(id){
  const t=teamRecords().find(team=>team.id===id);
  const e=eventById(popoutEventId);
  if(!t||!e){showTeamPopout();return;}
  teamPopout.innerHTML='<div class="popout-head"><h2 id="team-popout-title">'+esc(t.name)+'</h2>'+button('Close','close-team-popout','','compact')+'</div>'
  +'<p class="note">'+esc(e.title)+' · Hosted by '+esc(hostName(t))+'</p>'
  +'<article class="tm-card">'+capacityBar(t)+'<small>'+(t.capacity-size(t))+' spots left</small></article>'
  +'<h3>Members</h3>'+members(t).map((n,i)=>'<div class="tm-person"><b>'+esc(initials(n))+'</b>'+esc(n)+(i===0?' · Host':'')+'</div>').join('')
  +'<h3>Looking for</h3>'+t.skills.split(/,|·/).map(s=>'<span class="tm-pill">'+esc(s.trim())+'</span>').join('')
  +'<h3>About</h3><p>'+esc(t.about||'Contact the host for team details.')+'</p>'
  +'<div class="popout-actions">'+teamButton('‹ Teams','back')+(t.host?status('You host this team'):teamButton(t.member?'Leave team':t.requested?'Cancel request':size(t)>=t.capacity?'Full':t.policy==='request'?'Request to join':'Join this team','join',id))+'</div>';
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
  const list=(items,withStatus)=>items.length?items.map(event=>'<article class="panel row"><div><h3>'+esc(event.title)+'</h3><small>'+dateText(event.date)+' · '+esc(event.university)+'</small></div><div class="inline">'+(withStatus?status(state.registrations[event.id]):'')+eventLink(event)+'</div></article>').join(''):empty('Nothing here yet.');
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
  +'<select aria-label="Calendar university" data-cal="university">'+opts([['','All campuses'],...campuses.map(([code,name])=>[code,code+' · '+name])],calendar.university)+'</select><select aria-label="Calendar category" data-cal="category">'+opts([['','All categories'],...categories],calendar.category)+'</select><label class="choice"><input type="checkbox" data-cal="mine" '+(calendar.mine?'checked':'')+'> My registrations</label></div>'
  +'<section class="panel"><div class="row dialog-head"><h2>'+(total===42?monthName:total===7?dateText(start)+' to '+dateText(offset(start,6)):dateText(start))+'</h2><div class="inline">'+button('Previous','calendar-step','-1','compact')+button('Today','calendar-today','','compact')+button('Next','calendar-step','1','compact')+'</div></div>'
  +(total>1?'<div class="calendar-grid">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=>'<div class="weekday">'+day+'</div>').join('')+days+'</div>':days)+'</section>';
}
const field=(label,html,full=false)=>'<label class="field'+(full?' full':'')+'">'+label+html+'</label>';
const input=(name,value='',attrs='')=>'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'>';
async function teamsPage(query=''){
  try{await loadTeammates();}
  catch(error){main.innerHTML=pageTitle('Find a teammate','Could not load teammates.')+'<p class="muted">'+esc(error.message)+'</p>';return;}
  const shown=teammates.filter(person=>Object.values(person).join(' ').toLowerCase().includes(query.toLowerCase()));
  main.innerHTML=pageTitle('Find a teammate','Explore student profiles by university, skill or interest.')
  +'<form class="toolbar" data-form="team-search"><label class="search">'+icon('search')+'<input name="query" aria-label="Search teammates" value="'+esc(query)+'" placeholder="Search skills or interests"></label><button class="btn">Search</button></form><div class="cards">'
  +(shown.length?shown.map(person=>'<article class="panel stack"><span class="tag">'+esc(person.university)+'</span><h3>'+esc(person.name)+'</h3><p>'+esc(person.skills)+'</p><small>'+esc(person.interest)+'</small><div>'+button(state.invites.includes(person.id)?'Withdraw invitation':'Send invitation','invite',person.id,'compact')+'</div></article>').join(''):empty('No matching teammates.'))+'</div>';
}
function profilePage(){
  const profile=state.profile;
  main.innerHTML=pageTitle('My portfolio','Manage the interests and skills used by Eventlane.')
  +'<form class="panel stack" data-form="profile"><div class="fields">'
  +field('Name',input('name',profile.name,'required maxlength="80"'))
  +field('University','<select name="university">'+opts(campuses.map(([code,name])=>[code,code+' · '+name]),profile.university)+'</select>')
  +field('Interests',input('interests',profile.interests,'maxlength="180"'))
  +field('Skills',input('skills',profile.skills,'maxlength="180"'))
  +field('Achievements and portfolio notes','<textarea name="portfolio" maxlength="1000">'+esc(profile.portfolio)+'</textarea>',true)
  +'</div><label class="choice"><input type="checkbox" name="visible" '+(profile.visible?'checked':'')+'> Make my portfolio visible</label><div><button class="btn primary">Save portfolio</button></div></form>';
}
async function navigatorPage(){
  try{await loadRoadmap();}
  catch(error){main.innerHTML=pageTitle('E-Navigator','Could not load your roadmap.')+'<p class="muted">'+esc(error.message)+'</p>';return;}
  const plan=state.roadmap;
  const interestWords=(state.profile.interests+' '+(plan?.goal||'')).toLowerCase().split(/[^a-z]+/).filter(word=>word.length>3);
  const score=event=>interestWords.filter(word=>(event.title+' '+event.category+' '+event.description).toLowerCase().includes(word)).length+Number(event.university===state.profile.university);
  const recommended=live().filter(event=>!state.registrations[event.id]).sort((a,b)=>score(b)-score(a)||byDate(a,b)).slice(0,3);
  main.innerHTML=pageTitle('E-Navigator','Set a goal and explore recommendations from published events.')
  +'<section class="panel stack"><h2>Personal roadmap</h2><form class="toolbar" data-form="roadmap"><label class="field search">Your goal'+input('goal',plan?.goal||'','required maxlength="160" placeholder="Example: Join a university hackathon"')+'</label><button class="btn primary">'+(plan?'Update roadmap':'Create roadmap')+'</button>'+(plan?button('Delete roadmap','delete-roadmap','','danger'):'')+'</form>'
  +(plan?'<ol class="timeline">'+plan.steps.map((step,index)=>'<li><label class="choice"><input type="checkbox" data-step="'+index+'" '+(step.done?'checked':'')+'> '+esc(step.title)+'</label></li>').join('')+'</ol>':'<p class="muted">Create a roadmap to start tracking milestones.</p>')+'</section>'
  +'<div class="section-title"><h2>Recommended events</h2><span class="tag">Recommendations</span></div>'+cards(recommended);
}
async function organiserPage(){
  const profile=state.profile;
  const proposals=state.events.filter(event=>event.owner===profile.user_id);
  await Promise.all(proposals.filter(event=>!event.historyLoaded).map(async event=>{
    await loadEventHistory(event.id);
    event.historyLoaded=true;
  }));
  main.innerHTML=pageTitle('Organiser portal','Create a proposal, attach a kertas kerja and follow its review.',button('New event proposal','proposal','','primary'))
  +'<div class="stack">'+(proposals.length?proposals.map(event=>'<article class="panel stack"><div class="row"><div><h3>'+esc(event.title)+'</h3><small>'+esc(event.university)+' · '+dateText(event.date)+'</small></div>'+status(event.status)+'</div>'
  +(event.reviewNote?'<p class="note">Reviewer feedback · '+esc(event.reviewNote)+'</p>':'')
  +'<div class="actions">'+button('View proposal','proposal-view',event.id,'compact')
  +(event.status==='Needs amendments'?button('Edit and resubmit','proposal',event.id,'primary compact'):'')
  +(event.status==='Published'?eventLink(event):'')+'</div></article>').join(''):empty('You have no event proposals yet.'))+'</div>';
}
function proposalForm(id){
  const old=eventById(id)||{};
  showDialog(id?'Amend event proposal':'New event proposal','<form class="stack" data-form="proposal" data-id="'+esc(id)+'"><div class="fields">'
  +field('Event title',input('title',old.title,'required maxlength="90"'),true)
  +field('University','<select name="university">'+opts(campuses.map(([code,name])=>[code,code+' · '+name]),old.university||state.profile.university)+'</select>')
  +field('Category','<select name="category">'+opts(categories,old.category)+'</select>')
  +field('Student association',input('association',old.association,'required maxlength="100"'))
  +field('Venue',input('venue',old.venue,'required maxlength="100"'))
  +field('Event date',input('date',old.date||offset(today,7),'type="date" required min="'+today+'"'))
  +field('Event time (MYT)',input('time',old.time||'10:00','type="time" required'))
  +field('Registration deadline',input('deadline',old.deadline||offset(today,6),'type="date" required min="'+today+'"'))
  +field('Capacity',input('capacity',old.capacity||'40','type="number" min="1" max="5000" required'))
  +field('Fee (RM)',input('fee',old.fee||'0','type="number" min="0" max="5000" step=".01" required'))
  +field('Contact',input('contact',old.contact||state.profile.name,'required maxlength="100"'))
  +field('Eligibility',input('eligibility',old.eligibility||'All Malaysian university students','required maxlength="160"'),true)
  +field('Event description','<textarea name="description" required maxlength="1200">'+esc(old.description)+'</textarea>',true)
  +field('Google Form responder URL',input('formUrl',old.formUrl||'','type="url" required'),true)
  +field('Registration QR image','<input type="file" name="qr" accept="image/png,image/jpeg" required>',true)
  +field('Sample kertas kerja (PDF or DOCX, ≤ 5 MB)','<input name="paper" type="file" accept=".pdf,.docx" required>',true)
  +'</div><p class="note">Use a fictional proposal. Attachments are stored in the database for administrator review.</p><p class="note" data-error role="alert"></p><div><button class="btn primary">Submit for review</button></div></form>');
}
function proposalView(id){
  const event=eventById(id);
  if(!event?.id)return;
  const canSee=role==='admin'||(role==='student'&&event.owner===state.profile.user_id);
  if(!canSee)return;
  loadEventHistory(id).then(history=>{
    const details=[['Organiser',event.organiser||event.association],['Association',event.association],['University',(campus(event.university)||[event.university,event.university])[1]],['Category',event.category],['Venue',event.venue],['Event date',dateText(event.date)+' · '+event.time+' MYT'],['Registration deadline',dateText(event.deadline)],['Capacity',event.capacity],['Fee',event.fee?'RM '+event.fee:'Free'],['Eligibility',event.eligibility],['Contact',event.contact]];
    showDialog(event.title,'<div class="stack"><div>'+status(event.status)+'</div><p>'+esc(event.description)+'</p><div class="two">'+details.map(([label,value])=>'<div><small>'+label+'</small><p>'+esc(value)+'</p></div>').join('')+'</div><h3>Kertas kerja</h3>'
    +(event.paper?'<p>'+esc(event.paper)+'</p>':'<p class="note">No kertas kerja recorded for this proposal.</p>')
    +(event.downloadHref?'<div>'+button('Download kertas kerja','download-paper',event.id,'compact')+'</div>':'')
    +'<h3>Review history</h3><ol class="timeline">'+(history.length?history.map(log=>'<li>'+esc(log.action)+' · '+esc(log.at)+(log.by?' · '+esc(log.by):'')+(log.reason?'<p>'+esc(log.reason)+'</p>':'')+'</li>').join(''):'<li>No review history yet.</li>')+'</ol>'
    +(role==='admin'&&event.status==='Submitted'?button('Record decision','review',id,'primary'):'')+'</div>');
  });
}
async function loadEventHistory(id){
  try{
    const data=await get('events/'+encodeURIComponent(id));
    const target=eventById(id);
    if(target)Object.assign(target,{paper:data.event.paper,downloadHref:data.event.downloadHref,reviewNote:data.event.reviewNote});
    return data.history;
  }catch{return [];}
}
let reviewFilter='';
function adminPage(){
  const all=state.events.filter(event=>event.owner);
  const proposals=all.filter(event=>!reviewFilter||event.status===reviewFilter).reverse();
  main.innerHTML=pageTitle('Administrator review','Oversee submissions from event organisers across all campuses.')
  +'<div class="toolbar"><label>Review status <select id="review-filter">'+opts([['','All statuses'],'Submitted','Needs amendments','Approved','Rejected','Published'],reviewFilter)+'</select></label><small>'+proposals.length+' proposals</small></div>'
  +'<div class="stack">'+(proposals.length?proposals.map(event=>'<article class="panel stack"><div class="row"><div><h3>'+esc(event.title)+'</h3><small>'+esc(event.association)+' · '+esc(event.university)+'</small></div>'+status(event.status)+'</div><div class="actions">'+button('Review proposal','proposal-view',event.id,'compact')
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
  pendingEvent=id;postLogin='event';
  showDialog('Sign in to continue',loginPanel('login','event'));
  return false;
}
function changeRegistration(id,button){
  const event=eventById(id);
  if(!event||!requireStudent(id))return;
  const inPopout=popoutEventId===id&&eventPopout.open;
  const previous=state.registrations[id];
  const previousOccupied=event.occupied;
  const cancel=Boolean(previous);
  const predicted=cancel?null:event.occupied<event.capacity?'Registered':'Waitlisted';
  const setRegistration=(status,occupied)=>{
    if(status)state.registrations[id]=status;
    else delete state.registrations[id];
    if(typeof occupied==='number')event.occupied=occupied;
    else event.occupied=Math.max(0,previousOccupied+Number(status==='Registered')-Number(previous==='Registered'));
  };
  const repaint=()=>{
    if(inPopout)showEventPopout(id);
    else if(route()!=='event'&&dialog.open)showEvent(id);
    render();
  };
  applyDecision('registration',{event_id:id,cancel:Boolean(state.registrations[id])},result=>{
    setRegistration(result.status,result.occupied);
    const message=result.status||'Registration cancelled';
    toast(message+'.');
    repaint();
  },{
    apply:()=>{setRegistration(predicted);repaint();},
    rollback:()=>{setRegistration(previous,previousOccupied);repaint();},
    action:'registration',id,button
  });
}
const actions={
  close:()=>dialog.close(),
  'close-popouts':()=>closePopouts(),
  'close-team-popout':()=>closeTeamPopout(),
  'open-team-popout':()=>showTeamPopout(),
  'popout-host':id=>renderTeamPopoutHost(id),
  go:id=>go(id),
  login:id=>{postLogin=id;showDialog('Sign in',loginPanel('login',id));},
  'login-mode':mode=>{
    const wasDialog=dialog.open;
    const currentForm=(wasDialog?dialog:main).querySelector('[data-form]');
    const page=currentForm?.dataset.page||postLogin;
    loginMode=mode;
    if(wasDialog)showDialog(mode==='signup'?'Create an account':'Sign in',loginPanel(mode,page));
    else loginPage();
  },
  enter:async(profile,form)=>{
    try{
      const command={
        email:form.querySelector('[name=email]').value,
        password:form.querySelector('[name=password]').value,
      };
      if(form.dataset.form==='signup')command.display_name=form.querySelector('[name=display_name]')?.value||'';
      const path=form.dataset.form==='signup'?'signup':'session';
      const result=await api(path,command);
      const fetched=await fetchState();
      if(!fetched)throw new Error('Your session could not be started. Please sign in again.');
      setBootstrap(fetched);
      state=toAppState(fetched);
      role=fetched.profile?.role||result.role||'student';
      if(dialog.open)dialog.close();
      // Restore the event/team pop-outs if sign-in was prompted from there.
      if(role==='student'&&eventPopout.open&&popoutEventId){
        showEventPopout(popoutEventId);
        if(teamPopout.wasOpen)showTeamPopout();
      }else{
        go(role==='admin'?'admin':form.dataset.page||postLogin||'discover');
      }
      toast('Signed in as '+(state.profile.name||'student')+'.');
    }catch(error){
      const note=form.querySelector('[data-error]');
      if(note)note.textContent=error.message||'Sign in failed.';
      else toast(error.message||'Sign in failed.');
    }
  },
  signout:async(_,target)=>{
    setControlBusy(target,true);
    try{await api('session/end',{});}catch{}
    setControlBusy(target,false);
    role='';pendingEvent='';state=structuredClone(emptyState);clearTeammates();clearRoadmap();
    closePopouts();
    history.replaceState(null,'',location.pathname+'#login');
    render();toast('Signed out.');
  },
  details:id=>{pendingEvent=id;go('event');},
  'event-page':id=>showEventPopout(id),
  registration:(id,target)=>{
    if(!requireStudent(id))return;
    if(popoutEventId===id&&eventPopout.open){changeRegistration(id,target);return;}
    changeRegistration(id,target);
  },
  bookmark:(id,target)=>{
    if(!requireStudent(id)||eventById(id)?.status!=='Published')return;
    const wasSaved=state.saved.includes(id);
    const setSaved=saved=>{
      state.saved=state.saved.filter(savedId=>savedId!==id);
      if(saved)state.saved.push(id);
    };
    const repaint=()=>{
      if(popoutEventId===id&&eventPopout.open)showEventPopout(id);
      else if(route()!=='event'&&dialog.open)showEvent(id);
      render();
    };
    applyDecision('bookmarks',{event_id:id},result=>{
      setSaved(result.saved);
      repaint();
    },{
      apply:()=>{setSaved(!wasSaved);repaint();},
      rollback:()=>{setSaved(wasSaved);repaint();},
      action:'bookmark',id,button:target
    });
  },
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
  notifications:async(_,target)=>{
    setControlBusy(target,true);
    try{
      const notes=await loadNotifications();
      showDialog('Notifications',notes.length?'<div class="stack">'+notes.map(note=>'<div class="panel"><p>'+esc(note.message)+'</p><small>'+esc(note.at)+'</small></div>').join('')+'</div>':empty('No notifications for this account.'));
    }finally{setControlBusy(target,false);}
  },
  proposal:id=>{if(role==='student')proposalForm(id);},
  'proposal-view':proposalView,
  'download-paper':async id=>{
    const event=eventById(id);
    if(!event?.downloadHref)return toast('No attachment recorded for this proposal.');
    window.open(event.downloadHref,'_blank');
  },
  review,
  publish:(id,target)=>{applyDecision('publish',{event_id:id},updated=>{const event=eventById(id);if(event)Object.assign(event,updated);toast('Proposal published.');render();},{button:target});},
  invite:(id,target)=>{
    if(role!=='student'||!teammates.some(person=>person.id===id))return;
    applyDecision('teammates/invite',{event_id:id},result=>{
      state.invites=Object.keys(result.invites||{});
      teamsPage(main.querySelector('[name=query]')?.value||'');
      toast(result.status==='sent'?'Invitation sent.':'Invitation withdrawn.');
    },{button:target});
  },
  'delete-roadmap':()=>showDialog('Delete roadmap','<p>Remove this goal and its milestones from your profile?</p><div class="actions">'+button('Delete roadmap','confirm-delete','','danger')+'</div>'),
  'confirm-delete':(id,target)=>{applyDecision('roadmap/delete',{},()=>{state.roadmap=null;dialog.close();render();toast('Roadmap deleted.');},{button:target});}
};
async function loadNotifications(){
  try{return await get('notifications');}
  catch{return [];}
}
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');
  if(target)actions[target.dataset.action]?.(target.dataset.id,target);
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
    const index=Number(target.dataset.step),previous=state.roadmap.steps[index]?.done;
    applyDecision('roadmap/steps',{index,done:target.checked},roadmap=>{state.roadmap=roadmap;render();},{
      control:target,
      rollback:()=>{if(state.roadmap?.steps[index])state.roadmap.steps[index].done=previous;render();}
    });
    return;
  }else return;
  const selector=target.id?'#'+target.id:target.dataset.filter?'[data-filter="'+target.dataset.filter+'"]':'[data-cal="'+target.dataset.cal+'"]';
  render();document.querySelector(selector)?.focus();
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!form.dataset.form)return;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const error=message=>{form.querySelector('[data-error]').textContent=message;};
  switch(form.dataset.form){
    case 'login':
    case 'signup':{
      const emailInput=form.querySelector('[name=email]');
      if(!emailInput.value.trim()||!emailInput.checkValidity())return error('Enter a valid email address.');
      if(!data.password||String(data.password).length<6)return error('Enter a password of at least 6 characters.');
      const submit=form.querySelector('[type=submit],button:not([type])');
      setControlBusy(submit,true);
      try{
        await actions.enter(null,form);
      }finally{
        setControlBusy(submit,false);
      }
      break;
    }
    case 'team-search': if(role==='student')teamsPage(data.query);break;
    case 'profile':{
      if(role!=='student')return;
      applyDecision('profile',{...data,name:data.name.trim()||state.profile.name,visible:Boolean(data.visible),university:data.university},profile=>{
        state.profile=profile;
        render();toast('Portfolio saved.');
      },{button:form.querySelector('[type=submit],button:not([type])')});break;
    }
    case 'roadmap': {
      if(role!=='student'||!data.goal.trim())return;
      applyDecision('roadmap',{goal:data.goal.trim()},roadmap=>{state.roadmap=roadmap;render();toast('Roadmap saved.');},{button:form.querySelector('[type=submit],button:not([type])')});break;
    }
    case 'proposal':{
      if(role!=='student')return;
      if(data.deadline>data.date)return error('Choose a registration deadline on or before the event date.');
      if(!data.title.trim()||!data.description.trim())return error('Enter an event title and description.');
      if(!/^https:\/\/(forms\.gle\/[a-zA-Z0-9]+|docs\.google\.com\/forms\/[^?#]+\/viewform)([?#].*)?$/.test(data.formUrl))return error('Enter a Google Form responder link.');
      const paper=data.paper;
      if(!paper.name||!/\.(pdf|docx)$/i.test(paper.name)||paper.size>5*1024*1024||paper.size===0)return error('Choose a non-empty PDF or DOCX sample up to 5 MB.');
      const qr=data.qr;
      if(!qr.name||!['image/png','image/jpeg'].includes(qr.type)||qr.size>2*1024*1024)return error('Use a PNG or JPEG QR image under 2 MB.');
      const submit=form.querySelector('[type=submit],button:not([type])');
      if(submit?.disabled)return;
      setControlBusy(submit,true);
      try{
        const toBase64=file=>new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(file);
        });
        const command={
          title:data.title.trim(),description:data.description.trim(),
          university:data.university,category:data.category,
          association:String(data.association||''),venue:String(data.venue||''),
          date:data.date,deadline:data.deadline,time:data.time,
          capacity:Number(data.capacity),fee:Number(data.fee),
          eligibility:String(data.eligibility||''),contact:String(data.contact||''),
          formUrl:data.formUrl,
          paper_name:paper.name,paper_type:paper.type||'application/octet-stream',paper_data:await toBase64(paper),
          qr_name:qr.name,qr_type:qr.type,qr_data:await toBase64(qr)
        };
        await applyDecision('proposal',command,proposal=>{
          const existing=state.events.findIndex(item=>item.id===proposal.id);
          if(existing>=0)state.events[existing]=proposal;
          else state.events.push(proposal);
          if(dialog.open)dialog.close();
          toast('Proposal submitted for review.');render();
        },{button:submit});
      }catch(submissionError){
        error(submissionError.message||'Could not submit the proposal.');
      }finally{
        setControlBusy(submit,false);
      }
      break;
    }
    case 'review':{
      const proposal=eventById(form.dataset.id);
      if(role!=='admin'||proposal?.status!=='Submitted'||!['Approved','Needs amendments','Rejected'].includes(data.decision))return;
      if(data.decision!=='Approved'&&!data.reason.trim())return error('Enter a reason for the organiser.');
      applyDecision('review',{event_id:form.dataset.id,decision:data.decision,reason:data.reason.trim()},updated=>{
        const proposal=eventById(form.dataset.id);
        if(proposal)Object.assign(proposal,updated);
        if(dialog.open)dialog.close();
        toast('Decision recorded.');render();
      },{button:form.querySelector('[type=submit],button:not([type])')});break;
    }
  }
});
document.querySelector('.skip').addEventListener('click',event=>{
  event.preventDefault();
  main.focus();
});
window.addEventListener('hashchange',()=>{render();main.focus({preventScroll:true});window.scrollTo(0,0);});
// Boot: load reference data from the database, restore any session, then render.
// The ?event= link target is resolved after the events load, because the
// database fetch is asynchronous and events are not available at script start.
(async()=>{
  let fetched;
  try{
    fetched=await fetchState();
    if(fetched){
      role=fetched.profile?.role||'student';
      setBootstrap(fetched);
      state=toAppState(fetched);
    }
  }catch(error){
    if(!role&&error.status===401){render();return;}
    main.innerHTML='<section class="panel stack"><h2>Could not load data</h2><p class="muted">The Python server or the Supabase database is unreachable. Check that run.py is running and supabase_setup.sql has been applied.</p></section>';
    return;
  }
  const invitation=new URLSearchParams(location.search).get('event');
  if(role&&invitation&&eventById(invitation)?.status==='Published'){
    pendingEvent=invitation;
    if(!location.hash)location.hash='event';
  }
  if(!role&&route()!=='login')history.replaceState(null,'',location.pathname+'#login');
  if(route()==='login'&&role)location.hash='discover';
  render();
})();
window.addEventListener('eventlane:unauthorized',()=>{
  if(!role)return;
  role='';
  state=structuredClone(emptyState);
  clearTeammates();
  clearRoadmap();
  pendingEvent='';
  closePopouts();
  history.replaceState(null,'',location.pathname+'#login');
  render();
});
