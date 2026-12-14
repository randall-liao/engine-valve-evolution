// Offline regression for the study clock and the magnified-motion lessons.
// Set EXHIBIT_HTML to run the same witness on another copy of the exhibit.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {simulate} from './physics.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const html=process.env.EXHIBIT_HTML?pathToFileURL(process.env.EXHIBIT_HTML).href:new URL('./engine-valve-evolution.html',import.meta.url).href;
const summary=[],errors=[];
function inspectDock(){
 const rect=e=>e.getBoundingClientRect(),dock=document.querySelector('.transport'),stage=rect(document.getElementById('stage'));
 const targets=[...dock.querySelectorAll('button,select,input')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const outside=[],covered=[],collisions=[];
 for(let i=0;i<targets.length;i++){const e=targets[i],b=rect(e),name=e.id||e.textContent;
  if(b.left<-.5||b.right>innerWidth+.5||b.top<0||b.bottom>innerHeight+.5||b.width<1||b.height<1)outside.push(name);
  if(!e.disabled){const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);if(!(hit===e||e.contains(hit)))covered.push([name,hit?.id||hit?.tagName]);}
  for(const other of targets.slice(0,i)){const a=rect(other);if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5)collisions.push([name,other.id||other.textContent]);}
 }
 const gl=document.querySelector('#stage canvas').getContext('webgl2');return {outside,covered,collisions,overflow:document.documentElement.scrollWidth>innerWidth+.5,stageHeight:stage.height,gl:gl.getError(),lost:gl.isContextLost()};
}
function verifyDock(b,minStage){for(const k of ['outside','covered','collisions'])assert.deepEqual(b[k],[],JSON.stringify(b));assert(!b.overflow&&b.stageHeight>=minStage&&b.gl===0&&!b.lost,JSON.stringify(b));}
try {
 for(const width of (process.env.MOTION_WIDTH?[+process.env.MOTION_WIDTH]:[1440,390])) {
  const page=await browser.newPage({viewport:{width,height:width<500?844:900},reducedMotion:'reduce'});
  page.on('pageerror',e=>errors.push(String(e))); page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.clock.install();await page.context().setOffline(true); await page.goto(html); await page.waitForFunction(()=>document.body.dataset.ready==='true');
  const el=id=>page.locator('#'+id), plate=async id=>page.waitForFunction(id=>document.body.dataset.plate===id&&document.querySelector('#scene-status').hidden,id);
  const jump=async i=>{await el('open-index').click(); await page.locator(`#index-links [data-goto="${i}"]`).click();};
  const sample=async()=>+(await el('scrubber').inputValue());
  const cfg=async()=>JSON.parse(await el('operating-point').textContent()).operating;
  const setRange=async(loc,val)=>loc.evaluate((input,val)=>{input.value=String(val);input.dispatchEvent(new Event('input',{bubbles:true}));},val);
  async function pace(period,seconds) {
    await setRange(el('scrubber'),0);await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+200));
    try {
      await el('play').evaluate(b=>b.click());await page.clock.runFor(32);const a=await sample();await page.clock.runFor(1000);const b=await sample();
      const expected=period/seconds;assert(Math.abs(b-a-expected)<=Math.max(1,expected*.065),`Expected ${expected}° in one screen second; saw ${b-a}`);
      await el('play').evaluate(b=>b.click());return +(b-a).toFixed(2);
    } finally {await page.clock.resume();}
  }
  async function checkPeak(metric,select) {
    if(select)await el('motion-signal').selectOption(select);
    const r=simulate(await cfg()); let best=r.rows[0]; for(const row of r.rows)if(metric(row)>metric(best))best=row;
    await el('motion-peak').click(); await page.waitForFunction(()=>document.querySelector('#play').getAttribute('aria-label')==='Play mechanism');
    const aim=best.theta*180/Math.PI; assert(Math.abs(await sample()-aim)<.51,`peak at ${await sample()} instead of ${aim}`);
    await page.waitForFunction(v=>Math.abs(parseFloat(document.querySelector('#motion-value').textContent)-v)<.0011,metric(best)*1000);
    return {deg:Math.round(aim),[select==='reverse'?'g_per_s':'mm']:+(metric(best)*1000).toFixed(3)};
  }
  await plate('four-stroke');const book=simulate(await cfg());
  for(const [angle,stroke,meaning] of [[95,'intake',/fresh air enters/i],[270,'compression',/squeez/i],[450,'power',/push/i],[630,'exhaust',/burnt gas leaves/i]]){
    await setRange(el('scrubber'),angle);await page.waitForFunction(([s,a])=>document.querySelector('#cycle-cue')?.dataset.stroke===s&&parseFloat(document.querySelector('#angle').textContent)===a,[stroke,angle]);assert.match(await el('cycle-cue').textContent(),meaning);
  }
  await el('seek-spark').click();await page.waitForFunction(()=>document.querySelector('#cycle-cue').dataset.event==='spark');
  assert(book.rows[Math.round(await sample())].spark,'Spark inspection must seek a recorded ignition sample');assert(await sample()<360,'Combustion starts before power TDC on the baseline');
  await jump(3);await plate('buick-model-b-1904');assert.equal(await el('motion-study').count(),1,'Expected a study of simulated pushrod compliance');
  assert(await el('motion-study').isVisible()); const rod=await checkPeak(row=>row.rodFlex);
  const lowPace=await pace(720,8);
  await el('step-size').selectOption('0.5');await setRange(el('scrubber'),0);await el('step-back').click();assert.equal(await sample(),719.5);
  await el('step-forward').click();assert([0,720].includes(await sample()));await el('step-forward').click();assert.equal(await sample(),.5);
  await el('motion-freeze').click();const ref=await el('motion-reference').getAttribute('d');assert(ref?.length>20);
  await el('motion-stress').click();await page.waitForFunction(()=>JSON.parse(document.querySelector('#operating-point').textContent).operating.omega*30/Math.PI>4499);
  const fastRod=await checkPeak(row=>row.rodFlex);assert(fastRod.mm>rod.mm);assert(await el('motion-reference').isVisible());assert.match(await el('motion-held').textContent(),/1,?200 RPM/);
  const a=await sample(); await el('motion-toggle').click();assert.equal(await el('motion-toggle').getAttribute('aria-pressed'),'false');assert.equal(await sample(),a);await el('motion-toggle').click();
  await jump(4);await page.locator('[data-ch="4"][data-preset="2"]').click();await plate('steel-spring-rig');
  function wave(row,field) {const u=row[field],n=u.length-1;let max=0;for(let j=1;j<n;j++)max=Math.max(max,Math.abs(u[j]-u[0]-(u[n]-u[0])*j/n));return max;}
  const surge=await checkPeak(row=>wave(row,'coils'),'outer');const gap=await checkPeak(row=>row.contactGap,'gap');
  await page.locator('#chapter-4 [data-specimen]').selectOption('nested-spring-rig');await plate('nested-spring-rig');const inner=await checkPeak(row=>wave(row,'coilsInner'),'inner');
  await page.locator('#chapter-4 [data-specimen]').selectOption('renault-ef15-pneumatic');await plate('renault-ef15-pneumatic');assert.equal(await el('motion-signal').locator('option[value="outer"]').count(),0,'no metal-coil signal on an air spring');assert.equal(await el('motion-toggle').isVisible(),false);
  await page.locator('#chapter-4 [data-specimen]').selectOption('steel-spring-rig');await plate('steel-spring-rig');
  await el('motion-stress').click();await page.waitForFunction(()=>Math.abs(JSON.parse(document.querySelector('#operating-point').textContent).operating.omega*30/Math.PI-20000)<1);
  const highPace=await pace(720,8);await el('study-pace').press('End');const slowPace=await pace(720,120);
  await setRange(el('scrubber'),720);assert(await el('step-forward').isDisabled());assert.equal(await sample(),720,'unresolved trace must not loop');await el('step-back').click();assert.equal(await sample(),719.5);
  await jump(1);await page.locator('#chapter-1 [data-specimen]').selectOption('corliss1849');await plate('corliss1849');assert.equal(await el('scrubber').getAttribute('max'),'360');
  const singleTurnPace=await pace(360,120);await setRange(el('scrubber'),0);await el('step-back').click();assert.equal(await sample(),359.5,'one-turn linkage must wrap at 360°, not 720°');
  await jump(2);await plate('daimler-standuhr-1886');const suction=await checkPeak(row=>row.hi);
  await jump(5);await plate('overlap-head');const backflow=await checkPeak(row=>Math.max(0,-row.qi),'reverse');
  // Bounding rectangles, not screenshots: no clipped playback targets, zero
  // horizontal page overflow and a live, non-collapsed single WebGL surface.
  const bounds=await page.evaluate(inspectDock);verifyDock(bounds,80);
  if(width===390)for(const viewport of [{width:320,height:568},{width:667,height:375}]){
   await page.setViewportSize(viewport);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const small=await page.evaluate(inspectDock);verifyDock(small,75);summary.push({...viewport,dock:'clear',stageHeight:small.stageHeight});
  }
  summary.push({width,rod,fastRod,surge,gap,inner,suction,backflow,lowPace,highPace,slowPace,singleTurnPace,stageHeight:bounds.stageHeight}); await page.close();
 }
 assert.deepEqual(errors,[]); console.log(JSON.stringify({ok:true,summary,errors}));
} finally {await browser.close();}
