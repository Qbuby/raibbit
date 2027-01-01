// Compositions are plain HTML that Hyperframes renders frame by frame. All motion is a pure
// function of the seek time: the runtime dispatches `hf-seek`, the page script turns that time
// into a CSS variable, and every element derives its opacity from it. Nothing reads a clock.
import {mkdir,writeFile,copyFile,access} from 'node:fs/promises';
import {join} from 'node:path';

export const TIMING={hook:1.5,sec:3.4,x:.3,fps:30};
export const seconds=n=>+(TIMING.hook+n*TIMING.sec).toFixed(2);
export const sectionStart=i=>+(TIMING.hook-TIMING.x+i*TIMING.sec).toFixed(3);
export const sectionDuration=+(TIMING.sec+TIMING.x).toFixed(3);
export const exists=async p=>{try{await access(p);return true}catch{return false}};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---- sanitizer for model-written fragments -------------------------------------------------------
const KEEP=new Set(['div','span','p','b','strong','i','em','u','small','br','section','h1','h2','h3','h4','h5','h6','svg','g','path','circle','ellipse','rect','line','polyline','polygon','text','tspan','defs','lineargradient','radialgradient','stop']);
const UNWRAP=new Set(['article','header','footer','main','figure','figcaption','blockquote','table','thead','tbody','tr','td','th','font','center','nobr','label','picture','template']);
const DROP=new Set(['script','style','iframe','img','video','audio','source','object','embed','link','meta','form','input','button','textarea','select','a','foreignobject','animate','animatetransform','set','use','image','filter','marker','pattern','mask','clippath']);
const VOID=new Set(['br']);
const SVG_LEAF=new Set(['path','circle','ellipse','rect','line','polyline','polygon','stop']);
const ATTR=new Set(['class','style','data-reveal','d','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','stroke-dasharray','stroke-dashoffset','stroke-miterlimit','cx','cy','r','rx','ry','x','y','x1','y1','x2','y2','width','height','points','transform','viewbox','opacity','fill-opacity','stroke-opacity','text-anchor','dominant-baseline','font-size','font-weight','letter-spacing','offset','stop-color','stop-opacity','preserveaspectratio','fill-rule','clip-rule']);
const BAD=/url\s*\(|expression|javascript:|@import|behavior|binding|\\|<\/|>i/i;
const PROPS=new Set(['position','display','flex','flex-direction','flex-wrap','flex-grow','flex-shrink','flex-basis','gap','row-gap','column-gap','align-items','align-self','align-content','justify-content','justify-items','justify-self','place-items','place-content','grid-template-columns','grid-template-rows','grid-column','grid-row','grid-area','left','top','right','bottom','inset','width','height','min-width','max-width','min-height','max-height','margin','margin-top','margin-right','margin-bottom','margin-left','padding','padding-top','padding-right','padding-bottom','padding-left','color','background','background-color','background-image','border','border-top','border-right','border-bottom','border-left','border-width','border-style','border-color','border-radius','border-top-left-radius','border-top-right-radius','border-bottom-left-radius','border-bottom-right-radius','box-shadow','text-shadow','font-size','font-weight','font-family','font-style','line-height','letter-spacing','text-align','text-transform','text-decoration','white-space','word-break','overflow','overflow-x','overflow-y','opacity','transform','transform-origin','-webkit-text-stroke','-webkit-text-stroke-color','-webkit-text-stroke-width','vertical-align','object-fit','text-indent']);
function cleanStyle(v){
  const out=[];
  for(const decl of String(v).split(';')){
    const k=decl.indexOf(':');if(k<0)continue;
    const prop=decl.slice(0,k).trim().toLowerCase(),val=decl.slice(k+1).trim();
    if(!prop||!val||!PROPS.has(prop)||BAD.test(val)||val.length>160)continue;
    if(prop==='position'&&!/^(relative|absolute)$/i.test(val))continue;
    if(prop==='display'&&!/^(block|inline|inline-block|flex|inline-flex|grid|contents)$/i.test(val))continue;
    if(prop==='font-family'&&!/^[\w\s"',-]+$/.test(val))continue;
    out.push(prop+':'+val);
  }
  return out.join(';');
}
// Rebuilds the fragment from an allow list instead of filtering the input, so nothing passes through unexamined.
export function sanitize(html){
  const root={tag:'#root',kids:[]},stack=[root];
  const re=/<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>|([^<]+)|(<)/g;
  let m,skip=null;
  while((m=re.exec(String(html||'')))){
    if(m[5]!==undefined){
      if(!skip&&m[5])stack.at(-1).kids.push({tag:'#text',text:esc(m[5])});
      continue;
    }
    if(m[6]==='<'){if(!skip)stack.at(-1).kids.push({tag:'#text',text:'&lt;'});continue}
    const closing=m[1]==='/',name=m[2].toLowerCase(),self=m[4]==='/';
    if(skip){if(closing&&name===skip)skip=null;continue}
    if(DROP.has(name)){if(!closing&&!self)skip=name;continue}
    if(closing){
      for(let i=stack.length-1;i>0;i--)if(stack[i].tag===name){stack.length=i;break}
      continue;
    }
    if(!KEEP.has(name)&&!UNWRAP.has(name))continue;
    const node={tag:name,attrs:{},kids:[],unwrap:UNWRAP.has(name)};
    const ar=/([a-zA-Z_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;let a;
    while((a=ar.exec(m[3]))){
      const key=a[1].toLowerCase();let val=a[2]??a[3]??a[4]??'';
      if(/^on/.test(key)||!ATTR.has(key))continue;
      if(BAD.test(val))continue;
      if(key==='style')val=cleanStyle(val);
      if(key==='data-reveal')val=String(Math.min(9,Math.max(1,parseInt(val)||1)));
      if(key==='class')val=val.replace(/[^\w\s-]/g,'').trim();
      if(key==='viewbox')val=val.replace(/[^\d\s.,-]/g,'');
      node.attrs[key]=val;
    }
    if(name==='svg'){
      if(!node.attrs.viewbox)node.attrs.viewbox='0 0 952 524';
      delete node.attrs.width;delete node.attrs.height;
      if(!node.attrs.preserveaspectratio)node.attrs.preserveaspectratio='xMidYMid meet';
    }
    if(UNWRAP.has(name)&&(SVG_LEAF.has(name)||VOID.has(name)))continue;
    stack.at(-1).kids.push(node);
    if(!self&&!VOID.has(name)&&!SVG_LEAF.has(name))stack.push(node);
  }
  // Top-level blocks without their own reveal order enter one after another.
  let has=false;
  const scan=n=>{if(n.attrs&&n.attrs['data-reveal'])has=true;(n.kids||[]).forEach(scan)};
  scan(root);
  if(!has){let k=0;for(const c of root.kids){if(c.tag==='#text')continue;if(!c.attrs['data-reveal'])c.attrs['data-reveal']=String(Math.min(8,++k))}}
  const ser=n=>{
    if(n.tag==='#text')return n.text;
    if(n.tag==='#root')return n.kids.map(ser).join('');
    const attrs=Object.entries(n.attrs).map(([k,v])=>' '+k+'="'+esc(v)+'"').join('');
    if(n.unwrap)return n.kids.map(ser).join('');
    if(VOID.has(n.tag))return '<'+n.tag+attrs+'>';
    if(SVG_LEAF.has(n.tag))return '<'+n.tag+attrs+'/>';
    return '<'+n.tag+attrs+'>'+n.kids.map(ser).join('')+'</'+n.tag+'>';
  };
  return root.kids.map(ser).join('');
}

// ---- page styles ---------------------------------------------------------------------------------
const CSS=`
  html,body{margin:0;background:#000}
  #root{position:relative;width:1080px;height:1920px;overflow:hidden;background:#f7f2e6;font-family:"BB Serif",serif;color:#133e35}
  #root *{box-sizing:border-box}
  .clip{position:absolute;inset:0}
  .scene{overflow:hidden}
  .fade{opacity:clamp(0,calc(var(--t,0) / .3),1)}
  .rv,.rv-o{--p:clamp(0,calc((var(--t,0) - var(--d,0)) / .45),1);opacity:var(--p)}
  .rv{transform:translateY(calc((1 - var(--p)) * 18px))}
  [data-reveal]{--p:clamp(0,calc((var(--t,0) - var(--d,0)) / .45),1);opacity:var(--p);transform:translateY(calc((1 - var(--p)) * 14px))}
  .d1{--d:.25}.d2{--d:.45}.d3{--d:.65}.d4{--d:.85}.d5{--d:1.05}.d6{--d:1.25}.d7{--d:1.45}.d8{--d:1.65}
  .sans{font-family:"BB Sans",sans-serif}
  .page{position:absolute;inset:0;background:radial-gradient(1200px 700px at 50% 8%,#fffdf4 0%,rgba(255,253,244,0) 60%),repeating-linear-gradient(0deg,rgba(19,62,53,.016) 0 1px,transparent 1px 3px),#f7f2e6}
  .page-photo{position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover;object-position:center}
  .page-veil{position:absolute;inset:0;background:linear-gradient(180deg,rgba(247,242,230,.14),rgba(247,242,230,.04) 30%,rgba(247,242,230,.10) 70%,rgba(247,242,230,.24))}
  .plate{--p:clamp(0,calc((var(--t,0) - .3) / .45),1);opacity:var(--p)}
  .frame{position:absolute;inset:22px;border:3px solid #133e35}
  .frame:after{content:"";position:absolute;inset:7px;border:1px solid #133e35}
  .corner{position:absolute;width:34px;height:34px;border:3px solid #133e35;background:#f7f2e6}
  .own{opacity:0}
  .c1{left:15px;top:15px;border-right:0;border-bottom:0}.c2{right:15px;top:15px;border-left:0;border-bottom:0}
  .c3{left:15px;bottom:15px;border-right:0;border-top:0}.c4{right:15px;bottom:15px;border-left:0;border-top:0}
  .logo{position:absolute;left:64px;top:44px;width:172px;height:140px;object-fit:contain}
  .brand{position:absolute;right:72px;top:76px;text-align:right}
  .brand .en{font-family:"BB Sans",sans-serif;font-size:23px;letter-spacing:3px;line-height:1.2;color:#2f5a50}
  .brand .rule{width:250px;height:2px;background:#133e35;margin:9px 0 7px auto}
  .brand .zh{font-size:40px;font-weight:700;line-height:1.2;letter-spacing:1px}
  .head-rule{position:absolute;left:70px;right:70px;top:210px;height:3px;background:#133e35}
  .head-rule:after{content:"";position:absolute;left:0;right:0;top:6px;height:3px;background:#133e35}
  .title{position:absolute;left:76px;right:76px;top:252px;margin:0;font-size:74px;line-height:1.3;font-weight:500;letter-spacing:1px;white-space:pre-line}
  .hud{position:absolute;left:40px;right:40px;top:556px;height:648px;background:#0a1d1b;border-radius:6px;overflow:hidden;box-shadow:0 10px 24px rgba(19,62,53,.18),inset 0 0 0 1px #1f4a44}
  .hud-bar{position:absolute;left:0;right:0;top:0;height:50px;display:flex;align-items:center;background:linear-gradient(90deg,#12332f,#0a1d1b 70%);border-bottom:1px solid #2a5a52}
  .role{margin-left:20px;padding:4px 14px;border:1.5px solid #e2a93b;border-radius:4px;background:#1a0f08;color:#ffe3a3;font-size:22px;letter-spacing:1px;white-space:nowrap;flex:none}
  .hud-head{margin-left:18px;color:#ffd98a;font-size:27px;font-weight:700;letter-spacing:.5px;white-space:nowrap;overflow:hidden;flex:1;min-width:0}
  .hud-tag{margin-left:12px;margin-right:22px;color:#9fc7bd;font-size:19px;letter-spacing:1px;white-space:nowrap;overflow:hidden;flex:none;max-width:360px}
  .hud-body{position:absolute;left:24px;right:24px;top:74px;bottom:50px}
  .hud-note{position:absolute;left:0;right:0;bottom:0;height:30px;background:#050f0e;color:#8fb0a8;font-size:17px;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .hud-note span{white-space:nowrap}
  .panel{position:absolute;top:0;bottom:0;border:1.5px solid #2fb08f;border-radius:14px;background:linear-gradient(180deg,#0d2623,#0a1d1b);overflow:hidden}
  .pane-l{left:0;width:552px}.pane-r{left:598px;right:0}.pane-full{left:0;right:0}
  .pane-title{margin:18px 20px 0;padding:6px 12px;border-radius:6px;background:#123b35;color:#bfe9da;font-size:23px;white-space:nowrap;overflow:hidden}
  .art{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.85}
  .artdim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,29,27,.12),rgba(10,29,27,.5) 65%,rgba(10,29,27,.92))}
  .subject{position:absolute;left:50%;top:56%;transform:translate(-50%,-50%);padding:12px 30px;border:2px solid #8fe3c0;border-radius:999px;color:#8fe3c0;font-size:38px;font-weight:700;background:rgba(15,46,41,.94);white-space:nowrap}
  .callout{position:absolute;padding:8px 12px;border:1.5px solid #e2a93b;border-radius:8px;background:rgba(27,19,8,.95);color:#ffe9bd;font-size:21px;line-height:1.35;max-width:236px;text-align:left}
  .pane-full .callout{max-width:300px}
  .callout b{color:#ffd27a;font-weight:700}
  .callout i{display:inline-block;width:26px;height:26px;border-radius:50%;background:#e2a93b;color:#1a0f08;font-style:normal;text-align:center;line-height:26px;margin-right:6px;font-size:17px;font-weight:700}
  .dot{position:absolute;width:18px;height:18px;border-radius:50%;background:#ff7657;border:3px solid #ffe3a3;box-shadow:0 0 0 4px rgba(255,118,87,.25)}
  .stat{margin:18px 20px 0;padding:14px 20px 12px;border-radius:12px;background:#102a27;border:1px solid #24534c}
  .stat .l{display:flex;justify-content:space-between;align-items:baseline;gap:10px;font-size:21px;color:#cfe7df}
  .stat .l span{min-width:0}
  .stat .l small{color:#e2a93b;font-size:16px;letter-spacing:1px;white-space:nowrap;flex:none}
  .stat .n{margin-top:6px;display:flex;align-items:baseline;gap:12px;white-space:nowrap}
  .stat .v{font-size:72px;font-weight:800;color:#8fe3c0;line-height:1.05;font-variant-numeric:tabular-nums;white-space:nowrap}
  .pane-r .stat{margin:12px 16px 0;padding:12px 16px 10px}
  .pane-r .stat .l{font-size:20px;gap:8px}
  .pane-r .stat .l small{font-size:14px}
  .pane-r .stat .v{font-size:62px}
  .stat .u{font-size:28px;color:#ffd98a;font-weight:700;white-space:nowrap}
  .tiles{position:absolute;inset:0;display:flex;gap:14px;align-items:stretch;justify-content:center;overflow:hidden}
  .tiles .stat{flex:1;min-width:0;margin:0;padding:32px 26px;display:flex;flex-direction:column;justify-content:center}
  .tiles .stat:only-child{flex:0 1 72%}
  .tiles .stat .l{flex-direction:column;gap:6px;align-items:flex-start}
  .tiles .stat .v{font-size:78px}
  .tiles .stat .u{font-size:30px}
  .cmp{position:absolute;inset:0;display:flex;gap:18px;align-items:stretch;overflow:hidden}
  .cmp-col{flex:1;min-width:0;border:1.5px solid #2fb08f;border-radius:14px;background:linear-gradient(180deg,#0d2623,#0a1d1b);padding:22px 24px;overflow:hidden}
  .cmp-col h4{margin:0 0 14px;font-size:32px;color:#ffd98a;font-weight:700}
  .cmp-col ul{margin:0;padding:0;list-style:none}
  .cmp-col li{font-size:26px;line-height:1.5;color:#d9efe8;margin:10px 0;padding-left:26px;position:relative}
  .cmp-col li:before{content:"";position:absolute;left:0;top:17px;width:12px;height:12px;border-radius:50%;background:#8fe3c0}
  .vs{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:84px;height:84px;border-radius:50%;background:#e2a93b;color:#1a0f08;font-size:34px;font-weight:900;display:flex;align-items:center;justify-content:center;font-family:"BB Sans",sans-serif;z-index:3}
  .flow{position:absolute;inset:0;display:flex;align-items:center;gap:8px;padding:0 6px;overflow:hidden}
  .step{flex:1;min-width:0;padding:34px 12px;border:1.5px solid #2fb08f;border-radius:14px;background:#102a27;text-align:center}
  .step i{display:block;width:42px;height:42px;line-height:42px;border-radius:50%;background:#e2a93b;color:#1a0f08;font-style:normal;font-weight:800;margin:0 auto 14px;font-family:"BB Sans",sans-serif;font-size:22px}
  .step b{font-size:30px;line-height:1.35;color:#d9efe8;font-weight:700;display:block}
  .arrow{width:0;height:0;border-top:16px solid transparent;border-bottom:16px solid transparent;border-left:22px solid #8fe3c0;flex:none}
  .quote{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:0 44px;overflow:hidden}
  .quote .q{font-size:40px;line-height:1.55;color:#d9efe8;font-weight:500}
  .quote .who{margin-top:22px;font-size:24px;color:#9fc7bd}
  .cards{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:40px;overflow:hidden}
  .cards .word{font-size:64px;font-weight:700;color:#8fe3c0;letter-spacing:2px}
  .cards .sep{width:2px;height:160px;background:#2fb08f}
  .caption{position:absolute;left:70px;right:70px;top:1222px;margin:0;text-align:center;font-size:26px;color:#4b5f58;letter-spacing:.5px;white-space:nowrap;overflow:hidden}
  .body{position:absolute;left:70px;right:70px;top:1290px;margin:0;font-size:41px;line-height:1.62;letter-spacing:.5px;text-align:justify}
  .body .mk{position:relative;white-space:nowrap}
  .foot{position:absolute;left:0;right:0;top:1752px;text-align:center;font-size:27px;color:#133e35;line-height:1.3}
  .credit{position:absolute;left:72px;right:72px;top:1800px;margin:0;font-size:21px;color:#6b7b74;letter-spacing:.5px;font-family:"BB Sans",sans-serif;white-space:nowrap;overflow:hidden}
  .poll{position:absolute;left:70px;right:70px;top:1676px;display:flex;gap:16px;justify-content:center;align-items:center}
  .poll small{font-size:24px;color:#4b5f58;margin-right:4px;white-space:nowrap}
  .poll span{padding:8px 26px;border:2px solid #133e35;border-radius:999px;font-size:26px;background:#fffaf0;white-space:nowrap}
  .poll b{color:#b8392b;margin-right:6px}
  .marks{position:absolute;inset:0;width:1080px;height:1920px;pointer-events:none;overflow:visible}
  .marks path{--p:clamp(0,calc((var(--t,0) - var(--d,0)) / .45),1);fill:none;stroke:#c0392b;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:var(--len,1);stroke-dashoffset:calc(var(--len,1) * (1 - var(--p)))}
  .hook-img{position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover;transform:scale(calc(1.06 - .06 * clamp(0,calc(var(--t,0) / 1.5),1)))}
  .hook-bg{position:absolute;inset:0;background:radial-gradient(900px 600px at 50% 30%,#1d564a 0%,#0a1d1b 70%)}
  .hook-title{position:absolute;left:56px;right:56px;top:1030px;text-align:center;font-family:"BB Sans",sans-serif;font-weight:900;font-size:96px;line-height:1.18;letter-spacing:2px;color:#fff;text-shadow:0 6px 0 #061512,0 10px 26px rgba(0,0,0,.6);-webkit-text-stroke:3px #061512}
  .hook-title .g{color:#ffd24a}
  .hook-bar{position:absolute;left:160px;right:160px;top:1396px;height:5px;background:#ffcf5a;box-shadow:0 0 18px #ffcf5a}
  .hook-deck{position:absolute;left:60px;right:60px;top:1424px;text-align:center;font-family:"BB Sans",sans-serif;font-weight:700;font-size:52px;line-height:1.3;color:#fff;-webkit-text-stroke:2px #061512;text-shadow:0 4px 0 #061512,0 8px 20px rgba(0,0,0,.6)}
  .hook-logo{position:absolute;right:70px;bottom:70px;width:150px;height:150px;object-fit:contain}
  /* model-written fragments share a small design system so plain markup still looks designed */
  .hud-body.auto{overflow:hidden}
  .hud-body.auto h1,.hud-body.auto h2,.hud-body.auto h3,.hud-body.auto h4,.hud-body.auto h5,.hud-body.auto h6{margin:0 0 8px;font-size:26px;font-weight:700;color:#ffd98a;line-height:1.3}
  .hud-body.auto .tile{position:absolute;border:1.5px solid #2fb08f;border-radius:14px;background:linear-gradient(180deg,#0d2623,#0a1d1b);padding:58px 20px 16px;overflow:hidden;color:#d9efe8}
  .hud-body.auto .tile h4{margin:0 0 8px;font-size:24px;color:#ffd98a;font-weight:700}
  .hud-body.auto .tile p{margin:0;font-size:23px;line-height:1.5;color:#d9efe8}
  .hud-body.auto .stat{position:absolute;margin:0;padding:54px 20px 12px}
  .hud-body.auto .callout{position:absolute;font-size:22px;color:#ffe9bd}
  .hud-body.auto .big{font-size:84px;font-weight:800;color:#8fe3c0;font-family:"BB Sans",sans-serif;line-height:1}
  .hud-body.auto .gold{color:#ffd98a}.hud-body.auto .mint{color:#8fe3c0}.hud-body.auto .amber{color:#e2a93b}.hud-body.auto .dim{color:#9fc7bd}.hud-body.auto .red{color:#ff7657}
  .hud-body.auto .pill{position:absolute;display:inline-block;padding:3px 12px;border-radius:999px;border:1.5px solid #2fb08f;color:#bfe9da;font-size:20px;white-space:nowrap;z-index:2;background:#0a1d1b}
  .hud-body.auto .row{display:flex;gap:14px;height:100%;align-items:stretch}
  .hud-body.auto .col{flex:1;min-width:0}
  .hud-body.auto .center{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px}
  .hud-body.auto .note{position:absolute;left:0;right:0;bottom:0;font-size:20px;color:#9fc7bd;text-align:center}
  .hud-body.auto svg{position:absolute;inset:0;width:100%;height:100%}
  .hud-body.auto svg.static{position:static;width:auto;height:auto;display:inline-block;vertical-align:middle}
  .hud-body.auto .f{position:absolute;inset:0;display:flex}
  .hud-body.auto .v{display:flex;flex-direction:column}
  .hud-body.auto .grow{flex:1;min-width:0}
  .hud-body.auto .nm{font-size:22px;color:#9fc7bd}
  .hud-body.auto .hl{color:#ffd98a;font-weight:700}
  .hud-body.auto .box{border:1.5px solid #2fb08f;border-radius:12px;background:#102a27;padding:14px 16px}
  .hud-body.auto .tag{display:inline-block;font-size:17px;letter-spacing:1px;color:#e2a93b;border:1px solid #e2a93b;border-radius:4px;padding:1px 8px}
`;

// ---- client runtime ------------------------------------------------------------------------------
const CLIENT=`
(function(){
  var root=document.getElementById('root');
  function clamp(x,a,b){return Math.min(b,Math.max(a,x))}
  var scenes=Array.prototype.slice.call(root.querySelectorAll('.scene')).map(function(el){return {el:el,start:+el.dataset.start,duration:+el.dataset.duration,done:false}});
  function counts(t){
    var list=root.querySelectorAll('[data-count]');
    for(var i=0;i<list.length;i++){
      var el=list[i],sc=el.closest('.scene');if(!sc)continue;
      var l=t-(+sc.dataset.start),to=parseFloat(el.dataset.count),dur=+(el.dataset.dur||1),delay=+(el.dataset.delay||.7);
      var u=clamp((l-delay)/dur,0,1),e=1-Math.pow(1-u,3),dec=(String(el.dataset.count).split('.')[1]||'').length;
      el.textContent=(el.dataset.prefix||'')+(to*e).toFixed(dec)+(el.dataset.suffix||'');
    }
  }
  function shrink(el,step,min,horiz){
    if(!el)return;
    var size=parseFloat(getComputedStyle(el).fontSize),g=0;
    while(size>min&&g++<60){
      var over=horiz?el.scrollWidth>el.clientWidth+1:el.scrollHeight>el.clientHeight+1;
      if(!over)break;size-=step;el.style.fontSize=size+'px';
    }
  }
  function reveals(el){
    var list=el.querySelectorAll('[data-reveal]');
    for(var i=0;i<list.length;i++){var n=+list[i].dataset.reveal||1;list[i].style.setProperty('--d',(0.35+(n-1)*0.25).toFixed(2))}
  }
  function fit(sc){
    var el=sc.el,title=el.querySelector('.title');
    if(title){
      var s=parseFloat(getComputedStyle(title).fontSize),g=0;
      while(title.scrollHeight>288&&s>46&&g++<20){s-=3;title.style.fontSize=s+'px'}
    }
    var body=el.querySelector('.body');
    if(body){
      var limit=el.querySelector('.poll')?374:446,bs=parseFloat(getComputedStyle(body).fontSize),bg=0;
      while(body.scrollHeight>limit&&bs>30&&bg++<40){bs-=1.5;body.style.fontSize=bs+'px'}
    }
    shrink(el.querySelector('.hud-head'),1,14,true);
    var small=el.querySelectorAll('.role,.hud-tag,.pane-title,.caption,.credit,.hud-note span');
    for(var i=0;i<small.length;i++)shrink(small[i],1,12,true);
    var subj=el.querySelectorAll('.subject');for(var j=0;j<subj.length;j++)shrink(subj[j],2,18,true);
    var rows=el.querySelectorAll('.stat .n');
    for(var k=0;k<rows.length;k++){
      var row=rows[k],v=row.querySelector('.v');if(!v)continue;
      var vs=parseFloat(getComputedStyle(v).fontSize),vg=0;
      while(row.scrollWidth>row.clientWidth+1&&vs>28&&vg++<30){vs-=3;v.style.fontSize=vs+'px'}
    }
    var labels=el.querySelectorAll('.stat .l');
    for(var m=0;m<labels.length;m++){
      var l=labels[m],sp=l.querySelector('span');if(!sp)continue;
      var ls=parseFloat(getComputedStyle(sp).fontSize),lg=0;
      while(l.scrollWidth>l.clientWidth+1&&ls>15&&lg++<20){ls-=1;sp.style.fontSize=ls+'px'}
    }
  }
  function findSpan(text,phrase){
    var p=String(phrase||'');if(!p)return null;
    var i=text.indexOf(p);if(i>=0)return [i,i+p.length];
    var q=p.replace(/\\s+/g,'');if(!q)return null;
    for(var s=0;s<text.length;s++){
      var ti=s,qi=0;
      while(ti<text.length&&qi<q.length){
        var ch=text[ti];
        if(/\\s/.test(ch)){ti++;continue}
        if(ch!==q[qi])break;
        ti++;qi++;
      }
      if(qi===q.length)return [s,ti];
    }
    return null;
  }
  function marks(sc){
    var list=sc.el.querySelectorAll('.mk'),svg=sc.el.querySelector('.marks');
    if(!list.length||!svg)return;
    var rr=root.getBoundingClientRect(),k=1080/rr.width;
    for(var i=0;i<list.length;i++){
      var mk=list[i];if(mk.dataset.done)continue;mk.dataset.done='1';
      var node=mk.firstChild;if(!node||node.nodeType!==3)continue;
      var text=node.textContent,range=document.createRange(),rows=new Map();
      for(var c=0;c<text.length;c++){
        range.setStart(node,c);range.setEnd(node,c+1);
        var r=range.getBoundingClientRect();if(!r.width&&!r.height)continue;
        var key=Math.round(r.top/8),o=rows.get(key);
        if(!o)rows.set(key,o={l:r.left,t:r.top,r:r.right,b:r.bottom});
        else{o.l=Math.min(o.l,r.left);o.r=Math.max(o.r,r.right);o.t=Math.min(o.t,r.top);o.b=Math.max(o.b,r.bottom)}
      }
      var delay=+(mk.dataset.delay||.95),idx=0;
      rows.forEach(function(o){
        var x=(o.l-rr.left)*k-12,y=(o.t-rr.top)*k-2,w=(o.r-o.l)*k+24,h=(o.b-o.t)*k+4;
        var path=document.createElementNS('http://www.w3.org/2000/svg','path'),d;
        if(mk.dataset.kind==='circle'){
          var rx=w/2+9,ry=h/2+5,cx=x+rx,cy=y+ry,a0=.25,a1=Math.PI*2+.5,segs=14,step=(a1-a0)/segs;
          d='M '+(cx+rx*Math.cos(a0)).toFixed(1)+' '+(cy+ry*Math.sin(a0)).toFixed(1);
          for(var q=0;q<segs;q++){
            var s0=a0+step*q,s1=s0+step;
            d+=' C '+(cx+rx*Math.cos(s0)-step/3*rx*Math.sin(s0)).toFixed(1)+' '+(cy+ry*Math.sin(s0)+step/3*ry*Math.cos(s0)).toFixed(1)+' '+(cx+rx*Math.cos(s1)+step/3*rx*Math.sin(s1)).toFixed(1)+' '+(cy+ry*Math.sin(s1)-step/3*ry*Math.cos(s1)).toFixed(1)+' '+(cx+rx*Math.cos(s1)).toFixed(1)+' '+(cy+ry*Math.sin(s1)).toFixed(1);
          }
        }else{
          var my=y+h+7,amp=2.4,n=Math.max(4,Math.round(w/26));d='M '+x+' '+my;
          for(var q=1;q<=n;q++)d+=' Q '+(x+w*(q-.5)/n)+' '+(my+(q%2?amp:-amp)*2)+' '+(x+w*q/n)+' '+(my+(q%2?-amp:amp)*.4);
        }
        path.setAttribute('d',d);
        path.style.setProperty('--d',(delay+idx*.3).toFixed(2));
        svg.appendChild(path);
        path.style.setProperty('--len',(path.getTotalLength()||1).toFixed(1));
        idx++;
      });
    }
  }
  function prepare(sc){
    if(sc.done)return;
    var el=sc.el,cur=el.style.getPropertyValue('--t')||'0';
    el.style.display='block';el.style.setProperty('--t','99');
    try{counts(sc.start+999);reveals(el);fit(sc);marks(sc)}finally{el.style.setProperty('--t',cur);el.style.display=''}
    sc.done=true;
  }
  function apply(t){
    for(var i=0;i<scenes.length;i++){
      var sc=scenes[i],l=t-sc.start;
      sc.el.style.setProperty('--t',l.toFixed(4));
      var on=l>=0&&l<sc.duration;
      sc.el.style.visibility=on?'visible':'hidden';
      if(on)prepare(sc);
    }
    counts(t);
  }
  var ready=false;
  var fontsReady=Promise.all(Array.prototype.map.call(document.fonts||[],function(f){return f.load().catch(function(){return null})}))
    .then(function(){return document.fonts?document.fonts.ready:null}).then(function(){ready=true;apply(window.__hfThreeTime||0)});
  window.__bitboth={seek:function(t){if(ready){apply(t);return Promise.resolve()}return fontsReady.then(function(){apply(t)})},apply:apply,isReady:function(){return ready},scenes:scenes.length};
  window.addEventListener('hf-seek',function(e){
    var t=Number(e.detail&&e.detail.time)||0;
    if(ready){apply(t);return}
    var p=fontsReady.then(function(){apply(t)});
    if(e.detail&&e.detail.waitUntil)e.detail.waitUntil(p);
  });
})();
`;

// ---- builders ------------------------------------------------------------------------------------
function statHTML(s,i){
  const m=/^([^\d]*)(\d+(?:\.\d+)?)([^\d]*)$/.exec(s.value||'');
  const value=m&&!m[3].includes(',')&&!m[1].includes(',')
    ?`<span class="v sans" data-count="${m[2]}" data-prefix="${esc(m[1])}" data-suffix="${esc(m[3])}" data-delay="${(0.55+i*.18).toFixed(2)}">${esc(s.value)}</span>`
    :`<span class="v sans">${esc(s.value)}</span>`;
  return `<div class="stat rv d${Math.min(8,3+i)}"><div class="l"><span>${esc(s.label)}</span>${s.tag?`<small>${esc(s.tag)}</small>`:''}</div><div class="n">${value}${s.unit?`<span class="u">${esc(s.unit)}</span>`:''}</div></div>`;
}
const SLOTS={
  l:{2:[{left:14,top:92},{right:14,top:92}],3:[{left:14,top:92},{right:14,top:92},{left:'50%',bottom:18,mx:true}],4:[{left:14,top:92},{right:14,top:92},{left:14,bottom:18},{right:14,bottom:18}]},
  f:{2:[{left:34,top:120},{right:34,top:120}],3:[{left:34,top:104},{right:34,top:104},{left:'50%',bottom:22,mx:true}],4:[{left:34,top:104},{right:34,top:104},{left:34,bottom:22},{right:34,bottom:22}]}
};
const DOTS={2:[[28,40],[72,40]],3:[[28,40],[72,40],[50,74]],4:[[28,40],[72,40],[28,72],[72,72]]};
function diagramHTML(dg,{full=false,art=false}={}){
  const n=Math.max(2,Math.min(4,dg.parts.length)),W=full?952:552,slots=SLOTS[full?'f':'l'][n],dots=DOTS[n];
  const callouts=dg.parts.slice(0,n).map((p,i)=>{
    const s=slots[i],css=[];
    for(const k of ['left','right','top','bottom'])if(s[k]!=null)css.push(k+':'+(typeof s[k]==='number'?s[k]+'px':s[k]));
    if(s.mx)css.push('transform:translateX(-50%)');
    return `<div class="callout rv d${Math.min(8,4+i)}" style="${css.join(';')}"><i>${i+1}</i><b>${esc(p.label)}</b>${p.note?`<br>${esc(p.note)}`:''}</div>`;
  }).join('');
  const dotsHTML=dots.slice(0,n).map(([x,y],i)=>`<div class="dot rv-o d${Math.min(8,4+i)}" style="left:${x}%;top:${y}%"></div>`).join('');
  const deco=art
    ?`<img class="art" src="assets/plate.png"><div class="artdim"></div>`
    :`<svg width="100%" height="100%" viewBox="0 0 ${W} 524" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%"><g fill="none" stroke="#1f5a50" stroke-width="2"><circle cx="${W/2}" cy="300" r="140"/><circle cx="${W/2}" cy="300" r="195"/><circle cx="${W/2}" cy="300" r="250"/></g><g fill="none" stroke="#2fb08f" stroke-width="3" stroke-linecap="round" opacity=".9"><path d="M ${W/2-120} 330 C ${W/2-60} 250, ${W/2+40} 250, ${W/2+90} 300 S ${W/2+160} 400, ${W/2+80} 420"/><path d="M ${W/2-140} 380 L ${W/2-110} 410 L ${W/2-70} 360"/></g></svg>`;
  return `<div class="panel ${full?'pane-full':'pane-l'}">${deco}<div class="subject rv-o d4">${esc(dg.subject)}</div>${dotsHTML}${callouts}</div>`;
}
function cardsHTML(s){
  const a=s.a||s.punch||s.hud||'',b=s.b||'';
  return `<div class="cards"><span class="word rv d3">${esc(a)}</span>${b?`<span class="sep rv-o d3"></span><span class="word rv d4" style="color:#ffd98a">${esc(b)}</span>`:''}</div>`;
}
function layout(s,art=false){
  const v=s.visual||'';
  if(v==='stats'&&s.stats?.length){
    const tiles=`<div class="tiles">${s.stats.map(statHTML).join('')}</div>`;
    if(s.diagram)return diagramHTML(s.diagram)+`<div class="panel pane-r">${s.stats.map(statHTML).join('')}</div>`;
    return tiles;
  }
  if(v==='diagram'&&s.diagram)return diagramHTML(s.diagram,{full:true});
  if(v==='compare'&&s.compare){
    const col=(k,cls)=>`<div class="cmp-col ${cls}"><h4>${esc(s.compare[k].label)}</h4><ul>${s.compare[k].points.map(p=>`<li>${esc(p)}</li>`).join('')}</ul></div>`;
    return `<div class="cmp">${col('left','rv d3')}<div class="vs rv-o d4">VS</div>${col('right','rv d5')}</div>`;
  }
  if(v==='flow'&&s.flow){
    return `<div class="flow">${s.flow.map((x,k)=>`<div class="step rv d${Math.min(8,3+k)}"><i>${k+1}</i><b>${esc(x)}</b></div>${k<s.flow.length-1?`<div class="arrow rv-o d${Math.min(8,3+k)}"></div>`:''}`).join('')}</div>`;
  }
  if(v==='quote'){
    const src=String(s.quote||s.body||''),q=Array.from(src).length>96?Array.from(src).slice(0,94).join('')+'…':src;
    return `<div class="quote"><div class="q rv d3">“${esc(q)}”</div><div class="who rv d5">— ${esc(s.credit||'')}</div></div>`;
  }
  return cardsHTML(s);
}
// Wrap annotation phrases in spans; returns the marked HTML. Overlapping phrases keep the earlier one.
function findSpan(text,phrase){
  const p=String(phrase||'');if(!p)return null;
  let i=text.indexOf(p);if(i>=0)return [i,i+p.length];
  const q=p.replace(/\s+/g,'');if(!q)return null;
  for(let s=0;s<text.length;s++){
    let ti=s,qi=0;
    while(ti<text.length&&qi<q.length){
      const ch=text[ti];
      if(/\s/.test(ch)){ti++;continue}
      if(ch!==q[qi])break;
      ti++;qi++;
    }
    if(qi===q.length)return [s,ti];
  }
  return null;
}
function annotate(text,entries){
  if(!entries.length)return esc(text);
  const spans=[];
  for(const e of entries){
    const sp=findSpan(text,e.phrase);
    if(!sp)continue;
    if(spans.some(x=>sp[0]<x.end&&x.start<sp[1]))continue;
    spans.push({start:sp[0],end:sp[1],kind:e.kind});
  }
  if(!spans.length)return esc(text);
  spans.sort((a,b)=>a.start-b.start);
  let out='',pos=0;
  for(const sp of spans){
    out+=esc(text.slice(pos,sp.start))+`<span class="mk" data-kind="${sp.kind}">${esc(text.slice(sp.start,sp.end))}</span>`;
    pos=sp.end;
  }
  return out+esc(text.slice(pos));
}
function sectionHTML(s,i,n,d,{art=false,frag='',auto=false}={}){
  const role=`P${i+1} · ${esc(s.role||['现象','原理与数据','证据与限制','判断与争议'][Math.min(i,3)])}`;
  const hudText=s.hud||s.punch||'';
  const tag=esc(d.tag||Array.from(d.title||'').slice(0,8).join(''));
  const labels={stats:'关键数据',diagram:'机制示意',compare:'左右对照',flow:'流程拆解',quote:'原话摘录'};
  const caption=`图 ${i+1}. ${auto?'图解':labels[s.visual]||'要点'} · 仅中间视窗动态切换`;
  const note=`声明：公开资讯科普，不构成医疗、投资或采购建议${s.credit?' · 资料：'+esc(s.credit):''}`;
  const body=String(s.body||'');
  // Up to two annotation phrases: the first is circled, the second gets a wavy underline.
  const marks=(s.mark||[]).slice(0,2).map((phrase,k)=>({phrase,kind:k?'underline':'circle'}));
  const headEntries=[],bodyEntries=[];
  for(const m of marks){
    if(findSpan(s.head,m.phrase)&&!headEntries.length)headEntries.push(m);
    else if(findSpan(body,m.phrase))bodyEntries.push(m);
    else if(findSpan(s.head,m.phrase))headEntries.push(m);
  }
  const head=annotate(s.head,headEntries),bodyHTML=annotate(body,bodyEntries);
  const inner=auto?`<div class="hud-body auto">${sanitize(frag)}</div>`:`<div class="hud-body">${layout(s,art)}</div>`;
  return `<section class="scene clip fade" data-start="${(TIMING.hook-TIMING.x+i*TIMING.sec).toFixed(3)}" data-duration="${sectionDuration}" data-i="${i+1}">
  <div class="page"></div>${d.__plate?'<img class="page-photo plate" src="assets/plate.png"><div class="page-veil plate"></div>':''}<div class="frame${d.__own?' own':''}"></div><div class="corner c1${d.__own?' own':''}"></div><div class="corner c2${d.__own?' own':''}"></div><div class="corner c3${d.__own?' own':''}"></div><div class="corner c4${d.__own?' own':''}"></div>
  ${d.__logo?`<img class="logo${d.__own?' own':''}" src="assets/logo.png">`:''}
  <div class="brand${d.__own?' own':''} rv d1"><div class="en">AI VISUAL NOTES</div><div class="rule"></div><div class="zh">｜孢子AI</div></div>
  <div class="head-rule${d.__own?' own':''} rv d1"></div>
  <h1 class="title rv d1">${head}</h1>
  <div class="hud rv d2">
    <div class="hud-bar"><span class="role">${role}</span><span class="hud-head">${esc(hudText)}</span><span class="hud-tag sans">${tag} · [0${i+1}/0${n}]</span></div>
    ${inner}
    <div class="hud-note sans"><span>${note}</span></div>
  </div>
  <div class="caption sans rv d3">${caption}</div>
  <p class="body rv d3">${bodyHTML}</p>
  <svg class="marks" viewBox="0 0 1080 1920"></svg>
  ${s.poll?.length===3?`<div class="poll">${s.poll.map((p,k)=>`<span class="rv d${Math.min(8,4+k)}"><b>${'ABC'[k]}</b>${esc(p)}</span>`).join('')}</div>`:''}
  <div class="foot rv d4">本文为科技资讯科普，不构成专业建议。</div>
  <p class="credit rv d4">资料：${esc(s.credit||d.source||'')}</p>
</section>`;
}
function hookHTML(d,{cover=false}={}){
  if(cover)return `<section class="scene clip" data-start="0" data-duration="${TIMING.hook}"><img class="hook-img" src="assets/hook.png"></section>`;
  const lines=String(d.cover||d.title||'').split('\n').filter(Boolean).slice(0,3);
  return `<section class="scene clip" data-start="0" data-duration="${TIMING.hook}"><div class="hook-bg"></div>
    <div class="hook-title rv d1">${lines.map((l,k)=>`<span class="${k===1?'g':''}">${esc(l)}</span>`).join('<br>')}</div>
    ${d.deck?`<div class="hook-bar rv-o d2"></div><div class="hook-deck rv d2">${esc(d.deck)}</div>`:''}
    ${d.__logo?'<img class="hook-logo rv d2" src="assets/logo.png">':''}</section>`;
}
export function buildHTML(d,{cover=false,art=false,logo=false,html={},plateAuto=false}={}){
  const doc={...d,__logo:!!logo,__plate:!!art,__own:!!art&&!plateAuto};
  const slides=d.slides,n=slides.length;
  const body=slides.map((s,i)=>{
    const frag=html[i]??'';
    const auto=!!frag&&s.visual!=='quote';
    return sectionHTML(s,i,n,doc,{art,auto,frag:auto?frag:''});
  }).join('\n');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(d.title)}</title>
<style>
@font-face{font-family:"BB Serif";font-weight:400;src:local("Noto Serif CJK SC"),local("Source Han Serif SC"),local("Songti SC"),local("SimSun")}
@font-face{font-family:"BB Serif";font-weight:500;src:local("Noto Serif CJK SC Medium"),local("Noto Serif CJK SC"),local("Songti SC")}
@font-face{font-family:"BB Serif";font-weight:700;src:local("Noto Serif CJK SC Bold"),local("Source Han Serif SC Bold"),local("Songti SC Bold")}
@font-face{font-family:"BB Sans";font-weight:400;src:local("Noto Sans CJK SC"),local("Source Han Sans SC"),local("PingFang SC"),local("Microsoft YaHei")}
@font-face{font-family:"BB Sans";font-weight:700;src:local("Noto Sans CJK SC Bold"),local("Source Han Sans SC Bold"),local("PingFang SC Semibold"),local("Microsoft YaHei Bold"),local("Microsoft YaHei UI Bold")}
@font-face{font-family:"BB Sans";font-weight:800;src:local("Noto Sans CJK SC Black"),local("Noto Sans CJK SC Bold"),local("Microsoft YaHei Bold"),local("Microsoft YaHei UI Bold")}
@font-face{font-family:"BB Sans";font-weight:900;src:local("Noto Sans CJK SC Black"),local("Source Han Sans SC Heavy"),local("Noto Sans CJK SC Bold"),local("Microsoft YaHei Bold"),local("Microsoft YaHei UI Bold")}
${CSS}</style></head><body>
<div id="root" data-composition-id="root" data-start="0" data-width="1080" data-height="1920" data-fps="${TIMING.fps}">
${hookHTML(doc,{cover})}
${body}
</div><script>${CLIENT}</script></body></html>`;
}
export async function writeProject(dir,d,{cover='',plate='',logo='',html={},plateAuto=false}={}){
  await mkdir(join(dir,'assets'),{recursive:true});
  if(cover)await copyFile(cover,join(dir,'assets','hook.png'));
  if(plate)await copyFile(plate,join(dir,'assets','plate.png'));
  if(logo)await copyFile(logo,join(dir,'assets','logo.png'));
  const page=buildHTML(d,{cover:!!cover,art:!!plate,logo:!!logo,html,plateAuto});
  await writeFile(join(dir,'index.html'),page);
  const n=d.slides.length;
  return {html:page,seconds:seconds(n),frames:Math.round(seconds(n)*TIMING.fps)};
}
