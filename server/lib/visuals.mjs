// Auto style: the text model writes each slide's middle visual as a small HTML fragment.
// The fixed template still owns the page (frame, title, HUD bar, caption, body, marks, poll);
// the model only fills the 952×524 stage. Anything unsafe or off-model is stripped by compose.sanitize.
import {proxyChat} from './ai-proxy.mjs';
import {sanitize} from './compose.mjs';

const SYSTEM=`你是孢子AI短视频的画面设计师。为竖屏知识短视频的“中间视窗”写静态 HTML 片段（不是整页），每幕一段，讲清这一幕的机制、数据或对比。只输出 JSON，不执行代码、不调工具、不写解释。
输入：title 和 slides（每幕 index/role/hud/head/body/punch/visual 及可选 stats/diagram/compare/flow/mark）。
严格返回 {"slides":[{"index":1,"html":"..."}]}，index 从 1 开始，覆盖全部幕。

舞台是 952×524 像素的深色区（底色 #0a1d1b），片段会放进一个 position:relative 的容器。请用绝对定位（left/top/width/height）或 .row/.col 铺满舞台，不要超出 952×524，元素之间不要重叠。

可用样式（模板已定义，直接用 class）：
- .tile 深色圆角卡片（绝对定位；自己写 left/top/width/height）内含 <h4>金色小标题</h4><p>正文</p>；卡片顶部已留出约 56px 的角标带
- .stat 数据卡（绝对定位；自己写 left/top/width）结构：<div class="l"><span>说明</span><small>来源标签</small></div><div class="n"><span class="v sans">数值</span><span class="u">单位</span></div>；顶部同样留出 56px 角标带
- .big 超大数字（84px 薄荷绿，可再内联 font-size）；.gold 金 .mint 薄荷绿 .amber 琥珀 .dim 灰绿 .red 橙红
- .pill 胶囊角标（绝对定位，必须写 left/top：放在卡片顶部留白带里，top 取 14~22px，left 与卡片左边对齐或卡片左边+18px；不要放在标题文字上）；.callout 琥珀色注释气泡（绝对定位，可含 <b>词组</b>，放在卡片下方或旁边的空白处，不要压住卡片文字）；.box 细边框卡片
- .row 横向 flex 容器（高 524）；.col 列（flex:1）；.center 居中铺满；.note 底部说明；.nm 次要说明文字；.hl 金色重点；.tag 小标签
- .v 纵向 flex 列；.f 绝对定位铺满；.grow 占满剩余
- svg 默认铺满舞台（viewBox 用 0 0 952 524），画箭头、流程线、示意形状；小图标给 svg 加 class="static"
- 每个元素加 data-reveal="1" 到 "8" 控制依次入场（越大越晚），同一组用相同数字；不写 <script>、<style>、动画、transition、@keyframes。

示例写法：
<div class="tile" style="left:0;top:0;width:330px;height:524px" data-reveal="1"><h4>假设的前提</h4><p>每年风险始终是万分之一</p><div class="big" style="margin-top:24px">1/10000</div></div>
<svg viewBox="0 0 952 524" data-reveal="2"><path d="M360 262 H600" stroke="#8fe3c0" stroke-width="4" fill="none"/></svg>
<div class="callout" style="left:620px;top:220px" data-reveal="3"><b>平均等待</b><br>1 万年</div>

硬性要求：
1 只用这些标签：div span p b strong i em u small br section h1 h2 h3 h4 h5 h6 svg g path circle ellipse rect line polyline polygon text tspan defs linearGradient stop。禁止 img、a、button、input、iframe、script、style、外链、url()、position:fixed。
2 颜色只用：#8fe3c0（薄荷绿主色）#ffd98a（金）#e2a93b（琥珀）#ff7657（橙红重点）#d9efe8（浅色正文）#9fc7bd（次要文字）#102a27 #0d2623（卡片底）。数字和英文加 class="sans"。字号：卡片标题 24-32px，正文 22-26px，大数字 56-96px，最小不小于 18px。
3 文字只能来自本幕的 head/body/punch/hud/role 和提供的数据；数字必须与提供的完全一致，不得新增任何数字、人名、机构、年份、论文或结论。可以压缩措辞，但不能改变原意；不要写“待补”“未核实”之类备注。
4 画面要像参考视频里的信息图：每幕 3 到 10 个元素，有主角（数据卡/示意/流程）+ 2 到 4 个标注或解释，最好有箭头或连线解释关系；不要整屏大字、不要只放一段话。
5 文字和元素都要留在舞台内：底部至少留 10px，右侧至少留 10px；宁可放大留白，不要把字号缩到 18px 以下。任何两个元素都不能互相遮挡：.pill 只放在卡片顶部的留白带里，.callout 不压卡片文字，卡片里的文字不超出卡片。
6 html 字段只放片段本身，不要 markdown 代码围栏。`;

function parseJSON(res){
  let v=res?.choices?.[0]?.message?.content??res?.output_text??res?.content;
  if(Array.isArray(v))v=v.map(x=>x.text||'').join('');
  if(v&&typeof v==='object')return v;
  const t=String(v||'').replace(/<think>[\s\S]*?<\/think>/gi,'').replace(/^```(?:json)?\s*|\s*```$/gi,'').trim();
  if(!t.includes('{'))throw Error('EMPTY');
  return JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1));
}

// Slides keep their own wording; structured hints travel along so the visual can reuse exact numbers.
function brief(d){
  return {title:d.title,slides:d.slides.map((s,i)=>({index:i+1,role:s.role||'',hud:s.hud||'',head:s.head.replace(/\n/g,' '),body:s.body,punch:s.punch||'',visual:s.visual||'',stats:s.stats,diagram:s.diagram,compare:s.compare,flow:s.flow,mark:s.mark}))};
}
export function cleanFragment(html){
  const raw=String(html||'');
  if(!raw||raw.length>9000)return '';
  const out=sanitize(raw);
  if(out.length<80)return '';
  const text=out.replace(/<[^>]+>/g,'').replace(/&[a-z#0-9]+;/gi,'').trim();
  if(text.length<6)return '';
  return out;
}
export async function writeVisuals(d,{chat=proxyChat,report=()=>{},signal}={}){
  const slides=d.slides||[];
  if(!slides.length)return {};
  const messages=[
    {role:'system',content:SYSTEM},
    {role:'user',content:JSON.stringify(brief(d))}
  ];
  let lastErr='',raw='';
  for(let turn=0;turn<2;turn++){
    let res;
    try{
      const timeout=AbortSignal.timeout(60000);
      res=await chat({messages,temperature:turn?.28:.55,stream:false,max_tokens:3600,signal:signal?AbortSignal.any([signal,timeout]):timeout});
    }catch(e){lastErr=e.name==='TimeoutError'?'TIMEOUT':'NETWORK';break}
    if(!res.ok){lastErr='MODEL_'+res.status;break}
    let obj;
    try{obj=parseJSON(await res.json());raw=JSON.stringify(obj).slice(0,4000)}catch(e){lastErr='FORMAT';obj=null}
    if(obj&&Array.isArray(obj.slides)){
      const html={};let count=0;
      for(const item of obj.slides){
        const i=Number(item?.index);
        if(!Number.isInteger(i)||i<1||i>slides.length)continue;
        const frag=cleanFragment(item.html);
        if(frag){html[i-1]=frag;count++}
      }
      if(count){
        report('compose',{code:'DIRECT',count});
        return html;
      }
      lastErr='EMPTY_HTML';
    }
    if(turn===0){
      messages.push({role:'assistant',content:raw||'上一稿没有返回合法 JSON。'},{role:'user',content:'上一稿不合规：请严格返回 {"slides":[{"index":1,"html":"..."}]}，每幕一段纯 HTML 片段（80 到 9000 字符），只用允许的 class 与标签，覆盖全部幕。不要输出解释。'});
    }
  }
  report('compose',{code:'FALLBACK',detail:String(lastErr||'HTML').slice(0,40)});
  return {};
}
