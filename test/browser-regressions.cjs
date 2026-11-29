// DSH_PLAYWRIGHT_MODULE and DSH_CHROMIUM_EXECUTABLE may select a local runtime.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.DSH_PLAYWRIGHT_MODULE || 'playwright');
const source = fs.readFileSync(process.env.DSH_CLIENT_SOURCE || path.join(__dirname, '..', 'client.js'), 'utf8');
const reactRoot = process.env.DSH_REACT_ROOT || path.dirname(path.dirname(require.resolve('react/package.json')));
const out = process.env.DSH_TEST_OUTPUT || path.join(__dirname, 'browser-results');
fs.mkdirSync(out, { recursive: true });
let tested = source.replace('DEFAULTS, STYLE_PRESETS, ELBOW_RADIUS, normalize, elbowCurve, dotRadius, railX,', `DEFAULTS, STYLE_PRESETS, ELBOW_RADIUS, normalize, elbowCurve, dotRadius, railX, CSS, TreeView, createManager,
  change: (patch) => {SETTINGS=normalize({...SETTINGS,...patch});queueLineVars();for(const view of watchedViews.values())view.syncSettings()},
  getSettings: () => SETTINGS,
  resources:()=>({views:watchedViews.size,rows:rowOwners.size,clips:clipOwners.size,crowns:floatingCrowns.size,libraries:crownLibraries.size,settingsFrame,frameHandle,crownPositionFrame}),`);
for (const fn of ['geometryOf', 'strokeGeometry', 'branchBody', 'textureD', 'stripeD', 'positionCrowns', 'syncCrownLibraries']) {
  tested = tested.replace(new RegExp('(function ' + fn + '\\([^)]*\\) \\{)'), '$1 window.count("' + fn + '");');
}
const html = '<!doctype html><html><head><style>html,body{margin:0;font:14px/24px Arial}body{padding:20px}[data-chat-flow]{width:760px}[data-step-process]{margin-bottom:40px}[data-step-process-content]{display:flex;flex-direction:column;gap:12px}[data-disclosure-row]{display:flex;align-items:center;height:24px}[data-subcalls]{display:flex;flex-direction:column;gap:16px}.output{line-height:20px}#unrelated{position:fixed;right:0;top:0}</style></head><body><div id="flow" data-chat-flow></div><div id="unrelated"></div></body></html>';
const setup = () => {
  window.stats = {}; window.instances = new Set(); window.rectReads = 0;
  window.count = (key) => { stats[key] = (stats[key] || 0) + 1 };
  window.reset = () => { stats = {}; rectReads = 0 };
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (...args) { rectReads++; return rect.apply(this, args) };
  window.__ModuleLoader__ = { load(spec) {window.moduleSpec = spec} };
  window[Symbol.for('dsh.process-tree.test')] = (api) => {window.api=api};
  window.frames = async (n = 6) => {for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)};
  window.drawingAll = selector => [...instances].filter(v=>!v.isPreview&&!v.stopped&&v.svg).flatMap(v=>v.svg.matches(selector)?[v.svg]:[...v.svg.querySelectorAll(selector)]);
  window.drawing = selector => drawingAll(selector)[0] || null;
  window.makeGroup = (key, total, nested = false) => {
    const group = document.createElement('section'); group.dataset.stepProcess='';group.dataset.chatGroupKey=key;
    group.innerHTML='<button data-process-activity>过程</button><div data-step-process-body><div data-step-process-content></div></div>';
    const content=group.querySelector('[data-step-process-content]');
    let sub=null;
    for(let i=0;i<total;i++){
      const row=document.createElement('div');row.dataset.chatFlowKind='tool-call';row.dataset.chatAnchorKey=key+'-'+i;
      row.innerHTML='<div data-chat-call-id="'+key+'-'+i+'"><div data-state="completed"><div data-disclosure-row><span>工具 '+i+'</span></div></div><div class="output"></div></div>';
      if(nested && i>0)sub.append(row.firstChild);else content.append(row);
      if(nested && i===0){sub=document.createElement('div');sub.dataset.subcalls='';row.firstChild.append(sub)}
    }
    document.querySelector('#flow').append(group);return group;
  };
  window.checkAlignment = () => {
    const errors=[];let checked=0;
    for(const view of instances){
      if(view.stopped||view.suspended||!view.model)continue;
      let clipTop=0,clipBottom=innerHeight;
      for(const parent of view.clipParents||[]){const r=parent.getBoundingClientRect();clipTop=Math.max(clipTop,r.top);clipBottom=Math.min(clipBottom,r.bottom)}
      for(const entry of view.structure){
        if(!entry.call||!entry.header||entry.header.closest('[hidden]'))continue;
        const h=entry.header.getBoundingClientRect();
        if(h.height>0&&h.width>0&&h.bottom>clipTop&&h.top<clipBottom&&h.right>0&&h.left<innerWidth&&!view.dotEls.has('dot:'+entry.key))errors.push('unpainted visible '+entry.key);
      }
      for(const node of view.model.nodes){
        const header=node.call?.querySelector('[data-disclosure-row]');if(!header)continue;
        const h=header.getBoundingClientRect();
        if(h.bottom<0||h.top>innerHeight||h.height===0||header.closest('[hidden]'))continue;
        const dot=view.dotEls.get('dot:'+node.key);
        if(!dot){errors.push('missing '+node.key);continue}
        const d=dot.getBoundingClientRect(),dy=d.top+d.height/2-h.top-h.height/2;
        if(Math.abs(dy)>.8)errors.push(node.key+' dy='+dy);
        checked++;
      }
    }
    return {checked,errors};
  };
};
const results = {mode:'Isolated host-shaped DOM, actual source and browser; no model requests or native desktop FPS claim.',cases:[]};
async function fixture(browser,{style='quiet',calls=120,groups=1,nested=true,cap=0,scale=1,codeLayout='braces',storedSettings,stylesheetFault}={}){
  const context=await browser.newContext({viewport:{width:1100,height:800},deviceScaleFactor:scale}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  if(storedSettings)await page.addInitScript(value=>{if(!localStorage.getItem('dsh.process-tree.v1'))localStorage.setItem('dsh.process-tree.v1',JSON.stringify(value))},storedSettings);
  await page.route('https://dsh-tree-test.invalid/',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.goto('https://dsh-tree-test.invalid/',{waitUntil:'networkidle'});await page.evaluate(setup);
  await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});
  if(stylesheetFault)await page.evaluate(mode=>{if(mode==='replaceSync')CSSStyleSheet.prototype.replaceSync=function(){throw Error('fixture replaceSync denied')};else Object.defineProperty(ShadowRoot.prototype,'adoptedStyleSheets',{configurable:true,get(){return []},set(){throw Error('fixture adoption denied')}})},stylesheetFault);
  await page.addScriptTag({content:tested});
  await page.evaluate(()=>{window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)})});
  await page.evaluate(({style,calls,groups,nested,cap,codeLayout})=>{
    for(const key of ['collect','buildModel','readUpdate','commitUpdate','applySettings','paintCrown']){
      const original=api.TreeView.prototype[key];api.TreeView.prototype[key]=function(...args){count(key);return original.apply(this,args)};
    }
    const start=api.TreeView.prototype.start;api.TreeView.prototype.start=function(...args){instances.add(this);return start.apply(this,args)};
    api.change({treeStyle:style,codeLayout,...api.STYLE_PRESETS[style],growthEnabled:false});
    const css=document.createElement('style');css.textContent=api.CSS;document.head.append(css);
    for(let i=0;i<groups;i++)makeGroup('g'+i,calls,nested);
    if(cap){const body=document.querySelector('[data-step-process-body]');body.style.height=cap+'px';body.style.overflow='auto'}
    window.manager=api.createManager();manager.start();
  },{style,calls,groups,nested,cap,codeLayout});
  await page.evaluate(()=>frames(10));return {page,context,errors};
}
async function test(name,fn){if(process.env.DSH_TEST_FILTER&&!name.includes(process.env.DSH_TEST_FILTER))return;try{const detail=await fn();results.cases.push({name,pass:true,...detail});console.log('PASS',name)}catch(error){results.cases.push({name,pass:false,error:error.stack});console.log('FAIL',name,error.stack)}finally{fs.writeFileSync(path.join(out,'browser-results.json'),JSON.stringify(results,null,2))}}
async function aligned(page){const value=await page.evaluate(()=>checkAlignment());assert.ok(value.checked>0);assert.deepEqual(value.errors,[]);return value.checked}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.DSH_CHROMIUM_EXECUTABLE?{executablePath:process.env.DSH_CHROMIUM_EXECUTABLE}:{})});
  try{
    await test('reasoning rows with nested disclosure states grow without covering the next tool row', async () => {
      for (const style of ['quiet', 'classic', 'botanical', 'code']) {
        const {page, context, errors} = await fixture(browser, {style, calls: 3})
        try {
          await page.evaluate(() => {
            const process = document.querySelector('[data-step-process-content]')
            const reasoning = document.createElement('div')
            reasoning.dataset.variant = 'think'
            reasoning.innerHTML = '<div><button data-disclosure-row aria-expanded="false">Test reasoning</button><div class="reasoning-body" hidden style="height:155px">Recorded reasoning</div></div>'
            // Some hosts put the open state on this inner element only.
            const disclosure = reasoning.firstElementChild
            const [header, body] = disclosure.children
            header.onclick = () => {
              const open = body.hidden
              body.hidden = !open
              header.setAttribute('aria-expanded', String(open))
              if (open) disclosure.dataset.open = 'true'
              else delete disclosure.dataset.open
            }
            process.prepend(reasoning)
          })
          await page.evaluate(() => frames())
          const measure = () => page.evaluate(() => {
            const row = document.querySelector('[data-variant="think"]')
            const body = row.querySelector('.reasoning-body').getBoundingClientRect()
            const tool = row.parentElement.querySelector('[data-chat-flow-kind="tool-call"]').getBoundingClientRect()
            return {
              row: row.getBoundingClientRect().height,
              header: row.querySelector('[data-disclosure-row]').getBoundingClientRect().height,
              body: body.height,
              intersectsNext: body.bottom > tool.top + 0.5,
              toolHeight: tool.height,
            }
          })
          const trigger = page.getByRole('button', {name:'Test reasoning'})
          const closed = await measure()
          await trigger.click()
          await page.evaluate(() => frames())
          const open = await measure()
          assert.equal(open.row, closed.header + open.body, style)
          assert.equal(open.intersectsNext, false, style)
          assert.equal(open.header, closed.header, style)
          assert.equal(open.toolHeight, closed.toolHeight, style)
          await trigger.click()
          await page.evaluate(() => frames())
          assert.deepEqual(await measure(), closed, style)
          assert.deepEqual(errors, [])
        } finally { await context.close() }
      }
    })
    await test('native wheel input does not anchor to moving SVG viewport tiles',async()=>{
      const records=[];
      for(const [style,legacyOptimization] of [['botanical',false],['classic',false],['botanical',true]]){
        const {page,context,errors}=await fixture(browser,{style,calls:172,nested:false,scale:1.25});
        try{
          await page.setViewportSize({width:1100,height:874});
          await page.evaluate(({style,legacyOptimization})=>{
            api.change({treeStyle:style,botanicalScrollOptimization:legacyOptimization,...api.STYLE_PRESETS[style],growthEnabled:false,stateMotion:false});
            // Reduced from DSH 0.2.2-rc.1's verbose transcript. In particular,
            // preserve the inline-size container and the two-axis overflow
            // behavior; a plain document-scrolling list misses this regression.
            const css=document.createElement('style');
            css.textContent='#flow{container-type:inline-size;overflow:clip visible}[data-step-process-content]>*{flex-shrink:0}[data-step-process-content]>:not([hidden]):not(:empty)~:not([hidden]):not(:empty){margin-top:4px}';
            document.head.append(css);
            const scroller=document.createElement('div');scroller.id='wheel-scroller';
            scroller.style.cssText='height:874px;overflow:auto;position:relative;display:flex;flex-direction:column';
            document.body.style.padding='0';document.body.prepend(scroller);
            const wrap=document.createElement('div');wrap.style.cssText='overflow:visible clip;flex:none;position:relative';
            wrap.append(document.querySelector('#flow'));scroller.append(wrap);
            const tail=document.createElement('div');tail.style.height='140px';tail.textContent='Synthetic final answer';scroller.append(tail);
            window.wheelScroller=scroller;
          },{style,legacyOptimization});
          await page.evaluate(()=>frames(12));
          await page.evaluate(()=>{wheelScroller.scrollTop=wheelScroller.scrollHeight});
          await page.evaluate(()=>frames(12));
          await page.mouse.move(500,400);
          const initial=await page.evaluate(()=>({height:wheelScroller.scrollHeight,anchor:getComputedStyle(document.querySelector('[data-step-process-content]')).overflowAnchor}));
          assert.ok(initial.height>4000);assert.equal(initial.anchor,'auto');
          const samples=[];
          // One initial setup write above; no setters/scrollTo in this loop.
          for(const delta of [...Array(10).fill(-100),...Array(10).fill(100)]){
            const before=await page.evaluate(()=>({y:wheelScroller.scrollTop,max:wheelScroller.scrollHeight-wheelScroller.clientHeight}));
            await page.mouse.wheel(0,delta);
            const positions=await page.evaluate(()=>new Promise(resolve=>{
              const values=[],start=performance.now();
              function tick(){values.push(wheelScroller.scrollTop);if(performance.now()-start<250)requestAnimationFrame(tick);else resolve(values)}
              requestAnimationFrame(tick);
            }));
            const expected=Math.max(0,Math.min(before.max,before.y+delta)),actual=positions.at(-1);
            samples.push({delta,before:before.y,expected,actual});
            assert.ok(Math.abs(actual-expected)<=1,JSON.stringify({style,legacyOptimization,delta,before,expected,actual,positions}));
            // Motion must settle after the wheel notch, not keep stepping by
            // a viewport tile after the expected input has been consumed.
            assert.ok(positions.slice(-4).every(y=>Math.abs(y-expected)<=1));
          }
          const after=await page.evaluate(()=>wheelScroller.scrollHeight);assert.equal(after,initial.height);
          assert.equal(await page.evaluate(()=>[...instances].some(v=>!!v.treeShadowHost)),style!=='code');
          // Real content above the viewport must still receive normal native
          // anchoring. A blanket overflow-anchor:none on the transcript would
          // stop the runaway but fail this user-visible stability check.
          const beforeInsert=await page.evaluate(()=>{
            const viewport=wheelScroller.getBoundingClientRect();
            window.visibleWheelRow=[...document.querySelectorAll('[data-disclosure-row]')].find(row=>{
              const r=row.getBoundingClientRect();return r.top>viewport.top+40&&r.bottom<viewport.bottom;
            });
            return {scroll:wheelScroller.scrollTop,top:visibleWheelRow.getBoundingClientRect().top};
          });
          await page.evaluate(()=>{
            const earlier=document.createElement('div');earlier.style.height='80px';earlier.textContent='Earlier synthetic message';
            document.querySelector('#flow').before(earlier);
          });
          await page.evaluate(()=>frames(12));
          const afterInsert=await page.evaluate(()=>({scroll:wheelScroller.scrollTop,top:visibleWheelRow.getBoundingClientRect().top}));
          assert.ok(Math.abs(afterInsert.scroll-beforeInsert.scroll-80)<=1,JSON.stringify({beforeInsert,afterInsert}));
          assert.ok(Math.abs(afterInsert.top-beforeInsert.top)<=1,JSON.stringify({beforeInsert,afterInsert}));
          assert.deepEqual(errors,[]);records.push({style,legacyOptimization,height:after,samples,beforeInsert,afterInsert});
        }finally{await context.close()}
      }
      return {records};
    });
    await test('Go long nested calls reserve a separate scope line during native scrolling',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true,cap:140});
      try {
        await page.evaluate(()=>{
          document.querySelector('[data-chat-flow]').style.width='390px';
          const root={callId:'g0-0',name:'read',argsRaw:JSON.stringify({path:'long-directory/'.repeat(18)+'source.go'}),subCalls:[{callId:'g0-1',name:'read',argsRaw:JSON.stringify({path:'child.go'}),subCalls:[]}]};
          api.setCodeSource({sync(){},read(){return {key:'go-layout',nodes:new Map([['g0-0',{kind:'tool-call',data:{root}}]])}}});
          api.change({codeLanguage:'go'});
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });
        await page.waitForSelector('[data-dpt-function-brace-scope]');await page.evaluate(()=>frames(12));
        const root=page.locator('[data-chat-call-id="g0-0"]'),scope=root.locator('[data-dpt-function-brace-scope]').first();
        assert.equal(await root.locator('.dpt-code-expression').first().getAttribute('data-multiline'),'');
        const check=async()=>{
          const v=await scope.evaluate(e=>{const marker=getComputedStyle(e,'::before'),child=e.querySelector('[data-chat-call-id]'),a=e.getBoundingClientRect(),b=child.getBoundingClientRect();return {position:marker.position,lineHeight:parseFloat(marker.lineHeight),scopeTop:a.top,childTop:b.top}});
          assert.equal(v.position,'static','scope marker must participate in layout');
          assert.ok(v.childTop-v.scopeTop>=v.lineHeight,JSON.stringify(v));
        };
        await check();
        const body=page.locator('[data-step-process-body]');
        await body.evaluate(e=>e.scrollTop=100);await page.evaluate(()=>frames(3));await check();
        await body.hover();await page.mouse.wheel(0,80);await page.evaluate(()=>frames(3));await check();
        await root.locator('.dpt-scope-toggle').first().click();await page.evaluate(()=>frames(4));
        assert.equal(await scope.isVisible(),false);
        await root.locator('.dpt-scope-toggle').first().click();await page.evaluate(()=>frames(4));await check();
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('long function conversion yields, follows live updates and cancels cleanly',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:500,nested:false,cap:300});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(v){this.value=v;for(const f of this.listeners)f()}});
          window.longNodes=new Map();
          for(let i=0;i<500;i++)longNodes.set('g0-'+i,{kind:'tool-call',data:{root:{callId:'g0-'+i,kind:'tool-result',isError:false,time:2000,callTime:1000,call:{name:'read',argsRaw:JSON.stringify({path:'file-'+i+'.js',content:'content '.repeat(20)})},subCalls:[]}}});
          window.longChat=observable({nodes:longNodes});
          const current=observable({key:'long-session',hooks:{chat:longChat}});
          api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{'long-session':{title:'Long'}}})}}));
        });
        await page.waitForFunction(()=>document.querySelectorAll('.dpt-code-expression').length>0);
        const first=await page.locator('.dpt-code-expression').count();
        assert.ok(first<500,'expected progressive conversion, got '+first);
        await page.evaluate(()=>api.change({codeLanguage:'javascript'}));
        await page.waitForFunction(()=>document.querySelectorAll('.dpt-code-expression').length===500 && [...document.querySelectorAll('.dpt-code-expression')].every(e=>e.textContent.includes('read({')),null,{timeout:15000});
        await page.evaluate(()=>api.change({codeLanguage:'c'}));
        await page.waitForFunction(()=>document.querySelectorAll('.dpt-code-expression').length===500 && [...document.querySelectorAll('.dpt-code-expression')].every(e=>e.textContent.includes('/* path */')),null,{timeout:15000});
        await page.evaluate(()=>api.change({codeLanguage:'cpp'}));
        await page.waitForFunction(()=>document.querySelector('.dpt-function-tab')?.textContent.endsWith('.cpp') && ![...instances][0].functionBatch,null,{timeout:15000});
        await page.evaluate(()=>api.change({codeLanguage:'java'}));
        await page.waitForFunction(()=>document.querySelectorAll('.dpt-code-expression').length===500 && [...document.querySelectorAll('.dpt-code-expression')].every(e=>e.textContent.includes('read(') && !e.textContent.includes('path = ')),null,{timeout:15000});
        await page.evaluate(()=>api.change({codeLanguage:'python'}));
        await page.waitForFunction(()=>[...document.querySelectorAll('.dpt-code-expression')].every(e=>e.textContent.includes('read(') && !e.textContent.includes('read({')),null,{timeout:15000});
        assert.ok(await page.locator('.dpt-map-mark').count()>0,'the minimap should remain useful during conversion');
        await page.evaluate(()=>{
          const node=longNodes.get('g0-450'),block=node.data.root;
          longNodes.set('g0-450',{kind:'tool-call',data:{root:{...block,isError:true,content:[{type:'text',text:'Live failure'}],call:{...block.call,argsRaw:'{"path":"updated.js"}'}}}});
          longChat.publish({nodes:new Map(longNodes)});
        });
        await page.waitForFunction(()=>document.querySelector('[data-chat-call-id="g0-450"] [data-dpt-function-failed]'),null,{timeout:5000});
        assert.match(await page.locator('[data-chat-call-id="g0-450"] .dpt-code-expression').innerText(),/updated\.js/);
        await page.locator('.dpt-failure-count').click();
        await page.waitForSelector('.dpt-failure-item');
        assert.match(await page.locator('.dpt-failure-item').innerText(),/Live failure/);
        await page.locator('.dpt-failure-count').click();
        await page.evaluate(()=>{document.querySelector('[data-step-process-body]').scrollTop=7000});
        await page.evaluate(()=>frames(4));
        const visible=await page.evaluate(()=>{const clip=document.querySelector('[data-step-process-body]').getBoundingClientRect();return [...document.querySelectorAll('[data-disclosure-row]')].filter(e=>{const r=e.getBoundingClientRect();return r.bottom>clip.top&&r.top<clip.bottom}).map(e=>!!e.querySelector('.dpt-code-expression'))});
        assert.ok(visible.some(Boolean),'visible rows should be prioritized');
        await page.waitForFunction(()=>document.querySelectorAll('.dpt-code-expression').length===500,null,{timeout:15000});
        await page.evaluate(()=>{window.unchanged=document.querySelector('[data-chat-call-id="g0-10"] .dpt-code-expression');const b=longNodes.get('g0-450').data.root;longNodes.set('g0-450',{kind:'tool-call',data:{root:{...b,isError:false}}});longChat.publish({nodes:new Map(longNodes)})});
        await page.waitForFunction(()=>!document.querySelector('[data-chat-call-id="g0-450"] [data-dpt-function-failed]'));
        assert.equal(await page.evaluate(()=>unchanged===document.querySelector('[data-chat-call-id="g0-10"] .dpt-code-expression')),true);
        await page.evaluate(()=>{api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet})});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-code-expression').count(),0);
        await page.evaluate(()=>{api.change({treeStyle:'code',codeLayout:'function',...api.STYLE_PRESETS.code})});
        await page.waitForFunction(()=>{const n=document.querySelectorAll('.dpt-code-expression').length;return n>0&&n<500});
        await page.evaluate(()=>{api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet})});await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-code-expression').count(),0,'cancelled batches must not restore stale decorations');
        assert.deepEqual(errors,[]);return {first};
      }finally{await context.close()}
    });
    await test('web fetch converts URL arguments and delegates to the original native link',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true});
      try {
        await page.evaluate(()=>{
          const header=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');
          const url='https://example.com/showcase?p=%E5%A4%A7%E8%82%A5';
          header.querySelector('span').innerHTML='<span>网页获取</span> · <a target="_blank" rel="noopener noreferrer"></a>';
          const link=header.querySelector('a');link.setAttribute('href',url);link.textContent=url;
          window.webClicks=0;link.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();webClicks++});
          window.webRoot={callId:'g0-0',name:'run_code',argsRaw:'{}',subCalls:[{callId:'g0-1',name:'web_fetch',argsRaw:JSON.stringify({url}),subCalls:[]}]};
          api.setCodeSource({sync(){},read(){return {key:'web-fetch',nodes:new Map([['g0-0',{kind:'tool-call',data:{root:webRoot}}]])}}});
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });
        await page.evaluate(()=>frames(10));
        const child=page.locator('[data-chat-call-id="g0-1"]');
        for(const language of ['python','javascript','c','cpp','java','go']) {
          await page.evaluate(language=>api.change({codeLanguage:language}),language);await page.evaluate(()=>frames(8));
          assert.equal(await child.locator('.dpt-code-expression').count(),1,language);
          assert.match(await child.locator('.dpt-code-expression').innerText(),/web_fetch\(/,language);
          assert.equal(await child.locator('.dpt-code-link').count(),1,language);
          assert.match(await child.locator('.dpt-code-link').getAttribute('aria-label'),/^打开网页 /,language);
          await child.locator('.dpt-code-link').click();
        }
        assert.equal(await page.evaluate(()=>webClicks),6);
        assert.equal(await child.locator('a:not([data-dpt-owned])').getAttribute('target'),'_blank');
        assert.equal(await child.locator('a:not([data-dpt-owned])').getAttribute('rel'),'noopener noreferrer');
        await page.evaluate(()=>{
          const child=document.querySelector('[data-chat-call-id="g0-1"]');
          child.querySelector('a').setAttribute('href','https://other.example/');
          child.querySelector('.dpt-code-link').click();
        });
        assert.equal(await page.evaluate(()=>webClicks),6,'a stale link must not activate the changed destination before repaint');
        await page.evaluate(()=>frames(10));
        assert.equal(await child.locator('.dpt-code-expression').count(),0,'changed href must not delegate to a different URL');
        await page.evaluate(()=>document.querySelector('[data-chat-call-id="g0-1"] a').setAttribute('href','https://example.com/showcase?p=%E5%A4%A7%E8%82%A5'));
        await page.evaluate(()=>frames(10));
        assert.equal(await child.locator('.dpt-code-expression').count(),1,'restored href re-enables conversion');
        await child.locator('.dpt-code-link').focus();await child.locator('.dpt-code-link').press('Enter');
        assert.equal(await page.evaluate(()=>webClicks),7,'keyboard activation delegates to native link');
        await page.evaluate(()=>{
          const header=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');
          const duplicate=header.querySelector('a').cloneNode(true);header.querySelector('a').after(duplicate);
        });await page.evaluate(()=>frames(10));
        assert.equal(await child.locator('.dpt-code-expression').count(),0,'duplicate native destinations must not be guessed');
        await page.evaluate(()=>{
          const header=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');
          header.querySelectorAll('a')[1].remove();header.querySelector('a').setAttribute('href','javascript:alert(1)');
          webRoot.subCalls[0].argsRaw=JSON.stringify({url:'javascript:alert(1)'});
          for(const view of instances)view.schedule(65);
        });await page.evaluate(()=>frames(10));
        assert.equal(await child.locator('.dpt-code-expression').count(),0,'non-web protocols keep the native row');
        assert.deepEqual(errors,[]);return {};
      } finally { await context.close() }
    });
    await test('function file arguments preserve abbreviated home-path actions',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true});
      try {
        await page.evaluate(()=>{
          const child=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');
          child.querySelector('span').innerHTML='<span>读取</span> · <button type="button">~/Desktop/project/locale/zh.json</button>';
          window.fileClicks=0;child.querySelector('button').addEventListener('click',event=>{event.stopPropagation();fileClicks++});
          window.homeRoot={callId:'g0-0',name:'run_code',argsRaw:'{}',subCalls:[{callId:'g0-1',name:'read',argsRaw:JSON.stringify({file_path:'/Users/example/Desktop/project/locale/zh.json'}),subCalls:[]}]};
          api.setCodeSource({sync(){},read(){return {key:'home-path',nodes:new Map([['g0-0',{kind:'tool-call',data:{root:homeRoot}}]])}}});
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });
        await page.evaluate(()=>frames(10));
        const child=page.locator('[data-chat-call-id="g0-1"]');
        assert.equal(await child.locator('.dpt-code-expression').count(),1);
        assert.match(await child.locator('.dpt-code-expression').innerText(),/^read\(file_path=/);
        await child.locator('.dpt-code-link').click();
        assert.equal(await page.evaluate(()=>fileClicks),1);
        for(const language of ['javascript','c','cpp','java','go']) {
          await page.evaluate(language=>api.change({codeLanguage:language}),language);
          await page.evaluate(()=>frames(8));
          assert.equal(await child.locator('.dpt-code-expression').count(),1,language);
          await child.locator('.dpt-code-link').click();
        }
        assert.equal(await page.evaluate(()=>fileClicks),6);
        await page.evaluate(()=>{
          homeRoot.subCalls[0].argsRaw=JSON.stringify({file_path:'C:\\Users\\example\\Desktop\\project\\locale\\zh.json'});
          api.change({codeLanguage:'python'});for(const view of instances)view.schedule(65);
        });
        await page.evaluate(()=>frames(10));
        assert.equal(await child.locator('.dpt-code-expression').count(),1);
        await child.locator('.dpt-code-link').click();
        assert.equal(await page.evaluate(()=>fileClicks),7);
        await page.evaluate(()=>{
          const header=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');
          header.querySelector('button:not([data-dpt-owned])').textContent='~/Desktop/project/other.json';
          api.change({codeLanguage:'python'});
        });
        await page.evaluate(()=>frames(10));
        assert.equal(await child.locator('.dpt-code-expression').count(),0,'unmatched native action must retain its native summary');
        assert.equal(await child.locator('.dpt-code-link').count(),0);
        assert.deepEqual(errors,[]);
      } finally { await context.close() }
    });
    await test('function view retains raw arguments and refuses ambiguous file actions',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true});
      try {
        await page.evaluate(()=>{
          const header=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');
          header.querySelector('span').innerHTML='<span>copy</span> · <button type="button">file.txt</button>';
          window.fileClicks=0;header.querySelector('button').addEventListener('click',event=>{event.stopPropagation();fileClicks++});
          window.auditRoot={callId:'g0-0',name:'run_code',argsRaw:'{}',subCalls:[{callId:'g0-1',name:'copy',argsRaw:'{"path":"/one/file.txt","target_file":"/two/file.txt"}',subCalls:[]}]};
          api.setCodeSource({sync(){},read(){return {key:'audit',nodes:new Map([['g0-0',{kind:'tool-call',data:{root:auditRoot}}]])}}});
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });
        await page.evaluate(()=>frames(10));
        const child=page.locator('[data-chat-call-id="g0-1"]');
        assert.equal(await child.locator('.dpt-code-expression').count(),0);
        await child.locator('button:not([data-dpt-owned])').click();
        assert.equal(await page.evaluate(()=>fileClicks),1);
        await page.evaluate(()=>{
          const header=document.querySelector('[data-chat-call-id="g0-1"] [data-disclosure-row]');header.querySelector('button').remove();
          auditRoot={...auditRoot,subCalls:[{callId:'g0-1',name:'inspect',argsRaw:'{"n":9007199254740993,"v":1e400,"n":2}',subCalls:[]}]};
          for(const view of instances)view.schedule(65);
        });
        await page.evaluate(()=>frames(10));
        assert.match(await child.locator('.dpt-code-expression').innerText(),/inspect\(…\)/);
        await child.locator('.dpt-code-more').click();
        assert.equal(await child.locator('.dpt-code-arguments').innerText(),'{"n":9007199254740993,"v":1e400,"n":2}');
        assert.deepEqual(errors,[]);
      } finally { await context.close() }
    });
    await test('function stats distinguish host failure from structured tool failure',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:1,nested:false});
      try {
        await page.evaluate(()=>{
          document.querySelector('[data-chat-call-id="g0-0"] [data-state]').dataset.state='error';
          const root={callId:'g0-0',kind:'tool-result',isError:false,call:{name:'bash',argsRaw:'{"command":"exit 1"}'},subCalls:[]};
          api.setCodeSource({sync(){},read(){return {key:'host-failure',nodes:new Map([['g0-0',{kind:'tool-call',data:{root}}]])}}});
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });
        await page.evaluate(()=>frames(10));
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 1 · 已记录失败 0 · 宿主标记失败 1');
        assert.equal(await page.locator('.dpt-failure-count').count(),0);
        assert.deepEqual(errors,[]);
      } finally { await context.close() }
    });
    await test('settings report storage failures and retry after recovery',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:1});
      try {
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
          window.originalSetItem=Storage.prototype.setItem;
          Storage.prototype.setItem=function(){throw new DOMException('quota','QuotaExceededError')};
        });
        await page.evaluate(()=>frames(8));
        await page.getByRole('radio',{name:/代码块/}).click();
        await page.getByRole('alert').waitFor({state:'visible'});
        assert.match(await page.getByRole('alert').innerText(),/无法读取或保存/);
        assert.equal(await page.evaluate(()=>!!window[Symbol.for('dsh.process-tree.pending-settings')]),true);
        await page.evaluate(()=>{Storage.prototype.setItem=originalSetItem});
        await page.getByRole('radio',{name:/安静线条/}).click();
        await page.getByRole('alert').waitFor({state:'hidden'});
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')).treeStyle),'quiet');
        assert.equal(await page.evaluate(()=>!!window[Symbol.for('dsh.process-tree.pending-settings')]),false);
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});
        assert.deepEqual(errors,[]);
      } finally { await context.close() }
    });
    await test('function code uses genuine calls, folds full arguments, preserves native actions and releases sources',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:3,nested:true});
      try{
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(value){this.value=value;for(const fn of this.listeners)fn()}});
          const root=document.querySelector('[data-chat-call-id="g0-0"]'),header=root.querySelector('[data-disclosure-row]');
          header.setAttribute('role','button');header.setAttribute('tabindex','0');header.setAttribute('aria-expanded','false');
          header.querySelector('span').innerHTML='<span>Read</span><button type="button">package.json</button>';
          window.opens=0;window.folds=0;
          header.querySelector('button').addEventListener('click',e=>{e.stopPropagation();opens++});
          header.addEventListener('click',()=>{folds++;header.setAttribute('aria-expanded',String(header.getAttribute('aria-expanded')!=='true'))});
          window.rootBlock={callId:'g0-0',kind:'tool-result',time:2800,callTime:1000,isError:true,content:[{type:'text',text:'Permission denied\nprivate details'}],call:{name:'read',argsRaw:JSON.stringify({path:'package.json',offset:2,limit:30})},subCalls:[
            {callId:'g0-1',phase:'start',name:'bash',argsRaw:JSON.stringify({command:'npm test'}),subCalls:[]},
            {callId:'g0-2',phase:'preparing',name:'write',argsRaw:'{"path":"unfinished',subCalls:[]},
          ]};
          window.chat=observable({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
          window.current=observable({key:'session-one',hooks:{chat}});
          window.codeBridge=api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{'session-one':{title:'检查项目',cwd:'./demo'}}})}});
          api.setCodeSource(codeBridge);
        });await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-function-header').innerText(),'def 检查项目(workspace="./demo"):');
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'检查项目.py');
        assert.equal(await page.locator('.dpt-function-readonly').innerText(),'执行记录 · 只读');
        assert.equal(await page.locator('.dpt-code-error').innerText(),'↳ 结果摘要：Permission denied');
        assert.equal(await page.locator('.dpt-code-error').count(),1);
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first().innerText(),'def read(path="package.json", offset=2, limit=30):');
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 3 · 已记录失败 1 · 未结束 2');
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-duration').first().innerText(),'1.8 s');
        assert.equal(await page.locator('[data-chat-call-id="g0-1"] .dpt-code-duration').count(),0);
        const scopeToggle=page.locator('[data-chat-call-id="g0-0"] .dpt-scope-toggle').first();
        await scopeToggle.click();await page.evaluate(()=>frames(8));
        assert.equal(await scopeToggle.getAttribute('aria-expanded'),'false');
        assert.equal(await page.locator('[data-chat-call-id="g0-1"]').isVisible(),false);
        assert.equal(await page.evaluate(()=>folds),0);
        assert.ok((await page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first().innerText()).includes('): …'));
        await scopeToggle.focus();await page.keyboard.press('Enter');await page.evaluate(()=>frames(8));
        assert.equal(await scopeToggle.getAttribute('aria-expanded'),'true');
        assert.equal(await page.locator('[data-chat-call-id="g0-1"]').isVisible(),true);
        assert.equal(await page.evaluate(()=>folds),0);
        const subGuide=page.locator('[data-chat-call-id="g0-0"] > [data-subcalls]');
        await page.mouse.move(1050,20);
        const idleGuide=await subGuide.evaluate(el=>getComputedStyle(el,'::before').borderLeftColor);
        await page.locator('[data-chat-call-id="g0-1"] [data-disclosure-row]').hover();
        const activeGuide=await subGuide.evaluate(el=>getComputedStyle(el,'::before').borderLeftColor);
        assert.notEqual(activeGuide,idleGuide);
        const parens=page.locator('[data-chat-call-id="g0-1"] .dpt-code-token[data-token="pair"]').first();
        const beforePair=await parens.evaluate(el=>getComputedStyle(el).outlineStyle);
        await parens.hover();assert.notEqual(await parens.evaluate(el=>getComputedStyle(el).outlineStyle),beforePair);
        await page.locator('.dpt-code-error').click();assert.equal(await page.evaluate(()=>folds),1);
        await page.locator('.dpt-code-error').click();assert.equal(await page.evaluate(()=>folds),1);
        await page.evaluate(()=>{folds=0;document.querySelector('[data-chat-call-id="g0-0"] [data-disclosure-row]').setAttribute('aria-expanded','false')});

        await page.evaluate(()=>{document.querySelector('[data-chat-flow]').style.width='240px'});await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first().getAttribute('data-multiline'),'');
        await page.evaluate(()=>{document.querySelector('[data-chat-flow]').style.width='760px'});await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first().getAttribute('data-multiline'),null);
        await page.evaluate(()=>{rootBlock={...rootBlock,call:{name:'read',argsRaw:JSON.stringify({path:'package.json',offset:2,limit:30,content:'long '.repeat(20)})}};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.ok((await page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first().innerText()).startsWith('def read(\n    path="package.json",\n    offset=2,\n    limit=30,\n    content='));
        await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'function-code-multiline.png')});
        const expression=page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first();
        assert.ok((await expression.boundingBox()).height > 80);
        const closeX=await expression.evaluate(el=>{const tokens=[...el.querySelectorAll('[data-token=pair]')];return tokens.map(e=>e.getBoundingClientRect().left)});
        assert.ok(Math.abs(closeX.at(-1) - (await expression.boundingBox()).x) < 2,JSON.stringify(closeX));
        assert.equal(await page.locator('[data-chat-call-id="g0-1"] .dpt-code-expression').innerText(),'bash(command="npm test")');
        assert.equal(await page.locator('[data-chat-call-id="g0-2"] .dpt-code-expression').innerText(),'write(…) ···');
        assert.equal(await page.locator('[data-dpt-code-suffix], [data-dpt-code-scope]').count(),0);
        const more=page.locator('[data-chat-call-id="g0-0"] .dpt-code-more').first();
        await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true');
        assert.deepEqual(JSON.parse(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-arguments').first().innerText()),{path:'package.json',offset:2,limit:30,content:'long '.repeat(20)});
        assert.equal(await page.evaluate(()=>folds),0);
        await page.locator('[data-chat-call-id="g0-0"] .dpt-code-link').first().click();assert.equal(await page.evaluate(()=>opens),1);assert.equal(await page.evaluate(()=>folds),0);
        await more.focus();await page.keyboard.press('Enter');assert.equal(await more.getAttribute('aria-expanded'),'false');assert.equal(await page.evaluate(()=>folds),0);
        await page.locator('[data-chat-call-id="g0-0"] > [data-state] > [data-disclosure-row]').click({position:{x:5,y:5}});assert.equal(await page.evaluate(()=>folds),1);
        await page.evaluate(()=>{
          document.querySelector('[data-chat-call-id="g0-0"] [data-dpt-function-label] button:not([data-dpt-owned])').textContent='main.py';
          rootBlock={...rootBlock,call:{name:'read',argsRaw:JSON.stringify({path:'src/main.py'})},subCalls:rootBlock.subCalls.map(b=>b.callId==='g0-2'?{...b,phase:'start',argsRaw:JSON.stringify({path:'report.txt',content:'<img src=x onerror=alert(1)>'})}:b)};
          chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
        });await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-expression').first().innerText(),'def read(path="src/main.py"):');
        assert.ok((await page.locator('[data-chat-call-id="g0-2"] .dpt-code-expression').innerText()).includes('<img src=x onerror=alert(1)>'));
        assert.equal(await page.locator('[data-dpt-owned] img').count(),0);
        for(const theme of ['light','dark']){
          await page.evaluate(theme=>{document.body.toggleAttribute('data-ds-dark-theme',theme==='dark');document.body.style.background=theme==='dark'?'#1e1e1e':'#fff'},theme);
          await page.locator('[data-step-process-content]').screenshot({path:path.join(out,`function-code-${theme}.png`)});
        }
        const gutter=await page.evaluate(()=>[...document.querySelectorAll('[data-dpt-function-line]')].map(e=>e.getBoundingClientRect().left+parseFloat(getComputedStyle(e,'::before').left)));
        assert.ok(Math.max(...gutter)-Math.min(...gutter)<1,JSON.stringify(gutter));
        const writes=await page.evaluate(async()=>{await frames(8);let n=0;const observer=new MutationObserver(r=>n+=r.length);observer.observe(document.querySelector('[data-step-process-content]'),{subtree:true,attributes:true,childList:true,characterData:true});await frames(16);observer.disconnect();return n});assert.equal(writes,0);
        await page.evaluate(()=>{api.change({codeLayout:'braces'})});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-function-header,.dpt-code-expression,[data-dpt-function-label],[data-dpt-function-line]').count(),0);
        assert.equal(await page.evaluate(()=>chat.listeners.size+current.listeners.size),0);
        assert.equal(await page.locator('[data-dpt-code-suffix]').count(),3);
        await page.evaluate(()=>api.change({codeLayout:'function'}));await page.evaluate(()=>frames(8));
        assert.equal(await page.evaluate(()=>chat.listeners.size+current.listeners.size),2);
        await page.evaluate(()=>{for(const view of instances)view.suspend()});await page.evaluate(()=>frames(3));
        assert.equal(await page.evaluate(()=>chat.listeners.size+current.listeners.size),0);
        assert.equal(await page.locator('.dpt-function-header').count(),1);
        await page.evaluate(()=>{for(const view of instances)view.resume()});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-function-header').count(),1);
        assert.equal(await page.locator('.dpt-code-expression').count(),3);
        await page.evaluate(()=>{api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet})});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('[data-dpt-code-layout],.dpt-code-expression,.dpt-code-arguments,[data-dpt-function-line],.dpt-scope-toggle,.dpt-code-error,.dpt-function-bar,[data-dpt-function-folded]').count(),0);
        assert.equal(await page.evaluate(()=>chat.listeners.size+current.listeners.size),0);
        assert.deepEqual(errors,[]);return {writes,gutter};
      }finally{await context.close()}
    });
    await test('function scopes follow streamed children and retain native interactions',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:1,nested:false});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(value){this.value=value;for(const fn of this.listeners)fn()}});
          window.rootBlock={callId:'g0-0',name:'code',argsRaw:JSON.stringify({code:'do stuff '.repeat(20)}),subCalls:[]};
          window.chat=observable({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
          window.current=observable({key:'session-one',hooks:{chat}});
          api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{'session-one':{title:'运行任务'}}})}}));
        }); await page.evaluate(()=>frames(8));
        const root=page.locator('[data-chat-call-id="g0-0"]'), expr=root.locator('.dpt-code-expression').first(), more=root.locator('.dpt-code-more').first();
        assert.ok((await expr.innerText()).startsWith('code('));
        await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true');
        await page.evaluate(()=>{
          rootBlock={...rootBlock,subCalls:[{callId:'child',name:'read',argsRaw:'{"path":"a.txt"}',subCalls:[]}]};
          const sub=document.createElement('div');sub.dataset.subcalls='';sub.innerHTML='<div data-chat-call-id="child"><div data-state="completed"><div data-disclosure-row><span>Read</span></div></div></div>';document.querySelector('[data-chat-call-id="g0-0"]').append(sub);
          chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
        }); await page.evaluate(()=>frames(10));
        assert.ok((await expr.innerText()).startsWith('def code('));assert.ok((await expr.innerText()).includes('):'));
        assert.equal(await more.getAttribute('aria-expanded'),'true');assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        const toggle=root.locator('.dpt-scope-toggle').first();await toggle.click();await page.evaluate(()=>frames(8));
        assert.equal(await more.getAttribute('aria-expanded'),'true');assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        assert.equal(await root.locator('[data-chat-call-id="child"]').isVisible(),false);
        await toggle.click();await page.evaluate(()=>frames(8));
        assert.equal(await root.locator('[data-chat-call-id="child"]').isVisible(),true);
        assert.equal(await root.locator('[data-chat-call-id="child"] .dpt-code-expression').innerText(),'read(path="a.txt")');
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 2 · 已记录失败 0 · 未结束 2');
        await page.evaluate(()=>{document.querySelector('[data-subcalls]').hidden=true});await page.evaluate(()=>frames(10));
        assert.ok((await expr.innerText()).includes('): …'));
        await page.evaluate(()=>{document.querySelector('[data-subcalls]').hidden=false});await page.evaluate(()=>frames(10));
        assert.ok(!(await expr.innerText()).includes('): …'));
        assert.equal(await more.getAttribute('aria-expanded'),'true');
        await page.evaluate(()=>{document.querySelector('[data-subcalls]').remove()});await page.evaluate(()=>frames(10));
        assert.ok(!(await expr.innerText()).includes('): …')); // Missing DOM is not proof of a fold.
        assert.equal(await root.locator('.dpt-scope-toggle').count(),0);
        assert.deepEqual(errors,[]);return {};
      } finally {await context.close()}
    });
    await test('JavaScript language switch preserves nested interactions and streaming records',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(v){this.value=v;for(const f of this.listeners)f()}});
          const think=document.createElement('div');think.dataset.chatFlowKind='reasoning';think.dataset.chatAnchorKey='live-think';
          think.innerHTML='<div data-variant="think"><div data-disclosure-row><span data-shimmer><span>Streaming thought</span><span aria-hidden="true" inert>Streaming thought</span></span></div></div>';
          document.querySelector('[data-step-process-content]').append(think);
          window.rootBlock={callId:'g0-0',name:'code',argsRaw:JSON.stringify({code:'a long value '.repeat(12)}),subCalls:[{callId:'g0-1',kind:'tool-result',isError:true,call:{name:'mcp.tool-name',argsRaw:JSON.stringify({'dry-run':true,path:'a.txt'})},content:[{type:'text',text:'Failure'}],subCalls:[]}]};
          window.chat=observable({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
          const current=observable({key:'switch',hooks:{chat}});
          api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{switch:{title:'Example',cwd:'/tmp/example'}}})}}));
        });await page.evaluate(()=>frames(10));
        const root=page.locator('[data-chat-call-id="g0-0"]'), child=page.locator('[data-chat-call-id="g0-1"]');
        const toggle=root.locator('.dpt-scope-toggle').first(), more=root.locator('.dpt-code-more').first();
        await more.click();await toggle.click();await page.evaluate(()=>frames(8));
        await page.evaluate(()=>api.change({codeLanguage:'javascript'}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'Example.js');
        assert.equal(await page.locator('.dpt-function-header').innerText(),'function Example() { // workspace: "/tmp/example"');
        assert.equal(await page.locator('.dpt-function-footer').innerText(),'}');
        const comment=page.locator('[data-chat-anchor-key="live-think"] [data-dpt-function-comment-label]');
        assert.match(await comment.evaluate(e=>getComputedStyle(e,'::before').content),/^"\/\/ /);
        assert.equal(await page.locator('[data-chat-anchor-key="live-think"] [aria-hidden="true"]').evaluate(e=>getComputedStyle(e).display),'none');
        await page.evaluate(()=>{document.querySelector('[data-chat-anchor-key="live-think"] [data-dpt-function-comment-label]').firstChild.textContent='Updated thought'});await page.evaluate(()=>frames(8));
        assert.match(await comment.innerText(),/Updated thought/);
        assert.equal(await page.locator('[data-step-process-content]').evaluate(e=>e.lastElementChild.className),'dpt-function-footer');
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        assert.match(await root.locator('.dpt-code-expression').first().innerText(),/\); \{ … \}/);
        if (!await page.locator('.dpt-failure-list').isVisible()) await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(6));
        await page.locator('.dpt-failure-item').filter({hasText:'mcp.tool-name'}).click();await page.evaluate(()=>frames(12));
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        assert.equal(await child.isVisible(),true);
        assert.equal(await child.locator('.dpt-code-expression').innerText(),'tools["mcp.tool-name"]({"dry-run": true, path: "a.txt"});');
        assert.match(await root.locator('[data-subcalls]').first().evaluate(e=>getComputedStyle(e,'::after').content),/^"}"/);
        await page.evaluate(()=>{rootBlock={...rootBlock,subCalls:rootBlock.subCalls.map(x=>({...x,call:{...x.call,argsRaw:'{"path":"new\\nfile"}'}}))};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(10));
        assert.match(await child.locator('.dpt-code-expression').innerText(),/new\\nfile/);
        await page.evaluate(()=>api.change({codeLanguage:'c'}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'Example.c');
        assert.equal(await page.locator('.dpt-function-header').innerText(),'void Example(void) { // workspace: "/tmp/example"');
        assert.equal(await page.locator('.dpt-function-footer').innerText(),'}');
        assert.match(await child.locator('.dpt-code-expression').innerText(),/^\/\* 工具: "mcp.tool-name" \*\/ \(\/\* path \*\/ "new\\nfile"\);/);
        assert.match(await comment.evaluate(e=>getComputedStyle(e,'::before').content),/^"\/\/ /);
        assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        await toggle.click();await page.evaluate(()=>frames(6));assert.equal(await child.isVisible(),false);
        if (!await page.locator('.dpt-failure-list').isVisible()) await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(6));
        await page.locator('.dpt-failure-item').filter({hasText:'mcp.tool-name'}).click();await page.evaluate(()=>frames(10));
        assert.equal(await child.isVisible(),true);
        await page.evaluate(()=>{rootBlock={...rootBlock,subCalls:rootBlock.subCalls.map(x=>({...x,call:{...x.call,argsRaw:JSON.stringify({path:'stream.c'})}}))};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.match(await child.locator('.dpt-code-expression').innerText(),/\/\* path \*\/ "stream.c"/);
        await page.evaluate(()=>api.change({codeLanguage:'cpp'}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'Example.cpp');
        assert.equal(await page.locator('.dpt-function-header').innerText(),'void Example() { // workspace: "/tmp/example"');
        assert.equal(await page.locator('.dpt-function-footer').innerText(),'}');
        assert.match(await comment.evaluate(e=>getComputedStyle(e,'::before').content),/^"\/\/ /);
        assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        await toggle.click();await page.evaluate(()=>frames(6));assert.equal(await child.isVisible(),false);
        if (!await page.locator('.dpt-failure-list').isVisible()) await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(6));
        await page.locator('.dpt-failure-item').filter({hasText:'mcp.tool-name'}).click();await page.evaluate(()=>frames(10));
        assert.equal(await child.isVisible(),true);
        await page.evaluate(()=>{rootBlock={...rootBlock,subCalls:rootBlock.subCalls.map(x=>({...x,call:{...x.call,argsRaw:JSON.stringify({path:'stream.cpp'})}}))};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.match(await child.locator('.dpt-code-expression').innerText(),/\/\* path \*\/ "stream.cpp"/);
        await page.evaluate(()=>api.change({codeLanguage:'java'}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'Example.java');
        assert.equal(await page.locator('.dpt-function-header').innerText(),'void Example() { // workspace: "/tmp/example"');
        assert.equal(await page.locator('.dpt-function-readonly').innerText(),'执行记录 · Java 风格');
        assert.match(await page.locator('.dpt-function-readonly').getAttribute('title'),/参数按记录顺序展示/);
        assert.equal(await page.locator('.dpt-function-footer').innerText(),'}');
        assert.match(await comment.evaluate(e=>getComputedStyle(e,'::before').content),/^"\/\/ /);
        assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        assert.equal(await child.locator('.dpt-code-expression').count(),0);
        assert.match(await child.locator('[data-disclosure-row]').innerText(),/工具 1/);
        await child.locator('.dpt-code-more').click();
        assert.equal(await child.locator('.dpt-code-arguments').innerText(),'{"path":"stream.cpp"}');
        await toggle.click();await page.evaluate(()=>frames(6));assert.equal(await child.isVisible(),false);
        if (!await page.locator('.dpt-failure-list').isVisible()) await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(6));
        await page.locator('.dpt-failure-item').filter({hasText:'mcp.tool-name'}).click();await page.evaluate(()=>frames(10));
        assert.equal(await child.isVisible(),true);
        await page.evaluate(()=>{rootBlock={...rootBlock,subCalls:rootBlock.subCalls.map(x=>({...x,call:{...x.call,name:'read',argsRaw:JSON.stringify({path:'stream.java',flag:true})}}))};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.match(await child.locator('.dpt-code-expression').innerText(),/read\("stream.java", true\)/);
        await child.locator('.dpt-code-more').click();assert.equal(await child.locator('.dpt-code-arguments').innerText(),'{"path":"stream.java","flag":true}');
        await page.evaluate(()=>api.change({codeLanguage:'go'}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'Example.go');
        assert.equal(await page.locator('.dpt-function-header').innerText(),'func Example() { // workspace: "/tmp/example"');
        assert.equal(await page.locator('.dpt-function-readonly').innerText(),'执行记录 · Go 风格');
        assert.match(await page.locator('.dpt-function-readonly').getAttribute('title'),/参数按记录顺序展示/);
        assert.match(await comment.evaluate(e=>getComputedStyle(e,'::before').content),/^"\/\/ /);
        assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        assert.match(await child.locator('.dpt-code-expression').innerText(),/^read\("stream.java", true\)/);
        const goScope=root.locator('[data-subcalls]').first();
        assert.match(await goScope.evaluate(e=>getComputedStyle(e,'::before').content),/子调用（记录层级）/);
        assert.match(await goScope.evaluate(e=>getComputedStyle(e,'::after').content),/^"}"/);
        await toggle.click();await page.evaluate(()=>frames(6));assert.equal(await child.isVisible(),false);
        assert.match(await root.locator('.dpt-code-expression').first().innerText(),/子调用已折叠/);
        await page.locator('.dpt-failure-item').filter({hasText:'Failure'}).click();await page.evaluate(()=>frames(10));assert.equal(await child.isVisible(),true);
        await page.evaluate(()=>api.change({codeLanguage:'python'}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-tab').innerText(),'Example.py');
        assert.equal(await page.locator('.dpt-function-readonly').innerText(),'执行记录 · 只读');
        assert.equal(await page.locator('.dpt-function-footer,[data-dpt-function-brace-scope]').count(),0);
        assert.match(await comment.evaluate(e=>getComputedStyle(e,'::before').content),/^"# /);
        assert.match(await child.locator('.dpt-code-expression').innerText(),/^read\(path=/);
        assert.equal(await root.locator('.dpt-code-arguments').first().isVisible(),true);
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('Java native fallback preserves recorded raw arguments, scope controls and live updates',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(v){this.value=v;for(const f of this.listeners)f()}});
          window.rootBlock={callId:'g0-0',name:'code',argsRaw:'{"plan":{"mode":"safe"},"items":[1,2]}',subCalls:[{callId:'g0-1',kind:'tool-result',isError:true,call:{name:'read',argsRaw:'{"path":"child.java"}'},content:[{type:'text',text:'Child failure'}],subCalls:[]}]};
          window.chat=observable({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
          const current=observable({key:'native-fallback',hooks:{chat}});api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{'native-fallback':{title:'Fallback'}}})}}));
          api.change({codeLanguage:'java'});window.nativeClicks=0;document.querySelector('[data-chat-call-id="g0-0"] [data-disclosure-row]').addEventListener('click',()=>nativeClicks++);
        });await page.evaluate(()=>frames(12));
        const root=page.locator('[data-chat-call-id="g0-0"]'),header=root.locator('[data-disclosure-row]').first(),child=page.locator('[data-chat-call-id="g0-1"]');
        assert.equal(await header.locator('.dpt-code-expression').count(),0);assert.match(await header.innerText(),/工具 0/);
        await header.locator('.dpt-code-more').click();assert.equal(await root.locator('.dpt-code-arguments').first().innerText(),'{"plan":{"mode":"safe"},"items":[1,2]}');
        assert.equal(await page.evaluate(()=>nativeClicks),0);
        await header.locator('.dpt-scope-toggle').click();await page.evaluate(()=>frames(8));assert.equal(await child.isVisible(),false);
        assert.match(await header.locator('.dpt-scope-failures').innerText(),/1/);
        await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(6));
        await page.locator('.dpt-failure-item').filter({hasText:'Child failure'}).click();await page.evaluate(()=>frames(10));assert.equal(await child.isVisible(),true);
        await page.evaluate(()=>{rootBlock={...rootBlock,argsRaw:'{"plan":'};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.equal(await header.locator('.dpt-code-expression').count(),0);assert.equal(await root.locator('.dpt-code-arguments').first().innerText(),'{"plan":');
        await page.evaluate(()=>{rootBlock={...rootBlock,argsRaw:'{"2":"second","1":"first"}'};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.equal(await header.locator('.dpt-code-expression').innerText(),'code("second", "first"); { ···');
        assert.equal(await header.locator('.dpt-code-more').getAttribute('aria-expanded'),'true');assert.equal(await root.locator('.dpt-code-arguments').first().innerText(),'{"2":"second","1":"first"}');
        await page.evaluate(()=>api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet}));await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-code-more,.dpt-code-arguments,.dpt-scope-toggle').count(),0);assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('Go native fallback preserves recorded raw arguments, scope controls and live updates',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:true});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(v){this.value=v;for(const f of this.listeners)f()}});
          window.rootBlock={callId:'g0-0',name:'code',argsRaw:'{"plan":{"mode":"safe"},"items":[1,2]}',subCalls:[{callId:'g0-1',kind:'tool-result',isError:true,call:{name:'read',argsRaw:'{"path":"child.go"}'},content:[{type:'text',text:'Child failure'}],subCalls:[]}]};
          window.chat=observable({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])});
          const current=observable({key:'native-fallback',hooks:{chat}});api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{'native-fallback':{title:'Fallback'}}})}}));
          api.change({codeLanguage:'go'});window.nativeClicks=0;document.querySelector('[data-chat-call-id="g0-0"] [data-disclosure-row]').addEventListener('click',()=>nativeClicks++);
        });await page.evaluate(()=>frames(12));
        const root=page.locator('[data-chat-call-id="g0-0"]'),header=root.locator('[data-disclosure-row]').first(),child=page.locator('[data-chat-call-id="g0-1"]');
        assert.equal(await header.locator('.dpt-code-expression').count(),0);assert.match(await header.innerText(),/工具 0/);
        await header.locator('.dpt-code-more').click();assert.equal(await root.locator('.dpt-code-arguments').first().innerText(),'{"plan":{"mode":"safe"},"items":[1,2]}');
        assert.equal(await page.evaluate(()=>nativeClicks),0);
        await header.locator('.dpt-scope-toggle').click();await page.evaluate(()=>frames(8));assert.equal(await child.isVisible(),false);
        assert.match(await header.locator('.dpt-scope-failures').innerText(),/1/);
        await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(6));
        await page.locator('.dpt-failure-item').filter({hasText:'Child failure'}).click();await page.evaluate(()=>frames(10));assert.equal(await child.isVisible(),true);
        await page.evaluate(()=>{rootBlock={...rootBlock,argsRaw:'{"plan":'};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.equal(await header.locator('.dpt-code-expression').count(),0);assert.equal(await root.locator('.dpt-code-arguments').first().innerText(),'{"plan":');
        await page.evaluate(()=>{rootBlock={...rootBlock,argsRaw:'{"2":"second","1":"first"}'};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:rootBlock}}]])})});await page.evaluate(()=>frames(8));
        assert.equal(await header.locator('.dpt-code-expression').innerText(),'code("second", "first") ···');
        assert.equal(await header.locator('.dpt-code-more').getAttribute('aria-expanded'),'true');assert.equal(await root.locator('.dpt-code-arguments').first().innerText(),'{"2":"second","1":"first"}');
        await page.evaluate(()=>api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet}));await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-code-more,.dpt-code-arguments,.dpt-scope-toggle').count(),0);assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('function outcomes keep failure interruption unknown and running distinct',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:5,nested:false});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(value){this.value=value;for(const fn of this.listeners)fn()}});
          const result=(id,name,extra)=>({callId:id,kind:'tool-result',call:{name,argsRaw:'{}'},subCalls:[],...extra});
          window.outcomeBlocks=[result('g0-0','fail',{isError:true,content:[{type:'text',text:'failed'}]}),result('g0-1','interrupt',{isError:true,error:{code:'interrupted'}}),result('g0-2','unknown',{isError:undefined}),{callId:'g0-3',name:'running',argsRaw:'{}',subCalls:[]},result('g0-4','success',{isError:false})];
          const states=['error','error','ok','running','unknown'];states.forEach((state,i)=>document.querySelector('[data-chat-call-id="g0-'+i+'"] [data-state]').dataset.state=state);
          window.outcomeNodes=()=>new Map(outcomeBlocks.map(b=>[b.callId,{kind:'tool-call',data:{root:b}}]));
          window.chat=observable({nodes:outcomeNodes()});const current=observable({key:'outcomes',hooks:{chat}});
          api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{outcomes:{title:'状态测试'}}})}}));
        });await page.evaluate(()=>frames(12));
        const status=id=>page.locator(`[data-chat-call-id="g0-${id}"] .dpt-code-status`);
        assert.equal(await status(0).innerText(),'失败');assert.equal(await status(1).innerText(),'已中断');
        assert.equal(await status(2).innerText(),'结果未知');assert.equal(await status(3).innerText(),'运行中');assert.equal(await status(4).innerText(),'');
        const header=id=>page.locator(`[data-chat-call-id="g0-${id}"] [data-disclosure-row]`).first();
        assert.notEqual(await header(0).getAttribute('data-dpt-function-failed'),null);
        assert.equal(await header(1).getAttribute('data-dpt-function-outcome'),'stopped');
        assert.equal(await header(2).getAttribute('data-dpt-function-outcome'),'unknown');
        assert.equal(await header(4).getAttribute('data-dpt-function-outcome'),null);
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 5 · 已记录失败 1 · 已中断 1 · 结果未知 1 · 未结束 1');
        await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'outcome-states.png')});
        await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-failure-item').count(),1);assert.ok((await page.locator('.dpt-failure-item').innerText()).includes('fail'));
        await page.evaluate(()=>{document.querySelector('[data-chat-call-id="g0-3"] [data-state]').dataset.state='unknown'});await page.evaluate(()=>frames(10));
        assert.equal(await status(3).innerText(),'结果未知');assert.equal(await header(3).getAttribute('data-dpt-function-outcome'),'unknown');
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 5 · 已记录失败 1 · 已中断 1 · 结果未知 2');
        await page.evaluate(()=>{document.querySelector('[data-chat-call-id="g0-3"] [data-state]').dataset.state='error'});await page.evaluate(()=>frames(10));
        assert.equal(await status(3).innerText(),'未结束');assert.equal(await header(3).getAttribute('data-dpt-function-failed'),null);
        await page.evaluate(()=>{outcomeBlocks[2]={...outcomeBlocks[2],isError:false};chat.publish({nodes:outcomeNodes()})});await page.evaluate(()=>frames(10));
        assert.equal(await status(2).innerText(),'');assert.equal(await header(2).getAttribute('data-dpt-function-outcome'),null);
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 5 · 已记录失败 1 · 已中断 1 · 未结束 1');
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('failure list reveals folded ancestors and preserves native results',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:3,nested:true,cap:230});
      try {
        await page.evaluate(()=>{
          const outer=document.querySelector('[data-chat-call-id="g0-0"] [data-subcalls]'),child=outer.querySelector('[data-chat-call-id="g0-1"]'),leaf=outer.querySelector('[data-chat-call-id="g0-2"]'),inner=document.createElement('div');
          inner.dataset.subcalls='';inner.append(leaf);child.append(inner);
          child.querySelector('[data-state]').dataset.state='error';leaf.querySelector('[data-state]').dataset.state='error';
          const root=document.querySelector('[data-chat-call-id="g0-0"] [data-disclosure-row]');root.setAttribute('aria-expanded','false');root.setAttribute('role','button');
          window.rootFolds=0;root.addEventListener('click',()=>rootFolds++);
          const failed=(id,name,subCalls=[])=>({callId:id,kind:'tool-result',isError:true,call:{name,argsRaw:'{}'},content:[{type:'text',text:'Output, not necessarily cause\nmore'}],subCalls});
          window.failureRoot={callId:'g0-0',kind:'tool-result',isError:false,call:{name:'code',argsRaw:'{}'},subCalls:[failed('g0-1','nested_code',[failed('g0-2','write')]),failed('missing','unloaded'),{callId:'stop',kind:'tool-result',isError:true,error:{code:'interrupted'},call:{name:'stop',argsRaw:'{}'},subCalls:[]}]};
          window.observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(value){this.value=value;for(const fn of this.listeners)fn()}});
          window.chat=observable({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:failureRoot}}]])});
          const current=observable({key:'failure-session',hooks:{chat}});api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{'failure-session':{title:'故障测试'}}})}}));
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });await page.evaluate(()=>frames(12));
        const root=page.locator('[data-chat-call-id="g0-0"]'),child=page.locator('[data-chat-call-id="g0-1"]'),leaf=page.locator('[data-chat-call-id="g0-2"]');
        assert.equal(await page.locator('.dpt-function-stats').innerText(),'已加载调用 5 · 已记录失败 3 · 已中断 1');
        assert.equal(await root.locator('[data-disclosure-row]').first().getAttribute('data-dpt-function-failed'),null);
        assert.notEqual(await child.locator('[data-disclosure-row]').first().getAttribute('data-dpt-function-failed'),null);
        assert.ok((await leaf.locator('.dpt-code-error').innerText()).includes('结果摘要：Output, not necessarily cause'));
        await child.locator('.dpt-scope-toggle').first().click();await page.evaluate(()=>frames(8));
        assert.equal(await child.locator('.dpt-scope-failures').first().innerText(),'含 1 个失败');
        await root.locator('.dpt-scope-toggle').first().click();await page.evaluate(()=>frames(8));
        assert.equal(await root.locator('.dpt-scope-failures').first().innerText(),'含 3 个失败');
        await page.evaluate(()=>{failureRoot={...failureRoot,subCalls:failureRoot.subCalls.map(b=>b.callId==='missing'?{...b,isError:false}:b)};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:failureRoot}}]])})});await page.evaluate(()=>frames(8));
        assert.equal(await root.locator('.dpt-scope-failures').first().innerText(),'含 2 个失败','unmounted child changes update recorded ancestors');
        await page.evaluate(()=>{failureRoot={...failureRoot,subCalls:failureRoot.subCalls.map(b=>b.callId==='missing'?{...b,isError:true}:b)};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:failureRoot}}]])})});await page.evaluate(()=>frames(8));
        assert.equal(await root.locator('.dpt-scope-failures').first().innerText(),'含 3 个失败');
        assert.equal(await page.evaluate(()=>rootFolds),0);
        await page.locator('.dpt-failure-count').click();await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-failure-list').isVisible(),true);
        await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'failure-list.png')});
        assert.equal(await page.locator('.dpt-failure-item').count(),3);
        assert.equal(await page.locator('.dpt-failure-item').filter({hasText:'unloaded'}).isDisabled(),true);
        await page.locator('.dpt-failure-item').filter({hasText:'write'}).click();await page.evaluate(()=>frames(12));
        assert.equal(await child.locator('.dpt-scope-toggle').first().getAttribute('aria-expanded'),'true');
        assert.equal(await root.locator('.dpt-scope-toggle').first().getAttribute('aria-expanded'),'true');
        assert.equal(await leaf.isVisible(),true);
        assert.equal(await page.evaluate(()=>rootFolds),0);
        await root.locator('.dpt-scope-toggle').first().click();await page.evaluate(()=>frames(8));
        await root.locator('.dpt-scope-failures').first().click();await page.evaluate(()=>frames(8));
        assert.equal(await root.locator('.dpt-scope-toggle').first().getAttribute('aria-expanded'),'true');
        await page.evaluate(()=>{failureRoot={...failureRoot,subCalls:[]};chat.publish({nodes:new Map([['g0-0',{kind:'tool-call',data:{root:failureRoot}}]])})});await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-failure-count,.dpt-failure-list').count(),0);
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('function navigation tracks nested scopes and navigates the real visible calls',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:26,nested:true,cap:190});
      try {
        await page.evaluate(()=>{
          const outer=document.querySelector('[data-chat-call-id="g0-0"] [data-subcalls]');
          const branch=outer.querySelector('[data-chat-call-id="g0-8"]'), inner=document.createElement('div');inner.dataset.subcalls='';branch.append(inner);
          for(let i=9;i<=15;i++)inner.append(outer.querySelector('[data-chat-call-id="g0-'+i+'"]'));
          const children=[];for(let i=1;i<26;i++)if(i<9||i>15)children.push({callId:'g0-'+i,name:i===8?'code_8':'call_'+i,argsRaw:'{}',subCalls:i===8?Array.from({length:7},(_,j)=>({callId:'g0-'+(j+9),name:'call_'+(j+9),argsRaw:'{}',subCalls:[]})):[]});
          const reasoning=document.createElement('div');reasoning.dataset.chatFlowKind='reasoning';reasoning.dataset.chatAnchorKey='after-scope';reasoning.style.height='300px';reasoning.innerHTML='<div data-variant="think"><div data-disclosure-row><span>完成后总结</span></div></div>';document.querySelector('[data-step-process-content]').append(reasoning);
          const root={callId:'g0-0',name:'code_0',argsRaw:'{}',subCalls:children};window.navRoot=root;
          api.setCodeSource({sync(){},read(){return {key:'test',context:{title:'调试任务'},nodes:new Map([['g0-0',{kind:'tool-call',data:{root}}]])}}});
          for(const view of instances){view.structureDirty=true;view.schedule(17)}
        });await page.evaluate(()=>frames(12));
        const scroller=page.locator('[data-step-process-body]'), nav=page.locator('.dpt-minimap-anchor'), map=page.locator('.dpt-minimap');
        assert.equal(await nav.count(),1);assert.ok(await map.locator('.dpt-map-mark').count()>10);
        assert.equal(await page.locator('.dpt-function-crumbs,.dpt-nav-link').count(),0);
        await page.evaluate(()=>{navRoot.subCalls=navRoot.subCalls.map(b=>b.callId==='g0-20'?{callId:b.callId,kind:'tool-result',isError:true,call:{name:b.name,argsRaw:b.argsRaw},subCalls:[]}:b);document.querySelector('[data-chat-call-id="g0-20"] [data-state]').dataset.state='error'});await page.evaluate(()=>frames(8));
        assert.equal(await map.getByRole('button',{name:'跳到调用 call_20，失败'}).getAttribute('data-state'),'error');
        await page.evaluate(()=>{const s=document.querySelector('[data-step-process-body]'),target=document.querySelector('[data-chat-call-id="g0-11"] [data-disclosure-row]');s.scrollTop+=target.getBoundingClientRect().top-s.getBoundingClientRect().top-55});
        await page.evaluate(()=>frames(12));
        const boxes=await page.evaluate(()=>({nav:document.querySelector('.dpt-minimap-anchor').getBoundingClientRect().top,scroller:document.querySelector('[data-step-process-body]').getBoundingClientRect().top}));
        assert.ok(Math.abs(boxes.nav-boxes.scroller)<2,JSON.stringify(boxes));
        assert.equal(await page.locator('.dpt-function-pinned,.dpt-function-crumbs').count(),0);
        const lastMark=map.locator('.dpt-map-mark').last();
        const targetId=await page.evaluate(index=>[...instances][0].functionNavRows[index].entry.callId,Number(await lastMark.getAttribute('data-nav-index')));
        await lastMark.click();await page.evaluate(()=>frames(12));
        const dest=await page.locator(`[data-chat-call-id="${targetId}"] [data-disclosure-row]`).boundingBox();
        const sb=await scroller.boundingBox();assert.ok(dest.y>=sb.y&&dest.y<sb.y+sb.height,JSON.stringify({dest,sb}));
        await page.evaluate(()=>{const s=document.querySelector('[data-step-process-body]');s.scrollTop=s.scrollHeight});await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('.dpt-function-crumbs').count(),0);
        await page.evaluate(()=>{document.querySelector('[data-step-process-body]').scrollTop=0});await page.evaluate(()=>frames(10));
        await page.locator('[data-chat-call-id="g0-0"] .dpt-scope-toggle').first().click();await page.evaluate(()=>frames(12));
        assert.equal(await map.locator('.dpt-map-mark').count(),1);
        assert.equal(await page.locator('.dpt-function-crumbs').count(),0);
        await page.locator('[data-chat-call-id="g0-0"] .dpt-scope-toggle').first().click();await page.evaluate(()=>frames(12));
        assert.ok(await map.locator('.dpt-map-mark').count()>10);
        await page.locator('[data-step-process-body]').screenshot({path:path.join(out,'navigation.png')});
        await page.evaluate(()=>{document.querySelector('[data-chat-flow]').style.marginTop='500px';document.body.style.minHeight='1400px'});await page.evaluate(()=>frames(8));
        await page.evaluate(()=>{document.querySelector('[data-step-process-body]').scrollTop=220;window.scrollTo(0,575)});await page.evaluate(()=>frames(12));
        const clipped=await page.evaluate(()=>({nav:document.querySelector('.dpt-minimap-anchor').getBoundingClientRect().top,scroll:document.querySelector('[data-step-process-body]').getBoundingClientRect().top}));
        assert.ok(clipped.scroll<0 && clipped.nav>=-1 && clipped.nav<4,JSON.stringify(clipped));
        await page.evaluate(()=>api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet}));await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-minimap-anchor,.dpt-minimap').count(),0);
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('function minimap bounds long histories and survives viewport scrolling',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:220,nested:false,cap:220});
      try {
        const map=page.locator('.dpt-minimap'), count=await map.locator('.dpt-map-mark').count();
        assert.ok(count>1 && count<=120,'marker count '+count);
        const before=await page.locator('.dpt-map-viewport').evaluate(e=>e.getBoundingClientRect().top-e.parentElement.getBoundingClientRect().top);
        await page.evaluate(()=>{document.querySelector('[data-step-process-body]').scrollTop=2500});await page.evaluate(()=>frames(15));
        const after=await page.locator('.dpt-map-viewport').evaluate(e=>e.getBoundingClientRect().top-e.parentElement.getBoundingClientRect().top);
        assert.notEqual(after,before);
        assert.ok((await map.boundingBox()).height>0);
        await page.evaluate(()=>{window.previousViewportMotion=[...instances][0].functionViewportMotion;manager.stop()});
        assert.equal(await page.evaluate(()=>previousViewportMotion.playState),'idle');
        assert.deepEqual(errors,[]);return {count};
      }finally{await context.close()}
    });
    await test('function minimap reuses row geometry for status-only updates',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:220,nested:false,cap:220});
      try {
        await page.evaluate(()=>{
          const observable=value=>({value,listeners:new Set(),getSnapshot(){return this.value},subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)},publish(v){this.value=v;for(const f of this.listeners)f()}});
          window.auditNodes=new Map();
          for(let i=0;i<220;i++)auditNodes.set('g0-'+i,{kind:'tool-call',data:{root:{callId:'g0-'+i,kind:'tool-result',isError:false,call:{name:'read',argsRaw:'{}'},subCalls:[]}}});
          window.auditChat=observable({nodes:auditNodes});const current=observable({key:'geometry',hooks:{chat:auditChat}});
          api.setCodeSource(api.createCodeSource(current,{list:{getSnapshot:()=>({byId:{geometry:{title:'Geometry'}}})}}));
        });
        await page.waitForFunction(()=>document.querySelectorAll('.dpt-code-expression').length===220 && ![...instances][0].functionBatch);
        await page.evaluate(()=>frames(10));
        const reads=await page.evaluate(async()=>{
          let count=0;const original=Element.prototype.getBoundingClientRect;
          Element.prototype.getBoundingClientRect=function(...args){if(this.matches?.('[data-disclosure-row]'))count++;return original.apply(this,args)};
          const old=auditNodes.get('g0-180').data.root;
          auditNodes.set('g0-180',{kind:'tool-call',data:{root:{...old,isError:true}}});auditChat.publish({nodes:new Map(auditNodes)});
          await frames(10);Element.prototype.getBoundingClientRect=original;return count;
        });
        assert.ok(reads<160,'status update remeasured too many headers: '+reads);
        assert.ok(await page.locator('.dpt-map-mark[data-state="error"]').count()>0);
        assert.deepEqual(errors,[]);return {reads};
      } finally { await context.close() }
    });
    await test('function minimap viewport tracks each scroll event without an extra frame',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:220,nested:false,cap:220});
      try {
        for(const fallback of [false,true]) {
          if(fallback)await page.evaluate(()=>{const v=[...instances][0];v.functionViewportMotion?.cancel();v.functionViewportMotion=null;v.functionViewport.animate=()=>{throw Error('fixture animation unavailable')}});
        const samples=await page.evaluate(async()=>{
          const scroller=document.querySelector('[data-step-process-body]');
          const content=document.querySelector('[data-step-process-content]');
          const nav=document.querySelector('.dpt-minimap-anchor');
          const viewport=document.querySelector('.dpt-map-viewport');
          const values=[];
          for(const offset of [900,2300,4100,1300,0]) {
            await new Promise(resolve=>{
              scroller.addEventListener('scroll',()=>{
                const rect=content.getBoundingClientRect(), clip=scroller.getBoundingClientRect();
                const scale=rect.width/content.offsetWidth;
                const expected=Math.max(0,Math.min(100,(Math.max(clip.top,nav.getBoundingClientRect().bottom)-rect.top)/scale/content.offsetHeight*100));
                const map=document.querySelector('.dpt-minimap');
                const actual=(viewport.getBoundingClientRect().top-map.getBoundingClientRect().top)/scale/map.clientHeight*100;
                values.push({expected,actual,offset:scroller.scrollTop});
                resolve();
              },{once:true});
              scroller.scrollTop=offset;
            });
          }
          return values;
        });
        for(const sample of samples) assert.ok(Math.abs(sample.actual-sample.expected)<0.03,JSON.stringify(sample));
        const state=await page.evaluate(()=>{const v=[...instances][0];return {fallback:!!v.functionViewportFallback,paused:v.functionViewportMotion?.playState,inlineTransform:v.functionViewport.style.transform}});
        assert.equal(state.fallback,fallback);
        if(!fallback){assert.equal(state.paused,'paused');assert.equal(state.inlineTransform,'')}
        else assert.ok(state.inlineTransform.startsWith('translateY('));
        }
        await page.evaluate(()=>{const v=[...instances][0];window.oldViewportMotion=v.functionViewportMotion;manager.stop()});
        assert.equal(await page.evaluate(()=>!oldViewportMotion||oldViewportMotion.playState==='idle'),true);
        assert.deepEqual(errors,[]);return {fallback:true};
      } finally { await context.close() }
    });
    await test('function code preserves native summaries when structured data is absent or belongs to another session',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:2,nested:false});
      try{
        assert.equal(await page.locator('.dpt-code-expression').count(),0);
        assert.ok((await page.locator('[data-chat-call-id="g0-0"]').innerText()).includes('工具 0'));
        await page.evaluate(()=>{document.querySelector('[data-chat-call-id="g0-0"] [data-state]').dataset.state='unknown'});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-status').innerText(),'结果未知');
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] [data-disclosure-row]').getAttribute('data-dpt-function-outcome'),'unknown');
        await page.evaluate(()=>{document.querySelector('[data-chat-call-id="g0-0"] [data-state]').dataset.state='running'});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('[data-chat-call-id="g0-0"] .dpt-code-status').count(),0);
        await page.evaluate(()=>api.setCodeSource({sync(){},read(){return {key:'other',context:{title:'Another'},nodes:new Map([['g0-0',{kind:'tool-call',data:{root:{callId:'different-call',name:'fake',argsRaw:'{}'}}}]])}}}));
        await page.evaluate(()=>{for(const view of instances)view.schedule(1)});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('.dpt-code-expression').count(),0);
        assert.equal(await page.locator('.dpt-function-header').innerText(),'def task_01():');
        await page.setViewportSize({width:400,height:800});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('[data-dpt-code-layout]').count(),1);
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('code blocks preserve text and native folding, match scope pairs, and follow streamed children',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',calls:6,nested:true});
      try {
        assert.equal(await page.locator('[data-dpt-code-suffix]').count(),6);
        assert.equal(await page.locator('[data-dpt-code-scope]').count(),1);
        assert.equal(await page.locator('.dpt-dot,.dpt-edge,.dpt-leaf').count(),0);
        const copy=await page.locator('[data-step-process-content]').textContent();
        const header=page.locator('[data-chat-call-id="g0-0"] > [data-state] > [data-disclosure-row]');
        const sub=page.locator('[data-chat-call-id="g0-0"] > [data-subcalls]');
        const standardHeight=(await header.boundingBox()).height;
        await page.evaluate(()=>api.change({leading:-8}));await page.evaluate(()=>frames(10));
        assert.ok((await header.boundingBox()).height<standardHeight,'negative leading makes code rows more compact');
        await page.evaluate(()=>api.change({leading:0}));await page.evaluate(()=>frames(10));
        assert.equal(await header.locator('[data-dpt-code-suffix]').getAttribute('data-dpt-code-suffix'),'() {');
        assert.ok((await sub.evaluate(e=>getComputedStyle(e,'::after').content)).includes('}'));
        const before=await sub.boundingBox();
        await header.evaluate(e=>{
          e.tabIndex=0;e.setAttribute('role','button');e.setAttribute('aria-expanded','true');
          e.addEventListener('click',()=>{const sub=e.closest('[data-chat-call-id]').querySelector(':scope > [data-subcalls]');sub.hidden=!sub.hidden;e.setAttribute('aria-expanded',String(!sub.hidden))});
        });
        await header.click();await page.evaluate(()=>frames(12));
        assert.equal(await sub.isVisible(),false);
        assert.equal(await header.locator('[data-dpt-code-suffix]').getAttribute('data-dpt-code-suffix'),'() { … }');
        // Some hosts unmount descendants when folded. Keep the known scope,
        // without inventing scopes for calls that never had children.
        await sub.evaluate(e=>{window.savedCodeSub=e;e.remove()});await page.evaluate(()=>frames(10));
        assert.equal(await header.locator('[data-dpt-code-suffix]').getAttribute('data-dpt-code-suffix'),'() { … }');
        await header.evaluate(e=>e.closest('[data-chat-call-id]').append(savedCodeSub));
        await header.click();await page.evaluate(()=>frames(12));
        assert.ok(Math.abs((await sub.boundingBox()).height-before.height)<.5);
        await header.hover();
        assert.equal(await page.locator('[data-dpt-code-match]').count(),2);
        await page.mouse.move(1000,750);await header.focus();
        assert.equal(await sub.getAttribute('data-dpt-code-match'),'');
        await header.evaluate(e=>e.blur());
        await page.evaluate(()=>document.querySelector('[data-chat-call-id="g0-0"] > [data-state]').dataset.state='error');
        await page.evaluate(()=>frames(12));
        const tones=await page.evaluate(()=>{
          const title=document.querySelector('[data-dpt-code-suffix]'),sub=document.querySelector('[data-dpt-code-scope]');
          const child=sub.querySelector('[data-dpt-code-suffix]');
          return {title:getComputedStyle(title,'::after').color,end:getComputedStyle(sub,'::after').color,child:getComputedStyle(child,'::after').color};
        });assert.equal(tones.title,tones.end);assert.notEqual(tones.child,tones.end,'a parent error does not colour completed descendants');
        await page.evaluate(()=>{
          const child=document.createElement('div');child.dataset.chatCallId='streamed-code';
          child.innerHTML='<div data-state="running"><div data-disclosure-row><a href="#local">新增子步骤</a></div></div>';
          document.querySelector('[data-subcalls]').append(child);
        });await page.evaluate(()=>frames(15));
        assert.equal(await page.locator('[data-chat-call-id="streamed-code"] [data-dpt-code-suffix]').getAttribute('data-dpt-code-suffix'),'()');
        assert.ok((await sub.boundingBox()).height>before.height+25,'closing row follows added child');
        assert.equal(await page.locator('[data-chat-call-id="streamed-code"] a').getAttribute('href'),'#local');
        await page.locator('[data-chat-call-id="streamed-code"]').evaluate(e=>e.remove());await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('[data-step-process-content]').textContent(),copy,'decorations do not change copied content');
        await page.emulateMedia({reducedMotion:'reduce'});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('[data-step-process-content]').getAttribute('data-dpt-code-motion'),'off');
        for(const style of ['classic','quiet','botanical','code']) {
          await page.evaluate(style=>api.change({treeStyle:style,...api.STYLE_PRESETS[style]}),style);await page.evaluate(()=>frames(15));
          assert.equal(await page.locator('[data-dpt-code-suffix]').count(),style==='code'?6:0);
          if(style!=='code')await aligned(page);
        }
        await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'code-nested-light.png')});
        await page.evaluate(()=>{document.documentElement.dataset.dsDarkTheme='';document.body.style.background='#222525';document.body.style.color='#ddd';document.documentElement.style.setProperty('--dsw-alias-bg-base','#222525')});
        await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'code-nested-dark.png')});
        await page.evaluate(()=>manager.stop());
        assert.equal(await page.locator('[data-dpt-code-suffix],[data-dpt-code-scope],[data-dpt-code-match]').count(),0);
        assert.equal(await page.locator('[data-step-process-content]').textContent(),copy);
        assert.deepEqual(errors,[]);
      } finally {await context.close()}
    });
    await test('code blocks keep closing-row layout on suspension and restore long nested scopes',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',calls:180,nested:true,cap:280});
      try {
        const before=await page.locator('[data-step-process-content]').evaluate(e=>e.getBoundingClientRect().height);
        await page.evaluate(()=>[...instances][0].suspend());
        assert.equal(await page.evaluate(()=>[...instances][0].codeEvents),null);
        assert.equal(await page.locator('[data-step-process-content]').evaluate(e=>e.getBoundingClientRect().height),before);
        await page.evaluate(()=>[...instances][0].resume());await page.evaluate(()=>frames(15));
        const scroll=page.locator('[data-step-process-body]');
        await scroll.evaluate(e=>e.scrollTop=e.scrollHeight);await page.evaluate(()=>frames(15));
        assert.equal(await page.locator('[data-dpt-code-suffix]').count(),180);
        assert.equal(await page.locator('[data-dpt-code-scope]').count(),1);
        const endpoint=await page.locator('[data-dpt-code-scope]').evaluate(e=>({height:e.getBoundingClientRect().height,after:getComputedStyle(e,'::after').height}));
        assert.equal(endpoint.after,'22px');assert.ok(endpoint.height>5000);
        await page.evaluate(()=>{document.body.style.zoom='.8'});await page.evaluate(()=>frames(12));
        await scroll.evaluate(e=>e.scrollTop=0);await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('[data-dpt-code-suffix]').first().getAttribute('data-dpt-code-suffix'),'() {');
        await page.evaluate(()=>manager.stop());assert.equal(await page.evaluate(()=>api.resources().views),0);
        assert.equal(await page.locator('[data-dpt-code-suffix]').count(),0);assert.deepEqual(errors,[]);
      } finally {await context.close()}
    });
    await test('code IDE colors follow syntax depth, themes and status without changing source text',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',calls:6,nested:true});
      try {
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.evaluate(()=>api.change(api.codePresetPatch(api.getSettings(),'dark','vscode')));await page.evaluate(()=>frames(8));
        await page.evaluate(()=>{
          const parent=document.querySelector('[data-chat-call-id="g0-1"]'),sub=document.createElement('div');sub.dataset.subcalls='';
          sub.append(document.querySelector('[data-chat-call-id="g0-2"]'));parent.append(sub);
          document.querySelector('[data-chat-call-id="g0-3"] [data-disclosure-row]').innerHTML='<span><span>Read</span><button type="button"><span>demo.js</span></button></span>';
          const think=document.createElement('div');think.dataset.chatFlowKind='reasoning';think.dataset.chatAnchorKey='ide-comment';
          think.innerHTML='<div data-variant="think"><div data-disclosure-row>思考 · 检查依赖</div></div>';document.querySelector('[data-step-process-content]').prepend(think);
        });await page.evaluate(()=>frames(15));
        const sourceText=await page.locator('[data-step-process-content]').textContent();
        const colors=()=>page.evaluate(()=>{
          const title=id=>document.querySelector('[data-chat-call-id="'+id+'"] [data-dpt-code-suffix]');
          const pair=id=>getComputedStyle(title(id),'::after').color;
          const close=id=>getComputedStyle(document.querySelector('[data-chat-call-id="'+id+'"] > [data-dpt-code-scope]'),'::after').color;
          return {pairs:[pair('g0-0'),pair('g0-1'),pair('g0-2')],ends:[close('g0-0'),close('g0-1')],
            fn:getComputedStyle(title('g0-0')).color,file:getComputedStyle(title('g0-3').querySelector('button')).color,
            comment:getComputedStyle(document.querySelector('[data-variant="think"] [data-disclosure-row]')).color};
        });
        const light=await colors();assert.deepEqual(light.pairs,['rgb(4, 49, 250)','rgb(49, 147, 49)','rgb(123, 56, 20)']);
        assert.deepEqual(light.ends,light.pairs.slice(0,2));assert.equal(light.fn,'rgb(187, 128, 9)');assert.equal(light.file,'rgb(163, 21, 21)');assert.equal(light.comment,'rgb(0, 128, 0)');
        await page.evaluate(()=>{api.change({errorColorLight:'#b40000'});document.querySelector('[data-chat-call-id="g0-0"] > [data-state]').dataset.state='error'});await page.evaluate(()=>frames(10));
        const error=await colors();assert.equal(error.fn,'rgb(180, 0, 0)');assert.deepEqual(error.pairs,light.pairs);assert.deepEqual(error.ends,light.ends);
        await page.evaluate(()=>document.querySelector('[data-chat-call-id="g0-0"] > [data-state]').dataset.state='completed');await page.evaluate(()=>frames(8));
        await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'code-ide-light.png')});
        await page.evaluate(()=>{document.documentElement.dataset.dsDarkTheme='';document.body.style.background='#1e1e1e';document.body.style.color='#d4d4d4';document.documentElement.style.setProperty('--dsw-alias-bg-base','#1e1e1e')});await page.evaluate(()=>frames(8));
        const dark=await colors();assert.deepEqual(dark.pairs,['rgb(230, 203, 149)','rgb(218, 112, 214)','rgb(23, 159, 255)']);
        assert.deepEqual(dark.ends,dark.pairs.slice(0,2));assert.equal(dark.fn,'rgb(255, 219, 148)');assert.equal(dark.file,'rgb(206, 145, 120)');assert.equal(dark.comment,'rgb(106, 153, 85)');
        const header=page.locator('[data-chat-call-id="g0-0"] > [data-state] > [data-disclosure-row]');await header.hover();
        assert.deepEqual((await colors()).pairs,dark.pairs,'matching highlight keeps the pair hue');
        await page.mouse.move(1000,750);await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'code-ide-dark.png')});
        assert.equal(await page.locator('[data-step-process-content]').textContent(),sourceText);
        await page.evaluate(()=>api.change({treeStyle:'quiet',...api.STYLE_PRESETS.quiet}));await page.evaluate(()=>frames(12));
        assert.equal(await page.locator('[data-dpt-code-level]').count(),0,'depth annotations clean up on style switch');
        assert.deepEqual(errors,[]);
      } finally {await context.close()}
    });
    await test('botanical isolation is automatic, ignores legacy opt-out, and cleans up across mode switches and reloads',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'botanical',calls:30,nested:true,cap:260,
        storedSettings:{treeStyle:'botanical',botanicalScrollOptimization:false,lineWidth:4.2,runningColorDark:'#123456'}});
      try {
        assert.equal(await page.evaluate(()=>Object.hasOwn(api.getSettings(),'botanicalScrollOptimization')),false);
        assert.equal(await page.evaluate(()=>[...instances].some(v=>v.treeShadowHost)),true,'legacy false must not disable isolation');
        await aligned(page);
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='optimization-settings';mount.style.cssText='position:fixed;left:500px;top:0;width:580px;height:700px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(20));
        await page.locator('.dpt-advanced > summary').click();
        assert.equal(await page.getByRole('switch',{name:'植物滚动优化'}).count(),0,'implementation detail is no longer a setting');
        await page.getByLabel('线宽',{exact:true}).fill('4.2');
        await page.waitForFunction(()=>{const saved=JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}');return saved.lineWidth===4.2&&!Object.hasOwn(saved,'botanicalScrollOptimization')});
        assert.equal(await page.evaluate(()=>{const previews=[...instances].filter(v=>v.isPreview&&!v.stopped);return previews.length>0&&previews.every(v=>!v.treeShadowHost)}),true,'preview is already isolated');
        for(const style of ['classic','quiet','code']) {
          await page.evaluate(style=>{const v=[...instances].find(v=>!v.isPreview&&!v.stopped);window.lastShadowHost=v.treeShadowHost;api.change({treeStyle:style,...api.STYLE_PRESETS[style]})},style);
          await page.evaluate(()=>frames(20));
          assert.equal(await page.evaluate(style=>lastShadowHost.isConnected===(style!=='code')&&[...instances].filter(v=>!v.isPreview&&!v.stopped).every(v=>!!v.treeShadowHost===(style!=='code')),style),true,'tree modes reuse isolation; code removes it: '+style);
          await page.evaluate(()=>api.change({treeStyle:'botanical',...api.STYLE_PRESETS.botanical}));await page.evaluate(()=>frames(20));await aligned(page);
          assert.equal(await page.evaluate(()=>[...instances].filter(v=>!v.isPreview&&!v.stopped).every(v=>!!v.treeShadowHost)),true);
        }
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});await page.evaluate(()=>frames(12));
        assert.equal(await page.evaluate(()=>[...instances].filter(v=>!v.isPreview).every(v=>v.stopped&&!v.treeShadowHost)),true,'disable removes isolated hosts');
        for(const legacy of [false,true]) {
          // Reload the actual persisted legacy payload, not just a settings patch.
          await page.evaluate(value=>localStorage.setItem('dsh.process-tree.v1',JSON.stringify({treeStyle:'botanical',botanicalScrollOptimization:value,lineWidth:4.2,runningColorDark:'#123456'})),legacy);
          await page.reload();await page.evaluate(setup);
          await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});await page.addScriptTag({content:tested});
          await page.evaluate(()=>{
            window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});
            const start=api.TreeView.prototype.start;api.TreeView.prototype.start=function(...args){instances.add(this);return start.apply(this,args)};
            const css=document.createElement('style');css.textContent=api.CSS;document.head.append(css);makeGroup('reload',30,true);window.manager=api.createManager();manager.start();
          });await page.evaluate(()=>frames(15));await aligned(page);
          const restored=await page.evaluate(()=>({settings:api.getSettings(),isolated:[...instances].every(v=>!!v.treeShadowHost)}));
          assert.equal(restored.isolated,true);assert.equal(Object.hasOwn(restored.settings,'botanicalScrollOptimization'),false);
          assert.equal(restored.settings.lineWidth,4.2);assert.equal(restored.settings.runningColorDark,'#123456');
        }
        assert.deepEqual(errors,[]);return {legacySettings:[false,true],reload:true};
      }finally{await context.close()}
    });
    await test('automatic botanical isolation retains stylesheet fallbacks, themes, motion, and texture clipping',async()=>{
      for(const stylesheetFault of [undefined,'replaceSync','adoption']) {
        const {page,context,errors}=await fixture(browser,{style:'botanical',calls:30,nested:true,cap:260,stylesheetFault});
        try {
          await page.emulateMedia({reducedMotion:'no-preference'});
          await page.evaluate(()=>api.change({stateMotion:true,motionStrength:.8}));await page.evaluate(()=>frames(15));await aligned(page);
          const data=await page.evaluate(()=>{const v=[...instances].find(v=>!v.isPreview&&!v.stopped);return {shadow:!!v.treeShadowHost,nonempty:!v.treeShadowHost.matches(':empty'),markerHidden:v.treeShadowHost.firstElementChild?.hidden,innerStyle:v.treeShadowHost.shadowRoot.querySelector('style')?.textContent.length||0,adopted:v.treeShadowHost.shadowRoot.adoptedStyleSheets?.length||0,dots:v.svg.querySelectorAll('.dpt-dot').length,externalDots:v.content.querySelectorAll('.dpt-dot').length,anchor:getComputedStyle(v.svg).overflowAnchor}});
          assert.equal(data.shadow,true);assert.equal(data.nonempty,true);assert.equal(data.markerHidden,true);assert.ok(data.dots>0);assert.equal(data.externalDots,0);assert.equal(data.anchor,'none');
          if(stylesheetFault)assert.ok(data.innerStyle>100);else assert.equal(data.adopted,1);
          for(const theme of ['light','dark']) {
            await page.evaluate(theme=>{if(theme==='dark')document.body.setAttribute('data-ds-dark-theme','');else document.body.removeAttribute('data-ds-dark-theme');const v=[...instances].find(v=>!v.isPreview&&!v.stopped);v.model.nodes.find(n=>n.call)?.call.querySelector('[data-state]')?.setAttribute('data-state','running')},theme);await page.evaluate(()=>frames(12));
            const appearance=await page.evaluate(()=>{const v=[...instances].find(v=>!v.isPreview&&!v.stopped),r=[...v.edgeRecords.values()].find(r=>r.texture);return {wood:getComputedStyle(v.svg).getPropertyValue('--dpt-wood').trim(),running:getComputedStyle(v.svg).getPropertyValue('--dpt-state-running').trim(),motion:v.svg.dataset.stateMotion,active:!!v.svg.querySelector('.dpt-dot.dpt-running'),clip:r?.clip?.id,texture:r?.texture?.getAttribute('clip-path'),clipD:r?.silhouette?.getAttribute('d'),pathD:r?.path?.getAttribute('d')}});
            assert.equal(appearance.wood,theme==='dark'?'#ae9a83':'#9c8770');assert.equal(appearance.running,theme==='dark'?'#8ca9cb':'#7190b1');assert.equal(appearance.motion,'on');assert.equal(appearance.active,true);assert.ok(appearance.clip);assert.equal(appearance.texture,'url(#'+appearance.clip+')');assert.equal(appearance.clipD,appearance.pathD);
          }
          assert.deepEqual(errors,[]);
        }finally{await context.close()}
      }
      return {faultModes:['replaceSync','adoption']};
    });
    await test('window snapshots retry after compute or paint failures',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'quiet',calls:30,nested:false,cap:260});
      try{
        for(const method of ['computeUpdate','grow']){
          const before=await page.evaluate(async method=>{
            const view=[...instances][0];window.failureOriginal=view[method];window.failureMethod=method;
            const prior={...view.paintedFullBox};window.failureSnapshot=null;view[method]=function(){const snapshot=window.failureSnapshot={painted:{...this.paintedFullBox}};queueMicrotask(()=>{snapshot.dirty=this.dirty});throw Error('intentional-window-test-failure')};
            document.querySelector('[data-chat-flow]').style.width=(prior.width-20)+'px';
            view.replayRequested=method==='grow';view.schedule(1);await frames(5);
            return {prior,...window.failureSnapshot};
          },method);
          assert.ok(before.dirty&1,'failure keeps full-layout dirty flag: '+JSON.stringify({method,before,errors}));assert.deepEqual(before.painted,before.prior,'failed update cannot become the last successful size');
          await page.evaluate(async()=>{const view=[...instances][0];view[window.failureMethod]=window.failureOriginal;view.schedule(32);await frames(12)});
          assert.equal(await page.evaluate(()=>[...instances][0].dirty),0);assert.ok(await page.evaluate(width=>[...instances][0].paintedFullBox.width<width,before.prior.width));
          await aligned(page);
        }
        assert.ok(errors.filter(e=>e.includes('intentional-window-test-failure')).length>=2);
        assert.deepEqual(errors.filter(e=>!e.includes('intentional-window-test-failure')),[]);
      }finally{await context.close()}
    });
    await test('window invalidates cached coordinates when the crown gap changes',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'botanical',calls:24,nested:false,cap:260});
      try{
        await page.evaluate(async()=>{const c=document.querySelector('[data-step-process-content]');c.style.height=c.offsetHeight+'px';await frames(15)});
        const prev=await page.evaluate(()=>[...instances][0].paintedCrownSpace);
        await page.evaluate(async()=>{const c=document.querySelector('[data-step-process-content]'),v=[...instances][0];const gap=parseFloat(getComputedStyle(c).rowGap)||0;c.style.setProperty('--dpt-row-gap',(gap+3)+'px');reset();v.schedule(32);await frames(12)});
        const result=await page.evaluate(()=>({space:[...instances][0].paintedCrownSpace,collects:stats.collect||0}));
        assert.ok(result.space>prev,JSON.stringify({prev,result,errors}));assert.ok(result.collects>0);await aligned(page);assert.deepEqual(errors,[]);
      }finally{await context.close()}
    });
    await test('quantized band preserves visible nodes and invalidations during scrolling',async()=>{
      const checks=[];
      for(const cap of [0,260])for(const style of ['quiet','classic','botanical']){
        const {page,context,errors}=await fixture(browser,{style,calls:120,nested:false,cap});
        try{
          await page.evaluate(()=>frames(20));
          // A redundant window-only notification must not commit an unchanged overlay.
          await page.evaluate(async()=>{reset();[...instances][0].schedule(32);await frames(10)});
          assert.equal(await page.evaluate(()=>stats.commitUpdate||0),0,'stable window should skip redundant commit');
          for(const offset of [0,1,7,31,127,255,256,257,400,1000,3000,1000,257,0]){
            await page.evaluate(({offset,cap})=>{const scroller=cap?document.querySelector('[data-step-process-body]'):document.scrollingElement;scroller.scrollTop=offset},{offset,cap});
            await page.evaluate(()=>frames(10));checks.push({cap,style,offset,visible:await aligned(page)});
          }
          for(const z of ['1.25','0.8','1']){
            await page.evaluate(z=>{document.body.style.zoom=z},z);await page.evaluate(()=>frames(16));await aligned(page);
          }
          // A layout/state invalidation in a stable tile must still be committed.
          await page.evaluate(async()=>{reset();const row=document.querySelector('[data-chat-call-id] [data-state]');row.dataset.state='error';row.querySelector('[data-disclosure-row] span').textContent='changed content';await frames(12)});
          assert.ok(await page.evaluate(()=>stats.commitUpdate||0),'state and text updates must commit');
          await aligned(page);
          await page.evaluate(()=>[...instances][0].suspend());
          assert.equal(await page.locator('.dpt-layer').count(),0);
          await page.evaluate(()=>[...instances][0].resume());await page.evaluate(()=>frames(15));await aligned(page);
          await page.evaluate(()=>manager.stop());assert.equal(await page.locator('.dpt-layer').count(),0);assert.deepEqual(errors,[]);
        }finally{await context.close()}
      }
      return {checkedPositions:checks.length,checks};
    });
    await test('quantized band supports nested calls and two scroll containers',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:120,nested:true,cap:260});
      try{
        await page.evaluate(()=>{const pre=document.createElement('div');pre.style.height='400px';document.body.prepend(pre);const post=document.createElement('div');post.style.height='800px';document.body.append(post)});await page.evaluate(()=>frames(12));
        for(const outer of [0,120,300])for(const inner of [0,30,255,257,800,2200,257,0]){
          await page.evaluate(({outer,inner})=>{document.scrollingElement.scrollTop=outer;document.querySelector('[data-step-process-body]').scrollTop=inner},{outer,inner});
          await page.evaluate(()=>frames(12));await aligned(page);
        }
        assert.deepEqual(errors,[]);
      }finally{await context.close()}
    });
    await test('empty rows gain nodes on text insertion or character data without stream rescans',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:1,nested:false});
      try {
        await page.evaluate(()=>{
          const content=document.querySelector('[data-step-process-content]');
          for(const key of ['late-child','late-data','remain-empty']){
            const row=document.createElement('div'); row.dataset.chatFlowKind='reasoning'; row.dataset.chatAnchorKey=key;
            row.innerHTML='<div data-variant="think"><div data-disclosure-row><span></span></div></div>';
            if(key==='late-data')row.querySelector('span').append(document.createTextNode(''));
            content.append(row);
          }
        }); await page.evaluate(()=>frames(15));
        const keys=()=>page.evaluate(()=>[...instances][0].structure.map(e=>e.key));
        assert.deepEqual(await keys(),['g0-0']);
        await page.evaluate(()=>{reset();document.querySelector('[data-chat-anchor-key="late-child"] span').textContent='hello'});
        await page.waitForFunction(()=>[...drawingAll('.dpt-dot')].some(e=>e.dataset.dptKey==='late-child'),null,{timeout:5000});
        await page.evaluate(()=>frames(10));
        assert.ok((await keys()).includes('late-child'));
        await page.evaluate(()=>{reset();document.querySelector('[data-chat-anchor-key="late-child"] span').firstChild.data='hello again'});
        await page.evaluate(()=>frames(10));
        assert.equal(await page.evaluate(()=>stats.collect||0),0,'already indexed text changes do not cause a tree layout');
        await page.evaluate(()=>document.querySelector('[data-chat-anchor-key="late-data"] span').firstChild.data='second');
        await page.waitForFunction(()=>[...drawingAll('.dpt-dot')].some(e=>e.dataset.dptKey==='late-data'),null,{timeout:5000});
        assert.ok(!(await keys()).includes('remain-empty'));
        await page.evaluate(()=>document.querySelector('[data-chat-anchor-key="remain-empty"]').remove());await page.evaluate(()=>frames(10));
        assert.equal(await page.evaluate(()=>[...instances][0].emptyRows.size),0,'removed empty row is released');
        await page.evaluate(()=>{const content=document.querySelector('[data-step-process-content]');for(const key of ['offscreen-one','offscreen-two']){const row=document.createElement('div');row.dataset.chatFlowKind='reasoning';row.dataset.chatAnchorKey=key;row.innerHTML='<div data-variant="think"><div data-disclosure-row><span></span></div></div>';content.append(row)}});
        await page.evaluate(()=>frames(10));
        await page.evaluate(async()=>{const view=[...instances][0];view.inViewport=false;document.querySelector('[data-chat-anchor-key="offscreen-one"] span').textContent='one';await Promise.resolve()});
        assert.equal(await page.evaluate(()=>[...instances][0].emptyRows.size),1,'only still-empty rows remain watched offscreen');
        await page.evaluate(async()=>{document.querySelector('[data-chat-anchor-key="offscreen-two"] span').textContent='two';await Promise.resolve()});
        assert.equal(await page.evaluate(()=>[...instances][0].emptyObserver),null,'observer disconnects without waiting for an offscreen render');
        await page.evaluate(()=>{const view=[...instances][0];view.inViewport=true;view.schedule()});await page.evaluate(()=>frames(10));
        assert.ok((await keys()).includes('offscreen-one'));assert.ok((await keys()).includes('offscreen-two'));
        await page.evaluate(()=>{const row=document.createElement('div');row.dataset.chatFlowKind='reasoning';row.dataset.chatAnchorKey='after-resume';row.innerHTML='<div data-variant="think"><div data-disclosure-row><span></span></div></div>';document.querySelector('[data-step-process-content]').append(row)});
        await page.evaluate(()=>frames(10));
        await page.evaluate(()=>[...instances][0].suspend());
        assert.equal(await page.evaluate(()=>[...instances][0].emptyObserver),null,'suspend disconnects empty-row observer');
        await page.evaluate(()=>[...instances][0].resume());await page.evaluate(()=>frames(10));
        await page.evaluate(()=>{document.querySelector('[data-chat-anchor-key="after-resume"] span').textContent='restored'});
        await page.waitForFunction(()=>[...drawingAll('.dpt-dot')].some(e=>e.dataset.dptKey==='after-resume'),null,{timeout:5000});
        await page.evaluate(()=>manager.stop());
        assert.equal(await page.evaluate(()=>[...instances][0].emptyObserver),null);
        assert.equal(await page.evaluate(()=>[...instances][0].emptyRows.size),0);
        assert.deepEqual(errors,[]); return {};
      }finally{await context.close()}
    });
    await test('classic intensity controls apply the wider presets and preserve saved custom widths',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:2,nested:false});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();api.change({treeStyle:'classic',intensity:'standard',lineWidth:2.8,dotSize:5.6});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='intensity-settings';mount.style.cssText='position:fixed;left:500px;top:0;width:590px;height:750px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(12));
        await page.locator('.dpt-advanced > summary').click();const width=page.getByLabel('线宽',{exact:true});
        assert.equal(Number(await width.inputValue()),2.8,'a saved old preset is not silently overwritten');
        assert.ok(await page.getByText('沿用旧版强度线宽；重新选择强度可应用新预设').isVisible());
        for(const [name,expected,dot] of [['轻',3.1,4.76],['标准',3.8,5.6],['鲜明',4.64,6.72]]){
          const button=page.getByRole('radio',{name,exact:true});await button.click();await page.evaluate(()=>frames(8));
          assert.equal(Number(await width.inputValue()),expected);assert.equal(await button.getAttribute('aria-checked'),'true');
          assert.equal(await page.evaluate(()=>api.getSettings().dotSize),dot);
        }
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').lineWidth===4.64);
        await width.fill('12');await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),12);assert.equal(await page.evaluate(()=>api.getSettings().lineWidth),12);
        await page.getByRole('radio',{name:'标准',exact:true}).click();await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),3.8);
        await page.getByRole('radio',{name:/植物手稿/}).click();await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),4.6,'botanical uses its own updated preset');
        await page.getByRole('radio',{name:/安静线条/}).click();await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),1.5,'quiet intensity remains unchanged');
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('botanical intensity controls apply the narrower presets and preserve saved widths',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'botanical',calls:2,nested:false});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();api.change({treeStyle:'botanical',intensity:'standard',lineWidth:5.6,dotSize:5.6});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='intensity-settings';mount.style.cssText='position:fixed;left:500px;top:0;width:590px;height:750px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(12));
        await page.locator('.dpt-advanced > summary').click();const width=page.getByLabel('线宽',{exact:true});
        assert.equal(Number(await width.inputValue()),5.6,'a saved old preset is not silently overwritten');
        assert.ok(await page.getByText('沿用旧版强度线宽；重新选择强度可应用新预设').isVisible());
        for(const [name,expected,dot] of [['轻',3.2,4.76],['标准',4.6,5.6],['鲜明',6.28,6.72]]){
          const button=page.getByRole('radio',{name,exact:true});await button.click();await page.evaluate(()=>frames(8));
          assert.equal(Number(await width.inputValue()),expected);assert.equal(await button.getAttribute('aria-checked'),'true');
          assert.equal(await page.evaluate(()=>api.getSettings().dotSize),dot);
        }
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').lineWidth===6.28);
        await width.fill('12');await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),12);assert.equal(await page.evaluate(()=>api.getSettings().lineWidth),12);
        await page.getByRole('radio',{name:'标准',exact:true}).click();await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),4.6);
        await page.getByRole('radio',{name:/经典曲线/}).click();await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),3.8,'classic intensity remains unchanged');
        await page.getByRole('radio',{name:/安静线条/}).click();await page.evaluate(()=>frames(8));
        assert.equal(Number(await width.inputValue()),1.5,'quiet intensity remains unchanged');
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('IDE presets preserve edits, preview both themes, and do not rebuild calls',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',codeLayout:'function',calls:3,nested:false});
      try {
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          window.paletteChatSyncs=0;const sync=api.TreeView.prototype.syncCodeDecorations;
          api.TreeView.prototype.syncCodeDecorations=function(...args){if(this.content.closest('#flow'))paletteChatSyncs++;return sync.apply(this,args)};
          const nodes=new Map();for(let i=0;i<3;i++)nodes.set('g0-'+i,{kind:'tool-call',data:{root:{callId:'g0-'+i,kind:'tool-result',isError:false,call:{name:'read',argsRaw:JSON.stringify({path:'src/file'+i+'.js'})},subCalls:[]}}});
          api.setCodeSource({sync(){},read(){return {key:'preset-test',nodes}}});
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='preset-settings';mount.style.cssText='position:fixed;z-index:1000;left:500px;top:0;width:590px;height:750px;overflow:auto;background:#fff';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });
        await page.waitForSelector('#flow .dpt-code-expression');await page.evaluate(()=>frames(8));
        await page.evaluate(()=>{window.originalExpression=document.querySelector('#flow .dpt-code-expression');window.initialPaletteChatSyncs=paletteChatSyncs});
        const light=page.getByLabel('浅色配色方案'),dark=page.getByLabel('深色配色方案'),background=page.getByLabel('代码背景');
        assert.equal(await light.inputValue(),'vscode');assert.equal(await dark.inputValue(),'jetbrains');assert.equal(await background.inputValue(),'theme');
        assert.equal(await page.getByLabel('代码形态').inputValue(),'function');assert.equal(await page.getByLabel('展示语言').inputValue(),'python');
        await dark.selectOption('vscode');
        await page.getByText('浅色代码颜色',{exact:true}).click();await page.getByText('深色代码颜色',{exact:true}).click();
        const lightFunction=page.getByLabel('浅色函数和工具颜色值'),darkFunction=page.getByLabel('深色函数和工具颜色值');
        await lightFunction.fill('#2468AC');await darkFunction.fill('#AABBCC');
        await light.selectOption('catppuccin');assert.equal(await lightFunction.inputValue(),'#1B5EE0');
        await lightFunction.fill('#102030');await light.selectOption('dracula');assert.equal(await lightFunction.inputValue(),'#14710A');
        await light.selectOption('catppuccin');assert.equal(await lightFunction.inputValue(),'#102030');
        await page.getByRole('button',{name:'恢复浅色代码颜色'}).click();await page.evaluate(()=>frames(4));assert.equal(await lightFunction.inputValue(),'#1B5EE0');
        await light.selectOption('vscode');assert.equal(await lightFunction.inputValue(),'#2468AC');assert.equal(await darkFunction.inputValue(),'#AABBCC');
        await dark.selectOption('jetbrains');assert.equal(await darkFunction.inputValue(),'#FFC66D');
        await dark.selectOption('vscode');assert.equal(await darkFunction.inputValue(),'#AABBCC');
        const preview=page.locator('.dpt-preview-stage'),pc=preview.locator('[data-step-process-content]');
        await background.selectOption('host');await page.evaluate(()=>frames(6));
        const hostBackground=await pc.evaluate(el=>getComputedStyle(el).backgroundColor);
        await background.selectOption('theme');
        const options=[['vscode','#ffffff','#1e1e1e'],['jetbrains','#ffffff','#2b2b2b'],['catppuccin','#eff1f5','#1e1e2e'],['dracula','#fffbeb','#282a36']];
        const rgb=hex=>{const n=hex.slice(1).match(/../g).map(x=>parseInt(x,16));return `rgb(${n.join(', ')})`};
        for(const [id,lightBg,darkBg] of options){
          await light.selectOption(id);await dark.selectOption(id);
          for(const [mode,bg] of [['light',lightBg],['dark',darkBg]]){
            await page.getByLabel('预览主题').selectOption(mode);await page.evaluate(()=>frames(6));
            assert.equal(await pc.evaluate(el=>getComputedStyle(el).backgroundColor),rgb(bg),id+' '+mode);
            await preview.screenshot({path:path.join(out,`preset-${id}-${mode}.png`)});
          }
        }
        await page.getByLabel('预览主题').selectOption('light');await page.evaluate(()=>frames(6));
        assert.equal(await page.locator('#flow [data-step-process-content]').evaluate(el=>getComputedStyle(el).backgroundColor),rgb('#fffbeb'));
        await page.evaluate(()=>document.documentElement.setAttribute('data-ds-dark-theme',''));await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-step-process-content]').evaluate(el=>getComputedStyle(el).backgroundColor),rgb('#282a36'));
        assert.equal(await page.evaluate(()=>originalExpression===document.querySelector('#flow .dpt-code-expression')),true);
        assert.equal(await page.evaluate(()=>paletteChatSyncs),await page.evaluate(()=>initialPaletteChatSyncs),'colour-only changes must not reconvert chat calls');
        await page.evaluate(()=>{for(const view of instances)if(view.content.closest('#flow'))view.suspend()});
        assert.equal(await page.locator('#flow [data-step-process-content]').getAttribute('data-dpt-code-background'),'theme');
        await page.evaluate(()=>{for(const view of instances)if(view.content.closest('#flow'))view.resume()});await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-step-process-content]').evaluate(el=>getComputedStyle(el).backgroundColor),rgb('#282a36'));
        await background.selectOption('host');await page.evaluate(()=>frames(6));
        assert.equal(await pc.evaluate(el=>getComputedStyle(el).backgroundColor),hostBackground);
        await page.getByLabel('代码形态').selectOption('braces');await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-dpt-code-layout="function"]').count(),0);
        await background.selectOption('theme');await page.evaluate(()=>frames(6));
        assert.equal(await page.locator('#flow [data-step-process-content]').evaluate(el=>getComputedStyle(el).backgroundColor),rgb('#282a36'));
        assert.equal(await pc.evaluate(el=>getComputedStyle(el).backgroundColor),rgb('#fffbeb'));
        await background.selectOption('host');await page.evaluate(()=>frames(6));
        await page.getByRole('radio',{name:/安静线条/}).click();await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-dpt-code-background]').count(),0);
        await page.waitForFunction(()=>{const s=JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}');return s.codeLightPreset==='dracula'&&s.codeDarkPreset==='dracula'&&s.codeBackgroundMode==='host'&&s.codePaletteProfiles.light.vscode.function==='#2468ac'&&s.codePaletteProfiles.dark.vscode.function==='#aabbcc'});
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});
        await page.reload();await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });
        await page.evaluate(()=>frames(8));await page.getByRole('radio',{name:/代码块/}).click();
        assert.equal(await page.getByLabel('浅色配色方案').inputValue(),'dracula');
        assert.equal(await page.getByLabel('深色配色方案').inputValue(),'dracula');
        await page.getByLabel('浅色配色方案').selectOption('vscode');await page.getByLabel('深色配色方案').selectOption('vscode');
        await page.getByText('浅色代码颜色',{exact:true}).click();await page.getByText('深色代码颜色',{exact:true}).click();await page.evaluate(()=>frames(4));
        assert.equal(await page.getByLabel('浅色函数和工具颜色值').inputValue(),'#2468AC');
        assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.getByRole('button',{name:'恢复默认',exact:true}).click();
        assert.equal(await page.getByRole('radio',{name:/代码块/}).getAttribute('aria-checked'),'true');
        assert.equal(await page.getByLabel('代码形态').inputValue(),'function');assert.equal(await page.getByLabel('展示语言').inputValue(),'python');
        assert.equal(await page.getByLabel('浅色配色方案').inputValue(),'vscode');assert.equal(await page.getByLabel('深色配色方案').inputValue(),'jetbrains');
        assert.equal(await page.getByLabel('代码背景').inputValue(),'theme');
        await page.getByText('深色代码颜色',{exact:true}).click();assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#FFC66D');
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('code colors update chat and both previews, persist and reset independently',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'code',calls:3,nested:true});
      try {
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='code-colors-settings';mount.style.cssText='position:fixed;left:500px;top:0;width:590px;height:750px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(12));
        await page.getByRole('radio',{name:/代码块/}).click();await page.getByLabel('代码形态').selectOption('function');
        await page.getByText('浅色代码颜色',{exact:true}).click();await page.getByText('深色代码颜色',{exact:true}).click();
        await page.getByLabel('浅色函数和工具颜色值').fill('#2468AC');
        await page.getByLabel('浅色字符串和文件颜色选择').fill('#9a3210');
        await page.getByLabel('深色函数和工具颜色值').fill('#AABBCC');
        await page.getByLabel('深色一级括号颜色选择').fill('#77dd99');
        await page.getByLabel('预览主题').selectOption('light');await page.evaluate(()=>frames(12));
        const preview=page.locator('.dpt-preview-stage');
        await preview.scrollIntoViewIfNeeded();await page.evaluate(()=>frames(8));
        assert.equal(await preview.locator('.dpt-function-stats').innerText(),'已加载调用 4 · 已记录失败 0');
        await page.getByLabel('预览状态').selectOption('error');await preview.scrollIntoViewIfNeeded();await page.evaluate(()=>frames(12));
        assert.ok((await preview.locator('.dpt-code-error').innerText()).includes('示例：无法写入结果文件'));
        assert.equal(await preview.locator('.dpt-function-stats').innerText(),'已加载调用 4 · 已记录失败 1');
        await page.getByLabel('预览状态').selectOption('completed');await page.evaluate(()=>frames(8));
        assert.equal(await preview.locator('.dpt-code-error').count(),0);
        const color=(selector)=>page.locator(selector).first().evaluate(el=>getComputedStyle(el).color);
        assert.equal(await color('.dpt-preview-stage .dpt-function-header [data-token="function"]'),'rgb(36, 104, 172)');
        assert.equal(await color('.dpt-preview-stage .dpt-function-header [data-token="string"]'),'rgb(154, 50, 16)');
        await page.getByLabel('代码形态').selectOption('braces');await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-dpt-code-suffix]').first().evaluate(el=>getComputedStyle(el).color),'rgb(36, 104, 172)');
        await page.getByLabel('代码形态').selectOption('function');await page.evaluate(()=>frames(8));
        await page.getByLabel('预览主题').selectOption('dark');await page.evaluate(()=>frames(8));
        assert.equal(await color('.dpt-preview-stage .dpt-function-header [data-token="function"]'),'rgb(170, 187, 204)');
        assert.equal(await color('.dpt-preview-stage .dpt-function-header [data-token="pair"]'),'rgb(119, 221, 153)');
        await page.getByLabel('代码形态').selectOption('braces');await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-dpt-code-suffix]').first().evaluate(el=>getComputedStyle(el).color),'rgb(36, 104, 172)','preview does not alter chat theme');
        await page.evaluate(()=>document.documentElement.setAttribute('data-ds-dark-theme',''));await page.evaluate(()=>frames(8));
        assert.equal(await page.locator('#flow [data-dpt-code-suffix]').first().evaluate(el=>getComputedStyle(el).color),'rgb(170, 187, 204)');
        await page.getByLabel('代码形态').selectOption('function');await page.getByLabel('预览主题').selectOption('current');await page.evaluate(()=>frames(8));
        assert.equal(await color('.dpt-preview-stage .dpt-function-header [data-token="function"]'),'rgb(170, 187, 204)','current preview follows the host theme');
        assert.equal(await page.getByLabel('展示语言').inputValue(),'python');
        await page.getByLabel('展示语言').selectOption('javascript');await page.evaluate(()=>frames(12));
        assert.match(await preview.locator('.dpt-function-header').innerText(),/^function /);
        assert.match(await preview.locator('.dpt-function-tab').innerText(),/\.js$/);
        assert.equal(await preview.locator('.dpt-function-footer').count(),1);
        await page.getByLabel('代码形态').selectOption('braces');assert.equal(await page.getByLabel('展示语言').count(),0);
        await page.getByLabel('代码形态').selectOption('function');assert.equal(await page.getByLabel('展示语言').inputValue(),'javascript');
        await page.waitForFunction(()=>{const s=JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}');return s.codeLanguage==='javascript'&&s.codeLightFunction==='#2468ac'&&s.codeLightString==='#9a3210'&&s.codeDarkFunction==='#aabbcc'&&s.codeDarkPair1==='#77dd99'});
        await page.reload();await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(10));
        assert.equal(await page.getByLabel('展示语言').inputValue(),'javascript');
        await page.getByText('浅色代码颜色',{exact:true}).click();await page.getByText('深色代码颜色',{exact:true}).click();
        assert.equal(await page.getByLabel('浅色函数和工具颜色值').inputValue(),'#2468AC');assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        const input=page.getByLabel('浅色函数和工具颜色值');await input.fill('#NOPE');await input.blur();assert.equal(await input.inputValue(),'#2468AC');
        await page.getByRole('button',{name:'恢复浅色代码颜色'}).click();await page.evaluate(()=>frames(8));
        assert.equal(await input.inputValue(),'#BB8009');assert.equal(await page.getByLabel('浅色字符串和文件颜色值').inputValue(),'#A31515');
        assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.getByRole('button',{name:'恢复深色代码颜色'}).click();await page.evaluate(()=>frames(8));
        assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#FFC66D');
        await page.getByLabel('深色函数和工具颜色值').fill('#AABBCC');
        await page.getByRole('radio',{name:/安静线条/}).click();await page.getByRole('radio',{name:/代码块/}).click();
        await page.getByText('深色代码颜色',{exact:true}).click();assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.getByLabel('展示语言').selectOption('c');await page.evaluate(()=>frames(10));
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-header').innerText(),/^void task_01\(void\) \{/);
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-tab').innerText(),/\.c$/);
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').codeLanguage==='c');
        await page.reload();await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(10));
        assert.equal(await page.getByLabel('展示语言').inputValue(),'c');
        await page.getByText('深色代码颜色',{exact:true}).click();assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.getByLabel('展示语言').selectOption('cpp');await page.evaluate(()=>frames(10));
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-header').innerText(),/^void task_01\(\) \{/);
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-tab').innerText(),/\.cpp$/);
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').codeLanguage==='cpp');
        await page.reload();await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(10));
        assert.equal(await page.getByLabel('展示语言').inputValue(),'cpp');
        await page.getByText('深色代码颜色',{exact:true}).click();assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.getByLabel('展示语言').selectOption('java');await page.evaluate(()=>frames(10));
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-header').innerText(),/^void 检查项目\(\) \{/);
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-tab').innerText(),/\.java$/);
        assert.equal(await page.locator('.dpt-preview-stage .dpt-function-readonly').innerText(),'执行记录 · Java 风格');
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').codeLanguage==='java');
        await page.reload();await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(10));
        assert.equal(await page.getByLabel('展示语言').inputValue(),'java');
        await page.getByText('深色代码颜色',{exact:true}).click();assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.getByLabel('展示语言').selectOption('go');await page.evaluate(()=>frames(10));
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-header').innerText(),/^func 检查项目\(\) \{/);
        assert.match(await page.locator('.dpt-preview-stage .dpt-function-tab').innerText(),/\.go$/);
        assert.equal(await page.locator('.dpt-preview-stage .dpt-function-readonly').innerText(),'执行记录 · Go 风格');
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').codeLanguage==='go');
        await page.reload();await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');document.body.append(mount);window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(10));
        assert.equal(await page.getByLabel('展示语言').inputValue(),'go');
        await page.getByText('深色代码颜色',{exact:true}).click();assert.equal(await page.getByLabel('深色函数和工具颜色值').inputValue(),'#AABBCC');
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});
        assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--dpt-code-dark-function')),'');
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('state colors remain independent across themes, styles, preview and reload',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:3,nested:true});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();
          document.querySelector('[data-chat-call-id="g0-1"] > [data-state]').dataset.state='running';
          document.querySelector('[data-chat-call-id="g0-2"] > [data-state]').dataset.state='error';
          window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='colors-settings';mount.style.cssText='position:fixed;left:500px;top:0;width:590px;height:750px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(14));
        const fill=(selector)=>page.locator(selector).first().evaluate(el=>getComputedStyle(el).fill);
        const chatRun='#flow .dpt-dot.dpt-running', chatError='#flow .dpt-dot.dpt-error';
        const previewRun='.dpt-preview-stage .dpt-dot.dpt-running', previewError='.dpt-preview-stage .dpt-dot.dpt-error';
        assert.equal(await fill(chatRun),'rgb(113, 144, 177)');
        assert.equal(await fill(chatError),'rgb(199, 118, 110)');
        assert.equal(await page.getByLabel('浅色运行颜色值').inputValue(),'#7190B1');
        assert.equal(await page.getByLabel('深色错误颜色值').inputValue(),'#D59188');
        await page.getByLabel('浅色运行颜色值').fill('#3478A2');
        await page.getByLabel('浅色错误颜色选择').fill('#c85140');
        await page.getByLabel('深色运行颜色值').fill('#2A5BB1');
        await page.getByLabel('深色错误颜色值').fill('#B24F75');
        await page.locator('.dpt-advanced > summary').click();
        await page.getByLabel('缩进',{exact:true}).fill('33');
        await page.locator('.dpt-advanced > summary').click();
        for(const style of ['经典曲线','安静线条','植物手稿']) {
          await page.getByRole('radio',{name:new RegExp(style)}).click();
          assert.equal(await page.getByRole('heading',{name:'状态颜色'}).count(),1,style);
          assert.equal(await page.getByRole('radiogroup',{name:'强度'}).count(),1,style);
          assert.equal(await page.locator('.dpt-controls > details.dpt-advanced').count(),1,style);
          assert.equal(await page.getByLabel('浅色运行颜色值').inputValue(),'#3478A2',style);
          assert.equal(await page.getByRole('button',{name:'恢复状态颜色'}).count(),1,style);
        }
        await page.getByRole('radio',{name:/代码块/}).click();
        for(const layout of ['function','braces']) {
          await page.getByRole('combobox',{name:'代码形态'}).selectOption(layout);
          assert.equal(await page.getByRole('heading',{name:'状态颜色'}).count(),0,layout);
          assert.equal(await page.getByText('运行和错误状态单独着色；可分别设置浅色和深色。').count(),0,layout);
          assert.equal(await page.getByLabel('浅色运行颜色值').count(),0,layout);
          assert.equal(await page.getByRole('button',{name:'恢复状态颜色'}).count(),0,layout);
          assert.equal(await page.getByRole('heading',{name:'强度'}).count(),0,layout);
          assert.equal(await page.getByRole('radiogroup',{name:'强度'}).count(),0,layout);
          assert.equal(await page.locator('.dpt-controls > details.dpt-advanced').count(),0,layout);
          assert.equal(await page.getByRole('combobox',{name:'代码背景'}).count(),1,layout);
        }
        await page.waitForFunction(()=>{const s=JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}');return s.treeStyle==='code'&&s.runningColorLight==='#3478a2'&&s.errorColorDark==='#b24f75'});
        await page.getByRole('radio',{name:/经典曲线/}).click();
        assert.equal(await page.getByLabel('浅色运行颜色值').inputValue(),'#3478A2');
        assert.equal(await page.getByLabel('深色错误颜色值').inputValue(),'#B24F75');
        await page.locator('.dpt-advanced > summary').click();
        assert.equal(await page.getByLabel('缩进',{exact:true}).inputValue(),'33');
        await page.locator('.dpt-advanced > summary').click();
        await page.getByLabel('预览状态').selectOption('running');
        await page.getByLabel('预览主题').selectOption('light');await page.locator('.dpt-preview-stage').scrollIntoViewIfNeeded();await page.evaluate(()=>frames(10));
        assert.equal(await fill(chatRun),'rgb(52, 120, 162)');
        assert.equal(await fill(chatError),'rgb(200, 81, 64)');
        assert.equal(await fill('#flow .dpt-edge.dpt-live'),'rgb(52, 120, 162)');
        assert.equal(await fill('#flow .dpt-edge.dpt-error'),'rgb(200, 81, 64)');
        assert.equal(await fill(previewRun),'rgb(52, 120, 162)');
        await page.getByLabel('预览主题').selectOption('dark');await page.evaluate(()=>frames(8));
        assert.equal(await fill(previewRun),'rgb(42, 91, 177)');
        assert.equal(await fill(chatRun),'rgb(52, 120, 162)','preview theme does not change chat');
        await page.getByLabel('预览状态').selectOption('error');await page.evaluate(()=>frames(8));
        assert.equal(await fill(previewError),'rgb(178, 79, 117)');
        await page.locator('.dpt-preview-stage').screenshot({path:path.join(out,'state-colors-preview-dark.png')});
        await page.evaluate(()=>document.body.setAttribute('data-ds-dark-theme',''));await page.evaluate(()=>frames(8));
        assert.equal(await fill(chatRun),'rgb(42, 91, 177)');
        assert.equal(await fill(chatError),'rgb(178, 79, 117)');
        await page.getByLabel('预览主题').selectOption('current');await page.evaluate(()=>frames(8));
        assert.equal(await fill(previewError),'rgb(178, 79, 117)');
        await page.evaluate(()=>{document.body.removeAttribute('data-ds-dark-theme');document.documentElement.setAttribute('data-ds-dark-theme','')});
        await page.evaluate(()=>frames(8));assert.equal(await fill(chatRun),'rgb(42, 91, 177)');
        await page.getByRole('radio',{name:/安静线条/}).click();await page.evaluate(()=>frames(10));
        assert.equal(await fill(chatRun),'rgb(42, 91, 177)');assert.equal(await fill(chatError),'rgb(178, 79, 117)');
        const quietStroke=await page.locator('#flow .dpt-edge.dpt-live').first().evaluate(el=>getComputedStyle(el).stroke);
        assert.notEqual(quietStroke,'rgb(42, 91, 177)','quiet branches remain neutral');
        await page.getByRole('radio',{name:/植物手稿/}).click();await page.evaluate(()=>frames(12));
        assert.equal(await fill(chatRun),'rgb(42, 91, 177)');assert.equal(await fill(chatError),'rgb(178, 79, 117)');
        assert.notEqual(await fill('#flow .dpt-edge.dpt-live'),'rgb(42, 91, 177)','botanical branches retain their wood');
        await page.locator('.dpt-advanced > summary').click();await page.getByLabel('缩进',{exact:true}).fill('33');
        await page.waitForFunction(()=>{const x=JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}');return x.runningColorLight==='#3478a2'&&x.errorColorLight==='#c85140'&&x.runningColorDark==='#2a5bb1'&&x.errorColorDark==='#b24f75'&&x.treeStyle==='botanical'&&x.indent===33});
        await page.evaluate(()=>document.getElementById('colors-settings').style.width='320px');await page.evaluate(()=>frames(8));
        const overflow=await page.locator('.dpt-colors').evaluate(el=>el.scrollWidth>el.clientWidth||[...el.children].some(child=>child.scrollWidth>child.clientWidth));
        assert.equal(overflow,false,'color controls fit a narrow settings panel');
        await page.locator('.dpt-colors').scrollIntoViewIfNeeded();
        const unobscured=await page.locator('.dpt-colors').evaluate(el=>[...el.children].every(child=>{
          const r=child.getBoundingClientRect(),hit=document.elementFromPoint(r.left+8,r.top+8);return hit===child||child.contains(hit);
        }));
        assert.equal(unobscured,true,'the preview does not cover color controls');
        await page.locator('.dpt-colors').screenshot({path:path.join(out,'state-colors-controls.png')});
        await page.reload();
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').runningColorLight),'#3478a2','saved color survives document reload');
        await page.evaluate(setup);
        await page.addScriptTag({path:path.join(reactRoot,'react/umd/react.development.js')});
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.addScriptTag({content:tested});
        await page.evaluate(()=>{
          window.plugin=moduleSpec.factory(name=>{if(name==='react')return React;throw Error(name)});window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='colors-settings';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(10));
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').runningColorLight),'#3478a2','initializing the module preserves saved color');
        assert.equal(await page.evaluate(()=>api.normalize(JSON.parse(localStorage.getItem('dsh.process-tree.v1'))).runningColorLight),'#3478a2','saved settings normalize correctly');
        assert.equal(await page.evaluate(()=>window[Symbol.for('dsh.process-tree.pending-settings')]?.runningColorLight??null),null,'no pending edit overrides saved settings');
        assert.equal(await page.evaluate(()=>api.getSettings().runningColorLight),'#3478a2','the initialized module reads the saved color');
        assert.equal(await page.getByLabel('浅色运行颜色值').inputValue(),'#3478A2');
        assert.equal(await page.getByLabel('浅色错误颜色值').inputValue(),'#C85140');
        assert.equal(await page.getByLabel('深色运行颜色值').inputValue(),'#2A5BB1');
        assert.equal(await page.getByLabel('深色错误颜色值').inputValue(),'#B24F75');
        await page.locator('.dpt-advanced > summary').click();assert.equal(await page.getByLabel('缩进',{exact:true}).inputValue(),'33');
        const input=page.getByLabel('浅色运行颜色值');await input.fill('#NOPE');await input.blur();
        assert.equal(await input.inputValue(),'#3478A2','invalid color restores the previous value');
        await page.getByRole('button',{name:'恢复状态颜色'}).click();await page.evaluate(()=>frames(8));
        assert.equal(await input.inputValue(),'#7190B1');
        assert.equal(await page.getByLabel('深色错误颜色值').inputValue(),'#D59188');
        assert.equal(await page.getByRole('radio',{name:/植物手稿/}).getAttribute('aria-checked'),'true','color reset preserves style');
        assert.equal(await page.getByLabel('缩进',{exact:true}).inputValue(),'33','color reset preserves other settings');
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});
        assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--dpt-running-light')),'');
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('last top-level fork joins the trunk smoothly without changing other rows',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:4,nested:false});
      try{
        await page.evaluate(()=>{
          const content=document.querySelector('[data-step-process-content]');
          const think=document.createElement('div');
          think.dataset.chatFlowKind='reasoning';think.dataset.chatAnchorKey='last-think';
          think.innerHTML='<div data-variant="think"><div data-disclosure-row>思考</div></div>';
          content.insertBefore(think,content.lastElementChild);
        });await page.evaluate(()=>frames(10));
        const sample=()=>page.evaluate(()=>{
          const view=[...instances].find(v=>!v.stopped&&v.model);
          const trunk=view.model.edges.find(e=>e.key==='trunk:to:g0-3');
          const branch=view.model.edges.find(e=>e.key==='topbranch:g0-3');
          const earlier=view.model.edges.find(e=>e.key==='trunk:to:g0-1');
          const earlierBranch=view.model.edges.find(e=>e.key==='topbranch:g0-1');
          const read=e=>view.edgeRecords.get(e.key).path.dataset;
          return {trunkStart:+read(trunk).startWidth,trunkEnd:+read(trunk).endWidth,
            branchStart:+read(branch).startWidth,earlierEnd:+read(earlier).endWidth,
            earlierSource:earlierBranch.sourceWidth,dotRadius:+view.dotEls.get('dot:last-think').getAttribute('r')};
        });
        const samples=[];let dotRadius;
        for(const fusion of [.3,0,.15,.7,1]){
          await page.evaluate(fusion=>api.change({rootFusion:fusion,lineWidth:12,thicknessDecay:.6,indent:30,dotFollowWidth:true}),fusion);
          await page.evaluate(()=>frames(8));
          const result=await sample();samples.push({fusion,...result});
          if(fusion===.3)await page.locator('[data-step-process-content]').screenshot({path:path.join(out,'last-top-level-fork.png')});
          assert.ok(Math.abs(result.trunkEnd-result.branchStart)<.002,JSON.stringify({fusion,...result}));
          assert.ok(result.trunkEnd<=result.trunkStart+.002,JSON.stringify({fusion,...result}));
          assert.ok(Math.abs(result.earlierEnd-result.earlierSource)<.002,JSON.stringify({fusion,...result}));
          if(dotRadius===undefined)dotRadius=result.dotRadius;else assert.equal(result.dotRadius,dotRadius);
        }
        await page.evaluate(()=>api.change({rootFusion:.3}));await page.evaluate(()=>frames(8));
        const terminal=await sample();
        await page.evaluate(()=>{
          const think=document.createElement('div');think.dataset.chatFlowKind='reasoning';think.dataset.chatAnchorKey='trailing-think';
          think.innerHTML='<div data-variant="think"><div data-disclosure-row>之后的思考</div></div>';
          document.querySelector('[data-step-process-content]').append(think);
        });await page.evaluate(()=>frames(10));
        const continuing=await sample();
        assert.ok(continuing.trunkEnd>terminal.trunkEnd+.1,'a later row restores the full trunk width at this fork');
        assert.equal(continuing.dotRadius,terminal.dotRadius,'the earlier thinking dot is unchanged');
        await page.evaluate(()=>document.querySelector('[data-chat-anchor-key="trailing-think"]').hidden=true);await page.evaluate(()=>frames(10));
        const hidden=await sample();
        assert.ok(Math.abs(hidden.trunkEnd-hidden.branchStart)<.002,'a hidden trailing row does not prevent the terminal join');
        await page.evaluate(()=>{const row=document.querySelector('[data-chat-anchor-key="trailing-think"]');row.hidden=false;row.style.display='none'});await page.evaluate(()=>frames(10));
        const cssHidden=await sample();
        assert.ok(Math.abs(cssHidden.trunkEnd-cssHidden.branchStart)<.002,'a CSS-hidden trailing row does not prevent the terminal join');
        assert.deepEqual(errors,[]);return {samples,terminal,continuing,hidden,cssHidden};
      }finally{await context.close()}
    });
    await test('viewport windows do not make intermediate top-level forks terminal',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:120,nested:false,cap:260});
      try{
        await page.evaluate(()=>api.change({rootFusion:.3,lineWidth:12,thicknessDecay:.6,indent:30}));await page.evaluate(()=>frames(10));
        const read=()=>page.evaluate(()=>{
          const view=[...instances].find(v=>!v.stopped&&v.model), rows=view.model.nodes.filter(n=>n.depth===1);
          const last=rows.at(-1), trunk=view.model.edges.find(e=>e.key==='trunk:to:'+last.key), branch=view.model.edges.find(e=>e.key==='topbranch:'+last.key);
          if(!trunk||!branch)return {last:last.key,total:view.roots.length,hasPaths:false};
          const end=+view.edgeRecords.get(trunk.key).path.dataset.endWidth;
          return {last:last.key,total:view.roots.length,hasPaths:true,end,source:branch.sourceWidth};
        });
        const early=await read();assert.equal(early.total,120);assert.ok(early.hasPaths);assert.notEqual(early.last,'g0-119');
        assert.ok(Math.abs(early.end-early.source)<.002,JSON.stringify(early));
        await page.evaluate(()=>{const body=document.querySelector('[data-step-process-body]');body.scrollTop=body.scrollHeight});await page.evaluate(()=>frames(15));
        const late=await page.evaluate(()=>{
          const view=[...instances].find(v=>!v.stopped&&v.model),trunk=view.model.edges.find(e=>e.key==='trunk:to:g0-119'),branch=view.model.edges.find(e=>e.key==='topbranch:g0-119');
          return {present:!!trunk&&!!branch,end:trunk?+view.edgeRecords.get(trunk.key).path.dataset.endWidth:null,start:branch?+view.edgeRecords.get(branch.key).path.dataset.startWidth:null};
        });
        assert.ok(late.present,JSON.stringify(late));assert.ok(Math.abs(late.end-late.start)<.002,JSON.stringify(late));
        assert.deepEqual(errors,[]);return {early,late};
      }finally{await context.close()}
    });
    await test('nested stem tapers smoothly into its last fork at every fusion level',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:4});
      try{
        const samples=[];
        for(const fusion of [0,.15,.3,.7,1]){
          await page.evaluate(fusion=>api.change({rootFusion:fusion,lineWidth:8,thicknessDecay:.6,indent:30}),fusion);
          await page.evaluate(()=>frames(8));
          const result=await page.evaluate(()=>{
            const view=[...instances].find(v=>v.model?.edges.some(e=>e.type==='trunk-child'));
            const stem=view.model.edges.find(e=>e.type==='trunk-child');
            const fork=view.model.edges.find(e=>e.type==='branch' && Math.abs(e.curve[0][0].y-stem.stemEnd)<.01 && Math.abs(e.curve[0][0].x-stem.curve[0][0].x)<.01);
            const stemPath=view.edgeRecords.get(stem.key).path, forkPath=view.edgeRecords.get(fork.key).path;
            return {start:+stemPath.dataset.startWidth,end:+stemPath.dataset.endWidth,forkStart:+forkPath.dataset.startWidth,span:stem.stemEnd-stem.taperStart};
          });
          assert.ok(result.span>0);assert.ok(Math.abs(result.end-result.forkStart)<.002,JSON.stringify({fusion,...result}));
          assert.ok(result.end<=result.start+.002,JSON.stringify({fusion,...result}));samples.push({fusion,...result});
          if(fusion===0)await page.screenshot({path:path.join(out,'low-fusion-fork.png')});
        }
        assert.deepEqual(errors,[]);return {samples};
      }finally{await context.close()}
    });
    await test('same-size text, quiet decoration and incremental state',async()=>{
      const {page,context,errors}=await fixture(browser);
      try{
        const samples={};
        for(const kind of ['text','quiet','state']){
          await page.evaluate(kind=>{reset();const h=document.querySelector('[data-disclosure-row]');if(kind==='text')h.firstChild.textContent='工具 0';if(kind==='quiet'){const e=document.createElement('span');e.dataset.dshClaudeQuiet='';h.append(e)}if(kind==='state')document.querySelector('[data-state]').dataset.state='running'},kind);
          await page.evaluate(()=>frames());samples[kind]=await page.evaluate(()=>({stats:{...stats},rectReads}));
          assert.equal(samples[kind].stats.collect||0,0);assert.equal(samples[kind].rectReads,0);
        }
        assert.deepEqual(errors,[]);return {samples};
      }finally{await context.close()}
    });
    await test('quiet fast path, bounded paint and style switches',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:400});
      try{
        const initial=await page.evaluate(()=>({dots:drawingAll('.dpt-dot').length,halos:drawingAll('.dpt-halo').length,materials:drawingAll('.dpt-layer linearGradient,.dpt-layer radialGradient').length,edges:drawingAll('.dpt-edge').length,strokes:drawingAll('.dpt-stroke').length,outlineCalls:stats.branchBody||0,pathChars:[...drawingAll('.dpt-edge')].reduce((s,e)=>s+e.getAttribute('d').length,0)}));
        assert.ok(initial.dots<80);assert.equal(initial.halos,0);assert.equal(initial.materials,0);assert.equal(initial.edges,initial.strokes);assert.equal(initial.outlineCalls,0);
        for(const style of ['classic','botanical','quiet']){
          await page.evaluate(style=>api.change({treeStyle:style,...api.STYLE_PRESETS[style]}),style);await page.evaluate(()=>frames(8));await aligned(page);
          const value=await page.evaluate(()=>({crowns:document.querySelectorAll('.dpt-crown-portal').length,halos:[...instances].reduce((n,v)=>n+(v.svg?.querySelectorAll('.dpt-halo').length||0),0),strokes:[...instances].reduce((n,v)=>n+(v.svg?.querySelectorAll('.dpt-stroke').length||0),0)}));
          if(style==='botanical'){assert.ok(value.crowns>0);assert.ok(value.halos>0)}else{assert.equal(value.crowns,0);assert.equal(value.halos,0)}
        }
        await page.evaluate(()=>api.change({thicknessDecay:.5}));await page.evaluate(()=>frames());assert.equal(await page.locator('.dpt-stroke').count(),0);
        assert.deepEqual(errors,[]);return {initial};
      }finally{await context.close()}
    });
    await test('viewport selection preserves nested order without walking the full history',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:1200,nested:true,cap:260});
      try {
        const result=await page.evaluate(()=>{
          const v=[...instances][0],all=v.structure;let reads=0;
          v.structure=new Proxy(all,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver)}});
          const selected=v.selectedEntries();v.structure=all;
          const expected=all.filter(e=>selected.includes(e));
          return {reads,total:all.length,selected:selected.length,ordered:selected.every((e,i)=>e===expected[i]),ancestors:selected.every(e=>!e.parent||selected.includes(e.parent))};
        });
        assert.ok(result.selected>0&&result.selected<100);assert.equal(result.ordered,true);assert.equal(result.ancestors,true);assert.ok(result.reads<100,'viewport lookup scanned history: '+JSON.stringify(result));
        await page.evaluate(()=>{const sub=document.querySelector('[data-subcalls]');sub.prepend(sub.lastElementChild)});await page.evaluate(()=>frames(12));await aligned(page);
        assert.equal(await page.evaluate(()=>{const v=[...instances][0],entries=v.selectedEntries();return entries.every((e,i)=>e.order===v.structure.indexOf(e)&&(!i||entries[i-1].order<e.order))}),true);
        assert.deepEqual(errors,[]);return result;
      }finally{await context.close()}
    });
    await test('botanical path reuse survives eviction from the viewport and respects shape and detail changes',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'botanical',calls:8,nested:false,cap:260});
      try {
        await page.evaluate(()=>api.change({rootDetail:.7,textureStyle:'ink',textureStrength:.5}));await page.evaluate(()=>frames(12));
        const reuse=await page.evaluate(async()=>{
          const v=[...instances][0],records=[...v.edgeRecords],before=records.map(([key,r])=>[key,r.path.getAttribute('d'),r.texture?.getAttribute('d'),r.shade?.innerHTML]);
          for(const [key] of records)v.releaseEdge(key);
          reset();v.schedule(2);await frames(12);
          return {before,after:before.map(([key])=>{const r=v.edgeRecords.get(key);return [key,r.path.getAttribute('d'),r.texture?.getAttribute('d'),r.shade?.innerHTML]}),stats:{...stats},chars:v.pathCacheChars,size:v.pathCache.size};
        });
        assert.deepEqual(reuse.after,reuse.before);assert.equal(reuse.stats.branchBody||0,0);assert.equal(reuse.stats.textureD||0,0);assert.equal(reuse.stats.stripeD||0,0);assert.ok(reuse.chars>0&&reuse.chars<=512*1024);
        await page.evaluate(()=>api.change({rootDetail:0}));await page.evaluate(()=>frames(8));assert.equal(await page.locator('.dpt-root-shade').count(),0);
        await page.evaluate(()=>api.change({rootDetail:.4}));await page.evaluate(()=>frames(8));
        assert.equal(await page.evaluate(()=>[...instances][0].svg.querySelector('.dpt-root-shade').style.opacity),'0.4');
        assert.ok(await page.locator('.dpt-root-shade path[d]').count()>0);
        await page.evaluate(()=>{reset();api.change({lineWidth:7})});await page.evaluate(()=>frames(10));assert.ok(await page.evaluate(()=>stats.branchBody)>0,'shape change must recompute');await aligned(page);
        const bounded=await page.evaluate(()=>{
          const v=[...instances][0];v.clearPathCache();let rebuilt=0;
          for(let i=0;i<600;i++)v.cachedPath('large-'+i,()=>('x'.repeat(4096)));
          v.cachedPath('large-599',()=>{rebuilt++;return 'wrong'});
          const value={size:v.pathCache.size,chars:v.pathCacheChars,rebuilt};manager.stop();return {...value,afterSize:v.pathCache.size,afterChars:v.pathCacheChars};
        });
        assert.ok(bounded.size<=256&&bounded.chars<=512*1024);assert.equal(bounded.rebuilt,0);assert.equal(bounded.afterSize,0);assert.equal(bounded.afterChars,0);
        assert.deepEqual(errors,[]);return {reusedEdges:reuse.before.length,cache:bounded};
      }finally{await context.close()}
    });
    await test('row-size changes with unchanged group size, font, leading and zoom',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:8,nested:false});
      try{
        await page.evaluate(()=>{const blocks=document.querySelectorAll('.output');blocks[0].style.height='40px';blocks[1].style.height='40px'});await page.evaluate(()=>frames());
        const before=await page.evaluate(()=>({height:document.querySelector('[data-step-process-content]').getBoundingClientRect().height,y:drawingAll('.dpt-dot')[1].getBoundingClientRect().top}));
        await page.evaluate(()=>{const blocks=document.querySelectorAll('.output');blocks[0].style.height='60px';blocks[1].style.height='20px'});await page.evaluate(()=>frames());
        const after=await page.evaluate(()=>({height:document.querySelector('[data-step-process-content]').getBoundingClientRect().height,y:drawingAll('.dpt-dot')[1].getBoundingClientRect().top}));
        assert.equal(before.height,after.height);assert.ok(Math.abs(after.y-before.y-20)<.8);
        for(const [leading,delta] of [[24,0],[0,6],[-4,0]]){await page.evaluate(({leading,delta})=>{document.documentElement.style.setProperty('--dsh-content-font-delta',delta+'px');api.change({leading})},{leading,delta});await page.evaluate(()=>frames());await aligned(page)}
        for(const zoom of [.8,1,1.25,1.5]){await page.evaluate(zoom=>document.body.style.zoom=zoom,zoom);await page.evaluate(()=>frames());await aligned(page)}
        assert.deepEqual(errors,[]);return {before,after};
      }finally{await context.close()}
    });
    await test('outer and capped inner scrolling preserve visible nodes',async()=>{
      const records=[];
      for(const cap of [0,260]){
        const {page,context,errors}=await fixture(browser,{calls:400,cap});
        try{
          for(const fraction of [0,.25,.6,1,0]){
            await page.evaluate(({fraction,cap})=>{const scroller=cap?document.querySelector('[data-step-process-body]'):document.scrollingElement;scroller.scrollTop=(scroller.scrollHeight-scroller.clientHeight)*fraction},{fraction,cap});await page.evaluate(()=>frames(8));
            const visible=await aligned(page),value=await page.evaluate(()=>({dots:drawingAll('.dpt-dot').length,nodes:[...instances].find(v=>v.model)?.model.nodes.length,motions:[...instances].reduce((s,v)=>s+v.motions.size,0)}));
            assert.ok(value.dots<90);assert.equal(value.motions,0);records.push({cap,fraction,visible,...value});
          }
          assert.deepEqual(errors,[]);
        }finally{await context.close()}
      }
      return {records};
    });
    if(process.env.DSH_CLAUDE_ROW_SKIP_CSS)await test('Claude Style content-visibility preserves visible-call coverage',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:120,nested:false});
      try{
        await page.evaluate(()=>{document.body.dataset.dshClaudeStyle='';for(const el of document.querySelectorAll('.output'))el.style.height='80px'});
        await page.addStyleTag({path:process.env.DSH_CLAUDE_ROW_SKIP_CSS});await page.evaluate(()=>frames());
        await page.evaluate(()=>{for(const row of document.querySelectorAll('[data-chat-flow-kind]'))row.dataset.dshClaudeLaidOut=''});await page.evaluate(()=>frames(10));
        const records=[];
        for(const fraction of [0,.5,1,0]){
          await page.evaluate(f=>{document.scrollingElement.scrollTop=(document.scrollingElement.scrollHeight-innerHeight)*f},fraction);await page.evaluate(()=>frames(10));
          records.push({fraction,checked:await aligned(page),dots:await page.locator('.dpt-dot').count()});
        }
        assert.ok(records.every(row=>row.dots<50));assert.deepEqual(errors,[]);return {records};
      }finally{await context.close()}
    });
    await test('growth, reduced motion and fold restoration',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:6});
      try{
        await page.evaluate(()=>api.change({growthEnabled:true}));await page.evaluate(()=>frames());
        await page.evaluate(()=>{const call=document.createElement('div');call.dataset.chatCallId='fresh';call.innerHTML='<div data-state="running"><div data-disclosure-row>新增工具</div></div>';document.querySelector('[data-subcalls]').prepend(call)});await page.evaluate(()=>frames(3));
        const running=await page.evaluate(()=>[...instances].reduce((s,v)=>s+v.motions.size,0));assert.ok(running>0);
        assert.equal(await page.locator('.dpt-layer mask').count(),0);
        await page.emulateMedia({reducedMotion:'reduce'});await page.evaluate(()=>frames());assert.equal(await page.evaluate(()=>[...instances].reduce((s,v)=>s+v.motions.size,0)),0);
        await page.emulateMedia({reducedMotion:'no-preference'});
        await page.evaluate(()=>document.querySelector('[data-subcalls]').hidden=true);await page.evaluate(()=>frames());
        await page.evaluate(()=>document.querySelector('[data-subcalls]').hidden=false);await page.evaluate(()=>frames(8));await aligned(page);
        assert.equal(await page.evaluate(()=>[...instances].reduce((s,v)=>s+v.motions.size,0)),0);
        assert.deepEqual(errors,[]);return {running};
      }finally{await context.close()}
    });
    await test('far history sleeps without changing height and restores without growth',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'botanical',groups:24,calls:4,nested:false});
      try{
        const before=await page.evaluate(()=>document.querySelector('[data-step-process-content]').getBoundingClientRect().height);
        await page.evaluate(async()=>{for(const group of document.querySelectorAll('[data-step-process]')){group.scrollIntoView();await frames(3)}});await page.evaluate(()=>frames(8));
        const away=await page.evaluate(()=>{const all=[...instances];return {awake:all.filter(v=>!v.suspended&&!v.stopped).length,sleeping:all.filter(v=>v.suspended).length,firstSleeping:all[0].suspended,height:document.querySelector('[data-step-process-content]').getBoundingClientRect().height,retained:all.filter(v=>v.suspended).some(v=>v.svg||v.edgeGroup||v.defs||v.crownSvg||v.crownLibrary)}});
        assert.equal(away.height,before);assert.equal(away.firstSleeping,true);assert.equal(away.retained,false);assert.ok(away.awake<12);
        await page.evaluate(()=>scrollTo(0,0));await page.evaluate(()=>frames(10));await aligned(page);
        assert.equal(await page.evaluate(()=>[...instances][0].suspended),false);assert.equal(await page.evaluate(()=>[...instances].reduce((s,v)=>s+v.motions.size,0)),0);
        await page.evaluate(()=>document.querySelector('#flow').replaceChildren());await page.evaluate(()=>frames());
        assert.deepEqual(await page.evaluate(()=>({views:api.resources().views,rows:api.resources().rows,crowns:api.resources().crowns,portals:document.querySelectorAll('.dpt-crown-portal').length})),{views:0,rows:0,crowns:0,portals:0});
        assert.deepEqual(errors,[]);return {before,away};
      }finally{await context.close()}
    });
    await test('new turns do not rescan or remeasure folded historical groups',async()=>{
      const {page,context,errors}=await fixture(browser,{groups:80,calls:1,nested:false});
      try{
        await page.evaluate(()=>{for(const group of document.querySelectorAll('[data-step-process]')){group.querySelector('[data-step-process-body]').hidden=true;group.querySelector('[data-step-process-content]').dataset.historical=''}});await page.evaluate(()=>frames(10));
        await page.evaluate(()=>{
          window.historyWork={fullScans:0,oldRects:0};
          const query=Document.prototype.querySelectorAll;Document.prototype.querySelectorAll=function(selector){if(selector==='[data-step-process-content]')historyWork.fullScans++;return query.call(this,selector)};
          const rect=Element.prototype.getBoundingClientRect;Element.prototype.getBoundingClientRect=function(...args){if(this.hasAttribute('data-historical'))historyWork.oldRects++;return rect.apply(this,args)};
          makeGroup('latest',1,false);
        });await page.evaluate(()=>frames(10));
        const work=await page.evaluate(()=>({...historyWork}));assert.deepEqual(work,{fullScans:0,oldRects:0});
        await page.evaluate(()=>document.querySelector('#flow').replaceChildren());await page.evaluate(()=>frames());assert.equal(await page.evaluate(()=>api.resources().views),0);assert.deepEqual(errors,[]);return {work};
      }finally{await context.close()}
    });
    await test('crown ignores unrelated mutations and settings coalesce per frame',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'botanical',calls:10});
      try{
        await page.evaluate(()=>{reset();document.querySelector('#unrelated').append(document.createTextNode('无关变化'))});await page.evaluate(()=>frames());const unrelated=await page.evaluate(()=>({...stats,rectReads}));assert.equal(unrelated.positionCrowns||0,0);assert.equal(unrelated.rectReads,0);
        const positionBefore=await page.evaluate(()=>[...instances].find(v=>!v.stopped).crownSvg.getBoundingClientRect().top);
        await page.evaluate(()=>{const banner=document.createElement('div');banner.style.height='30px';document.querySelector('#flow').prepend(banner)});await page.evaluate(()=>frames());
        const positionAfter=await page.evaluate(()=>[...instances].find(v=>!v.stopped).crownSvg.getBoundingClientRect().top);assert.ok(Math.abs(positionAfter-positionBefore-30)<.8);
        await page.evaluate(()=>{reset();for(let i=0;i<20;i++)api.change({lineWidth:2+i/20})});await page.evaluate(()=>frames(8));
        const settings=await page.evaluate(()=>({...stats}));assert.equal(settings.applySettings,1);assert.ok(settings.paintCrown<=2);await aligned(page);
        await page.screenshot({path:path.join(out,'botanical.png')});
        await page.evaluate(()=>{reset();for(let i=0;i<20;i++)api.change({canopyDensity:.2+i*.04})});await page.evaluate(()=>frames());assert.equal(await page.evaluate(()=>stats.applySettings),1);
        await page.evaluate(()=>manager.stop());await page.evaluate(()=>frames());assert.equal(await page.locator('.dpt-layer,.dpt-crown-portal,.dpt-crown-library,.dpt-crown-probe').count(),0);
        assert.deepEqual(errors,[]);return {unrelated,settings};
      }finally{await context.close()}
    });
    await test('classic growth masks finish and offscreen calls stay static',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:80});
      try{
        await page.evaluate(()=>api.change({growthEnabled:true}));await page.evaluate(()=>frames());
        await page.evaluate(()=>{const e=document.createElement('div');e.dataset.chatCallId='classic-new';e.innerHTML='<div data-state="preparing"><div data-disclosure-row>新增工具</div></div>';document.querySelector('[data-subcalls]').prepend(e)});await page.evaluate(()=>frames(3));
        assert.ok(await page.locator('.dpt-layer mask').count()>0);
        await page.waitForFunction(()=>[...instances].every(v=>v.motions.size===0),null,{timeout:5000});assert.equal(await page.locator('.dpt-layer mask').count(),0);
        await page.evaluate(()=>{const e=document.createElement('div');e.dataset.chatCallId='offscreen-new';e.innerHTML='<div data-state="running"><div data-disclosure-row>远处工具</div></div>';document.querySelector('[data-subcalls]').append(e)});await page.evaluate(()=>frames());assert.equal(await page.locator('.dpt-layer mask').count(),0);
        await page.evaluate(()=>document.querySelector('[data-chat-call-id="offscreen-new"]').scrollIntoView());await page.evaluate(()=>frames(8));
        const late=await page.evaluate(()=>({masks:drawingAll('.dpt-layer mask').length,motions:[...instances].flatMap(v=>[...v.motions.keys()]),births:[...instances].flatMap(v=>[...v.births])}));
        assert.equal(late.masks,0,JSON.stringify(late));await aligned(page);
        assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('style cards render miniature conversations and remain selectable',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:1});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();document.querySelector('#flow').remove();window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='settings-cards';mount.style.cssText='position:absolute;left:0;top:0;width:900px';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(12));
        for(const name of ['经典曲线','植物手稿','安静线条','代码块']){
          const card=page.getByRole('radio',{name:new RegExp(name)});await card.click();
          await page.evaluate(()=>frames(8));
          assert.equal(await card.getAttribute('aria-checked'),'true');
          if(name==='代码块'){
            await page.getByRole('combobox',{name:'代码形态'}).selectOption('function');await page.evaluate(()=>frames(8));
            assert.equal(await card.locator('svg text').count(),5);assert.ok(await page.locator('.dpt-preview-stage .dpt-function-header').count()>0);
            for(const theme of ['light','dark']){
              await page.getByRole('combobox',{name:'预览主题'}).selectOption(theme);await page.evaluate(()=>frames(8));
              await page.locator('.dpt-preview-stage').screenshot({path:path.join(out,`code-preview-${theme}.png`)});
            }
            await page.getByRole('combobox',{name:'预览主题'}).selectOption('current');
          }else{assert.equal(await card.locator('svg text').count(),3);assert.ok(await card.locator('svg .dpt-edge').count()>0)}
        }
        await page.getByRole('radio',{name:/植物手稿/}).click();await page.evaluate(()=>frames(8));
        await page.locator('.dpt-cards').screenshot({path:path.join(out,'style-cards-light.png')});
        await page.evaluate(()=>{document.documentElement.dataset.dsDarkTheme='';document.body.style.background='#17191b';document.body.style.color='#e4e4e4';document.documentElement.style.setProperty('--dsw-alias-bg-base','#17191b');document.documentElement.style.setProperty('--dsw-alias-label-primary','#e4e4e4');document.documentElement.style.setProperty('--dsw-alias-label-secondary','#c5c5c5');document.documentElement.style.setProperty('--dsw-alias-label-tertiary','#aaa');document.documentElement.style.setProperty('--dsw-alias-bg-layer-1','#242629')});
        await page.locator('.dpt-cards').screenshot({path:path.join(out,'style-cards-dark.png')});
        await page.evaluate(()=>{document.querySelector('#settings-cards').style.width='390px'});await page.evaluate(()=>frames(6));
        const overflow=await page.evaluate(()=>{const cards=document.querySelector('.dpt-cards');return cards.scrollWidth>cards.clientWidth});assert.equal(overflow,false);
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('botanical soil follows the crown and its setting applies to chat and preview',async()=>{
      const {page,context,errors}=await fixture(browser,{style:'classic',calls:4,scale:2});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.style.cssText='position:fixed;left:500px;top:0;width:590px;height:750px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(12));
        await page.getByRole('radio',{name:/植物手稿/}).click();await page.evaluate(()=>frames(12));
        await page.locator('.dpt-advanced > summary').click();
        const soil=page.getByLabel('土壤装饰');assert.equal(await soil.inputValue(),'on');
        const state=()=>page.evaluate(()=>[...instances].filter(v=>!v.stopped&&v.crownSvg).map(v=>({preview:v.crownIsPreview,visible:getComputedStyle(v.crownSoil).display!=='none',transform:v.crownSoil.getAttribute('transform'),overflow:v.crownSoil.getBoundingClientRect().bottom-v.crownSvg.getBoundingClientRect().bottom,texture:v.crownSoil.querySelector('.dpt-soil-speckles')?.getAttribute('d')})));
        let crowns=await state();assert.equal(crowns.length,2);assert.ok(crowns.every(c=>c.visible&&c.transform));
        const texture=crowns[0].texture;assert.ok(texture.length>100);assert.equal(crowns[1].texture,texture);
        await page.screenshot({path:path.join(out,'soil-on.png')});
        await page.locator('.dpt-preview-stage').screenshot({path:path.join(out,'soil-detail-light.png')});
        const stageBox=await page.locator('.dpt-preview-stage').boundingBox();
        await page.screenshot({path:path.join(out,'soil-preview.png'),clip:{x:stageBox.x,y:stageBox.y,width:Math.min(180,stageBox.width),height:Math.min(155,stageBox.height)}});
        for(const size of ['0.15','0.35','0.26']){
          await page.getByLabel('树冠大小').fill(size);await page.evaluate(()=>frames(8));
          crowns=await state();assert.ok(crowns.every(c=>c.visible&&c.transform.includes('scale(')&&c.overflow<=1),JSON.stringify({size,crowns}));
          const bridges=await page.evaluate(()=>[...instances].filter(v=>!v.stopped&&v.crownBridge).map(v=>{
            const p=v.crownBridge.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
            return {drop:p[7]-p[1],shift:Math.abs(p[6]-p[0]),endTangent:Math.abs(p[6]-p[4])};
          }));
          assert.ok(bridges.every(b=>b.drop>=b.shift*.75&&b.endTangent<.02),JSON.stringify({size,bridges}));
        }
        await soil.selectOption('off');await page.evaluate(()=>frames(8));crowns=await state();assert.ok(crowns.every(c=>!c.visible));
        await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh.process-tree.v1')||'{}').soilEnabled===false);
        await soil.selectOption('on');await page.evaluate(()=>frames(8));crowns=await state();assert.ok(crowns.every(c=>c.visible&&c.texture===texture));
        await page.getByLabel('顶部树冠').selectOption('off');await page.evaluate(()=>frames(8));assert.equal((await state()).length,0);
        await page.getByLabel('顶部树冠').selectOption('on');await page.evaluate(()=>frames(8));crowns=await state();assert.equal(crowns.length,2);assert.ok(crowns.every(c=>c.visible));
        await page.evaluate(()=>{document.documentElement.dataset.dsDarkTheme='';document.documentElement.style.setProperty('--dsw-alias-bg-base','#1d2020');document.documentElement.style.setProperty('--dsw-alias-label-secondary','#d0d4cb');document.body.style.background='#1d2020'});
        await page.evaluate(()=>frames(4));await page.locator('.dpt-preview-stage').screenshot({path:path.join(out,'soil-detail-dark.png')});
        await page.getByRole('radio',{name:/经典曲线/}).click();await page.evaluate(()=>frames(8));assert.equal((await state()).length,0);
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});assert.deepEqual(errors,[]);return {};
      }finally{await context.close()}
    });
    await test('botanical settings preview crown follows sticky panel and inner scrolling',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:1});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.id='settings-scroll';mount.style.cssText='position:fixed;left:0;top:0;width:1000px;height:360px;overflow:auto';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });
        await page.evaluate(()=>frames(12));
        await page.getByRole('radio',{name:/植物手稿/}).click();
        await page.locator('.dpt-advanced > summary').click();
        await page.evaluate(()=>frames(10));
        const samples=[];
        for(const scrollTop of [0,60,150,250,100,0]){
          await page.evaluate(y=>document.querySelector('#settings-scroll').scrollTop=y,scrollTop);
          await page.evaluate(()=>frames(5));
          const sample=await page.evaluate(()=>{
            const view=[...instances].find(v=>v.crownIsPreview&&v.crownSvg);
            const header=view.crownHeader.getBoundingClientRect(),crown=view.crownSvg.getBoundingClientRect();
            return {scroll:document.querySelector('#settings-scroll').scrollTop,delta:crown.top-header.top,headerTop:header.top};
          });
          samples.push(sample);assert.ok(Math.abs(sample.delta)<1.5,JSON.stringify(samples));
        }
        await page.evaluate(()=>{const stage=document.querySelector('.dpt-preview-stage');stage.style.maxHeight='110px'});
        await page.evaluate(()=>frames(5));
        for(const scrollTop of [0,40,80,0]){
          await page.evaluate(y=>document.querySelector('.dpt-preview-stage').scrollTop=y,scrollTop);
          await page.evaluate(()=>frames(5));
          const sample=await page.evaluate(()=>{
            const view=[...instances].find(v=>v.crownIsPreview&&v.crownSvg);
            return {scroll:document.querySelector('.dpt-preview-stage').scrollTop,delta:view.crownSvg.getBoundingClientRect().top-view.crownHeader.getBoundingClientRect().top,
              hasArtwork:!!view.crownRoot.querySelector('.dpt-crown-library [data-density]')};
          });
          if(scrollTop)assert.ok(sample.scroll>0);assert.ok(sample.hasArtwork);assert.ok(Math.abs(sample.delta)<1.5,JSON.stringify(sample));
        }
        await page.screenshot({path:path.join(out,'preview-crown.png')});
        await page.evaluate(()=>{settingsRoot.unmount();effects.forEach(fn=>fn())});
        assert.deepEqual(errors,[]);return {samples};
      }finally{await context.close()}
    });
    await test('real React settings, shadow preview growth and shared-resource teardown',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:8,cap:260});
      try{
        await page.addScriptTag({path:path.join(reactRoot,'react-dom/umd/react-dom.development.js')});
        await page.evaluate(()=>{
          manager.stop();window.effects=[];
          const plugin=window.plugin;
          plugin.apply({effect(fn){const stop=fn();if(stop)effects.push(stop)},slots:{inject(name,fn){return fn()},register(meta,component){window.SettingsPage=component;return ()=>{}}}});
          const mount=document.createElement('div');mount.style.cssText='position:absolute;left:800px;top:0;width:600px';document.body.append(mount);
          window.settingsRoot=ReactDOM.createRoot(mount);settingsRoot.render(React.createElement(SettingsPage));
        });await page.evaluate(()=>frames(12));
        assert.equal(await page.evaluate(()=>api.resources().views),2);
        await page.getByRole('radio',{name:/植物手稿/}).click();await page.evaluate(()=>frames(10));
        assert.equal(await page.locator('.dpt-crown-portal').count(),1);assert.equal(await page.evaluate(()=>api.resources().libraries),2);
        await page.getByRole('switch',{name:'动画',exact:true}).check();await page.evaluate(()=>frames());await page.getByRole('button',{name:'播放生长',exact:true}).click();await page.evaluate(()=>frames(2));
        const preview=await page.evaluate(()=>[...instances].filter(v=>v.content.getRootNode()!==document).map(v=>({stopped:v.stopped,suspended:v.suspended,inViewport:v.inViewport,nodes:v.model?.nodes.length,replay:v.replayRequested,rect:v.content.getBoundingClientRect().toJSON(),motions:v.motions.size})));
        await page.screenshot({path:path.join(out,'settings.png')});
        assert.ok(preview.some(v=>v.motions>0),JSON.stringify(preview));
        await page.waitForFunction(()=>[...instances].every(v=>v.motions.size===0),null,{timeout:5000});
        await page.evaluate(()=>settingsRoot.unmount());await page.evaluate(()=>frames(8));
        const remaining=await page.evaluate(()=>api.resources());assert.equal(remaining.views,1);assert.equal(remaining.crowns,1);assert.ok(remaining.clips>0);
        await page.evaluate(()=>document.querySelector('[data-step-process-body]').style.height='220px');await page.evaluate(()=>frames());await aligned(page);
        await page.evaluate(()=>effects.forEach(fn=>fn()));await page.evaluate(()=>frames());
        const final=await page.evaluate(()=>api.resources());assert.equal(final.views,0);assert.equal(final.rows,0);assert.equal(final.clips,0);assert.equal(final.crowns,0);assert.equal(final.settingsFrame,0);
        assert.deepEqual(errors,[]);return {remaining,final};
      }finally{await context.close()}
    });
    if(process.env.DSH_COMPOSER_SOURCE)await test('composer ignores decoration and detects marker addition, removal and attributes',async()=>{
      const {page,context,errors}=await fixture(browser,{calls:4});
      try{
        await page.evaluate(()=>window.__ModuleLoader__={load(spec){window.composer=spec.factory(()=>({}))}});await page.addScriptTag({content:fs.readFileSync(process.env.DSH_COMPOSER_SOURCE,'utf8')});
        await page.evaluate(()=>{window.refreshes=0;window.stops=[];composer.apply({configForms:{get(){return {getSnapshot:()=>({status:'ready',value:{enabled:true}}),subscribe:()=>()=>{}}}},effect(fn,key){if(key==='dsh-composer-predictions: coexistence')stops.push(fn())},slots:{entriesOfSlot(){refreshes++;return []},subscribe(){return ()=>{}},inject(){}},get(){return {manifest:{modules:[]}}}})});await page.evaluate(()=>frames());
        await page.evaluate(()=>{refreshes=0;drawing('.dpt-edges').append(document.createElementNS('http://www.w3.org/2000/svg','path'))});await page.evaluate(()=>frames());assert.equal(await page.evaluate(()=>refreshes),0);
        const records=[];
        for(const action of ['add','priority','remove','next-add','next-clear']){
          await page.evaluate(action=>{refreshes=0;if(action==='add'){const e=document.createElement('div');e.id='marker';e.dataset.composerGhost='foreign';document.body.append(e)}if(action==='priority')document.querySelector('#marker').dataset.composerGhostPriority='1';if(action==='remove')document.querySelector('#marker').remove();if(action==='next-add'){const e=document.createElement('div');e.id='hint';document.body.append(e);e.dataset.nextHint='ghost'}if(action==='next-clear')document.querySelector('#hint').removeAttribute('data-next-hint')},action);await page.evaluate(()=>frames());const refreshes=await page.evaluate(()=>window.refreshes);assert.ok(refreshes>=1);records.push({action,refreshes});
        }
        await page.evaluate(()=>stops.forEach(fn=>fn()));assert.deepEqual(errors,[]);return {records};
      }finally{await context.close()}
    });
  }finally{await browser.close();fs.writeFileSync(path.join(out,'browser-results.json'),JSON.stringify(results,null,2))}
  if(results.cases.some(row=>!row.pass))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1});
