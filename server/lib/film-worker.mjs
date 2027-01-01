// Renders a draft into MP4 (default) or carousel PNG pages.
//   node film-worker.mjs <base> <input.json> <out> [video|pages]
// Styles: auto (model writes each middle visual) and classic (fixed layouts) go through
// Hyperframes; mini (and any Hyperframes failure) falls back to the original canvas renderer.
// Progress: bare numbers 0-100 on stdout; structured events as lines `@bb {json}`.
import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {spawn,execFileSync} from 'node:child_process';
import {readFileSync,existsSync,readdirSync,mkdirSync,renameSync,rmSync} from 'node:fs';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import os from 'node:os';
import {writeProject,seconds,sectionStart,TIMING} from './compose.mjs';
import {stripBackdrop} from './logo.mjs';
import {writeVisuals,cleanFragment} from './visuals.mjs';
import '../../src/film.js';

const [base,input,out,mode='video']=process.argv.slice(2);
const pages=mode==='pages';
const d=JSON.parse(await readFile(input,'utf8'));
const style=['auto','classic','mini'].includes(d.style)?d.style:'classic';
const emit=(stage,values={})=>console.log('@bb '+JSON.stringify({stage,...values}));
const tick=n=>console.log(String(Math.max(0,Math.min(100,Math.round(n)))));

// ---- original canvas renderer (mini style and last-resort fallback) ------------------------------
function registerFont(){
  const font=process.env.BITBOTH_FONT||fileURLToPath(new URL('../anim/kit/fonts/NotoSansSC-VF.ttf',import.meta.url));
  if(existsSync(font))GlobalFonts.registerFromPath(font,'Bitboth SC');
  else if(!GlobalFonts.families.some(x=>/CJK|PingFang|YaHei/.test(x.family)))throw Error('Missing CJK font');
}
async function legacyAsset(id){return id?loadImage(readFileSync(join(base,id+'.png'))):null}
// The page logo gets the same backdrop removal as the cover logo, so it never shows as a box.
async function cutLogo(path){
  const cut=stripBackdrop(await loadImage(readFileSync(path)));
  const png=await cut.canvas.encode('png');
  return {png,image:await loadImage(png)};
}
async function legacyVideo(){
  registerFont();
  const bg=await legacyAsset(d.bg),logo=d.logo?(await cutLogo(join(base,d.logo+'.png'))).image:null;
  const canvas=createCanvas(1080,1920),sec=d.slides.length*3,fps=30;
  const audio=d.sound?['-f','lavfi','-i','aevalsrc=0.048*sin(2*PI*440*t)*exp(-5*mod(t\\,3))+0.019*sin(2*PI*660*t)*exp(-3*mod(t\\,3)):s=48000:d='+sec,'-c:a','aac','-b:a','128k']:[];
  const ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1080x1920','-r','30','-i','pipe:0',...audio,'-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-threads','3','-movflags','+faststart',out],{stdio:['pipe','ignore','inherit']});
  const close=once(ff,'close');
  ff.stdin.on('error',()=>{});
  try{
    for(let frame=0;frame<sec*fps;frame++){
      BitFilm.draw(canvas,d,frame/fps,bg,logo);
      const data=canvas.data();
      await new Promise((ok,bad)=>ff.stdin.write(data,err=>err?bad(err):ok()));
      if(frame%30===0)tick(frame*100/(sec*fps));
    }
    ff.stdin.end();
    if((await close)[0]!==0)throw Error('encoder failed');
  }finally{if(ff.exitCode===null)ff.kill()}
  const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',out],{timeout:12000})).streams[0];
  if(meta.width!==1080||meta.height!==1920||meta.codec_name!=='h264'||+meta.nb_frames!==fps*sec||Math.abs(+meta.duration-sec)>.04)throw Error('Invalid MP4');
}
async function legacyPages(){
  registerFont();
  const bg=await legacyAsset(d.bg),logo=d.logo?(await cutLogo(join(base,d.logo+'.png'))).image:null,cv=createCanvas(1080,1920);
  for(let i=0;i<d.slides.length;i++){
    BitFilm.draw(cv,d,3*i+2.55,bg,logo);
    await savePng(out+'.page'+(i+1)+'.png',await cv.encode('png'));
  }
}
async function savePng(path,bytes){
  await writeFile(path+'.part',bytes);await rename(path+'.part',path);
}

// ---- Hyperframes renderer ------------------------------------------------------------------------
function loadHyper(){
  try{
    const pkg=createRequire(import.meta.url).resolve('hyperframes/package.json');
    const root=dirname(pkg),bin=join(root,'bin','hyperframes.mjs');
    if(!existsSync(bin))return null;
    let puppeteer=null;
    try{puppeteer=createRequire(pkg)('puppeteer-core')}catch{}
    return {root,bin,puppeteer};
  }catch{return null}
}
function findBrowser(){
  const found=[];
  const add=p=>{if(p&&existsSync(p)&&!found.includes(p))found.push(p)};
  add(process.env.BITBOTH_CHROME);
  const home=os.homedir();
  const dirs=[process.env.PLAYWRIGHT_BROWSERS_PATH,join(home,'.cache','ms-playwright'),join(home,'AppData','Local','ms-playwright'),join(home,'Library','Caches','ms-playwright')];
  // A service started under another account (or sudo) still finds the playwright cache installed for the app user.
  if(process.platform!=='win32'){
    dirs.push('/root/.cache/ms-playwright');
    try{for(const u of readdirSync('/home'))dirs.push(join('/home',u,'.cache','ms-playwright'))}catch{}
  }
  for(const dir of dirs){
    let names=[];try{names=readdirSync(dir)}catch{continue}
    names.sort().reverse();
    for(const n of names){
      if(/^chromium_headless_shell-/.test(n)){
        add(join(dir,n,'chrome-linux','headless_shell'));
        add(join(dir,n,'chrome-linux','headless-shell'));
        add(join(dir,n,'chrome-headless-shell-win64','chrome-headless-shell.exe'));
        add(join(dir,n,'chrome-headless-shell-mac-arm64','chrome-headless-shell'));
        add(join(dir,n,'chrome-headless-shell-mac-x64','chrome-headless-shell'));
      }else if(/^chromium-/.test(n)){
        add(join(dir,n,'chrome-linux','chrome'));
        add(join(dir,n,'chrome-win64','chrome.exe'));
        add(join(dir,n,'chrome-win','chrome.exe'));
        add(join(dir,n,'chrome-mac','Chromium.app','Contents','MacOS','Chromium'));
      }
    }
  }
  for(const p of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/snap/bin/chromium','C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'])add(p);
  return found[0]||'';
}
const isShell=p=>/headless[_-]?shell/i.test(p);

// Measure one composed section at its settled state and list anything that does not fit.
function measureScene(i){
  const sc=document.querySelector('.scene[data-i="'+i+'"]');
  if(!sc)return {i,auto:false,issues:['scene missing']};
  const auto=!!sc.querySelector('.hud-body.auto'),issues=[];
  const R=e=>e?e.getBoundingClientRect():null;
  const root=document.getElementById('root'),rr=R(root);
  if(!rr||Math.round(rr.width)!==1080||Math.round(rr.height)!==1920)issues.push('root '+Math.round(rr?.width||0)+'x'+Math.round(rr?.height||0));
  const title=sc.querySelector('.title'),hud=sc.querySelector('.hud'),body=sc.querySelector('.body'),poll=sc.querySelector('.poll'),foot=sc.querySelector('.foot');
  const t=R(title),h=R(hud);
  if(t&&h&&t.bottom>h.top-4)issues.push('title bottom '+Math.round(t.bottom)+'>'+Math.round(h.top));
  const hb=sc.querySelector('.hud-body');
  if(hb){
    const hbR=R(hb);
    if(hb.scrollHeight>hb.clientHeight+2)issues.push('hud overflow v '+hb.scrollHeight+'>'+hb.clientHeight);
    if(hb.scrollWidth>hb.clientWidth+2)issues.push('hud overflow h '+hb.scrollWidth+'>'+hb.clientWidth);
    for(const c of hb.children){
      const r=R(c);if(!r.width&&!r.height)continue;
      if(r.left<hbR.left-2||r.top<hbR.top-2||r.right>hbR.right+2||r.bottom>hbR.bottom+2)issues.push('child out '+String(c.className||c.tagName).slice(0,30));
    }
    for(const box of hb.querySelectorAll('.panel,.tiles,.cmp,.flow,.quote,.cards')){
      if(box.scrollHeight>box.clientHeight+3||box.scrollWidth>box.clientWidth+3)issues.push('box overflow '+String(box.className||'').split(' ')[0]);
    }
  }
  if(body){
    const b=R(body),limit=poll?R(poll).top-4:(foot?R(foot).top-4:1900);
    if(b.bottom>limit)issues.push('body '+Math.round(b.bottom)+'>'+Math.round(limit));
  }
  return {i,auto,issues:[...new Set(issues)]};
}
function onLines(stream,fn){
  let buf='';
  stream.on('data',chunk=>{
    buf+=chunk;
    let k;
    while((k=buf.indexOf('\n'))>=0){const line=buf.slice(0,k).trim();buf=buf.slice(k+1);if(line)fn(line)}
  });
  stream.on('end',()=>{const line=buf.trim();if(line)fn(line)});
}

async function hyperVideo(hyper){
  const browserPath=findBrowser();
  if(!hyper.puppeteer||!browserPath)throw Error('NO_BROWSER');
  const proj=input+'.proj';
  rmSync(proj,{recursive:true,force:true});mkdirSync(proj,{recursive:true});
  try{
    const file=id=>/^img_[a-f0-9]{24}$/.test(id||'')?join(base,id+'.png'):'';
    const cover=d.coverFile&&existsSync(d.coverFile)?d.coverFile:'';
    const plate=file(d.bg)&&existsSync(file(d.bg))?file(d.bg):'';
    let logo=file(d.logo)&&existsSync(file(d.logo))?file(d.logo):'';
    if(logo){await writeFile(join(proj,'logo.png'),(await cutLogo(logo)).png);logo=join(proj,'logo.png')}
    const ok=s=>s&&typeof s.body==='string'&&s.body.length>=70&&s.visual!=='quote';
    let html={};
    if(d.visualHtml&&typeof d.visualHtml==='object'){
      for(const [k,v] of Object.entries(d.visualHtml)){const i=+k-1;const frag=cleanFragment(v);if(frag&&d.slides[i])html[i]=frag}
      if(Object.keys(html).length)emit('compose',{code:'DIRECT',count:Object.keys(html).length});
    }
    if(!Object.keys(html).length&&style==='auto'&&d.slides.some(ok)){
      html=await writeVisuals(d,{report:(stage,values)=>emit(stage,values)});
      for(const k of Object.keys(html))if(!ok(d.slides[+k]))delete html[k];
    }else if(!Object.keys(html).length){
      emit('compose',{code:'TEMPLATE'});
    }
    await writeProject(proj,d,{cover,plate,logo,html,plateAuto:d.plateAuto===true});

    const browser=await hyper.puppeteer.launch({executablePath:browserPath,headless:isShell(browserPath)?'shell':true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--hide-scrollbars','--mute-audio']});
    try{
      const page=await browser.newPage();
      await page.setViewport({width:1080,height:1920,deviceScaleFactor:1});
      const check=async()=>{
        await page.goto(pathToFileURL(join(proj,'index.html')).href,{waitUntil:'load',timeout:25000});
        await page.waitForFunction('window.__bitboth&&window.__bitboth.isReady()',{timeout:20000});
        const res=[];
        for(let i=0;i<d.slides.length;i++){
          await page.evaluate(t=>window.__bitboth.seek(t),sectionStart(i)+3.0);
          res.push(await page.evaluate(measureScene,i+1));
        }
        return res;
      };
      let res=await check();
      const bad=res.filter(x=>x.auto&&x.issues.length);
      if(bad.length){
        for(const x of bad)delete html[x.i-1];
        emit('compose',{code:'FALLBACK',detail:bad.map(x=>'第'+x.i+'幕 '+x.issues[0]).join('；').slice(0,140)});
        await writeProject(proj,d,{cover,plate,logo,html,plateAuto:d.plateAuto===true});
        res=await check();
      }
      const warn=res.filter(x=>x.issues.length);
      if(warn.length)emit('compose',{code:'LAYOUT',detail:warn.map(x=>'第'+x.i+'幕 '+x.issues[0]).join('；').slice(0,140)});
      if(pages){
        for(let i=0;i<d.slides.length;i++){
          await page.evaluate(t=>window.__bitboth.seek(t),sectionStart(i)+3.0);
          const part=out+'.page'+(i+1)+'.png.part';
          await page.screenshot({path:part,type:'png',clip:{x:0,y:0,width:1080,height:1920}});
          renameSync(part,out+'.page'+(i+1)+'.png');
        }
        return;
      }
    }finally{await browser.close().catch(()=>{})}

    const hf=join(proj,'.hf');mkdirSync(hf,{recursive:true});
    const env={...process.env,HYPERFRAMES_NO_TELEMETRY:'1',HYPERFRAMES_NO_UPDATE_CHECK:'1',PRODUCER_RESTRICT_PAGE_NETWORK:'true',HYPERFRAMES_SKIP_SKILLS:'1',CI:'1',
      HYPERFRAMES_CONFIG_DIR:join(hf,'config'),HYPERFRAMES_FONT_CACHE_DIR:join(hf,'fonts'),HYPERFRAMES_EXTRACT_CACHE_DIR:join(hf,'extract'),HYPERFRAMES_RENDER_LOCK:'off',
      HYPERFRAMES_BROWSER_PATH:browserPath,...(isShell(browserPath)?{PRODUCER_HEADLESS_SHELL_PATH:browserPath}:{})};
    const outFile=join(proj,'out.mp4');
    const child=spawn(process.execPath,[hyper.bin,'render',proj,'-o',outFile,'-f','30','--crf','17','--workers','1'],{env,cwd:proj,stdio:['ignore','pipe','pipe']});
    let errText='',last=0;
    onLines(child.stdout,line=>{
      const m=/^@hf-progress\s+(\{.*\})$/.exec(line);
      if(m){
        try{const j=JSON.parse(m[1]);if(j.total>0){const pct=j.code==='capture'?j.done/j.total*92:j.code==='encode'?92+Math.min(1,j.done/j.total)*7:99;if(pct>last){last=pct;tick(pct)}}}catch{}
      }else if(line.startsWith('{')&&/"error"/.test(line)){
        try{const j=JSON.parse(line);if(j.error)errText+=String(j.error.message||JSON.stringify(j.error)).slice(0,300)}catch{}
      }
    });
    onLines(child.stderr,line=>{errText=(errText+line+'\n').slice(-1500)});
    const [code,signal]=await once(child,'close');
    if(code!==0)throw Error('HYPERFRAMES_EXIT '+(code??signal)+' '+errText.slice(-300));
    if(!existsSync(outFile))throw Error('NO_OUTPUT');
    const want=seconds(d.slides.length),frames=Math.round(want*TIMING.fps);
    const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',outFile],{timeout:15000})).streams[0];
    if(meta.width!==1080||meta.height!==1920||meta.codec_name!=='h264'||Math.abs(+meta.duration-want)>0.2||Math.abs(+meta.nb_frames-frames)>3)throw Error('Invalid MP4');
    tick(100);
    renameSync(outFile,out);
  }finally{rmSync(proj,{recursive:true,force:true})}
}

// ---- main ----------------------------------------------------------------------------------------
let done=false;
if(style==='mini'){
  if(pages)await legacyPages();else await legacyVideo();
  done=true;
}else{
  const hyper=loadHyper();
  try{
    if(!hyper)throw Error('NO_HYPERFRAMES');
    await hyperVideo(hyper);
    done=true;
  }catch(e){
    const reason=String(e.message||e).replace(/\s+/g,' ').slice(0,140);
    emit('compose',{code:'LEGACY',detail:reason});
    if(pages)await legacyPages();else await legacyVideo();
    done=true;
  }
}
if(!done)throw Error('render failed');
