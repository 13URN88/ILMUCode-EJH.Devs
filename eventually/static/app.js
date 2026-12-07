const paths={
 explore:'<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 3v6m8-6v6M4 11h16"/>',ticket:'<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 7v10"/>',teams:'<circle cx="9" cy="9" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-14a3 3 0 0 1 0 6m2 3a5 5 0 0 1 2 5"/>',spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',folder:'<path d="M3 6h7l2 2h9v11H3z"/>',shield:'<path d="m12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0z"/><circle cx="12" cy="10" r="2"/>',bell:'<path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4zm5 4h4"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1-.1 1.8z"/>'
};
const icon=name=>'<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">'+paths[name]+'</svg></span>';
const themeKey='eventually-theme';
function applyTheme(theme){
 const value=theme==='dark'?'dark':'light';
 document.documentElement.dataset.theme=value;
 const color=document.querySelector('meta[name="theme-color"]');
 if(color)color.content=value==='dark'?'#101420':'#f5f6fa';
 try{localStorage.setItem(themeKey,value)}catch{}
}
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
let calendarOwner='';
function restoreCalendar(userId){
 if(calendarOwner===userId)return;
 calendarOwner=userId;
 Object.assign(calendar,{day:today,mode:'Month',category:'',university:'',mine:false});
 try{
  const saved=JSON.parse(sessionStorage.getItem('eventually-calendar:'+userId)||'null');
  if(!saved||typeof saved!=='object')return;
  if(typeof saved.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(saved.day)&&new Date(saved.day+'T12:00:00Z').toISOString().slice(0,10)===saved.day)calendar.day=saved.day;
  if(['Day','Week','Month'].includes(saved.mode))calendar.mode=saved.mode;
  if(categories.includes(saved.category))calendar.category=saved.category;
  if(campuses.some(([code])=>code===saved.university))calendar.university=saved.university;
  if(typeof saved.mine==='boolean')calendar.mine=saved.mine;
 }catch{}
}
function saveCalendar(){
 if(!data?.me?.id)return;
 try{sessionStorage.setItem('eventually-calendar:'+data.me.id,JSON.stringify(calendar))}catch{}
}
let campusCode='UKM', listMode=false;
let mapCleanup=()=>{};
let noticeTimer, registrationTimer, proposalSessionTimer;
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
  dialog.classList.remove('proposal-review-dialog');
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
  saveCalendar();
  const anchor=calendar.day, isoMonth=anchor.slice(0,7), first=isoMonth+'-01';
  const weekStart=offset(anchor,-((new Date(anchor+'T12:00:00Z').getUTCDay()+6)%7));
  const start=calendar.mode==='Month'?offset(first,-((new Date(first+'T12:00:00Z').getUTCDay()+6)%7)):calendar.mode==='Week'?weekStart:anchor;
  const items=published().filter(event=>matches(event,calendar)&&(!calendar.mine||state.registrations[event.id])).sort(byDate);
  const total={Day:1,Week:7,Month:42}[calendar.mode];
  const monthName=new Intl.DateTimeFormat('en-MY',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(anchor+'T12:00:00Z'));
  const days=Array.from({length:total},(_,index)=>{
    const date=offset(start,index);
    const events=items.filter(event=>event.date===date);
    return '<div class="day '+(date<today?'past-day':'')+'"><small>'+(total===42?Number(date.slice(-2)):dateText(date))+'</small>'
      +events.map(event=>button(esc(event.title),'details',event.id,'compact phase-'+phase(event),'title="'+phase(event)+'"')).join('')+'</div>'
  }).join('');
  main.innerHTML=pageTitle('Event calendar','See approved campus events.')
  +'<div class="toolbar">'+['Day','Week','Month'].map(mode=>button(mode,'calendar-mode',mode,'compact','aria-pressed="'+String(calendar.mode===mode)+'"')).join('')
  +'<select aria-label="Calendar university" data-cal="university">'+opts([['','All campuses'],...nations],calendar.university)+'</select><select aria-label="Calendar category" data-cal="category">'+opts([['','All categories'],...categories],calendar.category)+'</select><label class="choice"><input type="checkbox" data-cal="mine" '+(calendar.mine?'checked':'')+'> My events</label>'+button('Clear filters','clear-calendar')+'</div>'
  +'<p class="legend"><span class="phase-past">Past</span><span class="phase-ongoing">Ongoing</span><span class="phase-upcoming">Upcoming</span></p><section class="panel"><div class="row dialog-head"><h2>'+(total===42?monthName:total===7?dateText(start)+' to '+dateText(offset(start,6)):dateText(start))+'</h2><div class="inline">'+button('Previous','calendar-step','-1','compact')+button('Today','calendar-today','','compact')+button('Next','calendar-step','1','compact')+'</div></div>'
  +(total>1?'<div class="calendar-grid">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=>'<div class="weekday">'+day+'</div>').join('')+days+'</div>':days)+'</section>';
}
const field=(label,html,full=false)=>'<label class="field'+(full?' full':'')+'">'+label+html+'</label>';
const input=(name,value='',attrs='')=>'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'>';
async function proposalForm(id){
  const old=eventById(id)||{};
  const student=data.me.role!=='admin';
  const userId=student?data.me.id:'';
  const session=student?await extendProposalSession(userId):null;
  const organiserRequired=student?' required':'';
  const sessionWarning=student?'<div data-proposal-warning hidden><p class="note" data-proposal-status role="status"></p>'
   +button('Keep working','extend-proposal-session')+' <a class="btn" href="/login" target="_blank" rel="noopener">Sign in in a new tab</a></div>':'';
  showDialog(id?'Amend event proposal':'New event proposal','<form class="stack" data-form="proposal" data-id="'+esc(id)+'" data-proposal-user="'+esc(userId)+'">'
  +sessionWarning
  +'<p class="note">Registration closes 2 minutes before the event starts.</p><div class="fields">'
  +field('Event title',input('title',old.title,'required maxlength="90"'),true)
  +field(student?'Student organiser name (required)':'Student organiser name',input('organiser_name',old.organiser_name,'autocomplete="name" placeholder="Enter full name" maxlength="90"'+organiserRequired),true)
  +field(student?'Student organiser contact number (Malaysia, required)':'Student organiser contact number (Malaysia)',input('contact',old.contact,'type="tel" autocomplete="tel" placeholder="012-345 6789 or +60 12-345 6789" maxlength="'+(student?'30':'100')+'"'+organiserRequired),true)
  +field('University','<select name="university">'+opts(nations,old.university||data.me.university)+'</select>',true)
  +field('Category','<select name="category">'+opts(categories,old.category)+'</select>')
  +field('Student association',input('association',old.association,'required maxlength="100"'))
  +field('Venue',input('venue',old.venue,'required maxlength="100"'))
  +field('Event date',input('date',old.date||offset(today,7),'type="date" required'))
  +field('Event time (MYT)',input('time',old.time||'10:00','type="time" required'))
  +field('End date and time (MYT)',input('end',old.ends?new Date(Date.parse(old.ends)+28800000).toISOString().slice(0,16):offset(today,7)+'T12:00','type="datetime-local" required'))
  +field('Capacity',input('capacity',old.capacity||'40','type="number" min="1" max="5000" required'))
  +field('Fee (RM)',input('fee',old.fee||'0','type="number" min="0" max="5000" step=".01" required'))
  +field('Eligibility',input('eligibility',old.eligibility||'All Malaysian university students','required maxlength="160"'),true)
  +field('Event description','<textarea name="description" required maxlength="1200">'+esc(old.description)+'</textarea>',true)
  +field('External registration URL',input('formUrl',old.formUrl,'type="url" '+(id&&!old.formUrl?'':'required')),true)
  +field('Programme Poster (PNG or JPEG, up to '+uploadLimitMB.qr+' MB)','<input type="file" name="qr" accept="image/png,image/jpeg" '+(id?'':'required')+'>',true)
  +(old.qrKey?'<p class="field full"><span><a class="btn compact" href="'+fileHref(old.qrKey)+'" target="_blank" rel="noopener">Open current poster</a></span></p>':'')
  +field('Kertas kerja (PDF or DOCX, up to 4 MB)','<input name="paper" type="file" accept=".pdf,.docx" '+(id?'':'required')+'>'+(old.paper?'<small>Current file · '+esc(old.paper)+'</small>':''),true)
  +'</div><p class="note">Administrators can see the organiser’s contact number and download the proposal for review.</p><p class="note" data-error role="alert"></p><div><button class="btn primary">'+ (student?'Submit for review':'Save event') +'</button></div></form>');
  if(session)watchProposalSession(dialog.querySelector('form'),session);
}

function extendProposalSession(userId){
 return request('/api/session/event-proposal',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({user_id:userId})});
}

function watchProposalSession(form,{seconds_remaining,warning_seconds}){
 clearTimeout(proposalSessionTimer);
 const expiresAt=Date.now()+seconds_remaining*1000;
 const warning=form.querySelector('[data-proposal-warning]');
 const message=form.querySelector('[data-proposal-status]');
 function tick(){
  if(!form.isConnected||!dialog.open)return;
  const remaining=Math.max(0,Math.ceil((expiresAt-Date.now())/1000));
  warning.hidden=remaining>warning_seconds;
  if(!warning.hidden){
   const time=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
   message.textContent=remaining?'Your sign-in expires in '+time+'. Select Keep working for more time.'
    :'Your sign-in expired. Sign in again in a new tab to keep this proposal open.';
  }
  if(remaining>0)proposalSessionTimer=setTimeout(tick,Math.max(1,remaining-warning_seconds)*1000);
 }
 tick();
}
dialog.addEventListener('close',()=>clearTimeout(proposalSessionTimer));

let data, state, loadNumber=0, groupView='', groupKey='', categoryFilter='', historyTab='mine', profileId='', adminFilter='Submitted';
const studentNav={discover:['Discover','explore'],calendar:['Calendar','calendar'],registrations:['My Events','ticket'],teams:['Find a Teammate','teams'],profile:['Profile','user']};
const adminNav={discover:['Discover','explore'],calendar:['Calendar','calendar'],registrations:['Event Proposals','folder'],teams:['List of Teams','teams'],profile:['Manage User','user']};
const studentNavGroups=[['Explore',['discover','calendar']],['Participate',['teams','registrations']],['Account',['profile','settings']]];
const adminNavGroups=[['Explore',['discover','calendar']],['Management',['registrations','teams']],['Account',['profile','settings']]];
let nav=studentNav;
let activeGuide=null, guideTimer=0, guideSeenFor='';
const phase=e=>Date.now()<Date.parse(e.starts)?'upcoming':Date.now()<Date.parse(e.ends)?'ongoing':'past';
const registrationOpen=event=>event?.status==='Published'&&event.formUrl&&Date.now()<Date.parse(event.registration_closes_at);
function canMessageOrganiser(event){
 if(event?.status!=='Published'||data.me.role!=='student'||event.owner===data.me.id||person(event.owner)?.role!=='student')return false;
 const registration=myParticipation().find(record=>record.event_id===event.id);
 return registration?.registered_at&&(registration.registration_status==null||['Registered','Attended'].includes(registration.registration_status));
}
const person=id=>data.profiles.find(p=>p.id===id);
const fileHref=id=>'/api/file/'+encodeURIComponent(id);
function mountProgrammePoster(container,event,lazy=false){
 if(!event.qrKey)return;
 const image=document.createElement('img');
 image.alt='Programme poster for '+event.title;
 image.loading=lazy?'lazy':'eager';
 image.decoding='async';
 image.addEventListener('error',()=>{
  container.hidden=true;
  image.remove();
 },{once:true});
 container.append(image);
 container.hidden=false;
 image.src=fileHref(event.qrKey);
}
function programmePosterFigure(event,className){
 const url=fileHref(event.qrKey);
 return '<figure class="'+className+'"><figcaption>Programme Poster</figcaption><a href="'+url+'" target="_blank" rel="noopener"><img src="'+url+'" alt="Programme poster for '+esc(event.title)+'"></a></figure>';
}
const eventLink=(e,tab='details',label='View event')=>'<a class="btn compact" href="?event='+encodeURIComponent(e.id)+'&tab='+tab+'#event">'+esc(label)+'</a>';
const row=(body,actions='')=>'<article class="panel row"><div>'+body+'</div><div class="actions">'+actions+'</div></article>';
const heading=(title,sub)=>'<h3>'+esc(title)+'</h3><small>'+esc(sub||'')+'</small>';
const actionForm=(op,body,label,id='')=>'<form class="stack" data-op="'+op+'" data-id="'+esc(id)+'">'+body+'<p data-error role="alert"></p><button class="btn primary">'+esc(label)+'</button></form>';
const avatar=p=>p?.avatar_url?'<img class="avatar" alt="" src="'+fileHref(p.avatar_url)+'">':'<span class="avatar initials">'+esc((p?.name||'?').slice(0,1))+'</span>';
const myParticipation=()=>data.participation.filter(p=>p.user_id===data.me.id);
function section(name,body){return '<section class="stack"><h2>'+esc(name)+'</h2>'+body+'</section>'}
function motionSettings(){
 if(!window.Motion)return '';
 return section('Accessibility','<p class="note">Reduce motion to turn off parallax, card tilt and spring animations on this device.</p>'+button('Reduce motion','motion','','','aria-pressed="'+Motion.reduced()+'"'));
}
function settingsContent(){
 return '<div class="stack settings-content">'
  +section('Appearance','<p class="note">Choose the color theme used across Eventually.</p><div class="actions" role="group" aria-label="Color theme">'
   +button('Dark mode','theme','dark','',data.me.theme==='dark'?'aria-pressed="true"':'')
   +button('Light mode','theme','light','',data.me.theme==='light'?'aria-pressed="true"':'')+'</div>')
  +motionSettings()
  +section('Account','<p class="note">Manage your profile or sign out.</p><div class="actions">'
   +button('Open profile','open-profile')
   +'<form method="post" action="/logout" target="_top"><button class="btn" type="submit">Sign out</button></form></div>')
  +'</div>';
}
async function request(path,options){
 let response;
 try{response=await fetch(path,{...options,cache:'no-store'})}
 catch{throw Error('Could not reach Eventually. Check your connection and try again.')}
 if(response.status===401)throw Error('Sign in again to continue.');
 if(response.status===413)throw Error('The file is too large to upload.');
 const payload=await response.json().catch(()=>null);
 if(!response.ok||!payload){
  if(typeof payload?.error==='string')throw Error(payload.error);
  if(response.status>=500)throw Error('Eventually could not complete this request. Try again shortly.');
  throw Error('Eventually returned an unexpected response. Try again.');
 }
 return payload;
}
async function refresh(draw=true){const version=++loadNumber;const next=await request('/api/state');if(version!==loadNumber)return;next.me.theme=next.me.theme==='light'?'light':'dark';data=next;restoreCalendar(data.me.id);state={events:data.events,registrations:Object.fromEntries(myParticipation().map(p=>[p.event_id,true]))};if(draw)render()}
async function mutate(op,body={}){
 const result=await request('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,op})});
 if(op==='delete-event'){
  data.events=data.events.filter(event=>event.id!==body.id);
  data.participation=data.participation.filter(record=>record.event_id!==body.id);
  state.events=data.events;
  delete state.registrations[body.id];
 }else if(op==='delete-user'){
  data.profiles=data.profiles.filter(profile=>profile.id!==body.id);
 }
 if(op==='delete-event'||op==='delete-user'){
  void refresh().catch(()=>{/* Keep the confirmed deletion reflected until the next refresh. */});
 }else{
  await refresh(false);
 }
 if(result.warning)toast(result.warning);
 return result;
}
const bytesPerMB=1024*1024;
const uploadLimitMB={avatar:2,qr:5,certificate:4,paper:4};
function checkUploadSize(file,kind){
 const limit=uploadLimitMB[kind];
 if(file?.size>limit*bytesPerMB)throw Error(file.name+' exceeds the '+limit+' MB file limit.');
}
async function prepareProgrammePoster(file){
 // Keep uploads and the resulting image responses below Vercel's default payload limit.
 const payloadLimit=4*bytesPerMB;
 if(file.size<=payloadLimit)return file;
 if(!['image/png','image/jpeg'].includes(file.type))throw Error('Choose a PNG or JPEG for the programme poster.');
 const image=await createImageBitmap(file).catch(()=>{throw Error('The programme poster could not be opened. Choose a valid PNG or JPEG.')});
 try{
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,2048/Math.max(image.width,image.height));
  canvas.width=Math.max(1,Math.round(image.width*scale));
  canvas.height=Math.max(1,Math.round(image.height*scale));
  const context=canvas.getContext('2d',{alpha:false});
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
  if(!jpeg||jpeg.size>payloadLimit)throw Error('The programme poster could not be resized for upload. Choose a smaller image.');
  return new File([jpeg],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:jpeg.type});
 }finally{image.close()}
}
async function upload(file,kind){
 if(!file?.size)return '';
 checkUploadSize(file,kind);
 const body=kind==='qr'?await prepareProgrammePoster(file):file;
 return (await request('/api/upload?kind='+kind,{method:'POST',headers:{'Content-Type':body.type,'X-File-Name':encodeURIComponent(body.name)},body})).id;
}
const drawerViewport=window.matchMedia('(max-width: 820px)');
const drawerToggle=document.querySelector('[data-action="drawer"]');
function setDrawer(open){
 open=open&&drawerViewport.matches;
 document.body.classList.toggle('drawer-open',open);
 drawerToggle.setAttribute('aria-expanded',String(open));
 drawerToggle.setAttribute('aria-label',open?'Close navigation':'Open navigation');
}
function closeDrawer(){const wasOpen=document.body.classList.contains('drawer-open');setDrawer(false);if(wasOpen)drawerToggle.focus()}
drawerViewport.addEventListener('change',()=>setDrawer(Boolean(activeGuide)));
function resetTab(page){
 groupView='';groupKey='';profileId='';categoryFilter='';historyTab='mine';
 closeDrawer();
 if(dialog.open)dialog.close();history.pushState(null,'',location.pathname+'#'+page);
 render();main.focus();window.scrollTo(0,0);
 if(page==='discover'||page==='calendar')void syncVisible();
}
function render(){
 if(!data)return;main.removeAttribute('aria-busy');mapCleanup();mapCleanup=()=>{};
 clearTimeout(registrationTimer);
 const page=route(),me=data.me;
 nav=me.role==='admin'?adminNav:studentNav;
 applyTheme(me.theme);
 const navGroups=me.role==='admin'?adminNavGroups:studentNavGroups;
 document.getElementById('navigation').innerHTML='<nav aria-label="Main navigation">'+navGroups.map(([group,items])=>'<div class="nav-group" data-guide-group="'+esc(group.toLowerCase())+'"><p class="nav-label">'+esc(group)+'</p>'+items.map(key=>{
  if(key==='settings')return '<button type="button" class="nav-link" data-action="settings">'+icon('settings')+'Settings</button>';
  const [label,glyph]=nav[key];return '<a href="#'+key+'" data-nav="'+key+'" class="nav-link '+(page===key?'active':'')+'">'+icon(glyph)+label+'</a>';
 }).join('')+'</div>').join('')+'</nav>';
 document.getElementById('crumb').textContent=nav[page]?.[0]||({event:'Event details',admin:'Administration',account:'Profile'}[page]||'Discover');
 document.getElementById('header-add-event').hidden=page!=='discover'||me.role==='admin';
 document.getElementById('account').innerHTML=button(avatar(me),'open-profile','','avatar-btn','aria-label="Open profile"')+(me.role==='admin'?'':button(icon('bell')+(data.unread?'<b class="badge">'+data.unread+'</b>':''),'notifications','','compact','aria-label="Notifications, '+data.unread+' unread"'));
 const renders={discover,calendar:calendarPage,event:eventPage,teams:me.role==='admin'?adminTeamsPage:teamsPage,registrations:me.role==='admin'?adminProposalsPage:myEvents,profile:me.role==='admin'?manageUsersPage:profilePage,account:profilePage,admin:me.role==='admin'?adminProposalsPage:discover};
 (renders[page]||discover)();
 if(window.Motion)Motion.afterRender(page);
 maybeStartGuide();
}
function guideSteps(){
 return data.me.role==='admin' ? [
  {target:'[data-guide-group="explore"]',title:'Explore events',body:'Discover campus events and use the calendar to plan by day, week, or month.'},
  {target:'[data-guide-group="management"]',title:'Manage campus activity',body:'Review student event proposals and browse the teams students have created.'},
  {target:'[data-guide-group="account"]',title:'Manage accounts and settings',body:'Configure user profiles and roles. Settings includes appearance, accessibility, and account controls.'}
 ]:[
  {target:'[data-guide-group="explore"]',title:'Discover and plan',body:'Browse upcoming and ongoing campus events, then use the calendar to plan by day, week, or month.'},
  {target:'[data-guide-group="participate"]',title:'Join in',body:'Use Find a Teammate to request to join a team. My Events keeps your saved events and participation together.'},
  {target:'[data-guide-group="account"]',title:'Your account',body:'Open Profile to manage your details. Settings includes appearance, accessibility, and sign-out controls.'}
 ];
}
function maybeStartGuide(){
 if(!data||activeGuide||guideTimer||guideSeenFor===data.me.id)return;
 const key='eventually-guide-v1:'+data.me.id;
 try{if(localStorage.getItem(key)==='done'){guideSeenFor=data.me.id;return}}catch{}
 guideTimer=setTimeout(()=>{
  guideTimer=0;
  if(!data||activeGuide||dialog.open||guideSeenFor===data.me.id)return;
  startGuide(key);
 },450);
}
function startGuide(key='eventually-guide-v1:'+data.me.id){
 if(!data||activeGuide)return;
 setDrawer(true);
 const layer=document.createElement('div');
 layer.className='guide-layer';
 layer.innerHTML='<div class="guide-shade"></div><div class="guide-shade"></div><div class="guide-shade"></div><div class="guide-shade"></div><div class="guide-focus-guard"></div><div class="guide-frame"></div><section class="guide-card" role="dialog" aria-modal="true" aria-labelledby="guide-title"></section>';
 document.body.append(layer);
 activeGuide={key,steps:guideSteps(),index:0,layer};
 setTimeout(()=>{if(activeGuide?.layer===layer)renderGuideStep(true)},300);
}
function positionGuide(){
 if(!activeGuide)return;
 const step=activeGuide.steps[activeGuide.index],target=document.querySelector(step.target);
 if(!target)return;
 const rect=target.getBoundingClientRect(),pad=5;
 const left=Math.max(0,rect.left-pad),top=Math.max(0,rect.top-pad);
 const right=Math.min(innerWidth,rect.right+pad),bottom=Math.min(innerHeight,rect.bottom+pad);
 const [shadeTop,shadeBottom,shadeLeft,shadeRight]=activeGuide.layer.querySelectorAll('.guide-shade');
 const focus=activeGuide.layer.querySelector('.guide-focus-guard'),frame=activeGuide.layer.querySelector('.guide-frame');
 const fill=(node,x,y,w,h)=>{node.style.left=x+'px';node.style.top=y+'px';node.style.width=Math.max(0,w)+'px';node.style.height=Math.max(0,h)+'px'};
 fill(shadeTop,0,0,innerWidth,top);
 fill(shadeBottom,0,bottom,innerWidth,innerHeight-bottom);
 fill(shadeLeft,0,top,left,bottom-top);
 fill(shadeRight,right,top,innerWidth-right,bottom-top);
 fill(focus,left,top,right-left,bottom-top);
 fill(frame,left,top,right-left,bottom-top);
 const card=activeGuide.layer.querySelector('.guide-card');
 const cardWidth=card.offsetWidth,cardHeight=card.offsetHeight,gap=14;
 let cardTop=innerHeight-rect.bottom>=cardHeight+gap?rect.bottom+gap:rect.top-cardHeight-gap;
 cardTop=Math.max(16,Math.min(innerHeight-cardHeight-16,cardTop));
 let cardLeft=rect.left+(rect.width-cardWidth)/2;
 cardLeft=Math.max(16,Math.min(innerWidth-cardWidth-16,cardLeft));
 card.style.left=cardLeft+'px';card.style.top=cardTop+'px';
 activeGuide.layer.classList.add('is-ready');
}
function renderGuideStep(focusNext=false){
 if(!activeGuide)return;
 const {steps,index,layer}=activeGuide,step=steps[index],card=layer.querySelector('.guide-card');
 const previous=index===0?'':'<button type="button" class="btn compact" data-guide-prev>Back</button>';
 const next=index===steps.length-1?'Finish':'Next';
 card.innerHTML='<div class="guide-kicker">Quick guide · '+(index+1)+' of '+steps.length+'</div><h2 id="guide-title">'+esc(step.title)+'</h2><p>'+esc(step.body)+'</p><div class="guide-actions"><button type="button" class="btn compact" data-guide-skip>Skip</button><div class="guide-step-actions">'+previous+'<button type="button" class="btn primary" data-guide-next>'+next+'</button></div></div>';
 card.querySelector('[data-guide-skip]').onclick=finishGuide;
 card.querySelector('[data-guide-prev]')?.addEventListener('click',()=>{activeGuide.index--;renderGuideStep(true)});
 card.querySelector('[data-guide-next]').onclick=()=>{if(activeGuide.index===activeGuide.steps.length-1)finishGuide();else{activeGuide.index++;renderGuideStep(true)}};
 positionGuide();
 if(focusNext)card.querySelector('[data-guide-next]').focus({preventScroll:true});
}
function finishGuide(){
 if(!activeGuide)return;
 const {layer,key}=activeGuide;
 activeGuide=null;guideSeenFor=data.me.id;
 try{localStorage.setItem(key,'done')}catch{}
 layer.remove();
 if(drawerViewport.matches)closeDrawer();else main.focus({preventScroll:true});
}
function eventPage(){
 const params=new URLSearchParams(location.search),e=eventById(params.get('event'));if(!e){main.innerHTML=empty('Event unavailable.');return}
 const pastDate=e.date<today,team=!pastDate&&params.get('tab')==='teams',tracked=state.registrations[e.id];
 const google=new URL('https://calendar.google.com/calendar/render'),stamp=s=>s.replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 google.search=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:stamp(e.starts)+'/'+stamp(e.ends),ctz:'Asia/Kuala_Lumpur',location:e.venue,details:e.description});
 const tabs=pastDate?'':'<div class="inline">'+eventLink(e,'details','Details')+eventLink(e,'teams','Teams')+'</div>';
 const registration=myParticipation().find(p=>p.event_id===e.id);
 const canRegister=registrationOpen(e);
 const registrationAction=canRegister?(registration?.registered_at?status(registration.registration_status==='Waitlisted'?'Waitlisted':'Registration reported'):button('I registered externally','register',e.id)):'';
 const organiserAction=canMessageOrganiser(e)?button('Message organiser','message-organiser',e.id):'';
 const poster=e.status==='Published'&&e.qrKey?programmePosterFigure(e,'event-programme-poster'):'';
 const details='<article class="panel stack"><h2>About the event</h2><p>'+esc(e.description)+'</p><p>'+esc([e.association,e.venue,e.time+' MYT'].join(' - '))+'</p><p>'+esc(e.eligibility)+' - '+esc(e.fee?'RM '+e.fee:'Free')+'</p><div class="actions">'+(canRegister?button('Register externally','external',e.id,'primary'):status(e.formUrl?'Registration closed':'Registration link unavailable'))+registrationAction+organiserAction+button(tracked?'Saved to My Events':'Save to My Events','track',e.id,'',tracked?'disabled':'')+'<a class="btn" target="_blank" rel="noopener" href="'+esc(google.href)+'">Add to Google Calendar</a></div>'+poster+'</article>';
 main.innerHTML=pageTitle(esc(e.title),e.university+' - '+dateText(e.date))+'<div class="stack">'+tabs+(team?teamList(e.id):details)+'</div>';
 if(canRegister&&!team){
  const remaining=Math.max(0,Date.parse(e.registration_closes_at)-Date.now());
  registrationTimer=setTimeout(()=>{
   if(!registrationOpen(e)&&dialog.open&&dialog.querySelector('[data-registration-link],[data-op="register"]'))dialog.close();
   render();
  },Math.min(remaining,2147483647));
 }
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
 const me=data.me;
 const signOut='<form class="no-print" method="post" action="/logout" target="_top"><button class="btn" type="submit">Sign out</button></form>';
 const profileActions='<div class="actions">'+button('Edit profile','edit-profile',me.id)+button('Change profile photo','change-photo')
  +button('Preview public profile','public-profile',me.id)+button('Print profile and history','print')+signOut+'</div>';
 main.innerHTML=pageTitle('Profile',me.name,profileActions)+'<div class="stack">'
  +(!me.updated_at&&me.role==='student'?'<p class="note no-print">Complete your profile so team hosts can see your university and skills.</p>':'')
  +profileBody(me,true)+'</div>';
}
function editProfile(id){
 const p=person(id),admin=data.me.role==='admin';
 if(!p)return;
 const managingOtherUser=admin&&p.id!==data.me.id;
 const email=admin?field('Email',input('email',p.email||'','type="email" disabled')):'';
 const role=managingOtherUser?field('Account role','<select name="role">'+opts(['student','admin'],p.role)+'</select>'):'';
 const form=actionForm('profile',email+role+field('Name',input('name',p.name,'required maxlength="90"'))
  +field('University','<select name="university" required>'+opts([['','Select university'],...nations],p.university)+'</select>')
  +(managingOtherUser?'':field('Photo (PNG or JPEG, up to 2 MB)','<input type="file" name="photo" accept="image/png,image/jpeg">'))
  +field('LinkedIn (optional)',input('linkedin_url',p.linkedin_url,'type="url"'))+field('Interests',input('interests',p.interests))
  +field('Skills',input('skills',p.skills))+field('Portfolio',input('portfolio',p.portfolio))
  +field('Profile visibility','<select name="portfolio_visible">'+opts([['true','Visible to other students'],['false','Private']],String(p.portfolio_visible))+'</select>'),
  'Save changes',id);
 const deleteButton=managingOtherUser?'<div class="actions">'+button('Delete user','delete-user',id,'danger')+'</div>':'';
 showDialog(admin?'Manage user':'Edit profile',form+deleteButton);
}
const memberRows=t=>data.members.filter(m=>m.team_id===t.id&&m.status==='approved');
const membership=t=>data.members.find(m=>m.team_id===t.id&&m.user_id===data.me.id);
const currentTeamForEvent=(eventId,exclude='')=>data.teams.find(t=>t.event_id===eventId&&t.id!==exclude&&membership(t)?.status==='approved');
let teamParentView='',teamParentKey='';
function teamCard(t){if(eventById(t.event_id)?.date<today)return '';const members=memberRows(t),m=data.me.role==='admin'?null:membership(t),free=members.length<t.capacity;return '<article class="panel stack '+(free?'recruiting':'')+'">'+heading(t.name,(person(t.host_id)?.name||'Host')+' - '+t.skills)+'<div class="inline">'+status(members.length+'/'+t.capacity+' members')+(m?.status==='approved'?status('You are in this team'):m?.status==='pending'?status('Awaiting host approval'):m?status(m.status):'')+'</div><progress max="'+t.capacity+'" value="'+members.length+'"></progress>'+button('View team','group',t.id)+'</article>'}
function teamList(id){const event=eventById(id);if(!event||event.date<today)return empty('Teams are unavailable for past events.');const teams=data.teams.filter(t=>t.event_id===id),n=teams.filter(t=>memberRows(t).length<t.capacity).length;return section(n+' '+(n===1?'team needs':'teams need')+' a teammate','<div class="cards">'+(teams.map(teamCard).join('')||empty('No teams yet.'))+'</div>'+(data.me.role==='admin'?'':button('Host a team','host',id)))}
function teamChat(t){
 const messages=data.team_messages.filter(m=>m.team_id===t.id).map(m=>{const sender=person(m.sender_id),own=m.sender_id===data.me.id;return '<article class="team-message'+(own?' own':'')+'"><div class="team-message-head">'+button(avatar(sender),'public-profile',m.sender_id,'compact','aria-label="View '+esc(sender?.name||'member')+' profile"')+'<strong>'+esc(sender?.name||'Team member')+'</strong><small>'+esc(new Date(m.created_at).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}))+'</small></div><p>'+esc(m.body)+'</p></article>'}).join('');
 const composer='<div class="team-chat-compose"><textarea name="body" required maxlength="2000" aria-label="Write a message to your team" placeholder="Write a message..."></textarea><button class="btn primary team-send" aria-label="Send message" title="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>';
 return section('Team chat','<div class="team-chat" aria-live="polite">'+(messages||empty('Messages from your team will appear here.'))+'</div><form class="stack team-chat-form" data-op="team-message" data-id="'+esc(t.id)+'">'+composer+'<p data-error role="alert"></p></form>');
}
function teamsPage(){
 const navs='<div class="actions team-section-nav">'+button('Find a team','teams-home')+button('My teams','mine')+'</div>';let body='';
 if(groupView==='group'){
  const t=data.teams.find(t=>t.id===groupKey);if(!t||eventById(t.event_id)?.date<today){main.innerHTML=empty('Team unavailable.');return}
  const m=membership(t),host=t.host_id===data.me.id,approved=m?.status==='approved',full=memberRows(t).length>=t.capacity;
  const people=memberRows(t).map(m=>row(heading(person(m.user_id)?.name,m.user_id===t.host_id?'Host':'Member'),button('View profile','public-profile',m.user_id))).join('');
  const requests=data.members.filter(m=>m.team_id===t.id&&m.status==='pending').map(m=>row(heading(person(m.user_id)?.name,'Request to join'),button('View profile','public-profile',m.user_id)+button('Approve','accept-member',m.user_id)+button('Decline','decline-member',m.user_id))).join('');
  let membershipAction='';
  if(approved)membershipAction=button('Leave team','leave',t.id);
  else if(m?.status==='pending')membershipAction=status('Awaiting host approval')+button('Cancel request','leave',t.id);
  else {const other=currentTeamForEvent(t.event_id,t.id);membershipAction=other?'<p class="note">You are already in '+esc(other.name)+' for this event. Leave that team before joining another.</p>':full?status('Team is full'):button('Request to join','request-join',t.id,'primary');}
  body='<div class="stack">'+section(t.name,'<p>'+esc(t.about)+'</p><div class="inline">'+status(memberRows(t).length+'/'+t.capacity+' members')+'</div>'+people+'<div class="actions">'+membershipAction+'</div>')+(host?section('Join requests',requests||empty('No pending requests.')):'')+(approved?teamChat(t):'')+'</div>';
 }else if(groupView==='mine')body=section('My teams',data.teams.filter(t=>['approved','pending'].includes(membership(t)?.status)).map(teamCard).join('')||empty('Request to join or host a team to see it here.'));
 else if(groupView==='event')body=section(eventById(groupKey)?.title||'Event',teamList(groupKey));
 else if(groupView==='host-select')body=section('Choose an event',live().filter(e=>e.date>=today).map(e=>row(heading(e.title,dateText(e.date)+' - '+e.university),button('Host a team','host',e.id))).join('')||empty('No upcoming events are available for team hosting.'));
 else if(groupView==='host')body=section('Host a team',hostForm(groupKey));
 else body='<div class="toolbar"><select id="team-filter" aria-label="Event category">'+opts([['','All categories'],...categories],categoryFilter)+'</select>'+button('Clear filter','clear-team')+'</div>'+live().filter(e=>!categoryFilter||e.category===categoryFilter).sort(byDate).map(e=>{const n=data.teams.filter(t=>t.event_id===e.id&&memberRows(t).length<t.capacity).length;return row(heading(e.title,n+' recruiting '+(n===1?'team':'teams')+' - '+e.university),button('Find a team','event-teams',e.id))}).join('');
 main.innerHTML=(groupView?button('&lsaquo;','teams-back','','back-btn','aria-label="Back to team sections"'):'')+pageTitle('Find a Teammate','Find a team for a campus event.')+'<div class="stack">'+(groupView?'':navs)+body+'</div>';
}
function hostForm(id){return actionForm('host','<input type="hidden" name="event" value="'+esc(id)+'">'+field('Team name',input('name','','required maxlength="60"'))+field('Maximum members',input('capacity',3,'type="number" required min="2" max="20"'))+field('Skills needed',input('skills'))+field('About the team','<textarea name="about" required maxlength="500"></textarea>'),'Publish team')}
function messages(id,eventId=''){
 const p=person(id);
 if(!p)return;
 const thread=data.messages.filter(m=>m.sender_id===id||m.recipient_id===id);
 const event=eventById(eventId);
 const subject=event?'<p>About '+esc(event.title)+'</p>':'';
 const composer=field('Message','<textarea required maxlength="'+(event?800:1000)+'" name="body"></textarea>');
 showDialog('Messages · '+p.name,subject+thread.map(m=>row(heading(person(m.sender_id)?.name,m.body))).join('')
  +actionForm(event?'message-organiser':'message',composer,'Send',event?.id||id));
}
function notificationsContent(){if(data.me.role==='admin')return section('Updates',empty('No administrator requests are available.'));const senders=[...new Set(data.messages.map(m=>m.sender_id===data.me.id?m.recipient_id:m.sender_id))];return section('Updates',data.notes.map(x=>row(heading(x.message,x.created_at+' UTC'))).join('')||empty('No notifications yet.'))+section('Inbox',senders.map(id=>button(esc(person(id)?.name),'message',id)).join('')||empty('No messages yet.'))}
function adminProposalsPage(){
 const proposals=state.events.filter(e=>!adminFilter||e.status===adminFilter).sort(byDate).map(e=>{
  const subtitle=[person(e.owner)?.name,dateText(e.date),e.university].filter(Boolean).join(' - ');
  const edit=['Published','Approved'].includes(e.status)?button('Edit event','proposal',e.id):'';
  return row(heading(e.title,subtitle)+status(e.status),button('Review details','review',e.id)+edit+button('Delete event','delete-event',e.id));
 }).join('');
 main.innerHTML=pageTitle('Events and Proposals','Review proposals and manage published events.')+'<div class="stack"><div class="toolbar"><select id="admin-filter" aria-label="Event status">'+opts([['','All statuses'],'Submitted','Needs amendments','Published','Rejected'],adminFilter)+'</select>'+button('Clear filter','clear-admin')+'</div>'+section('Events',proposals||empty('No events match this status.'))+'</div>';
}
function adminTeamsPage(){
 if(groupView==='group'){
  const t=data.teams.find(team=>team.id===groupKey);if(!t||eventById(t.event_id)?.date<today){main.innerHTML=empty('Team unavailable.');return}
  const event=eventById(t.event_id),people=memberRows(t).map(m=>row(heading(person(m.user_id)?.name,m.user_id===t.host_id?'Host':'Member'),button('View profile','public-profile',m.user_id))).join('');
  main.innerHTML=button('&lsaquo;','teams-back','','back-btn','aria-label="Back to team list"')+pageTitle('List of Teams',event?.title||'Team details')+'<div class="stack">'+section(t.name,'<p>'+esc(t.about)+'</p><div class="inline">'+status(memberRows(t).length+'/'+t.capacity+' members')+'</div>'+people+(!people?empty('No team members are listed.'):'') )+'</div>';
  return;
 }
 const rows=data.teams.filter(t=>eventById(t.event_id)?.date>=today).map(t=>{const event=eventById(t.event_id);return row(heading(t.name,[event?.title,person(t.host_id)?.name,dateText(event?.date)].filter(Boolean).join(' - '))+status(memberRows(t).length+'/'+t.capacity+' members'),button('View team','group',t.id))}).join('');
 main.innerHTML=pageTitle('List of Teams','View student-hosted teams for current events.')+section('Teams',rows||empty('No teams are available for current events.'));
}
function manageUsersPage(){
 const users=data.profiles.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=>row(heading(p.name,[p.email,p.university].filter(Boolean).join(' - '))+status(p.role||'student'),button('Configure user','edit-profile',p.id))).join('');
 main.innerHTML=pageTitle('Manage User','Manage user profiles and account roles.')+section('Users',users||empty('No users are available.'));
}
function adminPage(){adminProposalsPage()}

function teamRoute(view,id=''){if(view==='group'){teamParentView=groupView;teamParentKey=groupKey}resetTab('teams');groupView=view;groupKey=id;render()}
const actions={
 close:()=>dialog.close(),drawer:()=>{
  if(document.body.classList.contains('drawer-open')){closeDrawer();return}
  setDrawer(true);document.querySelector('.drawer-dismiss').focus();
 },'drawer-close':closeDrawer,
 settings:()=>{closeDrawer();showDialog('Settings',settingsContent())},
 theme:async id=>{await mutate('theme',{theme:id});data.me.theme=id;applyTheme(id);showDialog('Settings',settingsContent())},
 motion:()=>{if(window.Motion){Motion.toggleReduced();actions.settings()}},
 'admin-view':id=>resetTab(id),admin:()=>resetTab('admin'),'my-profile':()=>resetTab('profile'),
 'open-profile':()=>resetTab(data.me.role==='admin'?'account':'profile'),'teams-back':()=>{if(groupView==='group'&&teamParentView){groupView=teamParentView;groupKey=teamParentKey}else{groupView='';groupKey=''}render();window.scrollTo(0,0)},
 'hero-scroll':id=>document.getElementById(id)?.scrollIntoView({block:'start'}),spotlight:(id,trigger)=>window.Motion?.openEvent(id,trigger),print:()=>window.print(),
 notifications:async()=>{if(data.me.role==='admin')return;showDialog('Notifications',notificationsContent());await mutate('read');render()},
 filters:showFilters,clear:()=>{filters={search:'',state:'',university:'',category:'',when:''};if(dialog.open)dialog.close();render()},
 'map-mode':()=>{listMode=!listMode;render()},campus:id=>{campusCode=id;render()},details:id=>{location.href='?event='+encodeURIComponent(id)+'#event'},
 'clear-calendar':()=>{Object.assign(calendar,{category:'',university:'',mine:false});render()},
 'calendar-mode':id=>{calendar.mode=id;render()},'calendar-today':()=>{calendar.day=today;render()},'calendar-step':id=>{if(calendar.mode==='Month'){const d=new Date(calendar.day.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+Number(id));calendar.day=d.toISOString().slice(0,10)}else calendar.day=offset(calendar.day,Number(id)*(calendar.mode==='Week'?7:1));render()},
 external:id=>{
  const e=eventById(id);
  if(!registrationOpen(e)){render();toast('Registration is closed.');return}
  showDialog('Go to that website?', '<p>Register with the event organiser at '+esc(new URL(e.formUrl).hostname)+'.</p><div class="actions">'+button('Cancel','close')+'<a class="btn primary" data-registration-link target="_blank" rel="noopener noreferrer" href="'+esc(e.formUrl)+'">Continue to registration</a></div>');
 },
 register:id=>{
  if(!registrationOpen(eventById(id))){render();toast('Registration is closed.');return}
  showDialog('Confirm registration',actionForm('register','<p>Confirm you registered through the organiser’s form. The organiser can see your confirmation.</p>','Confirm',id));
 },
 'message-organiser':id=>{
  const event=eventById(id);
  if(canMessageOrganiser(event))messages(event.owner,event.id);
 },
 track:async id=>{await mutate('track',{id});render();toast('Saved to My Events.')},
 untrack:id=>showDialog('Remove from My Events?',actionForm('untrack','<p>This removes your participation and achievement record for this event.</p>','Remove entry',id)),
 'history-tab':id=>{historyTab=id;render()},attendance:id=>showDialog('Record attendance',actionForm('attendance',field('Attendance','<select name="status">'+opts(['Attended','Not attended'],myParticipation().find(p=>p.event_id===id)?.attendance_status)+'</select>'),'Save attendance',id)),
 achievement:id=>showDialog('Add achievement',actionForm('achievement',field('Achievement or result',input('result','','required placeholder="Winner, finalist, runner-up…"'))+field('Certificate (PDF, JPEG or PNG, up to 4 MB)','<input type="file" required name="proof" accept="application/pdf,image/png,image/jpeg">'),'Submit for verification',id)),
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
 'delete-user':id=>{
  const p=person(id);
  if(data.me.role!=='admin'||!p||id===data.me.id)return;
  showDialog('Delete user?',actionForm('delete-user','<p>Permanently delete '+esc(p.name)+' and remove their access?</p>'
   +button('Back to user settings','edit-profile',id),'Delete user',id));
 },
 group:id=>teamRoute('group',id),mine:()=>teamRoute('mine'),'teams-home':()=>teamRoute(''),'event-teams':id=>teamRoute('event',id),
 'clear-team':()=>{categoryFilter='';render()},host:id=>{if(data.me.role==='admin'){toast('Administrators cannot host teams.');return}teamRoute(id?'host':'host-select',id||'')},message:id=>messages(id),
 'request-join':id=>{const t=data.teams.find(team=>team.id===id);if(t)showDialog('Request to join '+t.name,actionForm('join',field('Message to host (optional)','<textarea name="body" maxlength="850" placeholder="Tell the host why you would like to join"></textarea>'),'Send request',id))},
 leave:async id=>{await mutate('leave',{id});render()},
 'accept-member':async user=>{await mutate('approve',{id:groupKey,user});render()},'decline-member':async user=>{await mutate('reject',{id:groupKey,user});render()},
 proposal:proposalForm,'clear-admin':()=>{adminFilter='';render()},
 'extend-proposal-session':async (_id,control)=>{
  const form=control.closest('form');
  watchProposalSession(form,await extendProposalSession(form.dataset.proposalUser));
 },
 'delete-event':id=>showDialog('Delete event?',actionForm('delete-event','<p>This removes the event from Discover, Calendar and saved events.</p>','Delete event',id)),
 review:id=>{
  const e=eventById(id);
  if(!e)return;
  const rows=[
    ['Organiser',e.organiser_name||person(e.owner)?.name],['Association',e.association],['Campus',campus(e.university)?.[1]],
    ['Category',e.category],['Venue',e.venue],
    ['Starts',e.starts?new Date(e.starts).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):''],
    ['Ends',e.ends?new Date(e.ends).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):''],
    ['Eligibility',e.eligibility],['Organiser contact',e.contact],
    ['Fee','RM '+(e.fee||0)],['Capacity',e.capacity]
  ];
  const facts='<dl class="review-facts">'+rows.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value||'Not provided')+'</dd></div>').join('')+'</dl>';
  const poster=e.qrKey?programmePosterFigure(e,'review-poster')
   :'<div class="review-empty"><h4>Programme Poster</h4><p class="note">No programme poster was submitted.</p></div>';
  const registration=e.formUrl&&/^https:\/\//i.test(e.formUrl)
   ?'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(e.formUrl)+'">Open registration URL</a>'
   :'<p class="note">No external registration URL was submitted.</p>';
  const proposal=e.fileKey
   ?'<div class="review-file"><h4>Proposal document</h4><p class="note">'+esc(e.paper||'Review the submitted document.')+'</p><div class="actions"><a class="btn" target="_blank" rel="noopener" href="'+fileHref(e.fileKey)+'?inline=true">Open document</a><a class="btn" href="'+fileHref(e.fileKey)+'">Download</a></div></div>'
   :'<div class="review-file"><h4>Proposal document</h4><p class="note">No proposal document was submitted.</p></div>';
  const history=(e.history||[]).length
   ?'<ol class="review-history">'+e.history.map(h=>'<li><div><strong>'+esc(h.action)+'</strong><time>'+esc(h.at?new Date(h.at).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):'')+'</time></div>'+(h.actor?'<p class="note">'+esc(h.actor)+'</p>':'')+(h.reason?'<p>'+esc(h.reason)+'</p>':'')+'</li>').join('')+'</ol>'
   :'<p class="note">No review history yet.</p>';
  const reviewable=['Submitted','Needs amendments'].includes(e.status);
  showDialog('Proposal review','<div class="proposal-review">'
   +'<header class="review-hero"><div><p class="review-eyebrow">EVENT PROPOSAL</p><h3>'+esc(e.title)+'</h3><p class="note">'+esc([e.category,campus(e.university)?.[1]].filter(Boolean).join(' - '))+'</p></div>'+status(e.status)+'</header>'
   +'<section class="review-section"><h3>Event description</h3><p>'+esc(e.description||'No description was provided.')+'</p></section>'
   +'<section class="review-section"><h3>Event details</h3>'+facts+'</section>'
   +'<section class="review-section"><h3>Registration and documents</h3><div class="review-registration"><div class="review-resources">'+registration+proposal+'</div>'+poster+'</div></section>'
   +'<section class="review-section"><h3>Review history</h3>'+history+'</section>'
   +(reviewable?'<div class="review-actions">'+button('Approve and publish','approve-proposal',id,'primary')+button('Request amendments','request-amendments',id)+button('Decline','decline-proposal',id)+'</div>':'')
   +'</div>');
  dialog.classList.add('proposal-review-dialog');
 },
 'approve-proposal':id=>showDialog('Approve proposal',actionForm('decision','<input type="hidden" name="status" value="Published">','Approve and publish',id)),
 'request-amendments':id=>showDialog('Request amendments',actionForm('decision','<input type="hidden" name="status" value="Needs amendments">'+field('Changes required','<textarea name="reason" required maxlength="400"></textarea>'),'Send request',id)),
 'decline-proposal':id=>showDialog('Decline proposal',actionForm('decision','<input type="hidden" name="status" value="Rejected">'+field('Reason',input('reason','','required maxlength="400"')),'Decline',id))
};
document.addEventListener('click',async ev=>{const n=ev.target.closest('[data-nav]');if(n){ev.preventDefault();closeDrawer();resetTab(n.dataset.nav);return}const b=ev.target.closest('[data-action]');if(!b||b.disabled)return;const fn=actions[b.dataset.action];if(!fn)return;b.disabled=true;try{await fn(b.dataset.id,b)}catch(e){toast(e.message)}finally{b.disabled=false}});
document.addEventListener('keydown',ev=>{
 if(activeGuide){
  if(ev.key==='Escape'){ev.preventDefault();finishGuide();return}
  if(ev.key==='Tab'){
   const focusable=[...activeGuide.layer.querySelectorAll('.guide-card button:not([disabled])')],first=focusable[0],last=focusable.at(-1);
   if(ev.shiftKey&&document.activeElement===first){ev.preventDefault();last.focus()}
   else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first.focus()}
  }
  return;
 }
 if(ev.key==='Escape'&&document.body.classList.contains('drawer-open'))closeDrawer();
});
window.addEventListener('resize',positionGuide,{passive:true});
document.addEventListener('change',ev=>{const t=ev.target;if(t.name==='state'&&dialog.open){const u=t.form.elements.university;u.innerHTML=opts([['','All universities'],...campuses.filter(c=>!t.value||c[2]===t.value).map(c=>[c[0],c[1]])],'');return}
 if(t.dataset.cal)calendar[t.dataset.cal]=t.type==='checkbox'?t.checked:t.value;else if(t.id==='team-filter')categoryFilter=t.value;else if(t.id==='admin-filter')adminFilter=t.value;else return;render()});
document.addEventListener('input',ev=>{if(ev.target.id==='event-search'){filters.search=ev.target.value;const pos=ev.target.selectionStart;render();const s=document.getElementById('event-search');s.focus();s.setSelectionRange(pos,pos)}});
document.addEventListener('submit',async ev=>{const f=ev.target,op=f.dataset.op||(f.dataset.form==='proposal'?'post':'');if(!op)return;ev.preventDefault();const submit=f.querySelector('button:not([type]),[type=submit]');if(submit.disabled)return;submit.disabled=true;const b=Object.fromEntries(new FormData(f));b.id=f.dataset.id||'';
 let keepProposalOpen=false;
 try{if(op==='filters'){Object.assign(filters,b);if(b.university)campusCode=b.university;else if(b.state)campusCode=campuses.find(c=>c[2]===b.state)[0];dialog.close();render();return}
 if(op==='profile'||op==='profile-photo'){b.avatar_url=await upload(b.photo,'avatar');delete b.photo}
 if(op==='achievement'){b.certificate=await upload(b.proof,'certificate');delete b.proof}
 if(op==='post'){
  checkUploadSize(b.qr,'qr');
  checkUploadSize(b.paper,'paper');
  if(f.dataset.proposalUser)watchProposalSession(f,await extendProposalSession(f.dataset.proposalUser));
  b.qrKey=await upload(b.qr,'qr');b.fileKey=await upload(b.paper,'paper');b.paper=b.paper.name;delete b.qr;
 }
 if(op==='message')b.recipient=b.id;
 const result=await mutate(op,b);const keepOpen=f.dataset.form==='proposal'&&op==='post';if(dialog.open&&!keepOpen)dialog.close();render();
 if(op==='delete-user')toast('User deleted.');
 if(op==='delete-event')toast('Event removed from Discover and Calendar.');
 if(op==='message-organiser'){
  messages(result.recipient,b.id);
  if(!result.warning)toast('Message sent to the organiser.');
 }
 if(op==='profile-photo')toast('Profile photo updated.');if(op==='register')toast(result.status==='Waitlisted'?'The event is full. You are on the waitlist.':'Registration recorded in My Events.');if(op==='profile'&&data.me.role!=='admin')actions['public-profile'](b.id);if(op==='profile'&&data.me.role==='admin')toast('User updated.');if(op==='host')teamRoute('group',result.id);if(op==='join'){if(groupView==='group'&&groupKey===b.id)render();else teamRoute('group',b.id);toast('Your team request was sent.')}if(op==='team-message')toast('Message sent to your team.');if(op==='message')messages(b.recipient);if(op==='post'){
  const message=data.me.role==='admin'?'Event saved.':'Proposal submitted. See My Organized Programs for its review status.';
  toast(message);
  if(keepOpen){const status=f.querySelector('[data-error]');if(status){status.setAttribute('role','status');status.textContent=message+' You can close this form when finished.'}submit.textContent=data.me.role==='admin'?'Saved':'Submitted';keepProposalOpen=true}
 }
 }catch(e){const err=f.querySelector('[data-error]');if(err)err.textContent=e.message;else toast(e.message)}finally{submit.disabled=keepProposalOpen}});
window.addEventListener('hashchange',()=>{closeDrawer();render()});
window.addEventListener('popstate',()=>{closeDrawer();render()});
const skeletonShape=kind=>'<div class="skeleton-shape '+kind+'"></div>';
const skeletonIntro=(withCount=false)=>'<div class="sk-intro"><div class="sk-intro-copy">'+skeletonShape('sk-title')+skeletonShape('sk-copy')+'</div>'+(withCount?skeletonShape('sk-countbox'):'')+'</div>';
const skeletonToolbar=()=>'<div class="sk-toolbar">'+skeletonShape('sk-control')+skeletonShape('sk-control')+skeletonShape('sk-control wide')+skeletonShape('sk-control search')+'</div>';
const skeletonRows=(count=4)=>'<div class="sk-list">'+Array.from({length:count},()=>'<div class="sk-list-row skeleton-shape"><div class="skeleton-shape sk-avatar"></div><div class="sk-list-lines">'+skeletonShape('sk-copy')+skeletonShape('sk-copy short')+'</div><div class="skeleton-shape sk-list-action"></div></div>').join('')+'</div>';
const skeletonCards=(count=3)=>'<div class="sk-event-grid">'+Array.from({length:count},()=>'<article class="sk-event-card"><div class="skeleton-shape sk-event-poster"></div><div class="sk-card-body">'+skeletonShape('sk-title')+skeletonShape('sk-copy')+skeletonShape('sk-copy short')+'</div></article>').join('')+'</div>';
function loadingSkeleton(){
 const page=route();let body='';
 if(page==='calendar')body=skeletonIntro()+skeletonToolbar()+'<div class="sk-calendar-grid">'+Array.from({length:49},(_,i)=>skeletonShape(i<7?'sk-weekday':'sk-day')).join('')+'</div>';
 else if(page==='event')body=skeletonIntro()+'<div class="sk-toolbar">'+skeletonShape('sk-control')+skeletonShape('sk-control')+'</div><div class="skeleton-shape sk-profile-panel"></div>';
 else if(page==='teams')body=skeletonIntro()+skeletonToolbar()+skeletonRows(4);
 else if(page==='registrations'||page==='admin')body=skeletonIntro()+skeletonToolbar()+skeletonRows(4);
 else if(page==='profile')body=skeletonIntro()+skeletonToolbar()+'<div class="skeleton-shape sk-profile-panel"></div>'+skeletonRows(2);
 else body=skeletonIntro(true)+'<div class="sk-stats">'+Array.from({length:4},()=>skeletonShape('sk-stat')).join('')+'</div>'+skeletonToolbar()+skeletonShape('sk-map-panel')+skeletonCards(3);
 main.setAttribute('aria-busy','true');
 main.innerHTML='<div class="loading-state" role="status" aria-live="polite"><span class="visually-hidden">Loading page content…</span><div class="skeleton-page" aria-hidden="true">'+body+'</div></div>';
}
async function boot(){loadingSkeleton();try{await refresh()}catch(e){main.removeAttribute('aria-busy');main.innerHTML='<section class="panel stack"><h1>Eventually.</h1><p>'+esc(e.message)+'</p><a class="btn" href="/login" target="_top">Sign in</a><button class="btn" id="retry">Try again</button></section>';document.querySelector('#retry').onclick=boot}}
boot();
async function syncVisible(){const notificationsOpen=dialog.open&&dialog.querySelector('#dialog-title')?.textContent==='Notifications';if(!data||document.hidden||(dialog.open&&!notificationsOpen)||document.activeElement?.matches('input,select,textarea'))return;try{const old=JSON.stringify(data);await refresh(false);if(old!==JSON.stringify(data)){render();if(notificationsOpen)showDialog('Notifications',notificationsContent())}}catch{/* Retain the last loaded view until the next request. */}}
window.addEventListener('focus',syncVisible);
document.addEventListener('visibilitychange',syncVisible);
setInterval(syncVisible,15000);
