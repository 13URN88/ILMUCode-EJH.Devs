// Team screens. Hosted-team records stay in this browser (localStorage) because
// the database schema has no team-hosting table; membership rules are validated
// by the Python server before any change is applied.
function eventLink(event,tab='details',label='Register for event'){
  return button(label,'event-page',event.id,'compact','data-tab="'+esc(tab)+'"');
}
function eventPage(id){
  const e=eventById(id);
  if(e?.status!=='Published'){main.innerHTML=empty('Event unavailable.');return;}
  const tab=new URLSearchParams(location.search).get('tab')||'details';
  const tabs=['details','teams','schedule'].map(k=>'<a class="btn '+(tab===k?'primary':'')+'" href="?event='+encodeURIComponent(id)+'&tab='+k+'#event">'+k[0].toUpperCase()+k.slice(1)+'</a>').join('');
  let body='';
  if(tab==='teams'){teamScreen('event',id);return;}else if(tab==='schedule')body='<section class="panel"><h2>Event schedule</h2><p>'+dateText(e.date)+' · '+esc(e.time)+' MYT</p><p>'+esc(e.venue)+'</p></section>';
  else{
    const registered=state.registrations[id];const google=new URL('https://calendar.google.com/calendar/render');google.search=new URLSearchParams({action:'TEMPLATE',text:e.title,location:e.venue,dates:e.date.replaceAll('-','')+'/'+offset(e.date,1).replaceAll('-',''),details:'Starts at '+e.time+' MYT'}).toString();
    body='<section class="panel stack"><h2>About the event</h2><p>'+esc(e.description)+'</p><p>'+esc(e.association)+' · '+esc(e.venue)+' · '+esc(e.time)+' MYT</p><p>'+esc(e.eligibility)+' · '+available(e)+' seats available</p>'+eventLink(e,'teams','Find teammate')+'<h3>Organiser registration</h3>'+(e.formUrl?'<a class="btn" href="'+esc(e.formUrl)+'" target="_blank" rel="noopener">Open Google Form</a><img id="qr-image" width="160" alt="Organiser registration QR code">':'<p class="note">No organiser form recorded for this event.</p>')+(registered?status(registered):'')+(e.deadline>=today?button(registered?'Cancel registration':available(e)?'Confirm Eventlane registration':'Join waitlist','registration',id,'primary'):'')+(registered==='Registered'?'<a class="btn" target="_blank" href="'+esc(google.href)+'">Add to Google Calendar</a>':'')+'</section>';
  }
  main.innerHTML=pageTitle(esc(e.title),esc(e.university)+' · '+dateText(e.date))+'<nav class="inline">'+tabs+'</nav><br>'+body;
  const img=main.querySelector('#qr-image');
  if(img&&e.qrHref)img.src=e.qrHref;
}
function teamRecords(){
  const teams=state.teams ||= [];
  const seeded=published().filter(e=>e.date>=today).slice(0,5).map((e,index)=>({
    id:'seed-'+e.id,
    event:e.id,
    name:(e.organiser?e.organiser.split(/\s+/)[0]:'Team')+' Crew',
    people:e.organiser?[e.organiser]:[],
    capacity:Math.max(2,Math.min(6,Math.ceil(e.capacity/8))),
    skills:['UI/UX','Backend','Frontend'].slice(0,(index%3)+1).join(', '),
    about:'Team for '+e.title+'.',
    policy:index%2?'request':'open',
    occupied:1
  }));
  for(const seed of seeded){
    let t=teams.find(x=>x.id===seed.id);
    if(!t)teams.push({...seed});
  }
  return teams;
}
const size=t=>t.occupied+Number(Boolean(t.member));
const members=t=>[...(t.people||Array.from({length:t.occupied},(_,i)=>'Member '+(i+1))),...(t.member?[state.profile.name]:[])];
const initials=n=>n.trim().split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
const hostName=t=>t.host?state.profile.name:members(t)[0]||'Student host';
const teamButton=(label,view,id='',cl='')=>'<button type="button" class="tm-btn '+cl+'" data-tv="'+view+'" data-key="'+esc(id)+'">'+esc(label)+'</button>';
function capacityBar(t){
 const n=size(t);
 return '<progress aria-label="Team capacity" max="'+t.capacity+'" value="'+n+'"></progress><div class="tm-crew">'+members(t).slice(0,3).map(x=>'<b>'+esc(initials(x))+'</b>').join('')+Array.from({length:Math.min(2,t.capacity-n)},()=>'<b class="vacant">+</b>').join('')+'<small>'+n+'/'+t.capacity+' team '+(n===t.capacity?'full':'so far')+'</small></div>';
}
function teamDistance(t){
  const event=eventById(t.event);
  const from=campus(state.profile.university),to=event&&campus(event.university);
  if(!from||!to)return '';
  const [lng1,lat1]=from.slice(3),[lng2,lat2]=to.slice(3);
  const R=6371,rad=d=>d*Math.PI/180;
  const dLat=rad(lat2-lat1),dLng=rad(lng2-lng1);
  const a=Math.sin(dLat/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dLng/2)**2;
  const km=Math.round(2*R*Math.asin(Math.sqrt(a)));
  return from[0]===to[0]?'Same campus · '+to[2]:km+' km from your campus · '+to[2];
}
function teamCard(t){
 return '<article class="tm-card">'+teamButton(t.name,'detail',t.id,'title')+'<small>Hosted by '+esc(hostName(t))+' · '+esc(t.skills)+'</small>'+(t.distance===undefined?'<small class="tm-dist">'+esc(teamDistance(t))+'</small>':'')+(t.distance||'')+capacityBar(t)+teamButton(t.member?'View team':size(t)>=t.capacity?'Full':t.requested?'Requested':'Join','detail',t.id,'corner')+'</article>';
}
let teamFilter='All';
const family=e=>({Technology:'Hackathon',Sports:'Sports',Culture:'Creative'}[e.category]||e.category);
const openTeams=e=>teamRecords().filter(t=>t.event===e.id&&size(t)<t.capacity);
function recruiting(){
 return live().filter(e=>openTeams(e).length&&(teamFilter==='All'||family(e)===teamFilter)).map(e=>{
 const ts=openTeams(e),t=ts[0];
 return '<article class="tm-card"><span class="tm-need">NEED '+(t.capacity-size(t))+'</span><h3>'+esc(e.title)+'</h3><small>'+dateText(e.date)+' · '+esc(e.venue)+' · '+ts.length+' teams open</small>'+capacityBar(t)+teamButton('Join a team','event',e.id,'corner')+'</article>';
 }).join('')||empty('No recruiting teams in this category.');
}
function teamDirectory(){
 const q=new URLSearchParams(location.search);
 teamScreen(q.get('teamView')||'home',q.get('teamKey')||'');
}
function teamGo(view,id=''){
 const url=new URL(location.href);url.search='';url.hash='teams';url.searchParams.set('teamView',view);if(id)url.searchParams.set('teamKey',id);
 history.pushState(null,'',url);render();main.focus();window.scrollTo(0,0);
}
function teamScreen(view,id){
 const teams=teamRecords(),t=teams.find(x=>x.id===id),e=eventById(id)||eventById(t?.event);
 let body='';
 if(view==='host'){
 const events=live().sort(byDate);
 body=teamButton('‹ Cancel',e?'event':'home',e?.id,'back')+'<h1>Host a team</h1><form id="team-create" class="stack"><label>Event<select name="event">'+opts(events.map(x=>[x.id,x.title]),e?.id)+'</select></label><label>Team name<input name="name" maxlength="60" placeholder="e.g. Team ByteBandits" required></label><label>Team size needed</label><div class="tm-step">'+teamButton('−','minus')+'<input aria-label="Team size" name="capacity" type="number" min="2" max="20" value="3" required>'+teamButton('+','plus')+'</div><fieldset><legend>Roles / skills you need</legend>'+['UI/UX','Backend','Frontend','Video','Sports','Research'].map(s=>'<label class="tm-chip"><input type="checkbox" name="skill" value="'+s+'">'+s+'</label>').join('')+'</fieldset><label>Short description<textarea required name="about" maxlength="500" placeholder="What are you building? What kind of teammates do you need?"></textarea></label><fieldset><legend>Who can join</legend><label class="tm-chip"><input type="radio" name="policy" value="open" checked>Anyone</label><label class="tm-chip"><input type="radio" name="policy" value="request">Request to join</label></fieldset><button class="tm-btn">Create team</button></form>';
 }else if(view==='detail'&&t&&e){
 body=teamButton('‹ Teams','event',e.id,'back')+'<h1>'+esc(t.name)+'</h1><p>'+esc(e.title)+' · Hosted by '+esc(hostName(t))+'</p><p class="muted">'+esc(teamDistance(t))+'</p><article class="tm-card">'+capacityBar(t)+'<small>'+(t.capacity-size(t))+' spots left</small></article><h2>Members</h2>'+members(t).map((n,i)=>'<div class="tm-person"><b>'+esc(initials(n))+'</b>'+esc(n)+(i===0?' · Host':'')+'</div>').join('')+'<h2>Looking for</h2>'+t.skills.split(/,|·/).map(s=>'<span class="tm-pill">'+esc(s.trim())+'</span>').join('')+'<h2>About</h2><p>'+esc(t.about||'Contact the host for team details.')+'</p><div class="tm-actions">'+(!t.host?teamButton('Message host','message',id,'secondary')+teamButton(t.member?'Leave team':t.requested?'Cancel request':size(t)>=t.capacity?'Full':t.policy==='request'?'Request to join':'Join this team','join',id):status('You host this team'))+'</div>';
 }else if(view==='event'&&e){
 const list=teams.filter(t=>t.event===id);
 body=teamButton('‹ Discover','home','','back')+'<div class="tm-hero"><h1>'+esc(e.title)+'</h1><p>'+dateText(e.date)+' · '+esc(e.venue)+'</p></div><nav class="tm-tabs">'+['details','teams','schedule'].map(tab=>'<a class="tm-pill '+(tab==='teams'?'on':'')+'" href="?event='+encodeURIComponent(id)+'&tab='+tab+'#event">'+(tab==='teams'?'Teams ('+list.length+')':tab==='details'?'Details':'Schedule')+'</a>').join('')+'</nav><h2>Teams for this event only</h2><div class="tm-grid">'+(list.map(teamCard).join('')||empty('No teams yet.'))+'</div>'+teamButton('+ Host a team','host',id,'host');
 }else if(view==='mine'){
 body='<h1 style="margin-bottom:18px">My Teams</h1><div class="tm-grid">'+(teams.filter(t=>t.member||t.requested).map(teamCard).join('')||empty('Join or host a team to see it here.'))+'</div>';
 }else{
 body='<h1>Welcome back</h1><p>Find a team for upcoming events</p><div class="tm-tabs">'+['All','Hackathon','Sports','Creative'].map(f=>teamButton(f,'filter',f,'pill '+(teamFilter===f?'selected':''))).join('')+'</div><h2>Events looking for teammates</h2><div class="tm-grid">'+recruiting()+'</div>'+teamButton('+ Host a team','host','','host');
 }
 main.innerHTML='<section class="tm screen '+(view==='host'||view==='detail'?'narrow':'')+'"><nav class="tm-top">'+teamButton('Discover','home')+teamButton('My Teams','mine')+'</nav>'+body+'</section>';
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-tv]');
 if(!b)return;
 // Prompt for student sign-in before handling team pop-out actions.
 const inTeamPopout=typeof teamPopout!=='undefined'&&teamPopout.open&&teamPopout.contains(b);
 if(role!=='student'){
   if(inTeamPopout&&['join','host','detail'].includes(b.dataset.tv)){
     pendingEvent=popoutEventId||'';
     teamPopout.wasOpen=true;
     showDialog('Sign in to continue',loginPanel('login','event'));
   }
   return;
 }
 const v=b.dataset.tv,id=b.dataset.key;
 if(v==='minus'||v==='plus'){const input=b.form.elements.capacity;input.value=Math.max(2,Math.min(20,Number(input.value)+(v==='plus'?1:-1)));return;}
 if(v==='filter'){teamFilter=id;teamScreen('home','');return;}
 // Inside the team pop-out, team interactions stay in the pop-out.
 // (inTeamPopout was computed before the sign-in branch above.)
 const t=teamRecords().find(t=>t.id===id);
 if(v==='message'&&t){showDialog('Message '+hostName(t),'<form id="team-message" class="stack" data-key="'+esc(id)+'"><p class="note">Conversation saved in this browser.</p>'+(t.messages||[]).map(m=>'<p>'+esc(m)+'</p>').join('')+'<label>Message<textarea required maxlength="500" name="message"></textarea></label><button class="tm-btn">Send message</button></form>');return;}
 if(v==='join'&&t){
 applyDecision('teams/'+encodeURIComponent(id)+'/membership',
   {teams:teamRecords(),join:!(t.member||t.requested)}, updated=> {
     Object.assign(t,updated);
     if(inTeamPopout)showTeamPopout();
     else render();
   },{button:b});
 return;
 }
 if(inTeamPopout&&(v==='detail')&&t){renderTeamPopoutDetail(id);return;}
 if(inTeamPopout&&v==='back'){showTeamPopout();return;}
 teamGo(v,id);
});
document.addEventListener('submit',ev=>{
 const form=ev.target;if(!['team-create','team-message'].includes(form.id))return;
 if(role!=='student'){
   if(teamPopout?.open&&teamPopout.contains(form)){
     pendingEvent=popoutEventId||'';
     teamPopout.wasOpen=true;
     showDialog('Sign in to continue',loginPanel('login','event'));
   }
   return;
 }
 ev.preventDefault();const d=new FormData(form);
 const inTeamPopout=typeof teamPopout!=='undefined'&&teamPopout.open&&teamPopout.contains(form);
 if(form.id==='team-message'){const t=teamRecords().find(x=>x.id===form.dataset.key);const msg=d.get('message').trim();if(!msg)return;(t.messages||=[]).push(msg);dialog.close();toast('Message sent.');return;}
 const event=d.get('event'),skills=d.getAll('skill'),name=d.get('name').trim(),about=d.get('about').trim();
 if(!skills.length||!name||!about)return toast('Add a name, description and at least one skill.');
 const draft={event,name,skills:skills.join(', '),capacity:Number(d.get('capacity')),about,policy:d.get('policy')};
 applyDecision('teams',{teams:teamRecords(),draft},team=>{
   teamRecords().push(team);
   if(inTeamPopout)renderTeamPopoutDetail(team.id);
   else teamGo('detail',team.id);
 },{button:form.querySelector('button')});
});
window.addEventListener('popstate',()=>{if(route()==='teams')render();});
