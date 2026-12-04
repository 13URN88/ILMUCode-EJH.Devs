// Server mutation helper: posts to the FastAPI backend and applies its result
// to local state without reloading every database-backed collection.
let pendingChange = false;
async function applyDecision(path, payload, commit) {
  if (pendingChange) return;
  pendingChange = true;
  try {
    const result = await api(path, payload);
    commit(result);
  } catch (error) {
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
