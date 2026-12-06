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
let filters={search:'',category:'',university:'',when:''};
let calendar={day:today,mode:'Month',category:'',university:'',mine:false};
let campusCode='UKM', campusPeriod='Upcoming', listMode=false;
let mapCleanup=()=>{};
let noticeTimer;
const main=document.querySelector('main'),dialog=document.querySelector('dialog');
const route=()=>location.hash.slice(1)||'discover';
const eventById=id=>state.events.find(event=>event.id===id);
const published=()=>state.events.filter(event=>event.status==='Published');
const live=()=>published().filter(event=>(!event.ends||Date.parse(event.ends)>Date.now()));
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
    const deadlines=items.filter(event=>event.deadline===date&&event.date!==date);
    return '<div class="day"><small>'+(total===42?Number(date.slice(-2)):dateText(date))+'</small>'
      +events.map(event=>button(esc(event.title),'details',event.id,'compact phase-'+phase(event),'title="'+phase(event)+'"')).join('')
      +deadlines.map(event=>button('Deadline · '+esc(event.title),'details',event.id,'compact')).join('')+'</div>';
  }).join('');
  main.innerHTML=pageTitle('Event calendar','See approved campus events and registration deadlines.')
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
  +field('Event time (MYT)',input('time',old.time||'10:00','type="time" required'))
  +field('End date and time (MYT)',input('end',old.ends?new Date(Date.parse(old.ends)+28800000).toISOString().slice(0,16):offset(today,7)+'T12:00','type="datetime-local" required'))
  +field('Registration deadline',input('deadline',old.deadline||offset(today,6),'type="date" required'))
  +field('Capacity',input('capacity',old.capacity||'40','type="number" min="1" max="5000" required'))
  +field('Fee (RM)',input('fee',old.fee||'0','type="number" min="0" max="5000" step=".01" required'))
  +field('Contact',input('contact',old.contact||data.me.name,'required maxlength="100"'))
  +field('Eligibility',input('eligibility',old.eligibility||'All Malaysian university students','required maxlength="160"'),true)
  +field('Event description','<textarea name="description" required maxlength="1200">'+esc(old.description)+'</textarea>',true)
  +field('External registration URL',input('formUrl',old.formUrl,'type="url" '+(id&&!old.formUrl?'':'required')),true)
  +field('Registration QR image','<input type="file" name="qr" accept="image/png,image/jpeg" '+(id?'':'required')+'>',true)
  +field('Kertas kerja (PDF or DOCX, ≤ 5 MB)','<input name="paper" type="file" accept=".pdf,.docx" '+(id?'':'required')+'>'+(old.paper?'<small>Current sample · '+esc(old.paper)+'</small>':''),true)
  +'</div><p class="note">The administrator can download the proposal for review.</p><p class="note" data-error role="alert"></p><div><button class="btn primary">'+ (data.me.role==='admin'?'Save event':'Submit for review') +'</button></div></form>');
}

let data, state, loadNumber=0, groupView='', groupKey='', categoryFilter='', historyTab='mine', profileId='', adminFilter='Submitted';
const nav={discover:['Discover','explore'],calendar:['Calendar','calendar'],registrations:['My Events','ticket'],teams:['Find a Teammate','teams'],profile:['Profile','user']};
const phase=e=>Date.now()<Date.parse(e.starts)?'upcoming':Date.now()<Date.parse(e.ends)?'ongoing':'past';
const person=id=>data.profiles.find(p=>p.id===id);
const fileHref=id=>'/api/file/'+encodeURIComponent(id);
const eventLink=(e,tab='details',label='View event')=>'<a class="btn compact" href="?event='+encodeURIComponent(e.id)+'&tab='+tab+'#event">'+esc(label)+'</a>';
const row=(body,actions='')=>'<article class="panel row"><div>'+body+'</div><div class="actions">'+actions+'</div></article>';
const heading=(title,sub)=>'<h3>'+esc(title)+'</h3><small>'+esc(sub||'')+'</small>';
const actionForm=(op,body,label,id='')=>'<form class="stack" data-op="'+op+'" data-id="'+esc(id)+'">'+body+'<p data-error role="alert"></p><button class="btn primary">'+esc(label)+'</button></form>';
const avatar=p=>p?.avatar_url?'<img class="avatar" alt="" src="'+fileHref(p.avatar_url)+'">':'<span class="avatar initials">'+esc((p?.name||'?').slice(0,1))+'</span>';
const myParticipation=()=>data.participation.filter(p=>p.user_id===data.me.id);
function section(name,body){return '<section class="stack"><h2>'+esc(name)+'</h2>'+body+'</section>'}
async function request(path,options){const res=await fetch(path,{...options,cache:'no-store'});let payload;try{payload=await res.json()}catch{throw Error('Your session may have expired. Reload and sign in again.')}if(!res.ok)throw Error(payload.error||'Request failed.');return payload}
async function refresh(draw=true){const version=++loadNumber;const next=await request('/api/state');if(version!==loadNumber)return;data=next;state={events:data.events,registrations:Object.fromEntries(myParticipation().map(p=>[p.event_id,true]))};if(draw)render()}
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
 const page=route(),me=data.me;
 document.documentElement.dataset.theme=me.theme;
 document.getElementById('navigation').innerHTML='<nav class="nav-group" aria-label="Main navigation">'+Object.entries(nav).map(([key,[label,glyph]])=>'<a href="#'+key+'" data-nav="'+key+'" class="nav-link '+(page===key?'active':'')+'">'+icon(glyph)+label+'</a>').join('')+'</nav>';
 document.getElementById('crumb').textContent=nav[page]?.[0]||({event:'Event details',admin:'Administration'}[page]||'Discover');
 document.getElementById('account').innerHTML=(me.role==='admin'?button('Admin','admin','','compact'):'')+button(icon('bell')+(data.unread?'<b class="badge">'+data.unread+'</b>':''),'notifications','','compact','aria-label="Notifications, '+data.unread+' unread"')+button('⚙','settings','','compact','aria-label="Settings"')+button(avatar(me),'my-profile','','avatar-btn','aria-label="Profile menu"');
 const renders={discover,calendar:calendarPage,event:eventPage,teams:teamsPage,registrations:myEvents,profile:profilePage,admin:me.role==='admin'?adminPage:discover};
 (renders[page]||discover)();
 const toggle=document.querySelector('[data-action="drawer"]');toggle.setAttribute('aria-expanded',String(matchMedia('(max-width:820px)').matches?document.body.classList.contains('drawer-open'):!document.body.classList.contains('drawer-closed')));
}
function eventPage(){
 const params=new URLSearchParams(location.search),e=eventById(params.get('event'));if(!e){main.innerHTML=empty('Event unavailable.');return}
 const team=params.get('tab')==='teams',tracked=state.registrations[e.id];
 const google=new URL('https://calendar.google.com/calendar/render'),stamp=s=>s.replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 google.search=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:stamp(e.starts)+'/'+stamp(e.ends),ctz:'Asia/Kuala_Lumpur',location:e.venue,details:e.description});
 const tabs='<div class="inline">'+eventLink(e,'details','Details')+eventLink(e,'teams','Teams')+'</div>';
 const registration=myParticipation().find(p=>p.event_id===e.id);
 const registrationAction=e.formUrl&&e.deadline>=today&&phase(e)==='upcoming'
  ? (registration?.registered_at?status('Registration reported'):button('I registered externally','register',e.id))
  : '';
 const details='<article class="panel stack"><h2>About the event</h2><p>'+esc(e.description)+'</p><p>'+esc([e.association,e.venue,e.time+' MYT'].join(' · '))+'</p><p>'+esc(e.eligibility)+' · '+esc(e.fee?'RM '+e.fee:'Free')+'</p><p>Registration deadline · '+esc(dateText(e.deadline))+'</p><div class="actions">'+(e.formUrl&&e.deadline>=today?button('Register externally','external',e.id,'primary'):status(e.deadline<today?'Registration closed':'Registration link unavailable'))+registrationAction+button(tracked?'Saved to My Events':'Save to My Events','track',e.id,'',tracked?'disabled':'')+'<a class="btn" target="_blank" rel="noopener" href="'+esc(google.href)+'">Add to Google Calendar</a></div>'+(e.qrKey?'<img width="150" alt="Organiser registration QR" src="'+fileHref(e.qrKey)+'">':'')+'</article>';
 main.innerHTML=pageTitle(esc(e.title),e.university+' · '+dateText(e.date))+'<div class="stack">'+tabs+(team?teamList(e.id):details)+'</div>';
}
function myEvents(){
 const me=data.me.id,mine=myParticipation(),toCheck=data.participation.filter(p=>eventById(p.event_id)?.owner===me&&p.verification_status==='pending'&&phase(eventById(p.event_id))==='past');
 const entries=p=>{const e=eventById(p.event_id);if(!e)return '';
 const started=phase(e)!=='upcoming';return row(heading(e.title,dateText(e.date)+' · '+e.university)+(p.attendance_status?status(p.attendance_status):'')+(p.result?'<p>'+esc(p.result)+' · '+esc(p.verification_status)+'</p>'+esc(p.reason):''),eventLink(e)+(started?button('Record attendance','attendance',e.id)+(p.verification_status==='verified'?'':button('Add achievement','achievement',e.id)):'')+(p.verification_status==='verified'?'':button('Remove','untrack',e.id)))};
 const pending=toCheck.map(p=>row(heading(person(p.user_id)?.name,p.result+' · '+eventById(p.event_id)?.title),'<a class="btn" href="'+fileHref(p.certificate)+'">Download certificate</a>'+button('Verify','verify',p.id)+button('Reject','reject-achievement',p.id))).join('');
 const proposals=state.events.filter(e=>e.owner===me).map(e=>row(heading(e.title,e.status)+(e.history?.at(-1)?.reason?'<p>'+esc(e.history.at(-1).reason)+'</p>':''),
 (e.status==='Published'?button('View Participants','participants',e.id):'')+(e.status==='Needs amendments'?button('Amend','proposal',e.id):''))).join('');
 main.innerHTML=pageTitle('My Events','Saved events and participation history.',button('Add Event','proposal'))+'<div class="stack"><div class="actions">'+button('My events','history-tab','mine')+button('My Organized Programs','history-tab','posts')+button('Validate achievements ('+toCheck.length+')','history-tab','validate')+'</div>'+(historyTab==='validate'?section('Validate achievements',pending||empty('No achievements await review.')):historyTab==='posts'?section('My Organized Programs',proposals||empty('No event proposals yet.')):section('Upcoming',mine.filter(p=>eventById(p.event_id)&&phase(eventById(p.event_id))==='upcoming').map(entries).join('')||empty('Save an event from Discover.'))+section('Participation history',mine.filter(p=>eventById(p.event_id)&&phase(eventById(p.event_id))!=='upcoming').map(entries).join('')||empty('Your saved events appear here when they start.')))+'</div>';
}
function profileBody(p,own=false){
 const verified=data.participation.filter(x=>x.user_id===p.id&&x.verification_status==='verified');
 return '<div class="profile-card panel stack">'+avatar(p)+heading(p.name,campus(p.university)?.[1]||'University not added')+(p.skills?'<p>Skills · '+esc(p.skills)+'</p>':'')+(p.interests?'<p>Interests · '+esc(p.interests)+'</p>':'')+(p.portfolio?'<p>'+esc(p.portfolio)+'</p>':'')+(p.linkedin_url?'<a class="btn" href="'+esc(p.linkedin_url)+'" target="_blank" rel="noopener">LinkedIn profile</a>':'')+'</div>'+section('Verified achievements',verified.map(x=>row(heading(x.result,eventById(x.event_id)?.title))).join('')||empty('No verified achievements yet.'))+(own?section('Participation history',myParticipation().filter(p=>eventById(p.event_id)&&phase(eventById(p.event_id))!=='upcoming').map(p=>row(heading(eventById(p.event_id).title,p.attendance_status||'Attendance unmarked'))).join('')||empty('No participation history yet.')):'');
}
function profilePage(){
 const me=data.me;main.innerHTML=pageTitle('Profile',me.name,'<div class="actions">'+button('Edit profile','edit-profile',me.id)+button('Change profile photo','change-photo')+button('Preview public profile','public-profile',me.id)+button('Print profile and history','print')+'</div>')+'<div class="stack">'+(!me.updated_at?'<p class="note no-print">Complete your profile so team hosts can see your university and skills.</p>':'')+profileBody(me,true)+'</div>';
}
function editProfile(id){const p=person(id);showDialog('Edit profile',actionForm('profile',field('Name',input('name',p.name,'required maxlength="90"'))+field('University','<select name="university" required>'+opts([['','Select university'],...nations],p.university)+'</select>')+field('Photo (PNG or JPEG, up to 2 MB)','<input type="file" name="photo" accept="image/png,image/jpeg">')+field('LinkedIn (optional)',input('linkedin_url',p.linkedin_url,'type="url"'))+field('Interests',input('interests',p.interests))+field('Skills',input('skills',p.skills))+field('Portfolio',input('portfolio',p.portfolio)),'Save and preview',id))}
const memberRows=t=>data.members.filter(m=>m.team_id===t.id&&m.status==='approved');
const membership=t=>data.members.find(m=>m.team_id===t.id&&m.user_id===data.me.id);
function teamCard(t){const members=memberRows(t),m=membership(t),free=members.length<t.capacity;return '<article class="panel stack '+(free?'recruiting':'')+'">'+heading(t.name,(person(t.host_id)?.name||'Host')+' · '+t.skills)+'<div class="inline">'+status(t.join_mode==='open'?'Open':'Request')+status(members.length+'/'+t.capacity+' members')+(m?.status==='approved'?status('You are in this team'):m?status(m.status):'')+'</div><progress max="'+t.capacity+'" value="'+members.length+'"></progress>'+button('View team','group',t.id)+'</article>'}
function teamList(id){const teams=data.teams.filter(t=>t.event_id===id),n=teams.filter(t=>memberRows(t).length<t.capacity).length;return section(n+' '+(n===1?'team needs':'teams need')+' a teammate','<div class="cards">'+(teams.map(teamCard).join('')||empty('No teams yet.'))+'</div>'+button('Host a team','host',id))}
function teamsPage(){
 const navs='<div class="actions">'+button('Find a team','teams-home')+button('My Teams','mine')+button('Host a team','host')+'</div>';let body='';
 if(groupView==='group'){
  const t=data.teams.find(t=>t.id===groupKey);if(!t){main.innerHTML=empty('Team unavailable.');return}const m=membership(t),host=t.host_id===data.me.id;
  const people=memberRows(t).map(m=>row(heading(person(m.user_id)?.name,m.user_id===t.host_id?'Host':'Member'),button('View profile','public-profile',m.user_id))).join('');
  const requests=data.members.filter(m=>m.team_id===t.id&&m.status==='pending').map(m=>row(heading(person(m.user_id)?.name,'Request to join'),button('Profile','public-profile',m.user_id)+button('Approve','accept-member',m.user_id)+button('Decline','decline-member',m.user_id))).join('');
  body=section(t.name,'<p>'+esc(t.about)+'</p>'+status(t.join_mode==='open'?'Open':'Request')+'<p>'+memberRows(t).length+'/'+t.capacity+' members</p>'+((m?.status==='approved')?'<h3>You are in this team</h3>':'')+people+'<div class="actions">'+(host?'':button('Message host','message',t.host_id)+(m&&m.status!=='rejected'?button(m.status==='pending'?'Cancel request':'Leave team','leave',t.id):button(t.join_mode==='open'?'Join this team':'Request to join','join',t.id,'primary',memberRows(t).length>=t.capacity?'disabled':'')))+'</div>')+(host?section('Join requests',requests||empty('No pending requests.')):'');
 }else if(groupView==='mine')body=section('My Teams',data.teams.filter(t=>['approved','pending'].includes(membership(t)?.status)).map(teamCard).join('')||empty('Join or host a team to see it here.'));
 else if(groupView==='event')body=section(eventById(groupKey)?.title||'Event',teamList(groupKey));
 else body='<div class="toolbar"><select id="team-filter" aria-label="Event category">'+opts([['','All categories'],...categories],categoryFilter)+'</select>'+button('Clear filter','clear-team')+'</div>'+live().filter(e=>!categoryFilter||e.category===categoryFilter).sort(byDate).map(e=>{const n=data.teams.filter(t=>t.event_id===e.id&&memberRows(t).length<t.capacity).length;return row(heading(e.title,n+' recruiting '+(n===1?'team':'teams')+' · '+e.university),button('Find a team','event-teams',e.id))}).join('');
 main.innerHTML=pageTitle('Find a Teammate','Find or host a team for a campus event.')+'<div class="stack">'+navs+body+'</div>';
}
function hostForm(id){showDialog('Host a team',actionForm('host',field('Event','<select name="event" required>'+opts(live().map(e=>[e.id,e.title]),id)+'</select>')+field('Team name',input('name','','required maxlength="60"'))+field('Maximum members',input('capacity',3,'type="number" required min="2" max="20"'))+field('Joining policy','<select name="mode"><option value="open">Open · join immediately</option><option value="request">Request · host approval</option></select>')+field('Skills needed',input('skills'))+field('About the team','<textarea name="about" required></textarea>'),'Create team'))}
function messages(id){const p=person(id);if(!p)return;const thread=data.messages.filter(m=>m.sender_id===id||m.recipient_id===id);showDialog('Messages · '+p.name,thread.map(m=>row(heading(person(m.sender_id)?.name,m.body))).join('')+actionForm('message',field('Message','<textarea required maxlength="1000" name="body"></textarea>'),'Send',id))}
function adminPage(){
 const events=state.events.filter(e=>!adminFilter||e.status===adminFilter).map(e=>row(heading(e.title,e.status+' · '+e.university),button('Review details','review',e.id)+button('Edit','proposal',e.id)+button('Delete','delete-event',e.id))).join('');
 main.innerHTML=pageTitle('Administration','Manage campus events, proposals and student profiles.',button('Add Event','proposal'))+'<div class="stack"><div class="actions">'+Object.entries(nav).map(([key,[label]])=>button(label,'admin-view',key)).join('')+'</div><div class="toolbar"><select id="admin-filter" aria-label="Review status">'+opts([['','All statuses'],'Submitted','Published','Needs amendments','Rejected'],adminFilter)+'</select>'+button('Clear filter','clear-admin')+'</div>'+section('Proposal Review',events||empty('No matching events.'))+section('Student profiles',data.profiles.filter(p=>!p.id.startsWith('sample-')&&p.id!==data.me.id).map(p=>row(heading(p.name,p.university),button('Edit profile','edit-profile',p.id))).join('')||empty('No student profiles yet.'))+'</div>';
}
function teamRoute(view,id=''){resetTab('teams');groupView=view;groupKey=id;render()}
const actions={
 close:()=>dialog.close(),drawer:()=>{document.body.classList.toggle(matchMedia('(max-width:820px)').matches?'drawer-open':'drawer-closed');render()},
 settings:()=>showDialog('Settings',section('Personalisation',button('Dark mode','theme','dark','',data.me.theme==='dark'?'aria-pressed="true"':'')+button('Light mode','theme','light','',data.me.theme==='light'?'aria-pressed="true"':''))+'<form method="post" action="/logout" target="_top"><button class="btn" type="submit">Sign out</button></form>'),
 theme:async id=>{await mutate('theme',{theme:id});dialog.close();render()},
 'admin-view':id=>resetTab(id),admin:()=>resetTab('admin'),'my-profile':()=>showDialog('Profile','<div class="actions">'+button('View Profile','open-profile')+'<form method="post" action="/logout"><button class="btn">Sign Out</button></form></div>'),
 'open-profile':()=>resetTab('profile'),
 'hero-scroll':id=>document.getElementById(id)?.scrollIntoView({block:'start'}),print:()=>window.print(),
 notifications:async()=>{const n=data.notes,senders=[...new Set(data.messages.map(m=>m.sender_id===data.me.id?m.recipient_id:m.sender_id))];showDialog('Notifications',section('Updates',n.map(x=>row(heading(x.message,x.created_at+' UTC'))).join('')||empty('No notifications yet.'))+section('Messages',senders.map(id=>button(esc(person(id)?.name),'message',id)).join('')||empty('No conversations.')));await mutate('read');render()},
 filters:showFilters,clear:()=>{filters={search:'',state:'',university:'',category:'',when:''};if(dialog.open)dialog.close();render()},
 'map-mode':()=>{listMode=!listMode;render()},campus:id=>{campusCode=id;render()},details:id=>{location.href='?event='+encodeURIComponent(id)+'#event'},
 'clear-calendar':()=>{Object.assign(calendar,{category:'',university:'',mine:false});render()},
 'calendar-mode':id=>{calendar.mode=id;render()},'calendar-today':()=>{calendar.day=today;render()},'calendar-step':id=>{if(calendar.mode==='Month'){const d=new Date(calendar.day.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+Number(id));calendar.day=d.toISOString().slice(0,10)}else calendar.day=offset(calendar.day,Number(id)*(calendar.mode==='Week'?7:1));render()},
 external:id=>{const e=eventById(id);showDialog('Go to that website?', '<p>Register with the event organiser at '+esc(new URL(e.formUrl).hostname)+'.</p><div class="actions">'+button('Cancel','close')+'<a class="btn primary" target="_blank" rel="noopener noreferrer" href="'+esc(e.formUrl)+'">Continue to registration</a></div>')},
 register:id=>showDialog('Confirm registration',actionForm('register','<p>Confirm you registered through the organiser’s form. The organiser can see your confirmation.</p>','Confirm',id)),
 track:async id=>{await mutate('track',{id});render();toast('Saved to My Events.')},
 untrack:id=>showDialog('Remove from My Events?',actionForm('untrack','<p>This removes your participation and achievement record for this event.</p>','Remove entry',id)),
 'history-tab':id=>{historyTab=id;render()},attendance:id=>showDialog('Record attendance',actionForm('attendance',field('Attendance','<select name="status">'+opts(['Attended','Not attended'],myParticipation().find(p=>p.event_id===id)?.attendance_status)+'</select>'),'Save attendance',id)),
 achievement:id=>showDialog('Add achievement',actionForm('achievement',field('Achievement or result',input('result','','required placeholder="Winner, finalist, runner-up…"'))+field('Certificate (PDF, JPEG or PNG, up to 5 MB)','<input type="file" required name="proof" accept="application/pdf,image/png,image/jpeg">'),'Submit for verification',id)),
 participants:id=>{
  const e=eventById(id);
  const participants=data.participation.filter(p=>p.event_id===id&&p.registered_at);
  showDialog(e.title+' · Participants',participants.map(p=>row(
   heading(person(p.user_id)?.name||'Student','Registration reported'+(p.result?' · '+p.result+' ('+p.verification_status+')':'')),
   phase(e)==='past'&&p.user_id!==data.me.id?button('Verify Achievement','award',p.id):''
  )).join('')||empty('No students have reported registration.'));
 },
 award:id=>{
  const p=data.participation.find(entry=>entry.id===id);
  showDialog('Verify Achievement',actionForm('validate','<input type="hidden" name="status" value="verified">'
    +'<input type="hidden" name="event_id" value="'+esc(p.event_id)+'">'
    +field('Achievement','<select name="result">'+opts(['Participation','Finalist','Winner'],p.result)+'</select>')
    +field('Note (optional)',input('reason')),'Verify Achievement',id));
 },
 verify:id=>showDialog('Verify achievement',actionForm('validate','<input type="hidden" name="status" value="verified">','Confirm verification',id)),
 'reject-achievement':id=>showDialog('Reject achievement',actionForm('validate','<input type="hidden" name="status" value="rejected">'+field('Reason',input('reason')),'Reject',id)),
 'change-photo':()=>showDialog('Change profile photo',actionForm('profile-photo',
  field('Photo (PNG or JPEG, up to 2 MB)','<input type="file" name="photo" accept="image/png,image/jpeg" required>'),
  'Save photo')),
 'edit-profile':editProfile,'public-profile':id=>{const p=person(id);if(p)showDialog('Public profile',profileBody(p))},
 group:id=>teamRoute('group',id),mine:()=>teamRoute('mine'),'teams-home':()=>teamRoute(''),'event-teams':id=>teamRoute('event',id),
 'clear-team':()=>{categoryFilter='';render()},host:hostForm,message:messages,
 join:async id=>{await mutate('join',{id});teamRoute('group',id)},leave:async id=>{await mutate('leave',{id});render()},
 'accept-member':async user=>{await mutate('approve',{id:groupKey,user});render()},'decline-member':async user=>{await mutate('reject',{id:groupKey,user});render()},
 proposal:proposalForm,'clear-admin':()=>{adminFilter='';render()},
 'delete-event':id=>showDialog('Delete event?',actionForm('delete-event','<p>The event will be hidden from the catalogue.</p>','Delete event',id)),
 review:id=>{
  const e=eventById(id);
  const rows=[
    ['Organiser',person(e.owner)?.name],['Association',e.association],['Campus',campus(e.university)?.[1]],
    ['Venue',e.venue],['Starts',e.starts?new Date(e.starts).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):''],
    ['Ends',e.ends?new Date(e.ends).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):''],
    ['Registration deadline',e.deadline],['Eligibility',e.eligibility],['Contact',e.contact],
    ['Fee','RM '+(e.fee||0)],['Capacity',e.capacity],['Status',e.status]
  ];
  const proposal=e.fileKey
   ?'<a class="btn" target="_blank" rel="noopener" href="'+fileHref(e.fileKey)+'?inline=true">Open proposal</a> <a class="btn" href="'+fileHref(e.fileKey)+'">Download proposal</a>'
   :'<p>No proposal document submitted.</p>';
  const registration=e.formUrl&&/^https:\/\//i.test(e.formUrl)
   ?'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(e.formUrl)+'">Open submitted registration URL</a>'
   :'<p>No registration link submitted.</p>';
  const reviewable=['Submitted','Needs amendments'].includes(e.status);
  showDialog('Review · '+e.title,'<p>'+esc(e.description)+'</p><dl>'+rows.map(([label,value])=>'<dt><strong>'+esc(label)+'</strong></dt><dd>'+esc(value||'—')+'</dd>').join('')+'</dl>'
    +proposal+registration+(e.history||[]).map(h=>'<p>'+esc([h.action,h.at,h.reason].filter(Boolean).join(' · '))+'</p>').join('')
    +(reviewable?'<div class="actions">'+button('Approve','approve-proposal',id,'primary')+button('Decline','decline-proposal',id)+'</div>':''));
 },
 'approve-proposal':id=>showDialog('Approve proposal',actionForm('decision','<input type="hidden" name="status" value="Published">','Approve and publish',id)),
 'decline-proposal':id=>showDialog('Decline proposal',actionForm('decision','<input type="hidden" name="status" value="Rejected">'+field('Reason',input('reason','','required maxlength="400"')),'Decline',id))
};
document.addEventListener('click',async ev=>{const n=ev.target.closest('[data-nav]');if(n){ev.preventDefault();if(n.dataset.nav==='profile')actions['my-profile']();else resetTab(n.dataset.nav);return}const b=ev.target.closest('[data-action]');if(!b||b.disabled)return;const fn=actions[b.dataset.action];if(!fn)return;b.disabled=true;try{await fn(b.dataset.id,b)}catch(e){toast(e.message)}finally{b.disabled=false}});
document.addEventListener('change',ev=>{const t=ev.target;if(t.name==='state'&&dialog.open){const u=t.form.elements.university;u.innerHTML=opts([['','All universities'],...campuses.filter(c=>!t.value||c[2]===t.value).map(c=>[c[0],c[1]])],'');return}
 if(t.dataset.cal)calendar[t.dataset.cal]=t.type==='checkbox'?t.checked:t.value;else if(t.id==='campus-choice')campusCode=t.value;else if(t.id==='campus-period')campusPeriod=t.value;else if(t.id==='team-filter')categoryFilter=t.value;else if(t.id==='admin-filter')adminFilter=t.value;else return;render()});
document.addEventListener('input',ev=>{if(ev.target.id==='event-search'){filters.search=ev.target.value;const pos=ev.target.selectionStart;render();const s=document.getElementById('event-search');s.focus();s.setSelectionRange(pos,pos)}});
document.addEventListener('submit',async ev=>{const f=ev.target,op=f.dataset.op||(f.dataset.form==='proposal'?'post':'');if(!op)return;ev.preventDefault();const submit=f.querySelector('button:not([type]),[type=submit]');if(submit.disabled)return;submit.disabled=true;const b=Object.fromEntries(new FormData(f));b.id=f.dataset.id||'';
 try{if(op==='filters'){Object.assign(filters,b);if(b.university)campusCode=b.university;else if(b.state)campusCode=campuses.find(c=>c[2]===b.state)[0];dialog.close();render();return}
 if(op==='profile'||op==='profile-photo'){b.avatar_url=await upload(b.photo,'avatar');delete b.photo}
 if(op==='achievement'){b.certificate=await upload(b.proof,'certificate');delete b.proof}
 if(op==='post'){b.qrKey=await upload(b.qr,'qr');b.fileKey=await upload(b.paper,'paper');b.paper=b.paper.name;delete b.qr}
 if(op==='message')b.recipient=b.id;
 const result=await mutate(op,b);dialog.close();render();if(op==='profile-photo')toast('Profile photo updated.');if(op==='profile')actions['public-profile'](b.id);if(op==='host')teamRoute('group',result.id);if(op==='message')messages(b.recipient);if(op==='post')toast(data.me.role==='admin'?'Event saved.':'Proposal submitted. See My Organized Programs for its review status.');
 }catch(e){const err=f.querySelector('[data-error]');if(err)err.textContent=e.message;else toast(e.message)}finally{submit.disabled=false}});
window.addEventListener('hashchange',render);
window.addEventListener('popstate',render);
async function boot(){try{await refresh()}catch(e){main.innerHTML='<section class="panel stack"><h1>Eventually.</h1><p>'+esc(e.message)+'</p><a class="btn" href="/login" target="_top">Sign in</a><button class="btn" id="retry">Try again</button></section>';document.querySelector('#retry').onclick=boot}}
boot();
async function syncVisible(){if(!data||document.hidden||dialog.open||document.activeElement?.matches('input,select,textarea'))return;try{const old=JSON.stringify(data);await refresh(false);if(old!==JSON.stringify(data))render()}catch{/* Retain the last loaded view until the next request. */}}
window.addEventListener('focus',syncVisible);setInterval(syncVisible,15000);
