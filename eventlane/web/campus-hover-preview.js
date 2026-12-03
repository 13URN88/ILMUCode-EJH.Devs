function installCampusPreview(initial){
  const shell=main.querySelector('.map-shell');
  const stage=main.querySelector('.map-stage')||shell;
  const tip=document.createElement('div');
  tip.className='campus-tip';
  tip.hidden=true;
  stage.append(tip);
  let timer=null,current=null;
  function stopTimer(){if(timer){clearInterval(timer);timer=null;}}
  function render(code,anchor,index){
    const events=live().filter(e=>e.university===code).sort(byDate);
    const e=events[index];
    tip.innerHTML='<div class="tip-head"><strong>'+esc(campus(code)[1])+'</strong><small>'+(index+1)+' / '+events.length+' upcoming '+(events.length===1?'event':'events')+'</small></div>'
      +(e?'<div class="tip-stage"><button class="tip-arrow" data-tip-dir="-1" aria-label="Previous event">‹</button>'
        +'<a class="poster" style="--poster:'+colors[e.category]+'" href="?event='+encodeURIComponent(e.id)+'#event"><strong>'+esc(e.title)+'</strong></a>'
        +'<button class="tip-arrow" data-tip-dir="1" aria-label="Next event">›</button></div>'
        +'<div class="tip-info"><strong>'+esc(e.title)+'</strong><small>'+dateText(e.date)+' · '+esc(e.time)+' MYT</small><small>'+esc(e.venue)+' · '+esc(campus(code)[2])+'</small><a class="tip-register" href="?event='+encodeURIComponent(e.id)+'#event">Register ›</a></div>'
        :'<small class="empty-tip">No upcoming events.</small>');
    tip.querySelectorAll('[data-tip-dir]').forEach(btn=>btn.onclick=()=>{keep();step(Number(btn.dataset.tipDir));});
  }
  function startTimer(code,anchor){
    stopTimer();
    timer=setInterval(()=>step(1),3500);
  }
  function step(dir){
    if(!current)return;
    const events=live().filter(e=>e.university===current.code).length;
    if(events<2)return;
    current.index=(current.index+dir+events)%events;
    render(current.code,current.anchor,current.index);
  }
  function show(code,anchor){
    stopTimer();
    current={code,anchor,index:0};
    render(code,anchor,0);
    tip.hidden=false;
    const stageWidth=stage.clientWidth;
    tip.classList.toggle('tip-left',anchor[0]+290>stageWidth);
    tip.style.setProperty('--tip-x',anchor[0]+'px');
    tip.style.setProperty('--tip-y',anchor[1]+'px');
    startTimer(code,anchor);
  }
  let hideTimer;
  const hide=()=>{clearTimeout(hideTimer);hideTimer=setTimeout(()=>{tip.hidden=true;stopTimer();current=null;},150);};
  const keep=()=>clearTimeout(hideTimer);
  for(const type of ['pointerover','focusin'])shell.addEventListener(type,ev=>{
    const pin=ev.target.closest('[data-campus],[data-action="campus"],.campus-tip');
    if(!pin)return;
    keep();
    if(pin.classList&&pin.classList.contains('campus-tip'))return;
    const code=pin.dataset.campus||pin.dataset.id;
    const mapPin=stage.querySelector('.pins [data-campus="'+code+'"]');
    if(!mapPin||!code)return;
    show(code,[mapPin.offsetLeft,mapPin.offsetTop]);
  });
  for(const type of ['pointerout','focusout'])shell.addEventListener(type,ev=>{
    const from=ev.target.closest&&ev.target.closest('[data-campus],.campus-tip');
    const next=ev.relatedTarget&&shell.contains(ev.relatedTarget)?ev.relatedTarget.closest('[data-campus],[data-action="campus"],.campus-tip'):null;
    if(from&&!next)hide();
  });
}
