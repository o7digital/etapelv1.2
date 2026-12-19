const clamp = (n, min, max) => Math.min(max, Math.max(min,n));
const maximum = 8;

// Coordinates are relative to the centre of the stage. Keep the same point of
// the photo under the cursor, or under the moving midpoint of two fingertips.
export function zoomAt(view, amount, from, to = from) {
  const zoom = clamp(amount,1,maximum);
  const axis = (pos,size,viewport) => {
    const limit = Math.max(0,(size*zoom-viewport)/2);
    return clamp(to[pos] + (view[pos]-from[pos])*zoom/view.zoom,-limit,limit);
  };
  return {zoom,x:axis('x',view.width,view.stageWidth),y:axis('y',view.height,view.stageHeight)};
}

export function createPhotoViewer(icon) {
  const dialog = document.createElement('dialog');
  dialog.className = 'photo-viewer';
  dialog.setAttribute('aria-labelledby','viewer-title');
  const control = (action,label,symbol) => `<button type="button" data-viewer="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`;
  dialog.innerHTML = `<header>
    <div class="viewer-heading" aria-live="polite">
      <div><span class="viewer-context"></span><span class="viewer-count"></span></div>
      <h2 id="viewer-title"></h2>
      <span class="viewer-size"></span>
    </div>
    ${control('surface','Cambiar fondo','contrast')}
    ${control('close','Cerrar visor (Esc)','close')}
  </header>
  <div class="viewer-frame">
    <div class="viewer-stage"></div>
    <div class="viewer-status" role="status"></div>
  </div>
  ${control('prev','Foto anterior (←)','right')}
  ${control('next','Foto siguiente (→)','right')}
  <footer>
    <div class="viewer-hint">${icon('magnify')}<span>Usa la rueda para ampliar<br>y arrastra para moverte.</span></div>
    <div class="viewer-strip" role="group" aria-label="Fotografías"></div>
    <div class="viewer-tools" role="group" aria-label="Zoom">
      ${control('out','Alejar (−)','minus')}
      <output aria-label="Nivel de zoom">100 %</output>
      ${control('in','Acercar (+)','plus')}
      ${control('fit','Ajustar a la pantalla (0)','expand')}
    </div>
  </footer>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const action = key => $(`[data-viewer="${key}"]`);
  const stage = $('.viewer-stage'), strip = $('.viewer-strip'), status = $('.viewer-status');
  const origin = {x:0,y:0};
  const pointers = new Map();
  let photos=[], current=0, photo, view, gesture, lastTap;

  function paint(position, animate=false) {
    Object.assign(view,position);
    const {zoom,x,y}=view;
    stage.classList.toggle('easing',animate);
    photo.style.transform=`translate3d(${x}px,${y}px,0) scale(${zoom})`;
    $('output').textContent=Math.round(zoom*100)+' %';
    action('out').disabled=zoom<=1;
    action('fit').disabled=zoom<=1;
    action('in').disabled=zoom>=maximum;
    stage.classList.toggle('magnified',zoom>1);
  }
  function fit() {
    if (!photo?.naturalWidth || !dialog.open) return;
    const stageWidth=stage.clientWidth, stageHeight=stage.clientHeight;
    if (!stageWidth || !stageHeight) return;
    const gutter=photos.length>1 && stageWidth>680 ? 156 : 24;
    const ratio=Math.min(Math.max(1,stageWidth-gutter)/photo.naturalWidth,Math.max(1,stageHeight-16)/photo.naturalHeight);
    const width=photo.naturalWidth*ratio, height=photo.naturalHeight*ratio;
    photo.style.width=width+'px';
    photo.style.height=height+'px';
    view={width,height,stageWidth,stageHeight};
    paint({zoom:1,...origin});
  }
  function zoom(amount,point=origin,animate=true) {
    if (view) paint(zoomAt(view,amount,point),animate);
  }
  function thumbnails() {
    // Only fetch the small window around this photo, even with a large library.
    strip.replaceChildren();
    if(photos.length<2) return;
    const count=dialog.clientWidth<=700 ? 5 : 7;
    const start=clamp(current-Math.floor(count/2),0,Math.max(0,photos.length-count));
    photos.slice(start,start+count).forEach((item,i)=>{
      const thumb=document.createElement('button');
      thumb.type='button';
      thumb.dataset.index=String(start+i);
      thumb.setAttribute('aria-label',`Foto ${start+i+1} · ${item.title}`);
      thumb.setAttribute('aria-current',String(start+i===current));
      const img=new Image();
      img.alt='';
      img.src=item.src;
      thumb.append(img);
      strip.append(thumb);
    });
  }
  function select(index) {
    current=(index+photos.length)%photos.length;
    const item=photos[current], multiple=photos.length>1;
    const focusStrip=strip.contains(document.activeElement);
    $('#viewer-title').textContent=item.title;
    $('.viewer-size').textContent='';
    $('.viewer-count').textContent=multiple ? `${current+1} de ${photos.length}` : '';
    action('prev').hidden=action('next').hidden=strip.hidden=!multiple;
    for (const key of ['in','out','fit']) action(key).disabled=true;
    $('output').textContent='—';
    pointers.clear();
    gesture=lastTap=view=null;
    stage.classList.remove('magnified','dragging');
    status.innerHTML='<span class="loader" aria-label="Cargando imagen"></span>';
    const next=new Image();
    photo=next;
    next.alt=item.title;
    next.draggable=false;
    next.hidden=true;
    next.onload=()=>{
      if(photo!==next) return;
      status.replaceChildren();
      $('.viewer-size').textContent=`${next.naturalWidth} × ${next.naturalHeight} px`;
      fit();
      next.hidden=false;
    };
    next.onerror=()=>{
      if(photo===next) status.textContent='No se pudo cargar la fotografía.';
    };
    stage.replaceChildren(next);
    next.src=item.src;
    thumbnails();
    if(focusStrip) strip.querySelector('[aria-current=true]')?.focus({preventScroll:true});
  }
  const commands={
    prev:()=>select(current-1),next:()=>select(current+1),
    in:()=>zoom(view.zoom*1.5),out:()=>zoom(view.zoom/1.5),fit:()=>zoom(1),
    surface:()=>action('surface').setAttribute('aria-pressed',String(dialog.classList.toggle('light'))),
    close:()=>dialog.close()
  };
  dialog.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button) return;
    if(button.dataset.index!==undefined) select(Number(button.dataset.index));
    else commands[button.dataset.viewer]();
  });
  dialog.addEventListener('keydown',e=>{
    if(e.ctrlKey || e.altKey || e.metaKey) return;
    const keys={'+':'in','=':'in','-':'out','0':'fit',ArrowLeft:'prev',ArrowRight:'next'};
    if (e.shiftKey && view?.zoom>1 && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const x=e.key==='ArrowLeft'?80:e.key==='ArrowRight'?-80:0;
      const y=e.key==='ArrowUp'?80:e.key==='ArrowDown'?-80:0;
      paint(zoomAt(view,view.zoom,origin,{x,y}));
      return;
    }
    const key=keys[e.key];
    if(!key || action(key).disabled || action(key).hidden) return;
    e.preventDefault();
    commands[key]();
  });
  function coordinates(e) {
    const rect=stage.getBoundingClientRect();
    return {x:e.clientX-rect.left-rect.width/2,y:e.clientY-rect.top-rect.height/2};
  }
  stage.addEventListener('wheel',e=>{
    e.preventDefault();
    if(!view) return;
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
    zoom(view.zoom*Math.exp(-delta*(e.ctrlKey?0.012:0.0025)),coordinates(e),false);
  },{passive:false});

  function measure() {
    const [a,b]=pointers.values();
    if(!b) return {point:a,distance:1};
    return {point:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function startGesture(multi) {
    gesture={...measure(),view:{...view},multi,moved:false};
  }
  stage.addEventListener('pointerdown',e=>{
    if(!view || e.button!==0 || pointers.size>=2) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,coordinates(e));
    startGesture(pointers.size>1);
  });
  stage.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId) || !view) return;
    pointers.set(e.pointerId,coordinates(e));
    const {point,distance}=measure();
    if(Math.hypot(point.x-gesture.point.x,point.y-gesture.point.y)>5) gesture.moved=true;
    if(!gesture.moved && !gesture.multi) return;
    stage.classList.toggle('dragging',view.zoom>1);
    paint(zoomAt(gesture.view,gesture.view.zoom*distance/gesture.distance,gesture.point,point));
  });
  function finish(e) {
    if(!pointers.delete(e.pointerId)) return;
    if(pointers.size) {startGesture(true);return;}
    stage.classList.remove('dragging');
    if(e.type!=='pointerup' || gesture.multi) {lastTap=null;return;}
    const point=coordinates(e), dx=point.x-gesture.point.x, dy=point.y-gesture.point.y;
    if(gesture.moved || Math.hypot(dx,dy)>6) {
      lastTap=null;
      if(photos.length>1 && view.zoom===1 && Math.abs(dx)>50 && Math.abs(dx)>Math.abs(dy)*1.6)
        select(current+(dx>0?-1:1));
      return;
    }
    const repeat=lastTap && e.timeStamp-lastTap.time<320 && Math.hypot(lastTap.x-point.x,lastTap.y-point.y)<28;
    lastTap={...point,time:e.timeStamp};
    if(e.pointerType==='touch' ? repeat : !repeat) zoom(view.zoom>1 ? 1 : 2.5, point);
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(event,finish);
  const observer=new ResizeObserver(()=>{
    if(dialog.open && view && (stage.clientWidth!==view.stageWidth || stage.clientHeight!==view.stageHeight)) {
      pointers.clear();
      stage.classList.remove('dragging');
      fit();
      thumbnails();
    }
  });
  dialog.addEventListener('close',()=>{
    observer.disconnect();
    stage.replaceChildren();
    strip.replaceChildren();
    pointers.clear();
    photos=[];
    photo=view=lastTap=gesture=null;
  });
  return (items,index,context)=>{
    if(!items[index]) return;
    photos=items;
    $('.viewer-context').textContent=context;
    dialog.showModal();
    action('close').focus({preventScroll:true});
    select(index);
    observer.observe(stage);
  };
}
