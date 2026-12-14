// Exercise the actual offline renderer and its physical joints. Only optional
// browser-test dependency: playwright-core. No geometry surrogate or screenshot
// baseline is used. VERIFY_SCREENSHOTS writes reproducible camera and motion contact sheets.
import fs from "node:fs/promises";
import { createHash } from 'node:crypto';
import { join } from "node:path";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright-core"
);
const path =
    process.env.EXHIBIT_HTML ||
    new URL("./engine-valve-evolution.html", import.meta.url),
  h = await fs.readFile(path, "utf8");
// Optional bench command at the selected specimen's unchanged geometry. Used
// for swept comparisons of manual oil windows, actuator travel and phaser stops.
const experimentSettings=process.env.MODEL_SETTINGS?JSON.parse(process.env.MODEL_SETTINGS):null;
if(experimentSettings&&!process.env.PLATES)throw Error('MODEL_SETTINGS requires an explicit PLATES selection');
const script = (id) => {
  const m = h.match(
    new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`),
  );
  if (!m) throw Error("Missing " + id);
  return m[1];
};
const modelHash=createHash('sha256');
for(const id of ['physics-source','museum-plates','three-r171','specials-source','stage-source'])modelHash.update(id+'\0').update(script(id)).update('\0');
const modelDigest=modelHash.digest('hex');
const plates = JSON.parse(script("museum-plates")),
  filtered = plates.filter(
    (e) => !process.env.PLATES || process.env.PLATES.split(",").includes(e.id),
  );
assert(filtered.length, "No specimen selected");
const browser = await chromium.launch({
  ...(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" }),
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const screens = process.env.VERIFY_SCREENSHOTS;
if (screens) await fs.mkdir(screens, { recursive: true });
const w = Number(process.env.INSPECT_WIDTH) || 720,
  height = w < 500 ? 285 : 400;
const summary = [],
  errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: w, height },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.context().setOffline(true);
  const audit = `(${installInspection.toString()})(P);`;
  const clean = (s) => s.replace(/<\/script/gi, "<\\/script");
  // This is a separate test page. It runs the delivered stage with no CSS/layout
  // or geometry substitutions. Capturing renderer.render only reads its scene.
  const styles = h.match(/<style>([\s\S]*?)<\/style>/)[1];
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>${styles}\nbody{margin:0;background:radial-gradient(ellipse at 48% 40%,#293940,#111e25)}#fixture{position:absolute;inset:0;overflow:hidden;background:radial-gradient(ellipse at 48% 40%,#293940,#111e25)}canvas{display:block;width:100%;height:100%}</style><div id="fixture"></div><script id="museum-plates" type="application/json">${JSON.stringify(plates).replaceAll("<", "\\u003c")}</script><script>${clean(script("three-r171"))}</script><script>${clean(script("specials-source"))}</script><script>${clean(script("stage-source"))}</script><script type="module">const P=await import(URL.createObjectURL(new Blob([${JSON.stringify(script("physics-source"))}],{type:'text/javascript'})));${clean(audit)}</script>`,
  );
  await page.waitForFunction(() => window.benchAudit, undefined, {
    timeout: 45000,
  });
  const failed = [];
  for (const plate of filtered) {
    try {
      const stats = await page.evaluate(
        ([id,settings]) => window.benchAudit.inspect(id,settings),
        [plate.id,experimentSettings],
      );
      summary.push(stats);
      if (stats.intakeRollerSweep) console.log("N42 signed mesh contact:", JSON.stringify(stats.intakeRollerSweep));
      if (stats.problems.length || stats.failedGauges.length)
        failed.push({
          plate: plate.id,
          problems: stats.problems,
          gauges: stats.failedGauges,
        });
      if (screens) {
        const frames = [];
        for (const [angle, view] of [
          [95, "Cutaway"],
          [355, "Top Valves"],
          [595, "Airflow"],
          [95, "Mechanism detail"],
        ]) {
          await page.evaluate(
            ([n, v]) => window.benchAudit.pose(n, v),
            [angle, view],
          );
          const img = await page.screenshot();
          frames.push(img.toString("base64"));
        }
        const image = await page.evaluate(
          async ({ frames, title, era, id }) => {
            const s = document.createElement("canvas"),
              ctx = s.getContext("2d");
            const tile = innerWidth,
              sH = innerHeight;
            s.width = tile * 2;
            s.height = (sH + 53) * 2;
            ctx.fillStyle = "#19282a";
            ctx.fillRect(0, 0, s.width, s.height);
            for (let i = 0; i < frames.length; i++) {
              const tx = (i % 2) * tile,
                ty = Math.floor(i / 2) * (sH + 53);
              const im = new Image();
              im.src = "data:image/png;base64," + frames[i];
              await im.decode();
              ctx.drawImage(im, tx, ty);
              ctx.fillStyle = "#f0f3e5";
              ctx.font = `bold ${innerWidth < 500 ? 15 : 19}px sans-serif`;
              ctx.fillText(
                i === 0
                  ? title
                  : [
                      "",
                      "Top valves · 355° CA",
                      "Airflow · 595° CA",
                      "Mechanism detail · 95° CA",
                    ][i],
                tx + 9,
                ty + sH + 22,
              );
              ctx.fillStyle = "#b7c9a8";
              ctx.font = "12px monospace";
              ctx.fillText(
                i === 0
                  ? `${era} · ${id} · 95° CA`
                  : "Actual WebGL render   /   fixed camera preset",
                tx + 9,
                ty + sH + 41,
              );
            }
            return s.toDataURL("image/webp", 0.88).split(",")[1];
          },
          { frames, title: plate.title, era: plate.era, id: plate.id },
        );
        await fs.writeFile(
          join(screens, plate.id + ".webp"),
          Buffer.from(image, "base64"),
        );
      }
      console.log(
        `${stats.problems.length || stats.failedGauges.length ? "FAIL" : "PASS"} ${plate.id}: ${stats.meshes} meshes; ${stats.gauges.length} physical gauges; ${stats.samples} poses; ${stats.views} camera measurements`,
      );
    } catch (e) {
      failed.push({ plate: plate.id, error: String(e) });
      console.error(plate.id, e.message);
    }
  }
  const totals = {
    specimens: filtered.length,
    modelDigest,
    completed: summary.length,
    poses: summary.reduce((a, x) => a + x.samples, 0),
    physicalGauges: summary.reduce((a, x) => a + x.gauges.length, 0),
    projectedViews: summary.reduce((a, x) => a + x.views, 0),
    width: w,
    failures: failed,
    errors,
  };
  console.log(JSON.stringify(totals));
  if (screens || process.env.VERIFY_MODEL_REPORT)
    await fs.writeFile(
      process.env.VERIFY_MODEL_REPORT || join(screens, "inspection.json"),
      JSON.stringify({ totals, models: summary }, null, 2),
    );
  assert.equal(
    failed.length,
    0,
    "At least one mechanical/visual inspection failed",
  );
  assert.equal(errors.length, 0, "Browser errors");
} finally {
  await browser.close();
}
// Executed inside the separate browser test page above. The outer Node script
// never instantiates fake parts or evaluates the app with mocked physics.
function installInspection(P) {
  const { THREE: T, OrbitControls } = window.ExhibitLibraries;
  let root,
    camera,
    renderer,
    result,
    stage,
    meshSweep = false;
  class WitnessRenderer extends T.WebGLRenderer {
    constructor(...a) {
      super(...a);
      const render = this.render;
      this.render = (s, c) => {
        const actual = s.children.find((o) => o.name === "Mechanical assembly");
        if (actual) {
          root = actual;
          camera = c;
          renderer = this;
          if (meshSweep) return;
        }
        return render.call(this, s, c);
      };
    }
  }
  stage = createStage(
    { ...T, WebGLRenderer: WitnessRenderer },
    OrbitControls,
    document.getElementById("fixture"),
    P,
    () => {},
  );
  stage.pins(false);
  const point = new T.Vector3(),
    world = new T.Box3(),
    box = new T.Box3();
  function pose(degrees, view) {
    const end = result.rows.at(-1).theta;
    stage.camera(view);
    stage.draw(((degrees * Math.PI) / 180) % end, 0);
  }
  // Use cap vertices of the two rendered prisms, not pitch curves, nominal
  // radii or joint markers. These contours are star-shaped about their axes.
  function readRim(mesh, axis) {
    const pos = mesh.geometry.getAttribute('position'), vertices = new Map();
    const axial = i => axis === 'z' ? pos.getZ(i) : pos.getY(i);
    let hi = -Infinity, lo = Infinity;
    for (let i=0; i<pos.count; i++) { hi=Math.max(hi,axial(i)); lo=Math.min(lo,axial(i)); }
    for (let i=0; i<pos.count; i++) {
      if (axial(i) !== hi) continue;
      const p = new T.Vector3().fromBufferAttribute(pos,i), u=p.x, v=axis==='z'?p.y:p.z;
      if (Math.hypot(u,v)>1e-8) vertices.set(`${Math.round(u*1e9)},${Math.round(v*1e9)}`,p);
    }
    const angle = p => Math.atan2(axis==='z'?p.y:p.z,p.x);
    const ring = [...vertices.values()].sort((a,b)=>angle(a)-angle(b));
    if (ring.length<3) throw Error(`Missing lateral rim on ${mesh.name}`);
    const xy=new Float64Array(2*(ring.length+1)), relative=new T.Matrix4();
    return {xy, project(inverseHead) {
      relative.multiplyMatrices(inverseHead,mesh.matrixWorld);
      const e=relative.elements, j=axis==='z'?8:4;
      if (Math.hypot(e[j],e[j+1])>1e-7) throw Error('N42 axial tilt: parallel section test is not applicable');
      for(let i=0;i<ring.length;i++) {
        point.copy(ring[i]).applyMatrix4(relative); xy[i*2]=point.x; xy[i*2+1]=point.y;
      }
      xy[xy.length-2]=xy[0]; xy[xy.length-1]=xy[1];
      const a=e[14]+lo*e[j+2], b=e[14]+hi*e[j+2];
      this.zMin=Math.min(a,b); this.zMax=Math.max(a,b);
    }};
  }
  // In head coordinates the roller is left of the cam. For a common y,
  // clearance = leftmost cam x minus rightmost roller x. On straight mesh
  // edges the difference is linear: its minimum is at an interval endpoint.
  // Negative means intrusion; positive means a gap, not just 'no collision'.
  function signedLateralGap(cam, roller) {
    let gap=Infinity, ymin=Infinity, ymax=-Infinity, xmax=-Infinity;
    for(let i=0;i<roller.length-2;i+=2) {
      ymin=Math.min(ymin,roller[i+1]); ymax=Math.max(ymax,roller[i+1]); xmax=Math.max(xmax,roller[i]);
    }
    for(let i=0;i<cam.length-2;i+=2) {
      const x=cam[i],y=cam[i+1],xx=cam[i+2],yy=cam[i+3],low=Math.min(y,yy),high=Math.max(y,yy);
      if(low>ymax||high<ymin||Math.min(x,xx)-xmax>=gap) continue;
      const camSlope=y===yy?0:(xx-x)/(yy-y), camBase=y===yy?Math.min(x,xx):x;
      for(let j=0;j<roller.length-2;j+=2) {
        const u=roller[j],v=roller[j+1],uu=roller[j+2],vv=roller[j+3];
        const a=Math.max(low,Math.min(v,vv)), b=Math.min(high,Math.max(v,vv));
        if(a>b) continue;
        const rollerSlope=v===vv?0:(uu-u)/(vv-v), rollerBase=v===vv?Math.max(u,uu):u;
        const atA=(camBase+(a-y)*camSlope)-(rollerBase+(a-v)*rollerSlope);
        const atB=(camBase+(b-y)*camSlope)-(rollerBase+(b-v)*rollerSlope);
        gap=Math.min(gap,atA,atB);
      }
    }
    return gap;
  }
  // Cut the delivered triangle mesh through its axial midpoint. The connected
  // section keeps concavities and real bores; angular sorting would fill them.
  function readN42Section(mesh, axis) {
    const pos=mesh.geometry.getAttribute('position'), index=mesh.geometry.getIndex();
    const axial=i=>axis==='y'?pos.getY(i):pos.getZ(i), vertices=[], lookup=new Map(), links=[], seen=new Set();
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<pos.count;i++){lo=Math.min(lo,axial(i));hi=Math.max(hi,axial(i));}
    const middle=(lo+hi)/2;
    const vertex=(x,y)=>{
      const key=`${Math.round(x*1e10)},${Math.round(y*1e10)}`;
      if(!lookup.has(key)){lookup.set(key,vertices.length);vertices.push([x,y]);links.push([]);}
      return lookup.get(key);
    };
    for(let n=0;n<(index?index.count:pos.count);n+=3){
      const ids=[0,1,2].map(j=>index?index.getX(n+j):n+j),hits=[];
      for(let j=0;j<3;j++){
        const a=ids[j],b=ids[(j+1)%3],aa=axial(a)-middle,bb=axial(b)-middle;
        if(aa*bb>0||aa===bb)continue;
        const t=aa/(aa-bb),x=pos.getX(a)+t*(pos.getX(b)-pos.getX(a));
        const y=axis==='y'?pos.getZ(a)+t*(pos.getZ(b)-pos.getZ(a)):pos.getY(a)+t*(pos.getY(b)-pos.getY(a));
        const id=vertex(x,y);if(!hits.includes(id))hits.push(id);
      }
      if(hits.length!==2)continue;
      const [a,b]=hits,key=a<b?`${a},${b}`:`${b},${a}`;
      if(a===b||seen.has(key))continue;
      seen.add(key);links[a].push(b);links[b].push(a);
    }
    const local=[];
    for(let first=0;first<vertices.length;first++){
      if(!links[first].length)continue;
      const loop=[];let previous=-1,current=first;
      do{
        if(links[current].length!==2)throw Error(`Open or branched N42 mesh section: ${mesh.name}`);
        loop.push(current);const next=links[current][0]===previous?links[current][1]:links[current][0];
        previous=current;current=next;
      }while(current!==first&&loop.length<=vertices.length);
      if(current!==first)throw Error(`Unclosed N42 mesh section: ${mesh.name}`);
      for(let i=0;i<loop.length;i++){
        const a=vertices[loop[(i+loop.length-1)%loop.length]],b=vertices[loop[i]],c=vertices[loop[(i+1)%loop.length]];
        const ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-b[0],vy=c[1]-b[1];
        if(Math.abs(ux*vy-uy*vx)>1e-10*Math.hypot(ux,uy)*Math.hypot(vx,vy))local.push(b);
      }
      // A null marker separates loops, without bridging a through-bore.
      local.push(null);for(const id of loop)links[id]=[];
    }
    const edges=[];let loop=[];
    for(const p of local){
      if(p){loop.push(p);continue;}
      for(let i=0;i<loop.length;i++)edges.push(...loop[i],...loop[(i+1)%loop.length]);
      loop=[];
    }
    if(!edges.length)throw Error(`Missing N42 solid section: ${mesh.name}`);
    const xy=new Float64Array(edges.length),relative=new T.Matrix4();
    return {mesh,xy,project(inverseHead){
      relative.multiplyMatrices(inverseHead,mesh.matrixWorld);
      const e=relative.elements,j=axis==='y'?4:8,k=axis==='y'?8:4;
      if(Math.hypot(e[j],e[j+1])>1e-7)throw Error(`N42 axial tilt: ${mesh.name}`);
      this.xMin=this.yMin=Infinity;this.xMax=this.yMax=-Infinity;
      for(let i=0;i<edges.length;i+=2){
        const x=e[0]*edges[i]+e[k]*edges[i+1]+e[12],y=e[1]*edges[i]+e[k+1]*edges[i+1]+e[13];
        xy[i]=x;xy[i+1]=y;this.xMin=Math.min(this.xMin,x);this.xMax=Math.max(this.xMax,x);this.yMin=Math.min(this.yMin,y);this.yMax=Math.max(this.yMax,y);
      }
      const a=e[14]+lo*e[j+2],b=e[14]+hi*e[j+2];this.zMin=Math.min(a,b);this.zMax=Math.max(a,b);
    }};
  }
  // Signed support gap on overlapping slices. All three driving pairs have
  // a fixed side ordering, checked on their actual head-space surfaces.
  function signedN42DrivingGap(a,b,vertical=false){
    const x=vertical?1:0,y=vertical?0:1;let gap=Infinity,ymin=Infinity,ymax=-Infinity,xmax=-Infinity;
    for(let j=0;j<b.length;j+=2){ymin=Math.min(ymin,b[j+y]);ymax=Math.max(ymax,b[j+y]);xmax=Math.max(xmax,b[j+x]);}
    for(let i=0;i<a.length;i+=4){
      const u=a[i+x],v=a[i+y],uu=a[i+2+x],vv=a[i+2+y],low=Math.min(v,vv),high=Math.max(v,vv);
      if(low>ymax||high<ymin||Math.min(u,uu)-xmax>=gap)continue;
      const slope=v===vv?0:(uu-u)/(vv-v),base=v===vv?Math.min(u,uu):u;
      for(let j=0;j<b.length;j+=4){
        const p=b[j+x],q=b[j+y],pp=b[j+2+x],qq=b[j+2+y],l=Math.max(low,Math.min(q,qq)),h=Math.min(high,Math.max(q,qq));
        if(l>h)continue;
        const bs=q===qq?0:(pp-p)/(qq-q),bb=q===qq?Math.max(p,pp):p;
        gap=Math.min(gap,base+(l-v)*slope-bb-(l-q)*bs,base+(h-v)*slope-bb-(h-q)*bs);
      }
    }
    return gap;
  }
  function n42PointGap(x,y,edges){
    let inside=false,best=Infinity;
    for(let i=0;i<edges.length;i+=4){
      const ax=edges[i],ay=edges[i+1],bx=edges[i+2],by=edges[i+3],dx=bx-ax,dy=by-ay;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
      best=Math.min(best,(x-ax-t*dx)**2+(y-ay-t*dy)**2);
      if((ay>y)!==(by>y)&&x<ax+(y-ay)*dx/dy)inside=!inside;
    }
    return (inside?-1:1)*Math.sqrt(best);
  }
  // Positive values prove separation. Negative values give an interior
  // boundary witness depth, not a bounding-box overlap or an ideal radius.
  function signedN42Clearance(a,b){
    const axial=Math.max(a.zMin-b.zMax,b.zMin-a.zMax);
    // An axial overlap below the existing Float32 roundoff bound cannot
    // produce a deeper three-dimensional intrusion, regardless of section.
    if(axial>=-1e-8)return axial;
    const boxGap=Math.max(a.xMin-b.xMax,b.xMin-a.xMax,a.yMin-b.yMax,b.yMin-a.yMax);
    if(boxGap>0)return boxGap;
    const A=a.xy,B=b.xy;
    // A separating support plane is also a signed mesh certificate. These
    // inexpensive directions avoid quadratic edge work for distant solids.
    const dx=(b.xMin+b.xMax)-(a.xMin+a.xMax),dy=(b.yMin+b.yMax)-(a.yMin+a.yMax),length=Math.hypot(dx,dy);
    for(let direction=0;direction<5;direction++){
      const nx=direction?Math.cos(direction*Math.PI/5):dx/length,ny=direction?Math.sin(direction*Math.PI/5):dy/length;
      let amin=Infinity,amax=-Infinity,bmin=Infinity,bmax=-Infinity;
      for(let i=0;i<A.length;i+=2){const p=nx*A[i]+ny*A[i+1];amin=Math.min(amin,p);amax=Math.max(amax,p);}
      for(let i=0;i<B.length;i+=2){const p=nx*B[i]+ny*B[i+1];bmin=Math.min(bmin,p);bmax=Math.max(bmax,p);}
      const separation=Math.max(amin-bmax,bmin-amax);if(separation>0)return separation;
    }
    let gap=Infinity;
    for(let i=0;i<A.length;i+=4)gap=Math.min(gap,n42PointGap(A[i],A[i+1],B));
    for(let i=0;i<B.length;i+=4)gap=Math.min(gap,n42PointGap(B[i],B[i+1],A));
    for(let i=0;i<A.length;i+=4){
      const x=A[i],y=A[i+1],dx=A[i+2]-x,dy=A[i+3]-y;let cuts;
      for(let j=0;j<B.length;j+=4){
        const u=B[j],v=B[j+1],ex=B[j+2]-u,ey=B[j+3]-v,den=dx*ey-dy*ex;
        if(Math.abs(den)<1e-20)continue;
        const t=((u-x)*ey-(v-y)*ex)/den,s=((u-x)*dy-(v-y)*dx)/den;
        if(t>=0&&t<=1&&s>=0&&s<=1){gap=Math.min(gap,0);(cuts??=[0,1]).push(t);}
      }
      if(cuts){cuts.sort((x,y)=>x-y);for(let j=1;j<cuts.length;j++){const t=(cuts[j-1]+cuts[j])/2;gap=Math.min(gap,n42PointGap(x+t*dx,y+t*dy,B));}}
    }
    return Math.max(axial,gap);
  }
  function sweepIntakeRollers(plate, problems) {
    const cfg=P.config(plate.config), inverseHead=new T.Matrix4(), cases=[];
    // Float32 coordinate roundoff on intrusion; the inscribed 192-sided roller
    // can leave a micron-scale facet gap against a truly tangent round roller.
    const roundoff=1e-8, maxGap=4e-6;
    const angles=Array.from({length:361},(_,i)=>2*i).concat([31.25,95.5,130.75,359.75,719.5]);
    meshSweep=true;
    for(const control of [0,.25,.5,.75,1]) {
      const lift=cfg.minValveLift+control*(cfg.masterLift-cfg.minValveLift);
      result=P.simulate({...plate.config,lift}); stage.setModel(result); stage.draw(0,0);
      const cams=[],rollers=[],objects=new Map(),sections=new Map();
      root.traverse(o=>{
        if(o.isMesh){if(!objects.has(o.name))objects.set(o.name,[]);objects.get(o.name).push(o);}
        if(o.name==='N42 intake master cam section') cams.push(o);
        if(o.name==='N42 cam-contact roller') rollers.push(o);
      });
      const named=(name,count)=>{const a=objects.get(name)??[];if(a.length!==count)throw Error(`Expected ${count} N42 parts: ${name}, found ${a.length}`);return a;};
      const feet=named('N42 curved intermediate-lever working face',8),lower=named('N42 lower roller follower',8);
      const upper=named('N42 eccentric-contact roller',8),eccentrics=named('N42 load-setting eccentric',8);
      const exhaustCams=named('exhaust master lobe',8),exhaustRollers=named('N42 exhaust cam roller',8);
      const forks=named('N42 finger-follower fork',16),cheeks=named('N42 investment-cast intermediate-lever cheek',16);
      const exhaustCheeks=named('N42 exhaust finger-follower cheek',16),ribs=named('Intermediate-lever transverse rib',24);
      const section=o=>{if(!sections.has(o))sections.set(o,readN42Section(o,o.geometry.type==='CylinderGeometry'?'y':'z'));return sections.get(o);};
      const contactGroups=[['working foot / lower roller',feet,lower,true,.0059],['exhaust cam / roller',exhaustCams,exhaustRollers,true,.0069],['eccentric / upper roller',eccentrics,upper,false,.0099]];
      const contacts=contactGroups.map(([name,aa,bb,vertical,band])=>({name,vertical,band,pairs:aa.map((a,i)=>[section(a),section(bb[i])]),min:Infinity,max:-Infinity,minBand:Infinity}));
      const clearanceGroups=[['foot / finger fork',feet,forks,2],['lower roller / finger fork',lower,forks,2],['upper roller / lever cheek',upper,cheeks,2],['cam roller / lever cheek',rollers,cheeks,2],['eccentric / lever cheek',eccentrics,cheeks,2],['intake cam / lever cheek',cams,cheeks,2],['exhaust cam / finger cheek',exhaustCams,exhaustCheeks,2],['exhaust roller / finger cheek',exhaustRollers,exhaustCheeks,2],['intake cam / transverse rib',cams,ribs,3],['cam roller / transverse rib',rollers,ribs,3],['lower roller / transverse rib',lower,ribs,3],['upper roller / transverse rib',upper,ribs,3],['eccentric / transverse rib',eccentrics,ribs,3],['intake cam / working foot',cams,feet,1]];
      const clearances=clearanceGroups.map(([name,aa,bb,count])=>({name,pairs:aa.flatMap((a,i)=>Array.from({length:count},(_,j)=>({a:section(a),b:section(bb[count*i+j]),rigid:a.parent===bb[count*i+j].parent}))),min:Infinity}));
      clearances.push({name:'lever cheek / finger fork',pairs:cheeks.flatMap((a,i)=>[0,1].map(j=>({a:section(a),b:section(forks[2*Math.floor(i/2)+j])}))),min:Infinity});
      if(cams.length!==8||rollers.length!==8) throw Error('Expected two intake cam/roller contacts on each of four N42 cylinders');
      const pairs=cams.map((o,i)=>[readRim(o,'z'),readRim(rollers[i],'y')]);
      const eccentricDeg=root.getObjectByName('N42 eccentric shaft rotor').rotation.z*180/Math.PI;
      if(Math.abs(eccentricDeg-(control*120-60))>1e-6) problems.push(`Command ${lift*1000} mm did not reach the requested eccentric setting: ${eccentricDeg}°`);
      const gaugeGroups=new Map(),gaugeRecords=(root.userData.gauges??[]).map(g=>{
        if(!gaugeGroups.has(g.label))gaugeGroups.set(g.label,{name:g.label,count:0,min:Infinity,max:-Infinity,allowed:[g.min,g.max],unit:g.unit});
        const range=gaugeGroups.get(g.label);range.count++;return {g,range};
      });
      const rigidParents=new Set(['N42 rigid intermediate lever','N42 rigid roller finger follower','N42 exhaust roller finger']);
      const rigid=[...sections.values()].filter(s=>rigidParents.has(s.mesh.parent.name)).map(s=>({mesh:s.mesh,matrix:s.mesh.matrix.clone()}));
      const versions=new Map([...sections.values()].map(s=>[s.mesh.geometry,s.mesh.geometry.getAttribute('position').version]));
      const stems=['intake','exhaust'].map(side=>named(side+' valve stem',8).map(mesh=>{
        if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
        const bottom=mesh.geometry.boundingBox.min.y;point.set(0,bottom,0).applyMatrix4(mesh.matrix);
        return {mesh,axis:mesh.parent.parent,bottom,restY:point.y};
      }));
      const phases=[0,3*Math.PI,Math.PI,2*Math.PI],rows=result.rows,end=rows.at(-1).theta;
      let min=Infinity,max=-Infinity,minBand=Infinity,midClosed=null,worst,rigidityError=0,valveLiftError=0,valveLiftWorst,geometryChanged=false;
      for(const deg of angles) {
        stage.draw(deg*Math.PI/180,0); inverseHead.copy(cams[0].parent.matrixWorld).invert();
        for(const s of sections.values())s.project(inverseHead);
        for(const {g,range}of gaugeRecords){const value=g.measure();range.min=Math.min(range.min,value);range.max=Math.max(range.max,value);if(!Number.isFinite(value)||value<g.min-1e-10||value>g.max+1e-10)range.failure??={deg,value};}
        for(const {mesh,matrix}of rigid)for(let j=0;j<16;j++)rigidityError=Math.max(rigidityError,Math.abs(mesh.matrix.elements[j]-matrix.elements[j]));
        for(const [geometry,version]of versions)geometryChanged ||= geometry.getAttribute('position').version!==version;
        for(let cylinder=0;cylinder<4;cylinder++){
          // The primary cylinder keeps the recorded cycle endpoint. The
          // other cylinders use periodic phase-shifted records.
          const angle=cylinder?((deg*Math.PI/180+phases[cylinder])%end+end)%end:deg*Math.PI/180;let lo=0,hi=rows.length-1;
          while(hi-lo>1){const mid=(lo+hi)>>1;if(rows[mid].theta<=angle)lo=mid;else hi=mid;}
          const f=(angle-rows[lo].theta)/(rows[hi].theta-rows[lo].theta);
          for(let side=0;side<2;side++){
            const key=side?'he':'hi',expected=rows[lo][key]+f*(rows[hi][key]-rows[lo][key]);
            for(let j=0;j<2;j++){
              const s=stems[side][2*cylinder+j];s.mesh.localToWorld(point.set(0,s.bottom,0));s.axis.worldToLocal(point);
              const actual=s.restY-point.y,error=Math.abs(actual-expected);
              if(error>valveLiftError){valveLiftError=error;valveLiftWorst={deg,cylinder:cylinder+1,side:side?'exhaust':'intake',actual,expected};}
            }
          }
        }
        for(const g of contacts)for(const [i,[a,b]]of g.pairs.entries()){
          const gap=signedN42DrivingGap(a.xy,b.xy,g.vertical),band=Math.min(a.zMax,b.zMax)-Math.max(a.zMin,b.zMin);
          if(gap<g.min){g.min=gap;g.worstPenetration={pair:i+1,deg};}
          if(gap>g.max){g.max=gap;g.worstGap={pair:i+1,deg};}
          g.minBand=Math.min(g.minBand,band);
        }
        for(const g of clearances)for(const [i,p]of g.pairs.entries()){
          const gap=p.rigid?(p.fixedGap??=signedN42Clearance(p.a,p.b)):signedN42Clearance(p.a,p.b);
          if(gap<g.min){g.min=gap;g.worst={pair:i+1,deg};}
        }
        for(const [i,[cam,roller]] of pairs.entries()) {
          cam.project(inverseHead); roller.project(inverseHead);
          const band=Math.min(cam.zMax,roller.zMax)-Math.max(cam.zMin,roller.zMin);
          const gap=signedLateralGap(cam.xy,roller.xy);
          if(control===.5 && deg===360 && i===0) {
            const centre=cams[i].getWorldPosition(new T.Vector3());
            midClosed={closed360_um:gap*1e6,closedCentres_mm:centre.distanceTo(rollers[i].getWorldPosition(point))*1000};
          }
          if(!worst||Math.abs(gap)>Math.abs(worst.gap)) worst={pair:i+1,deg,gap};
          min=Math.min(min,gap); max=Math.max(max,gap); minBand=Math.min(minBand,band);
        }
      }
      if(!(min>=-roundoff&&max<=maxGap&&minBand>=.0079)) problems.push(`N42 cam/roller contact at ${lift*1000} mm command: signed range ${min}..${max} m, common axial band ${minBand} m; worst pair ${worst.pair} at ${worst.deg}°`);
      for(const g of contacts)if(!(g.min>=-roundoff&&g.max<=maxGap&&g.minBand>=g.band))problems.push(`N42 ${g.name} at ${lift*1000} mm command: signed mesh gap ${g.min}..${g.max} m, common axial band ${g.minBand} m; penetration witness ${JSON.stringify(g.worstPenetration)}, gap witness ${JSON.stringify(g.worstGap)}`);
      for(const g of clearances)if(!(g.min>=-roundoff))problems.push(`N42 ${g.name} at ${lift*1000} mm command: signed mesh clearance ${g.min} m, witness ${JSON.stringify(g.worst)}`);
      for(const range of gaugeGroups.values())if(range.failure)problems.push(`N42 ${range.name} at ${lift*1000} mm command: ${JSON.stringify(range.failure)}, allowed ${range.allowed.join('..')} ${range.unit}`);
      if(!(rigidityError<=1e-12)||geometryChanged)problems.push(`N42 moving internal geometry at ${lift*1000} mm command: local matrix change ${rigidityError}, shape changed ${geometryChanged}`);
      if(!(valveLiftError<=1e-8))problems.push(`N42 rendered valve travel differs from recorded true lift at ${lift*1000} mm command: ${valveLiftError} m, witness ${JSON.stringify(valveLiftWorst)}`);
      const contactResults=contacts.map(g=>({name:g.name,pairs:g.pairs.length,min_um:g.min*1e6,max_um:g.max*1e6,minBand_mm:g.minBand*1000,worstPenetration:g.worstPenetration,worstGap:g.worstGap}));
      const clearanceResults=clearances.map(g=>({name:g.name,pairs:g.pairs.length,min_um:g.min*1e6,worst:g.worst}));
      cases.push({lift_mm:lift*1000,eccentric_deg:eccentricDeg,poses:angles.length,pairs:pairs.length,min_um:min*1e6,max_um:max*1e6,minBand_mm:minBand*1000,...midClosed,contacts:contactResults,clearances:clearanceResults,gauges:[...gaugeGroups.values()],rigidityError,valveLiftError_nm:valveLiftError*1e9,valveLiftWorst});
    }
    meshSweep=false;
    return {allowed_um:[-roundoff*1e6,maxGap*1e6],cases};
  }
  function inspectBreathingCycle(result,problems){
    const arrows=['Intake flow arrows','Exhaust flow arrows'].map(n=>root.getObjectByName(n));
    const gas=root.getObjectByName('Chamber gas samples'),flash=root.getObjectByName('Ignition at spark plug');
    const electrode=root.getObjectByName('Spark plug electrode'),spark=root.getObjectByName('Spark discharge'),bore=root.getObjectByName('Cylinder bore'),crown=root.getObjectByName('Teaching piston crown');
    const light=root.getObjectByName('Combustion light source');
    if(!gas||!flash||!electrode||!spark||!bore||!crown||!light||arrows.some(a=>!a)){problems.push('Missing prologue cycle visual or physical clearance datum');return;}
    // Use the physical liner rim for the roof and the moving crown's actual
    // top face for the floor. Stay inside the crown's inscribed footprint, so
    // a signed axial gap really measures clearance over the piston.
    const box=new T.Box3(),point=new T.Vector3(),axis=crown.getWorldPosition(new T.Vector3());
    const roof=box.setFromObject(bore,true).max.y, cg=crown.geometry.parameters;
    const footprint=cg.radiusTop*Math.cos(cg.thetaLength/(2*cg.radialSegments));
    function extent(o){
      const p=o.geometry.getAttribute('position');let bottom=Infinity,top=-Infinity,radius=0;
      if(o.isSprite){
        if(!o.material.sizeAttenuation)throw Error('A screen-sized halo needs a perspective-dependent clearance check');
        const scale=o.getWorldScale(new T.Vector3()),center=o.getWorldPosition(point);let reach=0;
        for(let j=0;j<p.count;j++)reach=Math.max(reach,Math.hypot((p.getX(j)+.5-o.center.x)*scale.x,(p.getY(j)+.5-o.center.y)*scale.y));
        // The shader billboards this quad. Any corner can rotate toward the
        // crown on orbit; its full diagonal, not just scale.y, bounds its reach.
        bottom=center.y-reach;top=center.y+reach;radius=Math.hypot(center.x-axis.x,center.z-axis.z)+reach;
      }else for(let j=0;j<p.count;j++){
        point.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld);bottom=Math.min(bottom,point.y);top=Math.max(top,point.y);radius=Math.max(radius,Math.hypot(point.x-axis.x,point.z-axis.z));
      }
      if(!(top>bottom&&radius<footprint))throw Error(`Degenerate or out-of-bore ignition geometry: ${o.name}`);
      return {bottom,top};
    }
    const minima={tipToCrown:Infinity,sparkToCrown:Infinity,haloToCrownAllOrbits:Infinity,sparkToRoof:Infinity,haloToRoofAllOrbits:Infinity},landmarks={};
    let tipIntrusion=0,lightOutside=false;
    function checkIgnition(deg){
      const floor=box.setFromObject(crown,true).max.y,tip=extent(electrode),core=extent(spark),glow=extent(flash);
      tipIntrusion=Math.max(tipIntrusion,core.top-tip.bottom,glow.top-tip.bottom);
      light.getWorldPosition(point);if(!(point.y>floor&&point.y<roof&&Math.hypot(point.x-axis.x,point.z-axis.z)<footprint))lightOutside=true;
      const gaps={tipToCrown:tip.bottom-floor,sparkToCrown:core.bottom-floor,haloToCrownAllOrbits:glow.bottom-floor,sparkToRoof:roof-core.top,haloToRoofAllOrbits:roof-glow.top};
      for(const k in gaps)minima[k]=Math.min(minima[k],gaps[k]);
      if([0,349,360,720].includes(deg))landmarks[deg]={chamberHeight:roof-floor,lit:flash.visible,...gaps};
    }
    const col=new T.Color(),m=new T.Matrix4(),v=new T.Vector3(),w=new T.Vector3(),observed={intake:0,compression:0,ignition:0,power:0,exhaust:0,reverse:0};let mismatch=0,lastV,lastH,maxCompressionMismatch=0;
    meshSweep=true;
    for(let i=0;i<result.rows.length;i++){
      const row=result.rows[i];stage.draw(row.theta,0);
      if(flash.visible!==Boolean(row.spark)||spark.visible!==Boolean(row.spark))mismatch++;if(flash.visible)observed.ignition++;
      checkIgnition(Math.round(row.theta*180/Math.PI));
      for(let j=0;j<2;j++){
        const flow=j?row.qe:row.qi,lift=j?row.he:row.hi,arrow=arrows[j];
        if(arrow.visible!==(Math.abs(flow)>1e-10&&lift>0))mismatch++;
        if(arrow.visible){arrow.getMatrixAt(1,m);v.set(0,0,0).applyMatrix4(m);w.set(0,1,0).applyMatrix4(m).sub(v);if(w.x*flow<=0)mismatch++;if(flow<0)observed.reverse++;}
      }
      if(i===95){col.copy(gas.material.color);if(!(col.b>col.r&&arrows[0].visible))mismatch++;observed.intake++;}
      if(i===450){col.copy(gas.material.color);if(!(col.r>col.b))mismatch++;observed.power++;}
      if(i===630&&arrows[1].visible)observed.exhaust++;
      if(i>215&&i<335&&lastV>row.V){observed.compression++;maxCompressionMismatch=Math.max(maxCompressionMismatch,gas.scale.y-lastH);}
      lastV=row.V;lastH=gas.scale.y;
    }
    if(mismatch||maxCompressionMismatch>1e-7||['intake','compression','ignition','power','exhaust'].some(k=>!observed[k]))problems.push('Prologue flow/ignition/chamber mismatch: '+JSON.stringify({mismatch,observed,maxCompressionMismatch}));
    meshSweep=false;
    for(const [key,gap] of Object.entries(minima))if(!(gap>0))problems.push(`Prologue ignition clearance ${key}: ${gap} m`);
    if(tipIntrusion>1e-8)problems.push(`Ignition visual intrudes into the electrode by ${tipIntrusion} m`);
    if(minima.haloToCrownAllOrbits<.0002-1e-8)problems.push('Billboard corners lost the 0.200 mm crown reserve');
    if(lightOutside)problems.push('Combustion light source outside chamber');
    if(!landmarks[0]||!landmarks[349]||!landmarks[360]||!landmarks[720])problems.push('Missing TDC or 349° ignition clearance sample');
    return {poses:result.rows.length,observed,mismatch,maxCompressionMismatch,ignitionClearance_m:{minima,landmarks}};
  }
  // Inspect the actual non-solid overlay, including its extremes on the
  // stress benches. Camera bounds for teaching marks are separate from
  // solid-part contact tests. No pixel comparisons or screenshot baselines.
  function inspectMotionFrustum(plate,problems) {
    const speeds={'buick-model-b-1904':[250,1200,4500],'steel-spring-rig':[800,9000,19900,20000,21200],'nested-spring-rig':[9000,18300,20000,21200]}[plate.id];
    if(!speeds)return;
    const out=[];meshSweep=true;
    for(const rpm of speeds){
      result=P.simulate({...plate.config,omega:rpm*Math.PI/30});stage.setModel(result);stage.camera('Cutaway');stage.draw(0,0);
      stage.motionLens(true);stage.draw(0,0);
      const marker=root.parent.getObjectByName('Motion-lens annotations');
      if(!marker)throw Error('Missing motion-lens geometry: '+plate.id);
      const end=result.rows.at(-1).theta,angles=Array.from({length:73},(_,j)=>end*j/72);
      for(const field of ['rodFlex','contactGap','coils','coilsInner']){
        let best=0,bestAngle=0;
        for(const row of result.rows){let value=row[field];if(typeof value!=='number'){const u=value;value=0;if(u?.length>2)for(let i=1;i<u.length-1;i++)value=Math.max(value,Math.abs(u[i]-u[0]-(u.at(-1)-u[0])*i/(u.length-1)));}if(value>best){best=value;bestAngle=row.theta;}}
        if(best>0)angles.push(bestAngle);
      }
      const row={},positions=name=>marker.getObjectByName(name)?.geometry.getAttribute('position');
      const rod=positions('Rod axial shortening'),rodX=positions('Rod overflow cross'),gap=positions('Follower command gap');
      const chains=['coils','coilsInner'].map(key=>({key,ghost:positions(key+' amplified nodes'),base:positions(key+' uniform reference'),overflow:positions(key+' overflow crosses')})).filter(q=>q.ghost);
      if(plate.id==='buick-model-b-1904'?!rod:(!gap||chains.length!==(plate.id==='nested-spring-rig'?2:1)))throw Error('Missing measured guide: '+plate.id);
      let vertices=0,extent=0,maxMarkError=0,wrongCross=0;const views=['Cutaway','Top Valves','Airflow','Mechanism detail'];
      for(const view of views){stage.camera(view);for(const theta of angles){stage.draw(theta,0);marker.updateWorldMatrix(true,true);
        if(view==='Cutaway'){
          stageSample(result.rows,theta,row);
          const cross=(p,index)=>p.getX(index)!==p.getX(index+1);
          if(rod){maxMarkError=Math.max(maxMarkError,Math.abs((rod.getY(0)-rod.getY(1))-Math.min(.040,12*row.rodFlex)));if(cross(rodX,0)!==(12*row.rodFlex>.040))wrongCross++;}
          if(gap)maxMarkError=Math.max(maxMarkError,Math.abs(gap.getY(0)-gap.getY(1)-Math.min(.012,8*row.contactGap)));
          for(const {key,ghost,base,overflow} of chains){const u=row[key];for(let j=0;j<u.length;j++){
            const dynamic=8*(u[j]-row.hi*j/(u.length-1));maxMarkError=Math.max(maxMarkError,Math.abs(base.getY(2*j)-ghost.getY(j)-Math.max(-.008,Math.min(.008,dynamic))));
            if(cross(overflow,j*4)!==(Math.abs(dynamic)>.008))wrongCross++;
          }}
        }
        marker.traverseVisible(o=>{const g=o.geometry,pos=g?.getAttribute('position');if(!pos)return;
          const start=g.drawRange.start,stop=Math.min(g.index?.count??pos.count,start+g.drawRange.count);
          for(let j=start;j<stop;j++){point.fromBufferAttribute(pos,g.index?g.index.getX(j):j).applyMatrix4(o.matrixWorld).project(camera);vertices++;
            const edge=Math.max(Math.abs(point.x),Math.abs(point.y));extent=Math.max(edge,extent);
            if((edge>1.00001||!Number.isFinite(point.z)||Math.abs(point.z)>=1)&&!problems.some(s=>s.startsWith('Motion lens clipping')))problems.push(`Motion lens clipping · ${plate.id} @ ${rpm} RPM, ${view}, ${theta*180/Math.PI}°, ${o.name}, NDC ${point.toArray()}`);
          }
        });
      }}
      if(!vertices)problems.push(`No visible lens vertices on ${plate.id} at ${rpm} RPM`);
      if(!(maxMarkError<3e-8)||wrongCross)problems.push(`Incorrect magnification or unmarked saturation on ${plate.id} @ ${rpm}: ${maxMarkError} m / ${wrongCross} mismatches`);
      let stressClearance;
      if(!rod){
        // Scan actual wires not only at uniform angles, but also where the
        // recorded compression gradient is largest on each of the four chains.
        const critical=new Set([...angles.filter((_,i)=>i%6===0),...angles.slice(73)]);
        for(const field of ['coils','coilsE','coilsInner','coilsInnerE']){let peak=0;let at=0;
          for(const row of result.rows){const u=row[field];for(let j=1;j<u.length;j++)if(u[j]-u[j-1]>peak){peak=u[j]-u[j-1];at=row.theta;}}
          if(peak)critical.add(at);
        }
        const poses=[...critical].sort((a,b)=>a-b),report=auditMovingSolids(plate,problems,poses);
        const springs=[];root.traverse(o=>{if(o.userData.springDesign)springs.push(o);});
        const tri=new T.Triangle(),origin=new T.Vector3(),closest=new T.Vector3();let radial=Infinity;
        if(plate.id==='nested-spring-rig')for(const theta of poses){
          stage.draw(theta,0);
          const envelopes=springs.map(o=>{const p=o.geometry.getAttribute('position'),index=o.geometry.index;let min=Infinity,max=0;
            for(let j=0;j<p.count;j++)max=Math.max(max,Math.hypot(p.getX(j),p.getZ(j)));
            for(let j=0;j<index.count;){for(const v of [tri.a,tri.b,tri.c]){const n=index.getX(j++);v.set(p.getX(n),0,p.getZ(n));}min=Math.min(min,tri.closestPointToPoint(origin,closest).length());}return {min,max};});
          for(let i=0;i<springs.length;i++)for(let j=0;j<i;j++)if(springs[i].parent===springs[j].parent){const a=envelopes[i],b=envelopes[j];radial=Math.min(radial,a.max>b.max?a.min-b.max:b.min-a.max);}
        }
        if(plate.id==='nested-spring-rig'&&(!Number.isFinite(radial)||radial<=0))problems.push(`Nested springs lack a clear radial band at ${rpm} RPM: ${radial} m`);
        const turnGap=Math.min(...report.coils.map(c=>c.minSignedGap_m));
        if(!Number.isFinite(turnGap)||turnGap<=0)problems.push(`No positive signed turn clearance at ${rpm} RPM: ${turnGap} m`);
        stressClearance={poses:poses.length,minimumTurnGap_m:turnGap,nestedRadialGap_m:Number.isFinite(radial)?radial:null};
        meshSweep=true;
      }
      out.push({rpm,sampledViews:angles.length*views.length,vertices,maxAbsXY_NDC:extent,maxMarkError_m:maxMarkError,wrongCross,stressClearance});
    }
    stage.motionLens(false);meshSweep=false;return out;
  }
  // Independent of builder gauges: select physical interfaces by their source
  // names, then inspect the vertices/triangles delivered to WebGL. Broad-phase
  // boxes and support planes can certify separation, never penetration.
  function auditMovingSolids(plate, problems, selectedAngles) {
    const tolerance = 2e-7, meshes = [], pairs = [], coils = [], surfaces = new Map(), coilStates = new Map();
    const exclusions = {
      fitted: 'Same-valve head/stem/retainer, shaft/journal/bearing, piston/ring/bore, and pin/rod-eye fits are not forbidden contacts. Their joint/bore gauges remain active.',
      passages: 'Gas, oil, tracers, transparent reference volumes, and open passage lumens are not bulk metal.',
      sections: 'Open section faces are surfaces, not filled convex hulls; only a real surface crossing or entry into a closed metal mesh proves intrusion.',
      locality: 'A spring strip is not compared with its locally connected half-turn. Nonlocal turns use the actual triangulated wire surfaces.',
    };
    function sourceName(o) {
      if (o.name) return o.name;
      for (let p = o.parent; p && p !== root; p = p.parent)
        if (p.userData.stagePart?.name) return p.userData.stagePart.name;
      return o.geometry.type;
    }
    function sourcePath(o) {
      const path=[];
      for(let p=o;p&&p!==root;p=p.parent)path.push(`${p.parent.children.indexOf(p)}:${p.name||p.userData.stagePart?.name||p.type}`);
      return path.reverse().join('/');
    }
    function valveOwner(o) {
      if (/^(Automatic inlet|Mechanically opened exhaust|Single exhaust valve F)$|valve (stem|head|face)$/i.test(o.name)) return o.parent;
      for (let p = o.parent; p && p !== root; p = p.parent) {
        const role = p.userData.auditRole || '', name = p.name || p.userData.stagePart?.name || '';
        if (/^(valve|valve translation|thermal exhaust valve translation)$|valve assembly/i.test(role) || /moving valve|moving unit|^(Intake|Exhaust) valve$/i.test(name)) return p;
      }
      return null;
    }
    function ancestorMatches(o, pattern) {
      for (let p = o.parent; p && p !== root; p = p.parent)
        if (pattern.test(`${p.name} ${p.userData.auditRole || ''}`)) return true;
      return false;
    }
    root.traverse(o => {
      if (!o.isMesh || o.userData.notSolid) return;
      const name = sourceName(o), role = o.userData.auditRole || '', owner = valveOwner(o), text = `${name} ${role}`;
      const head = !/seat/i.test(name) && (/valve-head|poppet valve|thermal exhaust valve shell/i.test(role) || /valve (head|face)|poppet head|^(Intake|Exhaust) valve$|^(Automatic inlet|Mechanically opened exhaust|Single exhaust valve F)$/i.test(o.name) || (owner && !o.name && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.height < .01));
      const stem = /valve[- ]stem/i.test(role) || (owner && /stem$/i.test(o.name)) || (owner && !o.name && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.height > .04);
      const retainer = owner && /retainer|spring collar|cupped.*collar/i.test(name);
      const piston = /piston-crown/i.test(role) || /piston crown|opposed piston skirt|^Piston$|^Double-acting (stationary|locomotive) piston$/i.test(o.name) || (!o.name && ancestorMatches(o, /^Piston /) && o.geometry.type === 'CylinderGeometry' && !o.geometry.parameters.openEnded && o.position.y > .01);
      const wheel = /flywheel (rim|disc|spoke)|heavy flywheel rim|driving-wheel (tyre|counterweight)|open wheel spoke|wheel flange|^Upright flywheel$/i.test(name) || (ancestorMatches(o,/flywheel|driving wheel/i) && !/hub|shaft|journal|bearing|fastener/i.test(name));
      const rod = /connecting[- ]rod forging|connecting rod|piston connecting link|1\.5-throw short rod/i.test(name) && !/pin|journal|bearing/i.test(name);
      const support = /pedestal|bearing foot|bearing standard|mounting foot|shaft support|engine bearer|cast foot|bedplate|foundation|crosshead guide bar|main-cap bolt boss|main-bearing cap|crankcase.*(?:wall|end|skirt)|oil[- ]pan|sump|cambox|head web|cam.*(?:casting|saddle)|follower guide|keep-spring cup|fixed.*(?:support|bearing)/i.test(text) && !/fastener|stud|spring|shaft.*journal/i.test(name);
      const cam = /cam-lobe|conjugate cam|flat follower cam|support-c3 cam/i.test(role) || (/lobe|cam section|cam$|flat-follower cam|support-envelope cam/i.test(name) && !/shaft|bearing|drive|gear|follower/i.test(name.replace('flat-follower cam', 'cam'))) || (o.geometry.type === 'ExtrudeGeometry' && /cam/i.test(name) && !/shaft|bearing|drive|gear|follower|support arm/i.test(name));
      const follower = /hydraulic lifter body|mechanical tappet|flat bucket/i.test(role) || (/follower|tappet|cam[- ]contact roller|roller k|curved slipper/i.test(name) && !/spring|guide|bore|gallery|cup|pin|contact point/i.test(name));
      if ((/spring/i.test(name) && !/seat|retainer|collar|cup|guide|washer|fixture|stand|pin/i.test(name)) || (!o.name && o.geometry.type === 'BufferGeometry' && o.geometry.attributes.position.usage === T.DynamicDrawUsage)) {
        const g = o.geometry, stride = g.parameters?.radialSegments ? g.parameters.radialSegments + 1 : 8;
        if ((g.type === 'TubeGeometry' || g.type === 'BufferGeometry') && g.index && g.attributes.position.count % stride === 0) coils.push({mesh:o, name, path:sourcePath(o), stride});
      }
      const liner=name==='Machined cylinder water-jacket section'||name==='Rear liner section'||name==='Cylinder bore';
      if (!(head || stem || retainer || piston || wheel || rod || support || cam || follower || liner)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      meshes.push({mesh:o, name, owner, head, stem, retainer, piston, wheel, rod, support, cam, follower, liner, bounds:new T.Box3(), world:null, inverse:new T.Matrix4(), stamp:-1});
    });
    function add(a, b, family) { pairs.push({a,b,family,minCertifiedGap_m:Infinity,maxPenetration_m:0,firstDeg:null,lastDeg:null,worstDeg:null,hitDegrees:[],hits:0}); }
    for (let i=0;i<meshes.length;i++) for (let j=i+1;j<meshes.length;j++) {
      const a=meshes[i], b=meshes[j], av=a.head||a.stem||a.retainer, bv=b.head||b.stem||b.retainer;
      if (av && bv && a.owner !== b.owner && (a.head||a.stem||b.head||b.stem)) add(a,b,'adjacent-valve');
      else if ((a.piston&&b.head)||(b.piston&&a.head)) add(a,b,'piston/valve-head');
      else if ((a.liner&&b.head)||(b.liner&&a.head)) add(a,b,'liner/valve-head');
      else if ((a.wheel&&b.support)||(b.wheel&&a.support)) add(a,b,'wheel/fixed-support');
      else if ((a.rod&&b.support)||(b.rod&&a.support)) add(a,b,'rod/fixed-support');
      else if ((a.cam&&(b.follower||b.stem||b.support))||(b.cam&&(a.follower||a.stem||a.support))) add(a,b,'external-cam/hardware');
      else if (a.cam&&b.cam) add(a,b,'adjacent-cam');
    }
    // Weld only coincident Float32 vertices to recover the real mesh topology.
    // No ideal cylinder, convex hull, nominal joint point or pitch curve replaces it.
    function surface(part) {
      if (surfaces.has(part.mesh.geometry)) return surfaces.get(part.mesh.geometry);
      const g=part.mesh.geometry, p=g.attributes.position, index=g.index, unique=new Map(), xyz=[], remap=new Uint32Array(p.count), triangles=[], edges=new Map();
      for (let i=0;i<p.count;i++) {
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i), key=`${Math.round(x*1e10)},${Math.round(y*1e10)},${Math.round(z*1e10)}`;
        let at=unique.get(key); if(at===undefined){at=xyz.length/3;unique.set(key,at);xyz.push(x,y,z);} remap[i]=at;
      }
      for (let i=0;i<(index?index.count:p.count);i+=3) {
        const t=[0,1,2].map(j=>remap[index?index.getX(i+j):i+j]);
        if(t[0]===t[1]||t[1]===t[2]||t[2]===t[0])continue;
        triangles.push(t);
        for(let j=0;j<3;j++){const a=t[j],b=t[(j+1)%3],key=a<b?`${a},${b}`:`${b},${a}`,e=edges.get(key);if(e)e.count++;else edges.set(key,{a,b,count:1});}
      }
      const vertices=new Float64Array(xyz), tri=new T.Triangle(), v=new T.Vector3();
      function vertex(i,out){return out.fromArray(vertices,3*i);}
      function triangle(i,out=tri){const t=triangles[i];vertex(t[0],out.a);vertex(t[1],out.b);vertex(t[2],out.c);return out;}
      function tree(ids) {
        const bounds=new T.Box3();for(const id of ids)for(const i of triangles[id])bounds.expandByPoint(vertex(i,v));
        if(ids.length<=10)return {bounds,ids};
        const size=bounds.getSize(new T.Vector3()), axis=size.x>size.y?(size.x>size.z?0:2):(size.y>size.z?1:2);
        ids.sort((a,b)=>triangles[a].reduce((s,i)=>s+vertices[3*i+axis],0)-triangles[b].reduce((s,i)=>s+vertices[3*i+axis],0));
        const mid=ids.length>>1;return {bounds,left:tree(ids.slice(0,mid)),right:tree(ids.slice(mid))};
      }
      const s={vertices,triangles,edges:[...edges.values()],closed:[...edges.values()].every(e=>e.count===2),triangle,tree:tree(triangles.map((_,i)=>i))};
      surfaces.set(g,s);return s;
    }
    const pa=new T.Vector3(),pb=new T.Vector3(),pc=new T.Vector3(),hit=new T.Vector3(),axis=new T.Vector3(),relative=new T.Matrix4(),ray=new T.Ray(),tri=new T.Triangle(),closest=new T.Vector3();
    const rayDirection=new T.Vector3(1,.3713906763541037,.529177210903).normalize();
    let stamp=0, broadSeparated=0, supportSeparated=0, narrowTests=0;
    function worldVertices(part) {
      if(part.stamp===stamp)return part.world;
      const s=surface(part);if(!part.world)part.world=new Float64Array(s.vertices.length);
      for(let i=0;i<s.vertices.length;i+=3)pa.fromArray(s.vertices,i).applyMatrix4(part.mesh.matrixWorld).toArray(part.world,i);
      part.inverse.copy(part.mesh.matrixWorld).invert();part.stamp=stamp;return part.world;
    }
    function axisGap(a,b) {
      const av=worldVertices(a),bv=worldVertices(b);let gap=-Infinity;
      for(const m of [a.mesh.matrixWorld,b.mesh.matrixWorld])for(let k=0;k<3;k++) {
        const e=m.elements;axis.set(e[4*k],e[4*k+1],e[4*k+2]).normalize();let amin=Infinity,amax=-Infinity,bmin=Infinity,bmax=-Infinity;
        for(let i=0;i<av.length;i+=3){const n=av[i]*axis.x+av[i+1]*axis.y+av[i+2]*axis.z;amin=Math.min(amin,n);amax=Math.max(amax,n);}
        for(let i=0;i<bv.length;i+=3){const n=bv[i]*axis.x+bv[i+1]*axis.y+bv[i+2]*axis.z;bmin=Math.min(bmin,n);bmax=Math.max(bmax,n);}
        gap=Math.max(gap,bmin-amax,amin-bmax);if(gap>=-tolerance)return gap;
      }
      return gap;
    }
    function intersections(s, origin, direction, length=Infinity) {
      ray.set(origin,direction);const times=[];
      function visit(n) {
        if(!ray.intersectBox(n.bounds,hit)||(!n.bounds.containsPoint(origin)&&hit.distanceTo(origin)>length+1e-10))return;
        if(n.ids){for(const i of n.ids){s.triangle(i,tri);if(ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit)){const d=hit.distanceTo(origin);if(d>1e-10&&d<length-1e-10)times.push(d);}}}
        else{visit(n.left);visit(n.right);}
      }
      visit(s.tree);times.sort((a,b)=>a-b);return times.filter((t,i)=>!i||t-times[i-1]>1e-9);
    }
    function inside(s,p){return s.closed&&s.tree.bounds.containsPoint(p)&&intersections(s,p,rayDirection).length%2===1;}
    function depth(part,worldPoint) {
      const s=surface(part), v=worldVertices(part);let d=Infinity;
      for(const t of s.triangles){tri.a.fromArray(v,3*t[0]);tri.b.fromArray(v,3*t[1]);tri.c.fromArray(v,3*t[2]);tri.closestPointToPoint(worldPoint,closest);d=Math.min(d,closest.distanceTo(worldPoint));}
      return d;
    }
    function entered(a,b) {
      const as=surface(a),bs=surface(b),av=worldVertices(a);worldVertices(b);
      if(!bs.closed)return 0;
      for(let i=0;i<av.length;i+=3){pc.fromArray(av,i);pb.copy(pc).applyMatrix4(b.inverse);if(inside(bs,pb)){const d=depth(b,pc);if(d>tolerance)return d;}}
      relative.copy(b.inverse).multiply(a.mesh.matrixWorld);
      for(const e of as.edges) {
        pa.fromArray(as.vertices,3*e.a).applyMatrix4(relative);pb.fromArray(as.vertices,3*e.b).applyMatrix4(relative);axis.subVectors(pb,pa);const length=axis.length();if(length<1e-12)continue;axis.divideScalar(length);
        const hits=intersections(bs,pa,axis,length);if(!hits.length)continue;
        const start=pa.clone(),direction=axis.clone(),cuts=[0,...hits,length];
        for(let i=0;i<cuts.length-1;i++){if(cuts[i+1]-cuts[i]<1e-9)continue;pb.copy(start).addScaledVector(direction,(cuts[i]+cuts[i+1])/2);if(inside(bs,pb)){pc.copy(pb).applyMatrix4(b.mesh.matrixWorld);const d=depth(b,pc);if(d>tolerance)return d;}}
      }
      return 0;
    }
    function crossedSurface(a,b) {
      const as=surface(a),bs=surface(b);worldVertices(a);worldVertices(b);
      const start=new T.Vector3(),finish=new T.Vector3(),direction=new T.Vector3(),normal=new T.Vector3(),bary=new T.Vector3();
      relative.copy(b.inverse).multiply(a.mesh.matrixWorld);
      for(const edge of as.edges){
        start.fromArray(as.vertices,3*edge.a).applyMatrix4(relative);finish.fromArray(as.vertices,3*edge.b).applyMatrix4(relative);direction.subVectors(finish,start);const length=direction.length();if(length<1e-12)continue;direction.divideScalar(length);ray.set(start,direction);
        function visit(n){
          if(!ray.intersectBox(n.bounds,hit)||(!n.bounds.containsPoint(start)&&hit.distanceTo(start)>length))return false;
          if(!n.ids)return visit(n.left)||visit(n.right);
          for(const id of n.ids){bs.triangle(id,tri);if(!ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit)||hit.distanceTo(start)>=length)continue;tri.getBarycoord(hit,bary);if(Math.min(bary.x,bary.y,bary.z)<=1e-9)continue;tri.getNormal(normal);
            const da=normal.dot(start)-normal.dot(tri.a),db=normal.dot(finish)-normal.dot(tri.a);if(da*db>=0)continue;
            const e=b.inverse.elements,den=Math.hypot(e[0]*normal.x+e[1]*normal.y+e[2]*normal.z,e[4]*normal.x+e[5]*normal.y+e[6]*normal.z,e[8]*normal.x+e[9]*normal.y+e[10]*normal.z);
            if(Math.min(Math.abs(da),Math.abs(db))/den>tolerance)return true;
          }
          return false;
        }
        if(visit(bs.tree))return true;
      }
      return false;
    }
    function inspectPair(pair,deg) {
      const {a,b}=pair,aa=a.bounds,bb=b.bounds;
      const dx=Math.max(aa.min.x-bb.max.x,bb.min.x-aa.max.x),dy=Math.max(aa.min.y-bb.max.y,bb.min.y-aa.max.y),dz=Math.max(aa.min.z-bb.max.z,bb.min.z-aa.max.z);
      let gap=Math.max(dx,dy,dz),penetration=0,crossing=false;
      if(gap>=-tolerance){broadSeparated++;gap=Math.max(0,Math.hypot(Math.max(0,dx),Math.max(0,dy),Math.max(0,dz)));}
      else if((gap=axisGap(a,b))>=-tolerance){supportSeparated++;gap=Math.max(0,gap);}
      else{narrowTests++;penetration=entered(a,b)||entered(b,a);if(!penetration&&(!surface(a).closed||!surface(b).closed))crossing=crossedSurface(a,b)||crossedSurface(b,a);gap=0;}
      pair.minCertifiedGap_m=Math.min(pair.minCertifiedGap_m,gap);
      if(penetration>tolerance||crossing){pair.hits++;pair.hitDegrees.push(deg);pair.firstDeg??=deg;pair.lastDeg=deg;if(penetration>pair.maxPenetration_m||pair.worstDeg===null){pair.maxPenetration_m=penetration;pair.worstDeg=deg;}pair.surfaceCrossing ||= crossing;}
    }
    // Exact axial clearance between actual triangles whose transverse
    // projections overlap. The difference of their two planes is linear, so
    // its minimum is at a vertex of the clipped triangle intersection.
    function projectedGap(a,b) {
      const area=(p,q,r)=>(q[0]-p[0])*(r[2]-p[2])-(q[2]-p[2])*(r[0]-p[0]);
      const da=area(a[0],a[1],a[2]),db=area(b[0],b[1],b[2]);if(Math.abs(da)<1e-18||Math.abs(db)<1e-18)return Infinity;
      let poly=a.map(p=>[p[0],p[2]]);const sign=Math.sign(db);
      for(let j=0;j<3&&poly.length;j++){
        const p=b[j],q=b[(j+1)%3],side=v=>sign*((q[0]-p[0])*(v[1]-p[2])-(q[2]-p[2])*(v[0]-p[0])),next=[];
        for(let i=0;i<poly.length;i++){const u=poly[i],v=poly[(i+1)%poly.length],du=side(u),dv=side(v);if(du>=-1e-15)next.push(u);if((du>0&&dv<0)||(du<0&&dv>0)){const t=du/(du-dv);next.push([u[0]+t*(v[0]-u[0]),u[1]+t*(v[1]-u[1])]);}}
        poly=next;
      }
      function height(t,d,x,z){const u=((x-t[0][0])*(t[2][2]-t[0][2])-(z-t[0][2])*(t[2][0]-t[0][0]))/d,v=((t[1][0]-t[0][0])*(z-t[0][2])-(t[1][2]-t[0][2])*(x-t[0][0]))/d;return t[0][1]+u*(t[1][1]-t[0][1])+v*(t[2][1]-t[0][1]);}
      let gap=Infinity;for(const [x,z]of poly)gap=Math.min(gap,height(b,db,x,z)-height(a,da,x,z));return gap;
    }
    function inspectCoil(coil,deg) {
      const {mesh,stride}=coil,p=mesh.geometry.attributes.position,n=p.count/stride,segments=n-1,radial=stride-1;
      function observe(min,worst){coil.minGap_m=Math.min(coil.minGap_m??Infinity,min);if(min < -tolerance){coil.hits=(coil.hits||0)+1;(coil.hitDegrees??=[]).push(deg);coil.firstDeg??=deg;coil.lastDeg=deg;if(min<(coil.worstGap_m??0)){coil.worstGap_m=min;coil.worstDeg=deg;coil.strips=worst;}}}
      // Identical closed portions of a cycle and paired same-cylinder springs
      // have identical wire vertices. Reuse an exact surface result, not a
      // rounded lift value or a nominal spring-pitch approximation.
      const raw=p.array,bits=coil.bits??=new Uint32Array(raw.buffer,raw.byteOffset,raw.length),m=mesh.matrixWorld.elements,scaleKey=[Math.hypot(m[0],m[1],m[2]),Math.hypot(m[4],m[5],m[6]),Math.hypot(m[8],m[9],m[10])].join('/');let hash=2166136261,same=!!coil.previous&&coil.previousScale===scaleKey;
      for(let i=0;i<raw.length;i++){hash=Math.imul(hash^bits[i],16777619);if(same&&raw[i]!==coil.previous[i])same=false;}
      if(same){observe(coil.last.min,coil.last.worst);return;}
      const key=`${stride}/${hash}/${scaleKey}`,cached=coilStates.get(key);
      if(cached&&cached.raw.length===raw.length&&cached.raw.every((v,i)=>v===raw[i])){(coil.previous??=new Float32Array(raw.length)).set(raw);coil.previousScale=scaleKey;coil.last=cached.result;observe(cached.result.min,cached.result.worst);return;}
      const rings=[],centres=[];
      for(let i=0;i<n;i++){const ring=[],centre=[0,0,0];for(let j=0;j<radial;j++){const at=i*stride+j,v=[p.getX(at),p.getY(at),p.getZ(at)];ring.push(v);for(let k=0;k<3;k++)centre[k]+=v[k]/radial;}rings.push(ring);centres.push(centre);}
      // All node-driven/museumKit coils have a local y axis; TubeGeometry
      // return springs can instead run along z. Choose the axis with winding.
      let axial=1,best=0;
      for(const k of [1,2,0]){const u=(k+1)%3,v=(k+2)%3,c0=centres.reduce((s,p)=>s+p[u],0)/n,c1=centres.reduce((s,p)=>s+p[v],0)/n;let total=0,last=Math.atan2(centres[0][v]-c1,centres[0][u]-c0);for(let i=1;i<n;i++){const a=Math.atan2(centres[i][v]-c1,centres[i][u]-c0);total+=Math.atan2(Math.sin(a-last),Math.cos(a-last));last=a;}if(Math.abs(total)>best){best=Math.abs(total);axial=k;}}
      if(best<Math.PI*2)return;
      const halfTurn=Math.max(2,Math.floor(segments*Math.PI/best)),u=(axial+1)%3,v=(axial+2)%3,scale=new T.Vector3().setFromMatrixColumn(mesh.matrixWorld,axial).length();
      const strips=[];
      for(let i=0;i<segments;i++){
        const vertices=[...rings[i],...rings[i+1]].map(q=>[q[u],q[axial],q[v]]),bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],triangles=[];
        for(const q of vertices)for(let k=0;k<3;k++){bounds[k]=Math.min(bounds[k],q[k]);bounds[k+3]=Math.max(bounds[k+3],q[k]);}
        for(let j=0;j<radial;j++){const next=(j+1)%radial;triangles.push([vertices[j],vertices[radial+j],vertices[next]],[vertices[next],vertices[radial+j],vertices[radial+next]]);}
        strips.push({bounds,triangles,y:(centres[i][axial]+centres[i+1][axial])/2});
      }
      let min=Infinity,worst=null;
      for(let i=0;i<segments;i++)for(let j=i+halfTurn+1;j<segments;j++){
        let a=strips[i],b=strips[j];if(a.y>b.y)[a,b]=[b,a];const aa=a.bounds,bb=b.bounds;
        if(aa[0]>bb[3]||bb[0]>aa[3]||aa[2]>bb[5]||bb[2]>aa[5]||(bb[1]-aa[4])*scale>=min)continue;
        for(const x of a.triangles)for(const y of b.triangles){const gap=projectedGap(x,y)*scale;if(gap<min){min=gap;worst=[i,j];}}
      }
      (coil.previous??=new Float32Array(raw.length)).set(raw);coil.previousScale=scaleKey;coil.last={min,worst};coilStates.set(key,{raw,result:coil.last});observe(min,worst);
    }
    const end=result.rows.at(-1).theta,angles=selectedAngles??Array.from({length:73},(_,i)=>end*i/72).concat([31.25,95.5,130.75,359.75,719.5].map(x=>x*Math.PI/180).filter(x=>x<=end)).sort((a,b)=>a-b);
    meshSweep=true;
    try {
      for(const theta of angles){stage.draw(theta,0);stamp++;coilStates.clear();for(const p of meshes)p.bounds.copy(p.mesh.geometry.boundingBox).applyMatrix4(p.mesh.matrixWorld);const deg=theta*180/Math.PI;for(const pair of pairs)inspectPair(pair,deg);for(const coil of coils)inspectCoil(coil,deg);}
    } finally {meshSweep=false;}
    function hitIntervals(degrees){const out=[];for(const d of degrees){const last=out.at(-1);if(last&&d-last[1]<=end*180/Math.PI/72+1e-7)last[1]=d;else out.push([d,d]);}return out;}
    const violations=pairs.filter(p=>p.hits).map(p=>({family:p.family,pair:[p.a.name,p.b.name],pairPaths:[sourcePath(p.a.mesh),sourcePath(p.b.mesh)],firstDeg:p.firstDeg,lastDeg:p.lastDeg,worstDeg:p.worstDeg,hitPoses:p.hits,sampledIntervals_deg:hitIntervals(p.hitDegrees),penetrationLowerBound_m:p.maxPenetration_m||undefined,surfaceCrossing:p.surfaceCrossing||undefined,classification:p.family==='piston/valve-head'&&result.metrics.warnings?.includes('collision')?'unsafe-simulated-collision':'drawing-interference'}));
    for(const c of coils)if(c.hits)violations.push({family:'nonlocal-spring-turns',pair:[c.name,c.name],pairPaths:[c.path,c.path],firstDeg:c.firstDeg,lastDeg:c.lastDeg,worstDeg:c.worstDeg,hitPoses:c.hits,sampledIntervals_deg:hitIntervals(c.hitDegrees),signedGap_m:c.worstGap_m,strips:c.strips,classification:'drawing-interference'});
    for(const v of violations)problems.push(`${v.classification}: ${v.pair.join(' / ')} at ${v.worstDeg}°; ${v.signedGap_m!==undefined?'signed wire gap '+v.signedGap_m+' m':v.penetrationLowerBound_m?'penetration at least '+v.penetrationLowerBound_m+' m':'transverse intersection of actual triangle surfaces'}`);
    const families={};for(const p of pairs){const f=families[p.family]??={pairs:0,minCertifiedGap_m:Infinity};f.pairs++;f.minCertifiedGap_m=Math.min(f.minCertifiedGap_m,p.minCertifiedGap_m);}
    return {poses:angles.length,degrees:[angles[0]*180/Math.PI,angles.at(-1)*180/Math.PI],baseStepDegrees:selectedAngles?null:end*180/Math.PI/72,sampledDegrees:angles.map(x=>x*180/Math.PI),tolerance_m:tolerance,selectedMeshes:meshes.length,families,coils:coils.map(c=>({name:c.name,path:c.path,minSignedGap_m:c.minGap_m})),broadSeparated,supportSeparated,narrowTests,violations,simulationWarnings:result.metrics.warnings,exclusions};
  }
  window.benchAudit = {
    pose,
    inspect(id,settings) {
      const specimen=museumPlates.find(e=>e.id===id),plate=settings?{...specimen,config:{...specimen.config,...settings}}:specimen;
      const problems = [];
      const intakeRollerSweep = id==='bmw-n42' ? sweepIntakeRollers(plate,problems) : undefined;
      const motionFrustum = inspectMotionFrustum(plate,problems);
      result = P.simulate(plate.config);
      stage.setModel(result);
      stage.camera("Cutaway");
      stage.draw(0, 0);
      const failedGauges = [],
        parts = [];
      root.traverse((o) => {
        if (o.isMesh && !o.userData.notSolid) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          parts.push(o);
        }
      });
      const movingSolidAudit = id === 'bmw-n42' ? undefined : auditMovingSolids(plate, problems);
      const breathingCycle=id==='four-stroke'?inspectBreathingCycle(result,problems):undefined;
      const regs = root.userData.gauges ?? [],
        measure = regs.map((g) => ({
          label: g.label,
          min: Infinity,
          max: -Infinity,
          allowed: [g.min, g.max],
          unit: g.unit,
        }));
      if (!regs.length)
        problems.push("No physical witness attached to the assembly.");
      const end = result.rows.at(-1).theta,
        samples = 73;
      meshSweep = true;
      // All links use the real renderer and matrixWorld transforms. Empty/full fluid
      // cavities and intentional openings are not guessed to be solid intersections.
      let views = 0,
        occ = 0;
      world.makeEmpty();
      for (let j = 0; j < samples; j++) {
        const theta = (end * j) / (samples - 1);
        stage.draw(theta, 0);
        for (const [i, g] of regs.entries()) {
          const v = g.measure();
          const m = measure[i];
          m.min = Math.min(m.min, v);
          m.max = Math.max(m.max, v);
          if (!Number.isFinite(v) || v < g.min - 1e-10 || v > g.max + 1e-10) {
            if (!failedGauges.some((x) => x.label === g.label))
              failedGauges.push({
                label: g.label,
                deg: (theta * 180) / Math.PI,
                value: v,
                allowed: [g.min, g.max],
                unit: g.unit,
              });
          }
        }
        for (const o of parts) {
          if (!o.matrixWorld.elements.every(Number.isFinite)) {
            problems.push("Nonfinite transform " + o.name);
            break;
          }
          let node = o;
          while (node && node.visible) node = node.parent;
          if (node) continue;
          const b = o.geometry.boundingBox;
          if (!b || b.isEmpty()) continue;
          box.copy(b).applyMatrix4(o.matrixWorld);
          world.union(box);
        }
      }
      if (
        !Number.isFinite(world.min.x) ||
        !Number.isFinite(world.max.y) ||
        world.isEmpty()
      )
        problems.push("Invalid swept solid extent");
      const features = [];
      root.traverse((o) => {
        if (o.userData.teachingFeature) features.push(o);
      });
      const nearParts = parts.filter((o) => {
        let p = o;
        while (p) {
          if (features.includes(p)) return true;
          p = p.parent;
        }
        return false;
      });
      for (const v of [
        "Cutaway",
        "Top Valves",
        "Airflow",
        "Mechanism detail",
      ]) {
        const visibleTarget =
          v === "Mechanism detail" && nearParts.length ? nearParts : parts;
        stage.camera(v);
        for (const n of [0, 95, 260, 355, 490, 595]) {
          stage.draw(((n * Math.PI) / 180) % end, 0);
          views++;
          let mx = 0,
            minX = 1,
            maxX = -1,
            minY = 1,
            maxY = -1,
            escaped = "";
          for (const o of visibleTarget) {
            let node = o;
            while (node && node.visible) node = node.parent;
            if (node) continue;
            const g = o.geometry.boundingBox;
            if (!g || g.isEmpty()) continue;
            for (let i = 0; i < 8; i++) {
              point
                .set(
                  i & 1 ? g.max.x : g.min.x,
                  i & 2 ? g.max.y : g.min.y,
                  i & 4 ? g.max.z : g.min.z,
                )
                .applyMatrix4(o.matrixWorld)
                .project(camera);
              if (!Number.isFinite(point.x) || point.z <= -1 || point.z >= 1)
                escaped = o.name || o.type;
              mx = Math.max(mx, Math.abs(point.x), Math.abs(point.y));
              minX = Math.min(minX, point.x);
              maxX = Math.max(maxX, point.x);
              minY = Math.min(minY, point.y);
              maxY = Math.max(maxY, point.y);
            }
          }
          occ = Math.max(occ, Math.max(maxY - minY, maxX - minX) / 2);
          if ((mx > 1.003 || escaped) && !problems.some((x) => x.startsWith(v)))
            problems.push(
              v +
                " framing at " +
                n +
                "°: NDC " +
                mx.toFixed(5) +
                " " +
                escaped,
            );
        }
      }
      meshSweep = false;
      if (occ < 0.38)
        problems.push(
          "Specimen occupies less than 38% of viewport, including all views.",
        );
      if (
        renderer.getContext().isContextLost() ||
        renderer.getContext().getError() !== renderer.getContext().NO_ERROR
      )
        problems.push("WebGL context or GL error");
      return {
        id,
        title: plate.title,
        meshes: parts.length,
        samples,
        views,
        occupancy: occ,
        extent_m: [world.min.toArray(), world.max.toArray()],
        gauges: measure,
        motionFrustum,
        breathingCycle,
        intakeRollerSweep,
        movingSolidAudit,
        failedGauges,
        problems,
      };
    },
  };
}
