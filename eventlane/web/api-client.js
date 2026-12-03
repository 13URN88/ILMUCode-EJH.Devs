// Server mutation helper: posts to the FastAPI backend, toasts on failure,
// and refreshes the database-backed state after each successful change.
let pendingChange = false;
async function applyDecision(path, payload, commit) {
  if (pendingChange) return;
  pendingChange = true;
  try {
    const result = await api(path, payload);
    await refreshState();
    commit(result);
  } catch (error) {
    toast(error.message || 'Could not complete the change.');
  } finally {
    pendingChange = false;
  }
}
async function refreshState(){
  const fetched = await fetchState();
  if(fetched) state = toAppState(fetched);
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
