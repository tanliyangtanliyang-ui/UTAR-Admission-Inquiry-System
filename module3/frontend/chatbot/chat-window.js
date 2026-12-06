// Window geometry is independent of conversation state, provider and financial APIs.
export const WINDOW_DEFAULTS = Object.freeze({
  width: 440, height: 700, minWidth: 360, minHeight: 420,
  maxWidth: 1120, maxHeight: Infinity, mobileBreakpoint: 600,
  top: 16, right: 22, bottom: 20, left: 16, mobileMargin: 8
});
export function createWindowGeometry(options = {}) {
  const config = { ...WINDOW_DEFAULTS, ...options };
  for (const key of ['width','height','minWidth','minHeight','maxWidth','maxHeight']) {
    if (!(config[key] > 0) || (key !== 'maxHeight' && !Number.isFinite(config[key]))) throw new RangeError('Window dimensions must be positive.');
  }
  let viewport = { width: 1024, height: 768, left: 0, top: 0 };
  let preferred = null;
  let maximized = false;
  let minimized = true;
  const clamp = (value, min, max) => Math.max(min,Math.min(max,value));
  function bounds() {
    const mobile = viewport.width <= config.mobileBreakpoint;
    const margins = mobile ? {top:config.mobileMargin,right:config.mobileMargin,bottom:config.mobileMargin,left:config.mobileMargin} : config;
    const maxWidth = Math.max(1,Math.min(config.maxWidth,viewport.width-margins.left-margins.right));
    const maxHeight = Math.max(1,Math.min(config.maxHeight,viewport.height-margins.top-margins.bottom));
    return { mobile, margins, minWidth:Math.min(config.minWidth,maxWidth), minHeight:Math.min(config.minHeight,maxHeight),maxWidth,maxHeight };
  }
  function snapshot() {
    const b=bounds();
    const desired = b.mobile ? {width:b.maxWidth,height:b.maxHeight} : preferred || config;
    // Maximization belongs to the visible viewport, not the floating-size limits.
    const width=maximized ? viewport.width : clamp(desired.width,b.minWidth,b.maxWidth);
    const height=maximized ? viewport.height : clamp(desired.height,b.minHeight,b.maxHeight);
    return {
      mode:minimized ? 'minimized' : maximized ? 'maximized' : preferred ? 'custom' : 'expanded',
      maximized,minimized,resizable:!minimized && !maximized && !b.mobile,
      width,height,left:maximized ? viewport.left : viewport.left+viewport.width-b.margins.right-width,
      top:maximized ? viewport.top : viewport.top+viewport.height-b.margins.bottom-height,
      ...b, preferred:preferred && {...preferred}
    };
  }
  return {
    snapshot,
    viewport(value) {
      if (!Number.isFinite(value.width) || !Number.isFinite(value.height) || value.width <= 0 || value.height <= 0) return snapshot();
      viewport={width:value.width,height:value.height,left:value.left || 0,top:value.top || 0};
      return snapshot();
    },
    open() { minimized=false;return snapshot(); },
    minimize() { minimized=true;return snapshot(); },
    toggleMaximize() { maximized=!maximized;return snapshot(); },
    restore() { maximized=false;return snapshot(); },
    reset() { preferred=null;maximized=false;return snapshot(); },
    resize(width,height) {
      const current=snapshot();
      if (!current.resizable || !Number.isFinite(width) || !Number.isFinite(height)) return current;
      preferred={width:clamp(width,current.minWidth,current.maxWidth),height:clamp(height,current.minHeight,current.maxHeight)};
      return snapshot();
    }
  };
}

// Multiple widgets may share a document. Restore its original scroll-lock class
// only after the last visible maximized widget has released it.
const viewportLocks=new WeakMap();
export function attachChatWindow({ panel, maximize, toolbar, options = {}, view = window }) {
  const geometry=createWindowGeometry(options);
  const doc=panel.ownerDocument;
  const make=(tag,text) => { const node=doc.createElement(tag);if(text)node.textContent=text;return node; };
  const settings=make('details');settings.className='m3-chat-size-options';
  const summary=make('summary','Window size');
  const popover=make('div');
  const dimensions=make('p');dimensions.setAttribute('role','status');dimensions.setAttribute('aria-live','polite');
  const help=make('p','Drag the left, top or corner grip. Focus a grip and use arrow keys; Shift makes larger steps. Resizing is disabled on mobile and while maximized.');
  help.id=panel.id+'-resize-help';
  const reset=make('button','Reset window size');reset.type='button';
  popover.append(dimensions,help,reset);settings.append(summary,popover);toolbar.append(settings);
  let active=null;
  let disposed=false;
  let releaseViewport=null;
  function syncViewportLock() {
    const size=geometry.snapshot();
    if(size.maximized && !size.minimized && !releaseViewport) {
      let lock=viewportLocks.get(doc);
      if(!lock) {
        lock={count:0,owned:!doc.documentElement.classList.contains('m3-chat-viewport-lock')};
        viewportLocks.set(doc,lock);
        doc.documentElement.classList.add('m3-chat-viewport-lock');
      }
      lock.count++;
      releaseViewport=()=>{
        if(--lock.count===0) {
          if(lock.owned)doc.documentElement.classList.remove('m3-chat-viewport-lock');
          viewportLocks.delete(doc);
        }
      };
    } else if((!size.maximized || size.minimized) && releaseViewport) {
      releaseViewport();releaseViewport=null;
    }
  }
  const listeners=[];
  function listen(target,type,callback) {
    target.addEventListener(type,callback);listeners.push(()=>target.removeEventListener(type,callback));
  }
  const handles=['left','top','corner'].map(direction=>{
    const handle=make('button');handle.type='button';handle.className='m3-chat-resize m3-chat-resize-'+direction;
    handle.dataset.resize=direction;
    handle.setAttribute('aria-label',direction==='left' ? 'Resize chatbot width' : direction==='top' ? 'Resize chatbot height' : 'Resize chatbot width and height');
    handle.setAttribute('aria-describedby',help.id);
    handle.title=direction==='corner' ? 'Drag to resize width and height. Arrow keys also resize.' : 'Drag to resize. Arrow keys also resize.';
    if(direction!=='corner'){
      handle.setAttribute('role','separator');handle.setAttribute('aria-orientation',direction==='left'?'vertical':'horizontal');
    }
    panel.append(handle);
    listen(handle,'pointerdown',event=>{
      if(event.button!==0 || active || !geometry.snapshot().resizable) return;
      event.preventDefault();handle.focus({preventScroll:true});
      const size=geometry.snapshot();
      active={id:event.pointerId,handle,direction,x:event.clientX,y:event.clientY,width:size.width,height:size.height};
      try { handle.setPointerCapture(event.pointerId); }
      catch { active=null;return; }
      panel.classList.add('m3-chat-resizing');
    });
    listen(handle,'pointermove',event=>{
      if(!active || active.id!==event.pointerId || active.handle!==handle) return;
      if(event.buttons===0) { finish();return; }
      event.preventDefault();
      const width=active.width+(direction==='top'?0:active.x-event.clientX);
      const height=active.height+(direction==='left'?0:active.y-event.clientY);
      geometry.resize(width,height);render();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) listen(handle,type,event=>{
      if(active?.id===event.pointerId) finish();
    });
    listen(handle,'keydown',event=>{
      if(!geometry.snapshot().resizable) return;
      const step=event.shiftKey?64:16;
      let dx=0,dy=0;
      if(direction!=='top' && event.key==='ArrowLeft') dx=step;
      if(direction!=='top' && event.key==='ArrowRight') dx=-step;
      if(direction!=='left' && event.key==='ArrowUp') dy=step;
      if(direction!=='left' && event.key==='ArrowDown') dy=-step;
      if(!dx && !dy) return;
      event.preventDefault();event.stopPropagation();finish();
      const size=geometry.snapshot();geometry.resize(size.width+dx,size.height+dy);render();
    });
    return handle;
  });
  function finish() {
    if(!active) return false;
    const captured=active;active=null;
    panel.classList.remove('m3-chat-resizing');
    if(captured.handle.hasPointerCapture(captured.id)) captured.handle.releasePointerCapture(captured.id);
    return true;
  }
  function render() {
    if(disposed) return;
    const size=geometry.snapshot();
    syncViewportLock();
    panel.hidden=size.minimized;
    panel.dataset.windowMode=size.mode;
    panel.classList.toggle('m3-chat-maximized',size.maximized);
    for(const key of ['left','top']) panel.style[key]=size[key]+'px';
    // Live VisualViewport values handle mobile keyboards and panning; dynamic
    // viewport CSS remains the fallback, with no normal-mode cap or margin.
    panel.style.setProperty('--m3-chat-viewport-width',size.width+'px');
    panel.style.setProperty('--m3-chat-viewport-height',size.height+'px');
    panel.style.width=size.maximized?'var(--m3-chat-viewport-width, 100dvw)':size.width+'px';
    panel.style.height=size.maximized?'var(--m3-chat-viewport-height, 100dvh)':size.height+'px';
    maximize.textContent=size.maximized?'Restore':'Maximize';
    maximize.setAttribute('aria-pressed',String(size.maximized));
    dimensions.textContent=Math.round(size.width)+' × '+Math.round(size.height)+' pixels · '+(size.mobile?'mobile fit':size.mode);
    for(const handle of handles){
      // If an orientation change hides a focused grip, leave focus on a visible control.
      if(!size.resizable && doc.activeElement===handle) maximize.focus({preventScroll:true});
      handle.hidden=!size.resizable;handle.disabled=!size.resizable;
      if(handle.dataset.resize!=='corner'){
        const horizontal=handle.dataset.resize==='left';
        handle.setAttribute('aria-valuemin',String(horizontal?size.minWidth:size.minHeight));
        handle.setAttribute('aria-valuemax',String(horizontal?size.maxWidth:size.maxHeight));
        handle.setAttribute('aria-valuenow',String(horizontal?size.width:size.height));
      }
    }
  }
  function fit() {
    finish();
    // Lock before measuring so a disappearing page scrollbar cannot leave a gap.
    syncViewportLock();
    const visual=view.visualViewport;
    geometry.viewport({
      width:Math.min(doc.documentElement.clientWidth || view.innerWidth,visual?.width || view.innerWidth),
      height:Math.min(view.innerHeight,visual?.height || view.innerHeight),
      left:visual?.offsetLeft || 0,top:visual?.offsetTop || 0
    });
    render();
  }
  listen(maximize,'click',()=>{finish();geometry.toggleMaximize();fit();maximize.focus();});
  listen(reset,'click',()=>{finish();geometry.reset();fit();settings.open=false;summary.focus();});
  listen(view,'resize',fit);
  listen(view,'orientationchange',fit);
  listen(view,'blur',finish);
  listen(doc,'visibilitychange',()=>{if(doc.hidden)finish();});
  if(view.visualViewport) {
    listen(view.visualViewport,'resize',fit);
    listen(view.visualViewport,'scroll',fit);
  }
  fit();
  return {
    open() { geometry.open();fit(); },
    minimize() { finish();geometry.minimize();render(); },
    restore() { finish();geometry.restore();fit();maximize.focus(); },
    isMaximized:()=>geometry.snapshot().maximized,
    cancelResize:finish,
    snapshot:()=>geometry.snapshot(),
    destroy() { finish();disposed=true;if(releaseViewport){releaseViewport();releaseViewport=null;}for(const remove of listeners)remove();settings.remove();for(const handle of handles)handle.remove(); }
  };
}
