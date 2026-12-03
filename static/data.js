const colors = {'Technology':'#5939a4','Career':'#145e64','Culture':'#863f68','Community':'#3b583e','Sports':'#824d2a','Research':'#3c4f80'};
const dateFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'});
const displayDate = new Intl.DateTimeFormat('en-MY',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const today = dateFormat.format(new Date());
function offset(day, amount) {
  const date = new Date(day+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}
const dateText = day => displayDate.format(new Date(day+'T12:00:00Z'));
const campus = code => campuses.find(item=>item[0]===code);
