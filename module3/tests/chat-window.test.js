'use strict';
const { browserFile } = require('../config/frontend-assets');
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
let createWindowGeometry,attachChatWindow,initChatbot,historyChecks;
before(async()=>{

  const windowUrl=moduleUrl(await fs.readFile(browserFile('chat-window.js'),'utf8'));
  ({createWindowGeometry,attachChatWindow}=await import(windowUrl));
  const core=moduleUrl(await fs.readFile(browserFile('financial-core.js'),'utf8'));
  const renderer=moduleUrl((await fs.readFile(browserFile('renderers.js'),'utf8')).replace("'./financial-core.js'",JSON.stringify(core)).replace("'./reference-core.js'",JSON.stringify('data:text/javascript;base64,'+Buffer.from(await fs.readFile(browserFile('reference-core.js'),'utf8')).toString('base64'))));
  const ui=(await fs.readFile(browserFile('chat-ui.js'),'utf8'))
    .replace("import { createSimulatedProvider } from './chat-provider.js';","const createSimulatedProvider=()=>{throw new Error('Inject provider in this test');};")
    .replace("'./chat-window.js'",JSON.stringify(windowUrl)).replace("'./renderers.js'",JSON.stringify(renderer));
  historyChecks=await import(moduleUrl(ui+'\nexport {estimateHistoryHeading,validHistoryRecord,validateHistoryTree};'));
  ({initChatbot}=historyChecks);
});
class Surface {
  constructor(){this.listeners=new Map();}
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  fire(type,values={}){
    const event={type,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...values};
    for(const fn of this.listeners.get(type)||[])fn(event);
    return event;
  }
}
class Node extends Surface {
  constructor(tag,doc){super();this.tagName=tag;this.ownerDocument=doc;this.dataset={};this.style={setProperty(name,value){this[name]=value;}};this.attrs={};this.children=[];this.hidden=false;this.disabled=false;this.value='';this._text='';}
  set className(value){this._className=value;}
  get className(){return this._className||'';}
  get classList(){return {add:(...values)=>{this.className=[...new Set([...this.className.split(' ').filter(Boolean),...values])].join(' ');},remove:value=>{this.className=this.className.split(' ').filter(item=>item!==value).join(' ');},contains:value=>this.className.split(' ').includes(value),toggle:(value,on)=>{const yes=on===undefined?!this.className.split(' ').includes(value):on;if(yes)this.classList.add(value);else this.classList.remove(value);}};}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(child=>child.textContent).join(' ');}
  append(...children){for(const child of children){if(child.parentElement)child.remove();child.parentElement=this;this.children.push(child);}}
  replaceChildren(...children){for(const child of this.children)child.parentElement=null;this.children=[];this._text='';this.append(...children);}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(child=>child!==this);this.parentElement=null;}
  setAttribute(name,value){this.attrs[name]=String(value);}
  getAttribute(name){return this.attrs[name]??null;}
  removeAttribute(name){delete this.attrs[name];}
  focus(){this.ownerDocument.activeElement=this;}
  setPointerCapture(id){this.capture=id;}
  hasPointerCapture(id){return this.capture===id;}
  releasePointerCapture(id){if(this.capture===id){delete this.capture;this.fire('lostpointercapture',{pointerId:id});}}
  querySelectorAll(selector){return all(this,node=>selector==='[data-synthetic="true"]'?node.dataset.synthetic==='true':selector==='[data-offer]'?node.dataset.offer!==undefined:false);}
  reportValidity(){return true;}
  get isConnected(){return !!this.parentElement;}
}
function all(node,predicate){return node.children.flatMap(child=>[...(predicate(child)?[child]:[]),...all(child,predicate)]);}
function fixture(width=1200,height=1000){
  const doc=new Surface();doc.createElement=tag=>new Node(tag,doc);doc.documentElement=doc.createElement('html');doc.documentElement.clientWidth=width;doc.hidden=false;
  const view=new Surface();view.innerWidth=width;view.innerHeight=height;view.visualViewport=new Surface();
  Object.assign(view.visualViewport,{width,height,offsetLeft:0,offsetTop:0});
  const panel=doc.createElement('section');panel.id='fixture';const toolbar=doc.createElement('div');const maximize=doc.createElement('button');panel.append(toolbar,maximize);
  const controller=attachChatWindow({panel,toolbar,maximize,view});controller.open();
  const handle=direction=>all(panel,node=>node.dataset.resize===direction)[0];
  const move=(direction,dx,dy,id=1)=>{
    const grip=handle(direction);grip.fire('pointerdown',{button:0,pointerId:id,clientX:600,clientY:300});
    grip.fire('pointermove',{buttons:1,pointerId:id,clientX:600-dx,clientY:300-dy});
    grip.fire('pointerup',{pointerId:id});
  };
  return {doc,view,panel,toolbar,maximize,controller,handle,move};
}
test('default, minimum and maximum sizes fit the available viewport',()=>{
  const model=createWindowGeometry();model.viewport({width:1280,height:1000});model.open();
  assert.equal(model.snapshot().width,440);assert.equal(model.snapshot().height,700);
  assert.equal(model.snapshot().left+440,1258);assert.equal(model.snapshot().top+700,980);
  model.resize(1,1);assert.equal(model.snapshot().width,360);assert.equal(model.snapshot().height,420);
  model.resize(99999,99999);assert.equal(model.snapshot().width,1120);assert.equal(model.snapshot().height,964);
  assert.throws(()=>createWindowGeometry({minWidth:0}),/positive/);
});
test('maximization follows every viewport without floating limits or losing preferred dimensions',()=>{
  const model=createWindowGeometry({maxWidth:800,maxHeight:650});
  model.viewport({width:1440,height:900});model.open();model.resize(720,620);
  const preferred=model.snapshot().preferred;
  model.toggleMaximize();
  for(const [width,height] of [[1920,1080],[1440,900],[1280,720],[1024,768],[768,1024],[390,844],[320,568],[844,390]]){
    const size=model.viewport({width,height});
    assert.deepEqual([size.left,size.top,size.width,size.height],[0,0,width,height]);
    assert.equal(size.mode,'maximized');assert.equal(size.resizable,false);
    assert.deepEqual(size.preferred,preferred);
  }
  model.minimize();model.open();assert.equal(model.snapshot().maximized,true);
  model.viewport({width:640,height:480});let size=model.restore();
  assert.deepEqual([size.width,size.height],[602,444]);assert.deepEqual(size.preferred,preferred);
  size=model.viewport({width:1440,height:900});assert.deepEqual([size.width,size.height],[720,620]);
});
test('maximized visual viewport tracks keyboard height and offsets, then restores normal geometry',()=>{
  const f=fixture(390,844);f.maximize.fire('click');
  assert.deepEqual([f.controller.snapshot().width,f.controller.snapshot().height],[390,844]);
  Object.assign(f.view.visualViewport,{width:360,height:330,offsetLeft:12,offsetTop:50});
  f.view.visualViewport.fire('resize');f.view.visualViewport.fire('scroll');
  const size=f.controller.snapshot();assert.deepEqual([size.left,size.top,size.width,size.height],[12,50,360,330]);
  assert.equal(f.panel.style['--m3-chat-viewport-height'],'330px');
  assert.equal(f.panel.style.width,'var(--m3-chat-viewport-width, 100dvw)');
  assert(f.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
  Object.assign(f.view.visualViewport,{width:390,height:844,offsetLeft:0,offsetTop:0});f.view.visualViewport.fire('resize');
  assert.equal(f.controller.snapshot().height,844);
  f.controller.restore();assert.deepEqual([f.controller.snapshot().width,f.controller.snapshot().height],[374,828]);
  assert(!f.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
});
test('scroll locking is shared, released on minimize/destroy and preserves an existing document lock',()=>{
  const f=fixture();const panel=f.doc.createElement('section'),toolbar=f.doc.createElement('div'),maximize=f.doc.createElement('button');panel.append(toolbar,maximize);
  const second=attachChatWindow({panel,toolbar,maximize,view:f.view});second.open();
  f.maximize.fire('click');maximize.fire('click');
  f.controller.minimize();assert(f.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
  second.destroy();assert(!f.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
  f.controller.open();assert(f.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
  f.controller.destroy();assert(!f.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
  assert.equal(f.view.listeners.get('resize').size,0);assert.equal(f.view.visualViewport.listeners.get('scroll').size,0);
  const prior=fixture();prior.doc.documentElement.classList.add('m3-chat-viewport-lock');prior.maximize.fire('click');prior.controller.destroy();
  assert(prior.doc.documentElement.classList.contains('m3-chat-viewport-lock'));
});
test('left, top and corner pointer drags resize independently with fixed bottom-right anchoring',()=>{
  const f=fixture();const initial=f.controller.snapshot();
  f.move('left',200,150);let size=f.controller.snapshot();
  assert.equal(size.width,640);assert.equal(size.height,700);
  f.move('top',200,100);size=f.controller.snapshot();assert.equal(size.width,640);assert.equal(size.height,800);
  f.move('corner',80,60);size=f.controller.snapshot();assert.equal(size.width,720);assert.equal(size.height,860);
  assert.equal(size.left+size.width,initial.left+initial.width);assert.equal(size.top+size.height,initial.top+initial.height);
  assert(!f.panel.classList.contains('m3-chat-resizing'));
});
test('pointer drags cannot shrink below minimum or enlarge beyond viewport',()=>{
  const f=fixture();f.move('corner',-10000,-10000);
  assert.equal(f.controller.snapshot().width,360);assert.equal(f.controller.snapshot().height,420);
  f.move('corner',10000,10000);
  const size=f.controller.snapshot();assert.equal(size.width,1120);assert.equal(size.height,964);
  assert(size.left>=16);assert(size.top>=16);
});
test('custom size survives minimize, maximize, restore and reopen; reset returns default',()=>{
  const f=fixture();f.move('corner',260,120);const custom=f.controller.snapshot();
  f.controller.minimize();assert.equal(f.panel.hidden,true);assert.equal(f.controller.snapshot().mode,'minimized');
  f.controller.open();assert.equal(f.controller.snapshot().width,custom.width);
  f.maximize.fire('click');assert.equal(f.controller.snapshot().mode,'maximized');assert.equal(f.handle('corner').disabled,true);
  f.controller.minimize();f.controller.open();assert.equal(f.controller.snapshot().mode,'maximized');
  f.controller.restore();assert.equal(f.controller.snapshot().width,custom.width);assert.equal(f.controller.snapshot().height,custom.height);
  const reset=all(f.toolbar,node=>node.textContent==='Reset window size'&&node.tagName==='button')[0];
  reset.fire('click');assert.equal(f.controller.snapshot().mode,'expanded');assert.equal(f.controller.snapshot().width,440);assert.equal(f.controller.snapshot().height,700);
  assert.equal(f.doc.activeElement.tagName,'summary');
});
test('resizing is disabled while minimized, maximized or in mobile fit',()=>{
  const f=fixture();f.controller.minimize();f.move('corner',100,100);assert.equal(f.controller.snapshot().preferred,null);
  f.controller.open();f.maximize.fire('click');f.move('corner',100,100);assert.equal(f.controller.snapshot().preferred,null);
  f.controller.restore();
  f.doc.documentElement.clientWidth=390;f.view.visualViewport.width=390;f.view.innerWidth=390;f.view.fire('resize');
  f.move('corner',100,100);assert.equal(f.controller.snapshot().preferred,null);assert.equal(f.controller.snapshot().width,374);
});
test('viewport changes fit mobile/orientation without destroying the preferred desktop dimensions',()=>{
  const f=fixture();f.move('corner',300,200);
  f.doc.documentElement.clientWidth=390;Object.assign(f.view.visualViewport,{width:390,height:740});f.view.innerWidth=390;f.view.innerHeight=740;f.view.fire('orientationchange');
  let size=f.controller.snapshot();assert.equal(size.width,374);assert.equal(size.height,724);assert.equal(size.resizable,false);
  f.doc.documentElement.clientWidth=1200;Object.assign(f.view.visualViewport,{width:1200,height:1000});f.view.innerWidth=1200;f.view.innerHeight=1000;f.view.fire('resize');
  size=f.controller.snapshot();assert.equal(size.width,740);assert.equal(size.height,900);
});
test('visual viewport keyboard and offset changes keep geometry in the visible area',()=>{
  const f=fixture(390,844);
  Object.assign(f.view.visualViewport,{height:330,offsetTop:50});f.view.visualViewport.fire('resize');
  const size=f.controller.snapshot();assert.equal(size.top,58);assert.equal(size.height,314);
  assert.equal(size.top+size.height,372);assert.equal(size.left,8);
});
test('keyboard resizing supports focused edge/corner grips and larger Shift steps',()=>{
  const f=fixture();const left=f.handle('left');left.focus();
  assert(left.fire('keydown',{key:'ArrowLeft',shiftKey:false}).prevented);
  assert.equal(f.controller.snapshot().width,456);assert.equal(f.doc.activeElement,left);
  left.fire('keydown',{key:'ArrowRight',shiftKey:true});assert.equal(f.controller.snapshot().width,392);
  const top=f.handle('top');top.fire('keydown',{key:'ArrowUp',shiftKey:true});assert.equal(f.controller.snapshot().height,764);
  const corner=f.handle('corner');corner.fire('keydown',{key:'ArrowLeft',shiftKey:true});corner.fire('keydown',{key:'ArrowDown',shiftKey:false});
  assert.equal(f.controller.snapshot().width,456);assert.equal(f.controller.snapshot().height,748);
  assert.equal(left.getAttribute('role'),'separator');assert.equal(left.getAttribute('aria-valuenow'),'456');
  assert.equal(top.getAttribute('aria-orientation'),'horizontal');
});
test('pointer capture, cancellation, capture loss and blur clear only active resize state',()=>{
  for(const interruption of ['pointercancel','lostpointercapture','blur']){
    const f=fixture();const grip=f.handle('corner');
    grip.fire('pointerdown',{button:0,pointerId:7,clientX:600,clientY:300});assert.equal(grip.capture,7);
    grip.fire('pointermove',{buttons:1,pointerId:7,clientX:500,clientY:250});
    const size=f.controller.snapshot();
    if(interruption==='blur')f.view.fire('blur');else grip.fire(interruption,{pointerId:7});
    assert(!f.panel.classList.contains('m3-chat-resizing'));assert.equal(grip.capture,undefined);
    grip.fire('pointermove',{buttons:1,pointerId:7,clientX:200,clientY:20});
    assert.equal(f.controller.snapshot().width,size.width);assert.equal(f.controller.snapshot().height,size.height);
  }
});
test('secondary pointers and released-button moves cannot start or prolong a resize',()=>{
  const f=fixture();const grip=f.handle('left');
  grip.fire('pointerdown',{button:2,pointerId:1,clientX:600,clientY:300});assert.equal(grip.capture,undefined);
  grip.fire('pointerdown',{button:0,pointerId:1,clientX:600,clientY:300});
  grip.fire('pointermove',{buttons:1,pointerId:2,clientX:100,clientY:100});assert.equal(f.controller.snapshot().width,440);
  grip.fire('pointermove',{buttons:0,pointerId:1,clientX:100,clientY:100});assert.equal(grip.capture,undefined);
});
test('viewport changes interrupt dragging safely and hidden grips restore accessible focus',()=>{
  const f=fixture();const grip=f.handle('corner');grip.fire('pointerdown',{button:0,pointerId:1,clientX:600,clientY:300});
  f.doc.documentElement.clientWidth=390;f.view.innerWidth=390;f.view.visualViewport.width=390;f.view.fire('resize');
  assert.equal(grip.capture,undefined);assert.equal(grip.hidden,true);assert.equal(f.doc.activeElement,f.maximize);
  assert.equal(f.controller.cancelResize(),false);
});
test('destroy releases capture and unregisters viewport listeners',()=>{
  const f=fixture();const grip=f.handle('left');grip.fire('pointerdown',{button:0,pointerId:1,clientX:600,clientY:300});
  f.controller.destroy();assert.equal(grip.capture,undefined);
  assert.equal(f.view.listeners.get('resize').size,0);assert.equal(f.view.visualViewport.listeners.get('resize').size,0);
});
test('independent widget dimensions do not leak to other instances',()=>{
  const one=fixture(),two=fixture();one.move('corner',200,150);assert.equal(two.controller.snapshot().width,440);assert.equal(two.controller.snapshot().preferred,null);
});
test('window changes preserve a real UI pending provider operation, conversation and consent',async t=>{
  const f=fixture();const previousDoc=globalThis.document,previousWindow=globalThis.window;
  globalThis.document=f.doc;globalThis.window=f.view;
  t.after(()=>{if(previousDoc===undefined)delete globalThis.document;else globalThis.document=previousDoc;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;f.controller.destroy();});
  let resolve,calls=0,cancels=0;
  const context={studentCategory:'Malaysian',programmeId:'utar-ise-kampar',consent:true};
  const provider={start:()=>({messages:[{type:'text',text:'Existing financial conversation'}]}),snapshot:()=>({...context,revision:0}),
    sendText:()=>{calls++;return new Promise(done=>{resolve=done;});},cancel:()=>{cancels++;},reset:()=>({messages:[]})};
  const host=f.doc.createElement('div');const widget=initChatbot(host,{provider});
  const find=(name)=>all(host,node=>node.textContent===name&&node.tagName==='button')[0];
  find('Chat with admission assistant').fire('click');
  const input=all(host,node=>node.tagName==='textarea')[0];input.value='Net cost';
  const form=all(host,node=>node.tagName==='form')[0];form.fire('submit');
  assert.equal(input.disabled,true);assert.equal(calls,1);
  const grip=all(host,node=>node.dataset.resize==='corner')[0];grip.fire('pointerdown',{button:0,pointerId:9,clientX:600,clientY:300});
  grip.fire('pointermove',{buttons:1,pointerId:9,clientX:400,clientY:200});grip.fire('pointerup',{pointerId:9});
  find('Maximize').fire('click');
  f.doc.documentElement.clientWidth=768;f.view.innerWidth=768;f.view.innerHeight=1024;Object.assign(f.view.visualViewport,{width:768,height:1024});f.view.fire('resize');
  const panel=all(host,node=>node.getAttribute('role')==='dialog')[0];
  assert.equal(panel.style['--m3-chat-viewport-width'],'768px');assert.equal(panel.style['--m3-chat-viewport-height'],'1024px');
  find('Minimize').fire('click');find('Chat with admission assistant').fire('click');assert.equal(f.doc.activeElement,find('Restore'));find('Restore').fire('click');
  assert.equal(input.disabled,true);assert.equal(calls,1);assert.equal(cancels,0);assert.equal(context.consent,true);
  assert.match(host.textContent,/Existing financial conversation/);
  resolve({messages:[{type:'text',text:'The same pending operation completed'}]});await new Promise(done=>setImmediate(done));
  assert.equal(input.disabled,false);assert.match(host.textContent,/The same pending operation completed/);
  assert.equal(calls,1);assert.equal(cancels,0);
  widget.destroy();
});


test('passive historical results preserve their own programme, variant and old model identity',()=>{
 const d={studentCategory:'Malaysian',scope:'trimester',modelVersion:'old-test-v1',lines:[{term:12}],financialIdentity:{programmeId:'fictional-old',programmeName:'Old fictional programme',campus:'Old campus',variantId:'historical-variant'}};
 const heading=historyChecks.estimateHistoryHeading(d);assert.match(heading,/Old fictional programme/);assert.match(heading,/historical-variant/);assert.match(heading,/old-test-v1/);assert.match(heading,/12/);assert.doesNotMatch(heading,/ig-hybrid-v1|Information Systems Engineering/);
 const record={kind:'estimate',heading,tree:{tag:'p',classes:'',children:[{text:'Historical RM12.34'}]}};assert.equal(historyChecks.validHistoryRecord(record),true);
 for(const key of ['consent','facts','configuration','providerState','modelVersion'])assert.equal(historyChecks.validHistoryRecord({...record,[key]:true}),false);
 assert.equal(historyChecks.validHistoryRecord({...record,tree:{tag:'button',classes:'',children:[{text:'Apply award'}]}}),false);
 assert.equal(historyChecks.validHistoryRecord({...record,tree:{...record.tree,onclick:'calculate()'}}),false);
});

test('academic comparison and curriculum history accept passive evidence but reject actions, consent and unsafe links',()=>{
 const text=value=>({text:value}),node=(tag,children)=>({tag,classes:'',children});
 for(const tree of [node('div',[node('table',[node('caption',[text('Programme fee comparison')]),node('tbody',[node('tr',[node('td',[text('SE 2u2i')]),node('td',[text('Unavailable — applicability unconfirmed')])])])])]),node('section',[node('p',[text('Curriculum reference: incomplete evidence')]),node('details',[node('summary',[text('Sources and curriculum limitations')]),node('p',[text('Subject rows unavailable')])])])]){
  const record={kind:'reference',heading:'Previous academic reference',tree};assert.equal(historyChecks.validHistoryRecord(record),true);for(const field of ['consent','facts','actions','providerState'])assert.equal(historyChecks.validHistoryRecord({...record,[field]:true}),false);
 }
 assert.equal(historyChecks.validateHistoryTree({...node('a',[text('Unsafe source')]),href:'javascript:alert(1)'}),false);assert.equal(historyChecks.validateHistoryTree(node('button',[text('Accept simulation')])) ,false);
});

test('6D legacy history restores collapsed, survives new turns and purges nested synthetic history on withdrawal',async t=>{
 const f=fixture(),prior={document:globalThis.document,window:globalThis.window,sessionStorage:globalThis.sessionStorage};
 f.doc.createTextNode=value=>{const n=f.doc.createElement('#text');n.textContent=value;return n;};globalThis.document=f.doc;globalThis.window=f.view;
 const key='m3.chat.history.v1.academic-reference',record=kind=>({kind,heading:kind==='reference'?'':'ISE · Malaysian · Historical simulation',tree:{tag:'p',classes:'',children:[{text:kind==='reference'?'Legacy curriculum evidence':'Historical synthetic RM58,450.08'}]}}),store=new Map([[key,JSON.stringify({version:1,mode:'academic_reference',savedAt:Date.now(),records:[record('reference'),record('estimate')]})]]);
 globalThis.sessionStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const provider={start:()=>({messages:[{type:'text',text:'Fresh inquiry'}]}),snapshot:()=>({academicReference:true,consent:false,revision:0}),sendText:async()=>({messages:[{type:'text',text:'New answer'}]}),act:async()=>({messages:[]}),cancel:()=>{},reset:()=>({messages:[]})};
 const host=f.doc.createElement('div'),widget=initChatbot(host,{provider});t.after(()=>{widget.destroy();f.controller.destroy();for(const [k,v]of Object.entries(prior)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}});
 const group=all(host,n=>n.dataset.restoredGroup==='true')[0];assert(group);assert(!group.open);assert.match(group.textContent,/Previous answers \(2\)/);assert.match(group.textContent,/Previous academic reference/);assert.equal(all(group,n=>['button','input','select','textarea'].includes(n.tagName)).length,0);
 const input=all(host,n=>n.tagName==='textarea')[0];input.value='This raw question must not be stored';all(host,n=>n.tagName==='form')[0].fire('submit');await new Promise(r=>setImmediate(r));let saved=JSON.parse(store.get(key));assert.equal(saved.records.length,2);assert(!store.get(key).includes('This raw question must not be stored'));
 all(host,n=>n.tagName==='button'&&n.textContent==='Withdraw simulation')[0].fire('click');await new Promise(r=>setImmediate(r));saved=JSON.parse(store.get(key));assert.deepEqual(saved.records.map(r=>r.kind),['reference']);assert.doesNotMatch(group.textContent,/Historical synthetic/);assert.match(group.textContent,/Previous answers \(1\)/);
 all(host,n=>n.tagName==='button'&&n.textContent==='Reset conversation')[0].fire('click');await new Promise(r=>setImmediate(r));assert.equal(store.has(key),false);
});

test('7A.5 a completed budget dashboard never persists personal assumptions or result amounts in history',async t=>{
 const f=fixture(),prior={document:globalThis.document,window:globalThis.window,sessionStorage:globalThis.sessionStorage},store=new Map();globalThis.document=f.doc;globalThis.window=f.view;globalThis.sessionStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const o=require('../data/reference/academic-catalogue.json').offerings.find(o=>o.referenceProgrammeId==='utar-cs-kampar'),assumptions={planningMonths:36,monthlyLivingExpenses:'800.00',additionalExpenses:'0.00',personalBudget:'80000.00',hypotheticalScholarship:'0.00',hypotheticalLoan:'0.00'},data=require('../backend/finance/budget-planner').planProgrammeBudget({mode:'academic_reference',offeringId:o.offeringId,studentCategory:'Malaysian',...assumptions});
 const message={type:'budgetResult',data,budgetId:1,revision:1,fields:Object.entries(assumptions).map(([key,value])=>({key,value,label:key})),actions:[]};const provider={start:()=>({messages:[message]}),snapshot:()=>({academicReference:true,consent:false,budget:{active:true,budgetId:1,revision:1,status:'complete'}}),cancel:()=>{}};const host=f.doc.createElement('div'),widget=initChatbot(host,{provider});
 t.after(()=>{widget.destroy();f.controller.destroy();for(const [k,v]of Object.entries(prior)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}});
 assert.match(host.textContent,/RM87,300.00/);assert.match(host.textContent,/91.6% funded/);assert.equal(store.has('m3.chat.history.v1.academic-reference'),false);assert.equal(historyChecks.validHistoryRecord({kind:'budget',heading:'Private budget',tree:{text:'80000.00'}}),false);
});


test('8B embedded, floating, maximized and minimized presentation preserve the same provider state',async t=>{
 const f=fixture(),previousDoc=globalThis.document,previousWindow=globalThis.window;globalThis.document=f.doc;globalThis.window=f.view;t.after(()=>{globalThis.document=previousDoc;globalThis.window=previousWindow;f.controller.destroy();});let resets=0,cancels=0;const provider={snapshot:()=>({academicReference:true,consent:false,revision:0}),start:()=>({messages:[{type:'text',text:'Same study plan'}]}),cancel:()=>{cancels++;},reset:()=>{resets++;return{messages:[]};}};const host=f.doc.createElement('div'),widget=initChatbot(host,{provider,embedded:true}),find=name=>all(host,n=>n.tagName==='button'&&n.textContent===name)[0],panel=all(host,n=>n.getAttribute('role')==='dialog')[0];assert.equal(panel.hidden,false);assert.equal(host.dataset.layout,'embedded');find('Float window').fire('click');assert.equal(host.dataset.layout,'floating');find('Maximize').fire('click');find('Restore').fire('click');find('Use page workspace').fire('click');assert.equal(host.dataset.layout,'embedded');find('Minimize').fire('click');assert.equal(panel.hidden,true);find('Chat with admission assistant').fire('click');assert.equal(panel.hidden,false);assert.match(host.textContent,/Same study plan/);assert.equal(resets,0);assert.equal(cancels,0);widget.destroy();
});
test('8A repeated quick-reply activation submits one action and renders one user echo',async t=>{
 const f=fixture(),previousDoc=globalThis.document,previousWindow=globalThis.window;globalThis.document=f.doc;globalThis.window=f.view;t.after(()=>{globalThis.document=previousDoc;globalThis.window=previousWindow;f.controller.destroy();});let calls=0,resolve;const phrase='No additional expenses, scholarship or loan',provider={snapshot:()=>({academicReference:true,consent:false,revision:0}),start:()=>({messages:[{type:'text',text:'Choose explicit values',actions:[{label:phrase,type:'budgetZeroExtras'}]}]}),act:()=>{calls++;return new Promise(r=>resolve=r);},cancel:()=>{}};const host=f.doc.createElement('div'),widget=initChatbot(host,{provider}),quick=all(host,n=>n.tagName==='button'&&n.textContent===phrase)[0];quick.fire('click');quick.fire('click');assert.equal(calls,1);assert.equal(all(host,n=>n.classList.contains('m3-chat-user')&&n.textContent===phrase).length,1);resolve({messages:[{type:'text',text:'Ready to review'}]});await new Promise(r=>setImmediate(r));widget.destroy();
});
