const paths={
 explore:'<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 3v6m8-6v6M4 11h16"/>',ticket:'<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 7v10"/>',teams:'<circle cx="9" cy="9" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-14a3 3 0 0 1 0 6m2 3a5 5 0 0 1 2 5"/>',spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',folder:'<path d="M3 6h7l2 2h9v11H3z"/>',shield:'<path d="m12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0z"/><circle cx="12" cy="10" r="2"/>',bell:'<path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4zm5 4h4"/>'
};
const icon=name=>'<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">'+paths[name]+'</svg></span>';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
let nations=[];
const opts=(items,selected)=>items.map(item=>{
  const [value,label]=Array.isArray(item)?item:[item,item];
  return '<option value="'+esc(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+esc(label)+'</option>';
}).join('');
const button=(label,action,id='',style='',attributes='')=>'<button type="button" class="btn '+style+'" data-action="'+esc(action)+'" data-id="'+esc(id)+'" '+attributes+'>'+label+'</button>';
const empty=message=>'<p class="empty">'+esc(message)+'</p>';
let filters={search:'',category:'',university:'',when:''};
let calendar={day:today,mode:'Month',category:'',university:'',mine:false};
let campusCode='UKM', listMode=false;
let mapCleanup=()=>{};
let noticeTimer;
const main=document.querySelector('main'),dialog=document.querySelector('dialog');
const route=()=>location.hash.slice(1)||'discover';
const eventById=id=>state.events.find(event=>event.id===id);
const published=()=>state.events.filter(event=>event.status==='Published');
const live=()=>published().filter(event=>event.ends&&Date.parse(event.ends)>Date.now());
const byDate=(a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time);
const available=event=>Math.max(0,event.capacity-event.occupied);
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
function matches(event,settings){
  const query=(settings.search||'').trim().toLowerCase();
  return ((!settings.state||campus(event.university)[2]===settings.state))
    &&(!settings.category||event.category===settings.category)
    &&(!settings.university||event.university===settings.university)
    &&(!settings.when||event.date===settings.when)
    &&(!query||[event.title,event.description,event.category,event.venue,...campus(event.university).slice(0,3)].join(' ').toLowerCase().includes(query));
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
    const pastDay=date<today||(events.length>0&&events.every(event=>phase(event)==='past'));
    return '<div class="day'+(pastDay?' past-day':'')+'"><small>'+(total===42?Number(date.slice(-2)):dateText(date))+'</small>'
      +events.map(event=>button(esc(event.title),'details',event.id,'compact phase-'+phase(event),'aria-label="'+esc(event.title)+'"')).join('')
      +'</div>';
  }).join('');
  main.innerHTML=pageTitle('Event calendar','See approved campus events by date.')
  +'<div class="toolbar">'+['Day','Week','Month'].map(mode=>button(mode,'calendar-mode',mode,'compact','aria-pressed="'+String(calendar.mode===mode)+'"')).join('')
  +'<select aria-label="Calendar university" data-cal="university">'+opts([['','All campuses'],...nations],calendar.university)+'</select><select aria-label="Calendar category" data-cal="category">'+opts([['','All categories'],...categories],calendar.category)+'</select><label class="choice"><input type="checkbox" data-cal="mine" '+(calendar.mine?'checked':'')+'> My events</label>'+button('Clear filters','clear-calendar')+'</div>'
  +'<p class="legend"><span class="phase-past">Past</span><span class="phase-ongoing">Ongoing</span><span class="phase-upcoming">Upcoming</span></p><section class="panel"><div class="row dialog-head"><h2>'+(total===42?monthName:total===7?dateText(start)+' to '+dateText(offset(start,6)):dateText(start))+'</h2><div class="inline">'+button('Previous','calendar-step','-1','compact')+button('Today','calendar-today','','compact')+button('Next','calendar-step','1','compact')+'</div></div>'
  +(total>1?'<div class="calendar-grid">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=>'<div class="weekday">'+day+'</div>').join('')+days+'</div>':days)+'</section>';
}
const field=(label,html,full=false)=>'<label class="field'+(full?' full':'')+'">'+label+html+'</label>';
const input=(name,value='',attrs='')=>'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'>';
function proposalForm(id){
  const old=eventById(id)||{};
  showDialog(id?'Amend event proposal':'New event proposal','<form class="stack" data-form="proposal" data-id="'+esc(id)+'"><div class="fields">'
  +field('Event title',input('title',old.title,'required maxlength="90"'),true)
  +field('University','<select name="university">'+opts(nations,old.university||data.me.university)+'</select>')
  +field('Category','<select name="category">'+opts(categories,old.category)+'</select>')
  +field('Student association',input('association',old.association,'required maxlength="100"'))
  +field('Venue',input('venue',old.venue,'required maxlength="100"'))
  +field('Event date',input('date',old.date||offset(today,7),'type="date" required'))
  +field('Start time (MYT)',input('time',old.time||'10:00','type="time" required'))
  +field('End date and time (MYT)',input('end',old.ends?new Date(Date.parse(old.ends)+28800000).toISOString().slice(0,16):offset(today,7)+'T12:00','type="datetime-local" required'))
  +field('Registration deadline',input('deadline',old.deadline||offset(today,6),'type="date" required'))
  +field('Capacity',input('capacity',old.capacity||'40','type="number" min="1" max="5000" required'))
  +field('Fee (RM)',input('fee',old.fee||'0','type="number" min="0" max="5000" step=".01" required'))
  +field('Contact',input('contact',old.contact||data.me.name,'required maxlength="100"'))
  +field('Eligibility',input('eligibility',old.eligibility||'All Malaysian university students','required maxlength="160"'),true)
  +field('Event description','<textarea name="description" required maxlength="1200">'+esc(old.description)+'</textarea>',true)
  +field('External registration URL',input('formUrl',old.formUrl,'type="url" '+(id&&!old.formUrl?'':'required')),true)
  +field('Registration QR image','<input type="file" name="qr" accept="image/png,image/jpeg" '+(id?'':'required')+'>',true)
  +field('Proposal brief (PDF or DOCX, up to 5 MB)','<input name="paper" type="file" accept=".pdf,.docx" '+(id?'':'required')+'>'+(old.paper?'<small>Current attachment · '+esc(old.paper)+'</small>':''),true)
  +'</div><p class="note">The administrator can download the proposal for review.</p><p class="note" data-error role="alert"></p><div><button class="btn primary">Submit for review</button></div></form>');
}

let data, state, loadNumber=0, groupView='', groupKey='', categoryFilter='', historyTab='mine', profileId='', adminFilter='', userFilter='';
const studentNav={discover:['Discover','explore'],calendar:['Calendar','calendar'],registrations:['My Events','ticket'],teams:['Find a Teammate','teams'],profile:['Profile','user']};
const adminNav={discover:['Discover','explore'],calendar:['Calendar','calendar'],registrations:['Event Proposals','ticket'],teams:['List of Teams','teams'],profile:['Manage User','user']};
const navFor=user=>user.role==='admin'?adminNav:studentNav;
const phase=e=>Date.now()<Date.parse(e.starts)?'upcoming':Date.now()<Date.parse(e.ends)?'ongoing':'past';
const timeRange=e=>{const fmt=new Intl.DateTimeFormat('en-MY',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kuala_Lumpur'});return fmt.format(new Date(e.starts))+' - '+fmt.format(new Date(e.ends))+' MYT'};
const person=id=>data.profiles.find(p=>p.id===id);
const fileHref=id=>'/api/file/'+encodeURIComponent(id);
const eventLink=(e,tab='details',label='View event')=>'<a class="btn compact" href="?event='+encodeURIComponent(e.id)+'&tab='+tab+'#event">'+esc(label)+'</a>';
const row=(body,actions='')=>'<article class="panel row"><div>'+body+'</div><div class="actions">'+actions+'</div></article>';
const heading=(title,sub)=>'<h3>'+esc(title)+'</h3><small>'+esc(sub||'')+'</small>';
const actionForm=(op,body,label,id='')=>'<form class="stack" data-op="'+op+'" data-id="'+esc(id)+'">'+body+'<p data-error role="alert"></p><button class="btn primary">'+esc(label)+'</button></form>';
const avatar=p=>p?.avatar_url?'<img class="avatar" alt="" src="'+fileHref(p.avatar_url)+'">':'<span class="avatar initials">'+esc((p?.name||'?').slice(0,1))+'</span>';
const profileButton=id=>person(id)?button('View profile','public-profile',id):'<small>Profile private</small>';
const myParticipation=()=>data.participation.filter(p=>p.user_id===data.me.id);
function section(name,body){return '<section class="stack"><h2>'+esc(name)+'</h2>'+body+'</section>'}
async function request(path,options){const res=await fetch(path,{...options,cache:'no-store'});let payload;try{payload=await res.json()}catch{throw Error('Your session may have expired. Reload and sign in again.')}if(!res.ok)throw Error(payload.error||'Request failed.');return payload}
async function refresh(draw=true){const version=++loadNumber,sync=document.getElementById('sync-state'),show=setTimeout(()=>{if(sync)sync.innerHTML='<span class="spinner" aria-hidden="true"></span><span class="visually-hidden">Syncing</span>'},180);try{const next=await request('/api/state');if(version!==loadNumber)return;data=next;campuses.splice(0,campuses.length,...(data.campuses||[]));categories.splice(0,categories.length,...(data.categories||[]));nations=campuses.map(([code,name])=>[code,code+' · '+name]);state={events:data.events,registrations:data.registrations||{},bookmarks:data.bookmarks||{}};if(draw)render()}finally{clearTimeout(show);if(sync)sync.textContent=''}}
async function mutate(op,body={}){const result=await request('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,op})});await refresh(false);if(result.warning)toast(result.warning);return result}
async function upload(f,kind){if(!f?.size)return '';return (await request('/api/upload?kind='+kind,{method:'POST',headers:{'Content-Type':f.type,'X-File-Name':encodeURIComponent(f.name)},body:f})).id}
function resetTab(page){
 groupView='';groupKey='';profileId='';categoryFilter='';historyTab='mine';
 if(dialog.open)dialog.close();history.pushState(null,'',location.pathname+'#'+page);
 if(matchMedia('(max-width:820px)').matches)document.body.classList.remove('drawer-open');
 render();main.focus();window.scrollTo(0,0);
}
function render(){
 if(!data)return;mapCleanup();mapCleanup=()=>{};
 const page=route(),me=data.me,nav=navFor(me);
 document.documentElement.dataset.theme=me.theme;
 document.getElementById('navigation').innerHTML='<nav class="nav-group" aria-label="Main navigation">'+Object.entries(nav).map(([key,[label,glyph]])=>'<a href="#'+key+'" data-nav="'+key+'" class="nav-link '+(page===key?'active':'')+'">'+icon(glyph)+label+'</a>').join('')+'</nav>';
 document.getElementById('crumb').textContent=nav[page]?.[0]||({event:'Event details',admin:'Administration'}[page]||'Discover');
 document.getElementById('account').innerHTML=(me.role==='admin'?button('Admin','admin','','compact'):'')+button(icon('bell')+(data.unread?'<b class="badge">'+data.unread+'</b>':''),'notifications','','compact','aria-label="Notifications, '+data.unread+' unread"')+button('⚙','settings','','compact','aria-label="Settings"')+button(avatar(me),'my-profile','','avatar-btn','aria-label="Open my profile"');
 const renders={discover,calendar:calendarPage,event:eventPage,teams:teamsPage,registrations:me.role==='admin'?adminProposalsPage:myEvents,profile:me.role==='admin'?manageUsersPage:profilePage,admin:me.role==='admin'?adminPage:discover};
 (renders[page]||discover)();
 const toggle=document.querySelector('[data-action="drawer"]');toggle.setAttribute('aria-expanded',String(matchMedia('(max-width:820px)').matches?document.body.classList.contains('drawer-open'):!document.body.classList.contains('drawer-closed')));
}
function eventPage(){
 const params=new URLSearchParams(location.search),e=eventById(params.get('event'));if(!e){main.innerHTML=empty('Event unavailable.');return}
 const teamsOpen=phase(e)!=='past',team=params.get('tab')==='teams'&&teamsOpen,tracked=state.bookmarks[e.id];
 const google=new URL('https://calendar.google.com/calendar/render'),stamp=s=>s.replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 google.search=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:stamp(e.starts)+'/'+stamp(e.ends),ctz:'Asia/Kuala_Lumpur',location:e.venue,details:e.description});
 const tabs='<div class="inline">'+eventLink(e,'details','Details')+(teamsOpen?eventLink(e,'teams','Teams'):'')+'</div>';
 const details='<article class="panel stack"><h2>About the event</h2><p>'+esc(e.description)+'</p><p>'+esc([e.association,e.venue,timeRange(e)].join(' · '))+'</p><p>'+esc(e.eligibility)+' · '+esc(e.fee?'RM '+e.fee:'Free')+'</p><p>Registration deadline · '+esc(dateText(e.deadline))+'</p><div class="actions">'+(e.formUrl&&e.deadline>=today?button('Register externally','external',e.id,'primary'):status(e.deadline<today?'Registration closed':'Registration link unavailable'))+button(tracked?'Saved to My Events':'Save to My Events','track',e.id,'',tracked?'disabled':'')+'<a class="btn" target="_blank" rel="noopener" href="'+esc(google.href)+'">Add to Google Calendar</a></div>'+(e.qrKey?'<img width="150" alt="Organiser registration QR" src="'+fileHref(e.qrKey)+'">':'')+'</article>';
 main.innerHTML=pageTitle(esc(e.title),e.university+' · '+dateText(e.date))+'<div class="stack">'+tabs+(team?teamList(e.id):details)+'</div>';
}
function myEvents(){
 const me=data.me.id,mine=myParticipation(),toCheck=data.participation.filter(p=>eventById(p.event_id)?.owner===me&&p.verification_status==='pending');
 const entries=p=>{const e=eventById(p.event_id);if(!e)return '';
 const started=phase(e)==='past';return row(heading(e.title,dateText(e.date)+' · '+e.university)+(p.registration_status?status(p.registration_status):'')+(p.attendance_status?status(p.attendance_status):'')+(p.result?'<p>'+esc(p.result)+' · '+esc(p.verification_status)+'</p>'+esc(p.reason):''),eventLink(e)+(started?button('Record attendance','attendance',e.id)+button('Add achievement','achievement',e.id):'')+(state.bookmarks[e.id]?button('Remove','untrack',e.id):''))};
 const pending=toCheck.map(p=>row(heading(person(p.user_id)?.name,p.result+' · '+eventById(p.event_id)?.title),'<a class="btn" href="'+fileHref(p.certificate)+'">Download certificate</a>'+button('Verify','verify',p.id)+button('Reject','reject-achievement',p.id))).join('');
 const proposals=state.events.filter(e=>e.owner===me).map(e=>row(heading(e.title,e.status),e.status==='Needs amendments'?button('Amend','proposal',e.id):'')).join('');
 main.innerHTML=pageTitle('My Events','Saved events and participation history.',button('Add Event','proposal'))+'<div class="stack"><div class="actions">'+button('My events','history-tab','mine')+button('My proposals','history-tab','posts')+button('Validate achievements ('+toCheck.length+')','history-tab','validate')+'</div>'+(historyTab==='validate'?section('Validate achievements',pending||empty('No achievements await review.')):historyTab==='posts'?section('My proposals',proposals||empty('No event proposals yet.')):section('Upcoming',mine.filter(p=>eventById(p.event_id)&&phase(eventById(p.event_id))==='upcoming').map(entries).join('')||empty('Save an event from Discover.'))+section('Participation history',mine.filter(p=>eventById(p.event_id)&&phase(eventById(p.event_id))!=='upcoming').map(entries).join('')||empty('Your saved events appear here when they start.')))+'</div>';
}
function profileBody(p,own=false){
 const verified=data.participation.filter(x=>x.user_id===p.id&&x.verification_status==='verified');
 return '<div class="profile-card panel stack">'+avatar(p)+heading(p.name,campus(p.university)?.[1]||'University not added')+(p.skills?'<p>Skills · '+esc(p.skills)+'</p>':'')+(p.interests?'<p>Interests · '+esc(p.interests)+'</p>':'')+(p.portfolio?'<p>'+esc(p.portfolio)+'</p>':'')+(p.linkedin_url?'<a class="btn" href="'+esc(p.linkedin_url)+'" target="_blank" rel="noopener">LinkedIn profile</a>':'')+'</div>'+section('Verified achievements',verified.map(x=>row(heading(x.result,eventById(x.event_id)?.title))).join('')||empty('No verified achievements yet.'))+(own?section('Participation history',myParticipation().filter(p=>eventById(p.event_id)&&phase(eventById(p.event_id))!=='upcoming').map(p=>row(heading(eventById(p.event_id).title,p.attendance_status||'Attendance unmarked'))).join('')||empty('No participation history yet.')):'');
}
function profilePage(){
 const me=data.me;main.innerHTML=pageTitle('Profile',me.name,'<div class="actions">'+button('Edit profile','edit-profile',me.id)+button('Preview public profile','public-profile',me.id)+button('Print profile and history','print')+'</div>')+'<div class="stack">'+(!me.updated_at?'<p class="note no-print">Complete your profile so team hosts can see your university and skills.</p>':'')+profileBody(me,true)+'</div>';
}
function editProfile(id){const p=person(id);showDialog('Edit profile',actionForm('profile',field('Name',input('name',p.name,'required maxlength="90"'))+field('University','<select name="university" required>'+opts([['','Select university'],...nations],p.university)+'</select>')+field('Photo (PNG or JPEG, up to 2 MB)','<input type="file" name="photo" accept="image/png,image/jpeg">')+field('LinkedIn (optional)',input('linkedin_url',p.linkedin_url,'type="url"'))+field('Interests',input('interests',p.interests))+field('Skills',input('skills',p.skills))+field('Portfolio',input('portfolio',p.portfolio))+field('Public profile','<span class="choice"><input type="checkbox" name="portfolio_visible" '+(p.portfolio_visible?'checked':'')+'> Allow students to view this profile</span>',true),'Save and preview',id))}
const memberRows=t=>data.members.filter(m=>m.team_id===t.id&&m.status==='approved');
const membership=t=>data.members.find(m=>m.team_id===t.id&&m.user_id===data.me.id);
const activeTeamForEvent=id=>{const active=data.members.find(m=>m.status==='approved'&&data.teams.find(t=>t.id===m.team_id)?.event_id===id);return active?data.teams.find(t=>t.id===active.team_id):null};
function teamCard(t){const members=memberRows(t),m=membership(t),free=members.length<t.capacity,active=activeTeamForEvent(t.event_id);return '<article class="panel stack '+(free?'recruiting':'')+'">'+heading(t.name,(person(t.host_id)?.name||'Host')+' · '+t.skills)+'<div class="inline">'+status(t.join_mode==='open'?'Open':'Request')+status(members.length+'/'+t.capacity+' members')+(m?.status==='approved'?status('You are in this team'):m?status(m.status):'')+(active&&active.id!==t.id?status('Already in '+active.name):'')+'</div><progress max="'+t.capacity+'" value="'+members.length+'"></progress>'+button('View team','group',t.id)+'</article>'}
function teamList(id){
 const event=eventById(id);
 if(!event||phase(event)==='past')return section('Teams',empty('Team access has closed because this event has ended.'));
 const teams=data.teams.filter(t=>t.event_id===id),n=teams.filter(t=>memberRows(t).length<t.capacity).length;
 const active=data.me.role==='admin'?null:activeTeamForEvent(id);
 const host=data.me.role==='admin'?'':active
  ?'<p class="note">You are already in '+esc(active.name)+' for this event. Leave that team before hosting another.</p>'
  :button('Host a team','host',id);
 return section(n+' '+(n===1?'team needs':'teams need')+' a teammate','<div class="cards">'+(teams.map(teamCard).join('')||empty('No teams yet.'))+'</div>'+host);
}
function teamChat(t){
 const messages=data.teamMessages.filter(m=>m.team_id===t.id);
 const rows=messages.map(m=>'<article class="chat-message"><strong>'+esc(person(m.sender_id)?.name||'Team member')+'</strong><p>'+esc(m.body)+'</p></article>').join('');
 const form='<form class="chat-compose-form" data-op="team-message" data-id="'+esc(t.id)+'"><div class="chat-compose"><label class="visually-hidden" for="team-message-input">Message your team</label><textarea id="team-message-input" name="body" rows="1" required maxlength="2000" aria-label="Write a team message" placeholder="Message your team"></textarea><button class="send-btn" type="submit" aria-label="Send message" title="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-5 16-3-7-8-1Z"/><path d="m12 13 8-9"/></svg></button></div><p data-error role="alert"></p></form>';
 return section('Team chat','<div class="team-chat-messages">'+(rows||empty('No messages yet.'))+'</div>'+form);
}
function teamsPage(){
 const admin=data.me.role==='admin';
 const navs=admin?'':'<div class="actions">'+button('Find a team','teams-home')+button('My Teams','mine')+'</div>';
 let body='';
 if(groupView==='group'){
  const t=data.teams.find(t=>t.id===groupKey),event=t&&eventById(t.event_id);
  if(!t||!event||phase(event)==='past'){main.innerHTML=pageTitle(admin?'List of Teams':'Find a Teammate','')+empty('Team access has closed because this event has ended.');return}
  const m=admin?null:membership(t),host=!admin&&t.host_id===data.me.id;
  const people=memberRows(t).map(member=>row(heading(person(member.user_id)?.name,member.user_id===t.host_id?'Host':'Member'),profileButton(member.user_id))).join('');
  const requests=admin?'':data.teamRequests.filter(r=>r.team_id===t.id&&r.status==='pending').map(r=>row(heading(person(r.user_id)?.name,r.created_at),'<p>'+esc(r.message)+'</p>'+profileButton(r.user_id)+button('Approve','request-approve',r.id)+button('Decline','request-decline',r.id))).join('');
  const active=activeTeamForEvent(t.event_id),alreadyInOther=active&&active.id!==t.id;
  const request=data.teamRequests.find(r=>r.team_id===t.id&&r.user_id===data.me.id&&r.status==='pending');
  const controls=admin?'':host?'':alreadyInOther?'<p class="note">You are already in '+esc(active.name)+' for this event. Leave that team before joining another.</p>':m?.status==='approved'?button('Leave team','leave',t.id):request||m?.status==='pending'?button('Cancel request','leave',t.id):t.join_mode==='open'?button('Join this team','join',t.id,'primary',memberRows(t).length>=t.capacity?'disabled':''):button('Request to join','request-to-join',t.id,'primary',memberRows(t).length>=t.capacity?'disabled':'');
  const details=section(t.name,'<p>'+esc(t.about)+'</p>'+status(t.join_mode==='open'?'Open':'Request required')+'<p>'+memberRows(t).length+'/'+t.capacity+' members</p>'+((m?.status==='approved')?'<h3>You are in this team</h3>':'')+(controls?'<div class="actions">'+controls+'</div>':'')+(admin?'<p class="note">Team actions are available to students.</p>':''));
  const memberPanel=section('Team members',people||empty('No team members yet.'));
  body=details+(m?.status==='approved'&&!admin?'<div class="team-chat-layout">'+teamChat(t)+'<aside class="team-chat-members">'+memberPanel+'</aside></div>':memberPanel)+(host?section('Join requests',requests||empty('No pending requests.')):'');
 }else if(groupView==='mine'&&!admin){
  body=section('My Teams',data.teams.filter(t=>['approved','pending'].includes(membership(t)?.status)).map(teamCard).join('')||empty('Join or host a team to see it here.'));
 }else if(groupView==='event'){
  body=section(eventById(groupKey)?.title||'Event',teamList(groupKey));
 }else if(admin){
  const teams=data.teams.map(t=>{const event=eventById(t.event_id);return row(heading(t.name,(event?.title||'Event')+' - '+(person(t.host_id)?.name||'Host')),button('View team','group',t.id))}).join('');
  body=section('Active teams',teams||empty('No teams are available for active events.'));
 }else{
  body='<div class="toolbar"><select id="team-filter" aria-label="Event category">'+opts([['','All categories'],...categories],categoryFilter)+'</select>'+button('Clear filter','clear-team')+'</div>'+live().filter(e=>!categoryFilter||e.category===categoryFilter).sort(byDate).map(e=>{const n=data.teams.filter(t=>t.event_id===e.id&&memberRows(t).length<t.capacity).length;return row(heading(e.title,n+' recruiting '+(n===1?'team':'teams')+' - '+e.university),button('Find a team','event-teams',e.id))}).join('');
 }
 main.innerHTML=pageTitle(admin?'List of Teams':'Find a Teammate',admin?'Teams recruiting for active campus events.':'Find or host a team for a campus event.')+'<div class="stack">'+navs+body+'</div>';
}
function hostForm(id){
 const event=eventById(id);
 if(data.me.role==='admin'){toast('Administrators cannot host teams.');return}
 if(!event||phase(event)==='past'){toast('Open an active event to host a team.');return}
 const hidden='<input type="hidden" name="event" value="'+esc(id)+'">';
 showDialog('Host a team',actionForm('host',hidden+field('Team name',input('name','','required maxlength="60"'))+field('Maximum members',input('capacity',3,'type="number" required min="2" max="20"'))+field('Joining policy','<select name="mode"><option value="open">Open (join immediately)</option><option value="request">Request (host approval)</option></select>')+field('Skills needed',input('skills'))+field('About the team','<textarea name="about" required></textarea>'),'Create team'));
}
function requestJoinForm(id){showDialog('Request to join',actionForm('request-team',field('Message to the host','<textarea name="body" required maxlength="1000" placeholder="Tell the host what you can contribute."></textarea>'),'Send request',id))}
function adminPage(){
 const events=state.events.filter(e=>!adminFilter||e.status===adminFilter).map(e=>row(heading(e.title,e.status+' - '+e.university),button('Review details','review',e.id)+button('Edit','proposal',e.id)+button('Delete','delete-event',e.id))).join('');
 main.innerHTML=pageTitle('Administration','Review proposals and manage campus events.',button('Event Proposals','admin-view','registrations'))+'<div class="stack"><div class="actions">'+Object.entries(navFor(data.me)).map(([key,[label]])=>button(label,'admin-view',key)).join('')+'</div><div class="toolbar"><select id="admin-filter" aria-label="Review status">'+opts([['','All statuses'],'Submitted','Published','Needs amendments','Rejected'],adminFilter)+'</select>'+button('Clear filter','clear-admin')+'</div>'+section('Events and proposals',events||empty('No matching events.'))+'</div>';
}
function adminProposalsPage(){
 const proposals=data.events.filter(e=>e.owner&&(!adminFilter||e.status===adminFilter)).map(e=>row(heading(e.title,(person(e.owner)?.name||'Student')+' - '+e.status+' - '+e.university),button('Review proposal','review',e.id)+button('Edit proposal','proposal',e.id))).join('');
 main.innerHTML=pageTitle('Event Proposals','Review proposals submitted by students.')+'<div class="toolbar"><select id="admin-filter" aria-label="Proposal status">'+opts([['','All statuses'],'Submitted','Needs amendments','Published','Rejected'],adminFilter)+'</select>'+button('Clear filter','clear-admin')+'</div>'+section('Student proposals',proposals||empty('No proposals match this status.'));
}
function manageUsersPage(){
 const query=userFilter.trim().toLowerCase();
 const users=data.profiles.filter(p=>!query||[p.name,p.university,p.role,p.id].join(' ').toLowerCase().includes(query));
 main.innerHTML=pageTitle('Manage User','Configure student profiles, visibility and account roles.')+'<div class="toolbar"><input id="admin-user-search" type="search" aria-label="Search users" placeholder="Search by name, university or user ID" value="'+esc(userFilter)+'"></div>'+section(users.length+' users',users.map(p=>row(heading(p.name,(campus(p.university)?.[1]||'University not added')+' - '+p.role),button('Configure user','admin-user',p.id))).join('')||empty('No users found.'));
}
function adminUserForm(id){
 const p=person(id);if(!p){toast('User unavailable.');return}
 const role=p.id===data.me.id?'<strong>'+esc(p.role)+'</strong>'+input('role',p.role,'type="hidden"'):'<select name="role">'+opts(['student','admin'],p.role)+'</select>';
 showDialog('Configure user',actionForm('admin-profile',field('Display name',input('name',p.name,'required maxlength="90"'))+field('University','<select name="university">'+opts([['','Not set'],...nations],p.university)+'</select>')+field('Role',role)+field('Theme','<select name="theme">'+opts(['dark','light'],p.theme)+'</select>')+field('Skills',input('skills',p.skills))+field('Interests',input('interests',p.interests))+field('Portfolio notes','<textarea name="portfolio" maxlength="1000">'+esc(p.portfolio)+'</textarea>')+field('Public profile','<span class="choice"><input type="checkbox" name="portfolio_visible" '+(p.portfolio_visible?'checked':'')+'> Allow students to view this profile</span>',true),'Save user settings',id));
}
function teamRoute(view,id=''){resetTab('teams');groupView=view;groupKey=id;render()}
const actions={
 close:()=>dialog.close(),drawer:()=>{document.body.classList.toggle(matchMedia('(max-width:820px)').matches?'drawer-open':'drawer-closed');render()},
 settings:()=>showDialog('Settings',section('Personalisation',button('Dark mode','theme','dark','',data.me.theme==='dark'?'aria-pressed="true"':'')+button('Light mode','theme','light','',data.me.theme==='light'?'aria-pressed="true"':''))+'<form method="post" action="/logout" target="_top"><button class="btn" type="submit">Sign out</button></form>'),
 theme:async id=>{await mutate('theme',{theme:id});dialog.close();render()},
 'admin-view':id=>resetTab(id),admin:()=>resetTab('admin'),'my-profile':()=>resetTab('profile'),print:()=>window.print(),
 notifications:async()=>{await mutate('read');const sections=[section('Notifications',data.notes.map(x=>row(heading(x.message,x.created_at))).join('')||empty('No notifications yet.'))];if(data.me.role!=='admin'){const inbox=data.teamRequests.filter(r=>r.host_user_id===data.me.id&&r.status==='pending').map(r=>row(heading(person(r.user_id)?.name,r.created_at),'<p>'+esc(r.message)+'</p>'+button('Open team','request-open',r.team_id)+button('Approve','request-approve',r.id)+button('Decline','request-decline',r.id))).join(''),sent=data.teamRequests.filter(r=>r.user_id===data.me.id&&r.status==='pending').map(r=>row(heading(data.teams.find(t=>t.id===r.team_id)?.name||'Team request',r.status),'<p>'+esc(r.message)+'</p>')).join('');sections.push(section('Requests to your teams',inbox||empty('No pending requests.')),section('Your requests',sent||empty('No pending requests sent.')))}showDialog(data.me.role==='admin'?'Notifications':'Inbox and notifications',sections.join(''));render()},
 filters:showFilters,clear:()=>{filters={search:'',state:'',university:'',category:'',when:''};if(dialog.open)dialog.close();render()},
 'map-mode':()=>{listMode=!listMode;render()},campus:id=>{campusCode=id;render()},details:id=>{location.href='?event='+encodeURIComponent(id)+'#event'},
 'clear-calendar':()=>{Object.assign(calendar,{category:'',university:'',mine:false});render()},
 'calendar-mode':id=>{calendar.mode=id;render()},'calendar-today':()=>{calendar.day=today;render()},'calendar-step':id=>{if(calendar.mode==='Month'){const d=new Date(calendar.day.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+Number(id));calendar.day=d.toISOString().slice(0,10)}else calendar.day=offset(calendar.day,Number(id)*(calendar.mode==='Week'?7:1));render()},
 external:id=>{const e=eventById(id);showDialog('Go to that website?', '<p>Register with the event organiser at '+esc(new URL(e.formUrl).hostname)+'.</p><div class="actions">'+button('Cancel','close')+'<a class="btn primary" target="_blank" rel="noopener noreferrer" href="'+esc(e.formUrl)+'">Continue to registration</a></div>')},
 track:async id=>{await mutate('track',{id});render();toast('Saved to My Events.')},
 untrack:id=>showDialog('Remove from My Events?',actionForm('untrack','<p>This removes the event from your saved list.</p>','Remove entry',id)),
 'history-tab':id=>{historyTab=id;render()},attendance:id=>showDialog('Record attendance',actionForm('attendance',field('Attendance','<select name="status">'+opts(['Attended','Not attended'],myParticipation().find(p=>p.event_id===id)?.attendance_status)+'</select>'),'Save attendance',id)),
 achievement:id=>showDialog('Add achievement',actionForm('achievement',field('Achievement or result',input('result','','required placeholder="Winner, finalist, runner-up…"'))+field('Certificate (PDF, JPEG or PNG, up to 5 MB)','<input type="file" required name="proof" accept="application/pdf,image/png,image/jpeg">'),'Submit for verification',id)),
 verify:id=>showDialog('Verify achievement',actionForm('validate','<input type="hidden" name="status" value="verified">','Confirm verification',id)),
 'reject-achievement':id=>showDialog('Reject achievement',actionForm('validate','<input type="hidden" name="status" value="rejected">'+field('Reason',input('reason')),'Reject',id)),
 'edit-profile':editProfile,'public-profile':id=>{const p=person(id);if(p)showDialog('Public profile',profileBody(p))},'admin-user':adminUserForm,
 group:id=>teamRoute('group',id),mine:()=>teamRoute('mine'),'teams-home':()=>teamRoute(''),'event-teams':id=>teamRoute('event',id),
 'clear-team':()=>{categoryFilter='';render()},host:hostForm,'request-to-join':requestJoinForm,
 join:async id=>{await mutate('join',{id});teamRoute('group',id)},leave:async id=>{await mutate('leave',{id});render()},
 'request-open':id=>teamRoute('group',id),
 'request-approve':async id=>{const r=data.teamRequests.find(item=>item.id===id);if(!r)return;await mutate('approve',{id:r.team_id,user:r.user_id});teamRoute('group',r.team_id)},
 'request-decline':async id=>{const r=data.teamRequests.find(item=>item.id===id);if(!r)return;await mutate('reject',{id:r.team_id,user:r.user_id});teamRoute('group',r.team_id)},
 proposal:proposalForm,'clear-admin':()=>{adminFilter='';render()},
 'delete-event':id=>showDialog('Delete event?',actionForm('delete-event','<p>The event will be hidden from the catalogue.</p>','Delete event',id)),
 review:id=>{const e=eventById(id);showDialog('Review · '+e.title,'<p>'+esc(e.description)+'</p><p>'+esc(e.university+' · '+e.venue+' · '+e.date+' · '+e.status)+'</p>'+(e.fileKey?'<a class="btn" href="'+fileHref(e.fileKey)+'">Download proposal brief</a>':'')+(e.history||[]).map(h=>'<p>'+esc([h.action,h.at,h.reason].filter(Boolean).join(' · '))+'</p>').join('')+(['Submitted','Needs amendments'].includes(e.status)?actionForm('decision',field('Decision','<select name="status"><option value="Published">Approve and publish</option><option value="Rejected">Decline</option><option value="Needs amendments">Request amendments</option></select>')+field('Feedback',input('reason')),'Save decision',id):''))}
};
document.addEventListener('click',async ev=>{const n=ev.target.closest('[data-nav]');if(n){ev.preventDefault();resetTab(n.dataset.nav);return}const b=ev.target.closest('[data-action]');if(!b||b.disabled)return;const fn=actions[b.dataset.action];if(!fn)return;b.disabled=true;try{await fn(b.dataset.id,b)}catch(e){toast(e.message)}finally{b.disabled=false}});
document.addEventListener('change',ev=>{const t=ev.target;if(t.name==='state'&&dialog.open){const u=t.form.elements.university;u.innerHTML=opts([['','All universities'],...campuses.filter(c=>!t.value||c[2]===t.value).map(c=>[c[0],c[1]])],'');return}
 if(t.dataset.cal)calendar[t.dataset.cal]=t.type==='checkbox'?t.checked:t.value;else if(t.id==='team-filter')categoryFilter=t.value;else if(t.id==='admin-filter')adminFilter=t.value;else return;render()});
document.addEventListener('input',ev=>{const t=ev.target;if(t.matches('.chat-compose textarea')){t.style.height='auto';t.style.height=t.scrollHeight+'px';return}if(t.id==='event-search'){filters.search=t.value;const pos=t.selectionStart;render();const s=document.getElementById('event-search');s.focus();s.setSelectionRange(pos,pos)}});
document.addEventListener('input',ev=>{if(ev.target.id==='admin-user-search'){userFilter=ev.target.value;const pos=ev.target.selectionStart;manageUsersPage();const s=document.getElementById('admin-user-search');s.focus();s.setSelectionRange(pos,pos)}});
document.addEventListener('submit',async ev=>{const f=ev.target,op=f.dataset.op||(f.dataset.form==='proposal'?'post':'');if(!op)return;ev.preventDefault();const submit=f.querySelector('button:not([type]),[type=submit]');if(submit.disabled)return;submit.disabled=true;const b=Object.fromEntries(new FormData(f));b.id=f.dataset.id||'';
 try{if(op==='filters'){Object.assign(filters,b);if(b.university)campusCode=b.university;else if(b.state)campusCode=campuses.find(c=>c[2]===b.state)[0];dialog.close();render();return}
 if(op==='profile'){b.avatar_url=await upload(b.photo,'avatar');delete b.photo}
 if(op==='achievement'){b.certificate=await upload(b.proof,'certificate');delete b.proof}
 if(op==='post'){b.qrKey=await upload(b.qr,'qr');b.fileKey=await upload(b.paper,'paper');b.paperType=b.paper.type;b.paper=b.paper.name;delete b.qr}
 const result=await mutate(op,b);dialog.close();render();if(op==='profile')actions['public-profile'](b.id);if(op==='host')teamRoute('group',result.id);if(op==='post')toast('Event saved. See My proposals for its review status.');
 }catch(e){const err=f.querySelector('[data-error]');if(err)err.textContent=e.message;else toast(e.message)}finally{submit.disabled=false}});
window.addEventListener('hashchange',render);
window.addEventListener('popstate',render);
async function boot(){try{await refresh()}catch(e){main.innerHTML='<section class="panel stack"><h1>Eventually.</h1><p>'+esc(e.message)+'</p><a class="btn" href="/login" target="_top">Sign in</a><button class="btn" id="retry">Try again</button></section>';document.querySelector('#retry').onclick=boot}}
boot();
async function syncVisible(){if(!data||document.hidden||dialog.open||document.activeElement?.matches('input,select,textarea'))return;try{const old=JSON.stringify(data);await refresh(false);if(old!==JSON.stringify(data))render()}catch{/* Retain the last loaded view until the next request. */}}
window.addEventListener('focus',syncVisible);setInterval(syncVisible,15000);
