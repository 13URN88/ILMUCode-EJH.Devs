function installCampusPreview(initial){
  const panel=document.createElement('section');
  panel.className='panel stack campus-preview';
  main.querySelector('.campus-panel').append(panel);
  function show(code,index=0){
    const events=live().filter(e=>e.university===code).sort(byDate);
    const e=events[index];panel.innerHTML='<small>'+esc(campus(code)[1])+' · Gateway photo unavailable</small>'+(e?'<a class="poster" style="--poster:'+colors[e.category]+'" href="?event='+encodeURIComponent(e.id)+'#event"><strong>'+esc(e.title)+'</strong></a><div class="row"><small>'+dateText(e.date)+'</small>'+(events.length>1?'<button class="btn compact">Next poster</button>':'')+'</div>':empty('No upcoming events.'));
    const next=panel.querySelector('button');if(next)next.onclick=()=>show(code,(index+1)%events.length);
  }
  show(initial);
  const shell=main.querySelector('.map-shell');
  for(const type of ['pointerover','focusin'])shell.addEventListener(type,ev=>{const pin=ev.target.closest('[data-campus],[data-action="campus"]');if(pin)show(pin.dataset.campus||pin.dataset.id);});
}
