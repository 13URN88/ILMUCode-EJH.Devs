// Serialize writes within this tab and discard stale responses after cross-tab edits.
let pendingChange = false;
async function applyDecision(path, payload, commit) {
  if (pendingChange) return;
  const before = JSON.stringify(state);
  const account = role;
  pendingChange = true;
  try {
    const response = await fetch('/api/' + path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) {
      toast(typeof result.detail === 'string' ? result.detail : 'Check the submitted values.');
      return;
    }
    if (role !== account || JSON.stringify(state) !== before) {
      toast('Your workspace changed. Please try again.');
      return;
    }
    commit(result);
  } catch {
    toast('Could not complete the change. Check the local Python server and try again.');
  } finally {
    pendingChange = false;
  }
}
