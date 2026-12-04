// Server mutation helper: shows busy controls, supports optimistic updates,
// and applies the server result without reloading every collection.
let pendingChange = false;
let savingAction = null;
function isActionSaving(action,id){
  return savingAction?.action===action&&savingAction.id===String(id??'');
}
function setControlBusy(control,busy){
  if(!control)return;
  if(busy){
    if(control.dataset.saving==='true')return;
    control.dataset.saving='true';
    control.dataset.wasDisabled=String(control.disabled);
    control.disabled=true;
    control.setAttribute('aria-busy','true');
    control.classList.add('is-saving');
    if(control.tagName==='BUTTON'){
      control.dataset.savingContent=control.innerHTML;
      control.innerHTML='<span class="button-spinner" aria-hidden="true"></span>'+control.dataset.savingContent;
    }
    return;
  }
  if(control.dataset.saving!=='true')return;
  if(control.tagName==='BUTTON')control.innerHTML=control.dataset.savingContent||control.innerHTML;
  control.disabled=control.dataset.wasDisabled==='true';
  control.removeAttribute('aria-busy');
  control.classList.remove('is-saving');
  delete control.dataset.saving;
  delete control.dataset.wasDisabled;
  delete control.dataset.savingContent;
}
async function applyDecision(path, payload, commit, optimistic = {}) {
  if (pendingChange) return;
  pendingChange = true;
  const control=optimistic.control||optimistic.button;
  if(optimistic.action)savingAction={action:optimistic.action,id:String(optimistic.id??'')};
  setControlBusy(control,true);
  const finishSaving=()=>{
    savingAction=null;
    setControlBusy(control,false);
  };
  try {
    optimistic.apply?.();
    const result = await api(path, payload);
    finishSaving();
    commit(result);
  } catch (error) {
    finishSaving();
    optimistic.rollback?.(error);
    toast(error.message || 'Could not complete the change.');
  } finally {
    pendingChange = false;
  }
}
function toAppState(data){
  const events = data.events.map(event=>({
    ...event,
    history: event.history || []
  }));
  return {
    events,
    registrations: data.registrations || {},
    saved: data.saved || [],
    roadmap: data.roadmap || null,
    profile: data.profile,
    notes: (data.notes || []).map(note=>({message:note.message,at:note.at})),
    invites: Object.keys(data.invites || {})
  };
}
