function mountCampusHover(stage, eventsFor){
  const listeners = new AbortController();
  const signal = listeners.signal;
  const tip=document.createElement('div');
  tip.className='campus-tip';
  tip.hidden=true;
  stage.append(tip);
  let timer=null,current=null,hideTimer=null,activePin=null;
  const stopTimer=()=>{if(timer){clearInterval(timer);timer=null;}};
  // Put the popup beside the pin, kept inside the map; the little arrow still points at the pin.
  function place(){
    if(!current)return;
    const w=tip.offsetWidth,h=tip.offsetHeight,sw=stage.clientWidth,sh=stage.clientHeight;
    const [ax,ay]=current.anchor,gap=26;
    const fitsRight=ax+gap+w+8<=sw,fitsLeft=ax-gap-w>=8,stacked=!fitsRight&&!fitsLeft;
    const x=Math.max(8,Math.min(sw-w-8,fitsRight?ax+gap:fitsLeft?ax-gap-w:ax-w/2));
    const y=Math.max(8,Math.min(sh-h-8,ay-h/2));
    tip.classList.toggle('tip-left',!fitsRight&&fitsLeft);
    tip.classList.toggle('tip-stack',stacked);
    tip.style.left=x+'px';
    tip.style.top=y+'px';
    tip.style.setProperty('--arrow-y',Math.max(14,Math.min(h-14,ay-y))+'px');
  }
  function render(){
    const {code,index}=current,events=eventsFor(code),e=events[index];
    tip.innerHTML='<div class="tip-head"><strong>'+esc(campus(code)[1])+'</strong><small>'+(e?(index+1)+' / '+events.length+' upcoming '+(events.length===1?'event':'events'):'0 upcoming events')+'</small></div>'
      +(e?'<div class="tip-stage">'+(events.length>1?'<button type="button" class="tip-arrow" data-tip-dir="-1" aria-label="Previous event">‹</button>':'')
        +'<a class="poster" style="--poster:'+colors[e.category]+'" href="?event='+encodeURIComponent(e.id)+'#event"><strong>'+esc(e.title)+'</strong></a>'
        +(events.length>1?'<button type="button" class="tip-arrow" data-tip-dir="1" aria-label="Next event">›</button>':'')+'</div>'
        +'<div class="tip-info"><strong>'+esc(e.title)+'</strong><small>'+dateText(e.date)+' · '+esc(e.time)+' MYT</small><small>'+esc(e.venue)+' · '+esc(campus(code)[2])+'</small><a class="tip-register" href="?event='+encodeURIComponent(e.id)+'#event">View event</a></div>'
        :'<small class="empty-tip">No upcoming events.</small>');
    tip.querySelectorAll('[data-tip-dir]').forEach(btn=>btn.onclick=()=>{keep();const direction=btn.dataset.tipDir;step(Number(direction));tip.querySelector('[data-tip-dir="'+direction+'"]')?.focus();});
    place();
  }
  function step(dir){
    if(!current)return;
    const count=eventsFor(current.code).length;
    if(count<2)return;
    current.index=(current.index+dir+count)%count;
    render();
  }
  function show(code,anchor){
    stopTimer();
    current={code,anchor,index:0};
    tip.hidden=false;
    render();
    // Slowly cycle through a campus's events while the popup stays open.
    timer=setInterval(()=>{if(!tip.contains(document.activeElement))step(1);},3500);
  }
  const keep=()=>clearTimeout(hideTimer);
  const hideNow=()=>{clearTimeout(hideTimer);tip.hidden=true;stopTimer();current=null;};
  const hide=()=>{clearTimeout(hideTimer);hideTimer=setTimeout(hideNow,250);};
  for(const type of ['pointerover','focusin'])stage.addEventListener(type,ev=>{
    const pin=ev.target.closest('[data-campus],.campus-tip');
    if(!pin)return;
    keep();
    if(pin.classList.contains('campus-tip'))return;
    const code=pin.dataset.campus;
    const mapPin=pin;
    if(current&&current.code===code&&!tip.hidden)return;
    mapPin.removeAttribute('title');
    activePin=mapPin;
    show(code,[mapPin.offsetLeft,mapPin.offsetTop]);
  },{signal});
  for(const type of ['pointerout','focusout'])stage.addEventListener(type,ev=>{
    const from=ev.target.closest&&ev.target.closest('[data-campus],.campus-tip');
    const next=ev.relatedTarget&&stage.contains(ev.relatedTarget)?ev.relatedTarget.closest('[data-campus],.campus-tip'):null;
    if(from&&!next)hide();
  },{signal});
  // Dragging or zooming the map moves the pins, so close the popup instead of leaving it behind.
  for(const type of ['pointerdown','wheel'])stage.addEventListener(type,ev=>{if(!ev.target.closest('.campus-tip,[data-campus]'))hideNow();},{passive:true,signal});
  stage.addEventListener('keydown',ev=>{
    if(ev.key==='Escape') {
      const pin=activePin;
      const restoreFocus=tip.contains(document.activeElement);
      if(restoreFocus)pin?.focus();
      hideNow();
    }
  },{signal});
  const resize=new ResizeObserver(()=>{if(current && activePin){current.anchor=[activePin.offsetLeft,activePin.offsetTop];place();}});
  resize.observe(stage);
  return ()=>{
    listeners.abort();
    resize.disconnect();
    hideNow();
    tip.remove();
  };
}
