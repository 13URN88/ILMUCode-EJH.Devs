function mountCampusMap(stage, selected, counts, onSelect) {
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  if (!context) {
    stage.hidden = true;
    return ()=>{};
  }
  const pinLayer = stage.querySelector('.pins');
  const buttons = campuses.map(([code,name])=>{
    const pin = document.createElement('button');
    pin.type='button';pin.dataset.campus=code;
    pin.className='pin'+(selected===code?' selected':'');
    pin.textContent=counts[code]||'0';
    pin.title=name+' · '+pin.textContent+(pin.textContent==='1'?' event':' events');
    pin.setAttribute('aria-label',pin.title);
    pin.setAttribute('aria-pressed',String(selected===code));
    pin.onclick=()=>onSelect(code);
    pinLayer.append(pin);
    return pin;
  });
  let view={zoom:1,yaw:-.08,tilt:.46,dx:0,dy:0};
  let drag;
  const labels = [['PENINSULAR MALAYSIA',101.7,6.3],['SARAWAK',112.1,1.1],['SABAH',117.0,7.1],['SOUTH CHINA SEA',108.4,7.1],['INDONESIA',111.4,-2.5],['THAILAND',100.8,9.4]];
  function draw() {
    const {width,height}=stage.getBoundingClientRect();
    if(!width||!height) return;
    const dark=document.documentElement.dataset.theme==='dark';
    const dpr=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(width*dpr);
    canvas.height=Math.round(height*dpr);
    context.scale(dpr,dpr);
    const scale=Math.min(width/23,height/13)*view.zoom;
    const sin=Math.sin(view.yaw), cos=Math.cos(view.yaw);
    const project=(lng,lat,z=0)=>{
      const x=(lng-108.2)*scale,y=(3.4-lat)*scale;
      const rx=x*cos-y*sin, ry=x*sin+y*cos;
      const k=1/(1-Math.max(-.65,Math.min(.55,ry*Math.sin(view.tilt)/(height*1.7))));
      return [width*.48+view.dx+rx*k,height*.48+view.dy+(ry*Math.cos(view.tilt)-z*Math.sin(view.tilt))*k];
    };
    const gradient=context.createLinearGradient(0,0,width,height);
    gradient.addColorStop(0,dark?'#111b34':'#e6f2fc');gradient.addColorStop(.54,dark?'#16304b':'#d4e9f9');gradient.addColorStop(1,dark?'#101a34':'#eef7ff');
    context.fillStyle=gradient;context.fillRect(0,0,width,height);
    const stroke=(points,color)=>{
      context.beginPath();
      points.forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));
      context.strokeStyle=color;context.stroke();
    };
    for(let lon=88;lon<=133;lon+=2) stroke([project(lon,-18),project(lon,30)],'#7196bf20');
    for(let lat=-16;lat<=30;lat+=2) stroke([project(86,lat),project(135,lat)],'#7196bf20');
    const polygon=(points,fill,line)=>{
      context.beginPath();
      points.forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));
      context.closePath();context.fillStyle=fill;context.fill();
      if(line){context.strokeStyle=line;context.stroke();}
    };
    for(const [isMalaysia,ring] of window.geography.filter(([malaysia])=>!malaysia)){
      polygon(ring.map(([x,y])=>project(x,y)), dark?'#263752':'#e8ecea',dark?'#4b5d76':'#9caeae');
    }
    const thickness=scale*.21;
    for(const [,ring] of window.geography.filter(([malaysia])=>malaysia)){
      const base=ring.map(([x,y])=>project(x,y));
      const top=ring.map(([x,y])=>project(x,y,thickness));
      for(let i=1;i<ring.length;i++) polygon([base[i-1],base[i],top[i],top[i-1]],dark?'#463f76':'#82b9aa');
      polygon(top,dark?'#67588d':'#b0e0cf',dark?'#ad9ad6':'#4f8e81');
    }
    context.textAlign='center';
    context.font=width<500?'600 8px system-ui':'650 10px system-ui';
    for(const [name,x,y] of labels){
      const [px,py]=project(x,y);
      context.fillStyle=dark?(name==='SOUTH CHINA SEA'?'#89a4c5':'#c1c9dc'):(name==='SOUTH CHINA SEA'?'#486a8b':'#345265');
      context.fillText(name,px,py);
    }
    campuses.forEach(([code,, ,x,y],i)=>{
      const [px,py]=project(x,y,thickness);
      const nudge=code==='UM'?-20:code==='UKM'?15:code==='UTP'?16:0;
      const pyOffset=code==='UM'?-5:code==='UKM'?10:code==='UTP'?-5:0;
      context.fillStyle=dark?'#d6cbff':'#315ecb';context.beginPath();context.arc(px,py,2,0,2*Math.PI);context.fill();
      if(nudge) stroke([[px,py],[px+nudge,py+pyOffset]],dark?'#ded2ff':'#315ecb');
      const pin=buttons[i];
      pin.style.left=(px+nudge)+'px';pin.style.top=(py+pyOffset)+'px';
      pin.hidden=px<0||py<0||px>width||py>height;
    });
  }
  function zoom(factor){view.zoom=Math.max(.75,Math.min(5,view.zoom*factor));draw();}
  const controls={
    'zoom-in':()=>zoom(1.24),'zoom-out':()=>zoom(1/1.24),
    rotate:()=>{view.yaw+=Math.PI/7;draw();},
    tilt:()=>{view.tilt=view.tilt>.9?0:view.tilt+.24;draw();},
    reset:()=>{view={zoom:1,yaw:-.08,tilt:.46,dx:0,dy:0};draw();}
  };
  stage.querySelectorAll('[data-map]').forEach(button=>button.onclick=controls[button.dataset.map]);
  canvas.addEventListener('pointerdown',e=>{
    drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag) return;
    view.dx+=e.clientX-drag.x;view.dy+=e.clientY-drag.y;
    drag={x:e.clientX,y:e.clientY};draw();
  });
  canvas.addEventListener('lostpointercapture',()=>{drag=null;});
  canvas.addEventListener('keydown',e=>{
    const shifts={ArrowLeft:[-28,0],ArrowRight:[28,0],ArrowUp:[0,-28],ArrowDown:[0,28]};
    if(!shifts[e.key]) return;
    e.preventDefault();const [x,y]=shifts[e.key];view.dx+=x;view.dy+=y;draw();
  });
  const observer=new ResizeObserver(draw);
  observer.observe(stage);
  draw();
  return ()=>observer.disconnect();
}
