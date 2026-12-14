// Exercise the reusable readout in a real DOM without starting the exhibit.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {simulate} from './physics.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const html=await readFile(process.env.EXHIBIT_HTML||new URL('./engine-valve-evolution.html',import.meta.url),'utf8');
const source=html.match(/<script id="valve-trace-source">([\s\S]*?)<\/script>/)?.[1];
assert(source,'The reusable valve-trace script must be available to consumers');
const browser=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',e=>errors.push(String(e)));
 await page.context().setOffline(true);
 await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:8px"><main></main></body></html>');
 await page.addScriptTag({content:source});
 await page.evaluate(()=>{window.trace=makeValveTrace();document.querySelector('main').append(trace.element);});
 const update=async(current,reference=null,side='intake')=>page.evaluate(({current,reference,side})=>trace.update(current,reference,side),{current,reference,side});
 const text=async suffix=>page.locator('#valve-trace-'+suffix).innerText();
 const eventRows=()=>page.locator('#valve-trace-events tbody tr').evaluateAll(rows=>rows.map(r=>({setting:r.dataset.setting,start:+r.dataset.open,end:+r.dataset.close,width:+r.dataset.width,wrap:r.dataset.wrap==='true',partial:r.dataset.partial==='true'})));
 const fixture=(points,{periodic=true,warnings=[],...metrics}={})=>({c:{plate:'four-stroke',kind:'standard',omega:200,load:.4},rows:points.map(([deg,hi])=>({theta:deg*Math.PI/180,hi,he:hi/2,hi2:hi/4,he2:hi/8})),metrics:{periodic,converged:periodic,warnings,ve:.6,backflow:2e-6,pmep:-20000,imep:400000,...metrics}});
 // Hand-derived crossings at 5, 15, 25 and 35 degrees must stay separate.
 const multiple=fixture([[0,0],[10,.0002],[20,0],[30,.0002],[40,0],[720,0]]);
 await update(multiple);
 let events=await eventRows();assert.equal(events.length,2);assert(Math.abs(events[0].start-5)<1e-8);assert(Math.abs(events[0].end-15)<1e-8);assert(Math.abs(events[1].width-10)<1e-8);
 assert.equal(await page.locator('#valve-trace-reference').isVisible(),false);assert.match(await text('legend'),/no reference/i);assert.match(await text('comparison'),/no .*comparison/i);
 // A periodic boundary represents one opening, not two. A nonrepeatable one does not.
 const wrapped=fixture([[0,.0002],[20,0],[700,0],[720,.0002]]);
 await update(wrapped);events=await eventRows();assert.equal(events.length,1);assert.equal(events[0].wrap,true);assert(Math.abs(events[0].start-710)<1e-8);assert(Math.abs(events[0].end-10)<1e-8);assert(Math.abs(events[0].width-20)<1e-8);
 await update({...wrapped,metrics:{...wrapped.metrics,periodic:false,converged:false,warnings:['unresolved-cycle']}});events=await eventRows();assert.equal(events.length,2);assert(events.every(e=>e.partial&&!e.wrap));assert.match(await text('status'),/unresolved/i);
 await update(fixture([[0,0],[720,0]]));assert.match(await text('events'),/never opens/i);
 await update(fixture([[0,.001],[720,.001]]));assert.match(await text('events'),/all-cycle/i);
 await update(fixture([[0,.0001],[720,.0001]]));assert.match(await text('events'),/never opens/i);
 // A supplied reference has its own events and signed, whole-cycle outcomes.
 const reference=fixture([[0,0],[10,.0004],[20,0],[720,0]],{ve:.5,backflow:5e-6,pmep:-30000,imep:350000});
 await update(multiple,reference);assert.equal(await page.locator('#valve-trace-reference').isVisible(),true);assert.match(await text('comparison'),/\+10\.0.*percentage points/);assert.match(await text('comparison'),/backflow.*decreased/i);assert.match(await text('comparison'),/\+10\.0 kPa/);assert.match(await text('comparison'),/net IMEP/i);assert((await eventRows()).some(e=>e.setting==='reference'));
 await update(multiple,{...reference,c:{...reference.c,omega:210}});assert.equal(await page.locator('#valve-trace-reference').isVisible(),false);assert.match(await text('status'),/different operating point/i);assert.match(await text('comparison'),/no .*comparison/i);
 await update(multiple,null,'intake2');await page.evaluate(()=>trace.draw(10));assert.match(await text('value'),/0\.050 mm/);assert.match(await text('events'),/never opens/i);
 // Actual solver fields: the economy secondary inlet must not be substituted by hi.
 const solved=simulate({plate:'vtec-e',rpm:1800,load:.2,maxCycles:3});
 let peak=solved.rows[0];for(const row of solved.rows)if(row.hi>peak.hi)peak=row;
 assert(Math.abs(peak.hi-peak.hi2)>.0005,'The selected solver point must have distinguishable intake valves');
 for(const [side,key] of [['intake','hi'],['exhaust','he'],['intake2','hi2'],['exhaust2','he2']]){
  await update(solved,null,side);await page.evaluate(deg=>trace.draw(deg),peak.theta*180/Math.PI);
  assert.match(await text('value'),new RegExp((peak[key]*1000).toFixed(3).replace('.','\\.')+' mm'));
 }
 // Steam rows describe port travel, and the work scale is not gasoline VE.
 const steam=simulate({plate:'stephenson',rpm:120,cutoff:.35});
 await update(steam,null,'intake');assert.match(await text('title'),/admission port.*travel/i);assert.match(await text('outcomes'),/MEP/);assert.match(await text('outcomes'),/kJ\/kg/);assert.doesNotMatch(await text('outcomes'),/VE|backflow|PMEP/);
 await page.evaluate(()=>trace.draw(null));assert.equal(await page.locator('#valve-trace-cursor').isVisible(),false);
 await update(steam,steam,'exhaust');assert.equal(await page.locator('#valve-trace-cursor').isVisible(),false);assert.match(await text('title'),/exhaust port.*travel/i);
 await page.evaluate(()=>trace.draw(120));
 // A vertical SVG line has zero bounding-box width even when its stroke is painted.
 assert(await page.locator('#valve-trace-cursor').evaluate(line=>{const style=getComputedStyle(line);return !line.hasAttribute('hidden')&&style.display!=='none'&&style.stroke!=='none'&&line.isPointInStroke(new DOMPoint(line.x1.baseVal.value,(line.y1.baseVal.value+line.y2.baseVal.value)/2));}));
 const v8={...multiple,c:{...multiple.c,kind:'deactivation'},metrics:{...multiple.metrics,fraction:.5}};
 await update(v8,v8);assert.match(await text('legend'),/active-cylinder/i);assert.match(await text('outcomes'),/engine-weighted/i);assert.match(await text('outcomes'),/50\.0%/);
 // Interpolation follows the supplied crank position; it has no independent clock.
 await update(multiple);await page.evaluate(()=>trace.draw(5));assert.match(await text('value'),/0\.100 mm/);
 const cursor=await page.locator('#valve-trace-cursor').getAttribute('x1');await page.waitForTimeout(35);assert.equal(await page.locator('#valve-trace-cursor').getAttribute('x1'),cursor);
 await page.evaluate(()=>trace.draw(900));assert.match(await text('value'),/720\.0°/);
 await update({...multiple,rows:multiple.rows.map(({hi,...row})=>row)});assert.match(await text('status'),/unavailable/i);assert.equal(await page.locator('#valve-trace-current').getAttribute('d'),'');
 // Reusable instances retain distinct accessible IDs and do not duplicate styles.
 await page.evaluate(()=>{const second=makeValveTrace();document.querySelector('main').append(second.element);second.update({c:{},rows:[],metrics:{}},null,'exhaust');});
 const ids=await page.locator('[id]').evaluateAll(nodes=>nodes.map(n=>n.id));assert.equal(new Set(ids).size,ids.length);
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});await update(solved,solved,'intake2');
  const geometry=await page.evaluate(()=>{const root=document.querySelector('#valve-trace'),box=root.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth+.5,width:box.width,inside:[...root.querySelectorAll('svg,table,output,p')].filter(e=>e.getClientRects().length).every(e=>{const b=e.getBoundingClientRect();return b.left>=box.left-.5&&b.right<=box.right+.5;})};});
  assert(!geometry.overflow&&geometry.inside&&geometry.width>200,JSON.stringify({width,...geometry}));
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,solverRows:solved.rows.length,widths:[390,320],errors}));
} finally {await browser.close();}
