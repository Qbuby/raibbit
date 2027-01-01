// Search snippets are leads, not verified quotations. Never follow a returned URL.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execFileAsync=promisify(execFile);
const searchCache=new Map();
// 360's public search page rejects Node's TLS fingerprint with a captcha; curl gets real results.
async function curlText(url,headers,ms){
  const args=['-sS','-L','--compressed','-m',String(Math.max(1,Math.round(ms/1000))),'-A',headers['User-Agent']||'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'];
  for(const [k,v] of Object.entries(headers))if(k.toLowerCase()!=='user-agent'&&v)args.push('-H',k+': '+v);
  args.push(url);
  const {stdout}=await execFileAsync('curl',args,{timeout:ms+2000,maxBuffer:2*1024*1024,encoding:'utf8'});
  return String(stdout||'');
}
const tidy=v=>String(v||'').replace(/<[^>]*>|&\w+;|&#\d+;/g,' ').replace(/\s+/g,' ').trim();
const decode=v=>String(v||'').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(m,e)=>{
  if(e[0]==='#'){const n=e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):parseInt(e.slice(1),10);return Number.isFinite(n)?String.fromCodePoint(n):' '}
  return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[e.toLowerCase()]??' ');
});
// 360 search result page → title + summary rows. Real target URLs sit in data-mdurl.
function parse360(html){
  const out=[];
  for(const block of String(html||'').split(/<li[^>]*class="[^"]*res-list[^"]*"[^>]*>/i).slice(1)){
    const end=block.indexOf('</li>'),b=end>=0?block.slice(0,end):block;
    const h3=b.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);if(!h3)continue;
    const tag=(b.match(/<h3[^>]*>[\s\S]*?<a[^>]*>/i)||[''])[0];
    const raw=(tag.match(/data-mdurl="([^"]+)"/i)||[])[1]||(tag.match(/href="([^"]+)"/i)||[])[1]||'';
    const url=decode(raw).trim(),title=decode(tidy(h3[1].replace(/<\/?em[^>]*>/gi,''))),desc=decode(tidy((b.match(/<p[^>]*class="[^"]*res-desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i)||[])[1]||'').replace(/<\/?em[^>]*>/gi,''));
    if(!/^https:\/\//i.test(url)||!title||!desc)continue;
    try{if(/(^|\.)so\.com$/i.test(new URL(url).hostname))continue}catch{continue}
    out.push({url,text:title+'：'+desc,name:title});
  }
  return out;
}
const safe=v=>{try{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||v.length>500)return '';u.hash='';return u.href}catch{return ''}};
const names={'马斯克':'Elon Musk','哈萨比斯':'Demis Hassabis','脑机接口':'brain computer interface','手写':'handwriting','衰老':'aging','寿命':'lifespan','长寿':'longevity','癌症':'cancer','癌':'cancer','药物':'drug discovery','神经':'neuron','辣椒':'capsaicin','薄荷':'menthol','触觉':'touch','诺奖':'Nobel prize','诺贝尔':'Nobel prize','灵芝':'Ganoderma','赤芝':'Ganoderma','大脑':'brain','脑岛':'insula','睡眠':'sleep','温度':'temperature','肠道':'gut'};
export function keywords(subject){
  const topic=subject.slice(0,240).replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d{8,}/g,' ').trim();
  const parts=topic.split(/[，。！？；\n]/u).map(v=>v.trim()).filter(x=>x.length>=3);
  const terms=[...new Set(Object.keys(names).filter(w=>topic.includes(w)))];
  const news=parts.length>=2&&parts.some(v=>v.length>=10)?parts.slice(0,3):[topic];
  const native=terms.length?terms.slice(0,3):[topic.replace(/为什么|怎么|如何|[，？。！]/g,' ').trim().split(/\s/).filter(Boolean).sort((a,b)=>b.length-a.length)[0]?.slice(0,22)];
  const science=[...new Set([...terms.map(k=>names[k]),...topic.match(/[a-z]{3,}[0-9]*/ig)||[]])].filter(x=>!['Elon Musk','Demis Hassabis','Nobel prize'].includes(x));
  return {news:news.filter(Boolean),native:native.filter(Boolean),science:science.slice(0,3)};
}
// Only fetch maintained public pages. URL values from prompts and search responses are never fetched.
const sources=[
 {when:/马斯克|Elon Musk/i,url:'https://www.weforum.org/podcasts/meet-the-leader/conversation-with-elon-musk-davos-2026',name:'世界经济论坛 · 达沃斯访谈',match:/left arm.{1,42}right arm/i},
 {when:/哈萨比斯|Hassabis|Isomorphic/i,url:'https://www.isomorphiclabs.com/',name:'Isomorphic Labs · 药物设计',match:/drug design engine.{0,58}predictive/i},
 {when:/辣椒素|薄荷醇|温度与触觉|TRPV1|TRPM8|辣椒.*薄荷/i,url:'https://www.nobelprize.org/prizes/medicine/2021/press-release/',name:'诺贝尔奖 · 2021 生理学或医学奖',match:/TRPV1/i,required:[/menthol/i,/TRPM8/i,/Piezo2/i,/capsaicin/i]}
];
async function original(doc,fetcher,headers,events,report){
  const t=Date.now();let code='NETWORK',row;
  try{
    const r=await fetcher(doc.url,{headers,signal:AbortSignal.timeout(9000),redirect:'error'});
    if(!r.ok)code='HTTP_'+r.status;
    else{
      const page=tidy((await r.text()).slice(0,2500000).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/ig,' '));
      const i=page.search(doc.match);
      if(i>=0&&(!doc.required||doc.required.every(x=>x.test(page)))){
        const text=page.slice(Math.max(0,i-17),i+88).split(' ').slice(0,19).join(' ');
        row={name:doc.name,url:doc.url,text,provider:'原站',type:'原页片段'};code='OK';
      }else code='NO_MATCH';
    }
  }catch(e){if(e.name==='TimeoutError')code='TIMEOUT'}
  const ev={provider:new URL(doc.url).hostname,code,count:row?1:0,ms:Date.now()-t};
  events.push(ev);report('search',ev);return row;
}
export async function research(subject,fetcher=fetch,report=()=>{},hint={}){

  const {news,native,science}=keywords(subject),events=[],refs=[],seen=new Set();
  function replace(list,items,rx){
    if(!Array.isArray(items))return;
    const valid=[...new Set(items.filter(x=>typeof x==='string'&&rx.test(x)&&!/@|https?:|\d{8}/i.test(x)))].slice(0,5);
    if(valid.length)list.splice(0,list.length,...valid);
  }
  replace(news,hint?.web,/^[\p{L}0-9 .,'，？！?（）-]{3,96}$/u);
  replace(native,hint?.terms,/^[\p{L}0-9 -]{2,24}$/u);
  replace(science,hint?.medical,/^[a-zA-Z][a-zA-Z0-9 -]{2,34}$/);
  const key=process.env.TAVILY_API_KEY?.trim();
  const headers={'User-Agent':'BitbothResearch/1.0 (https://bitboth.com/)'};
  const live=Promise.all(sources.filter(doc=>doc.when.test(subject)).map(doc=>original(doc,fetcher,headers,events,report)));
  async function run(provider,url,opts,parse,raw=false){
    const t=Date.now();let code='NETWORK',rows=[];
    try{
      let status=200,ok=true,body;
      if(provider==='360搜索'&&fetcher===fetch){
        try{body=await curlText(url,opts.headers||{},7800)}
        catch(e){
          if(e.code!=='ENOENT')throw e;
          const r=await fetcher(url,{...opts,signal:AbortSignal.timeout(7800),redirect:'follow'});
          status=r.status;ok=r.ok;body=await r.text();
        }
      }else{
        const r=await fetcher(url,{...opts,signal:AbortSignal.timeout(7800),redirect:opts.redirect||'error'});
        status=r.status;ok=r.ok;body=raw?await r.text():await r.json();
      }
      if(!ok)code='HTTP_'+status;
      else{
        const list=parse(raw?String(body).slice(0,900000):body);
        for(const row of list){
          const href=safe(row.url),text=tidy(row.text);
          if(!href||text.length<6)continue;
          const snippet=text.slice(0,170);
          rows.push({url:href,text:snippet,name:tidy(row.name||new URL(href).hostname).slice(0,35),type:provider==='EuropePMC'?'论文摘要':['360搜索','全网搜索','Tavily'].includes(provider)?'网页摘要':'检索摘要',provider});
        }
        code=rows.length?'OK':'EMPTY';
      }
    }catch(e){code=['TimeoutError','AbortError'].includes(e.name)?'TIMEOUT':e instanceof SyntaxError?'FORMAT':'NETWORK'}
    const entry={provider,code,ms:Date.now()-t,count:rows.length};events.push(entry);report('search',entry);
    return rows;
  }
  function merge(groups,limit=9){
    for(let i=0;i<8;i++)for(const group of groups){
      const r=group[i];if(!r||seen.has(r.url)||seen.has(r.text)||refs.length>=limit)continue;
      seen.add(r.url);seen.add(r.text);refs.push(r);
    }
  }
  const webQueries=[];
  const addQuery=q=>{q=String(q||'').trim();if(q.length>=2&&q.length<=96&&!webQueries.includes(q))webQueries.push(q)};
  const zh=q=>/[\u3400-\u9fff]/.test(q);
  // Chinese questions first, then the most specific science term, then the model's remaining ones.
  for(const q of news.filter(zh).slice(0,2))addQuery(q);
  if(science.length)addQuery(science[science.length-1]);
  for(const q of news.filter(x=>!zh(x))){if(webQueries.length>=4)break;addQuery(q)}
  for(const q of news){if(webQueries.length>=4)break;addQuery(q)}
  async function cached(provider,query,fn){
    const ck=provider+':'+query,hit=searchCache.get(ck);
    if(hit&&Date.now()-hit.at<600000){
      const entry={provider,code:'CACHED',count:hit.rows.length,ms:0};events.push(entry);report('search',entry);return hit.rows;
    }
    const rows=await fn();
    if(rows.length){if(searchCache.size>200)searchCache.delete(searchCache.keys().next().value);searchCache.set(ck,{at:Date.now(),rows})}
    return rows;
  }
  const aiKey=process.env.RAIBBIT_AI_KEY?.trim();
  const aiBase=(process.env.RAIBBIT_AI_BASE||'').replace(/\/+$/,'');
  const miniSearch=Boolean(aiKey&&/minimax/i.test(aiBase));
  let general=false;
  if(miniSearch){
    // MiniMax hosted web search (same key as the text model): real organic web results.
    const groups=[];
    for(const query of webQueries.slice(0,4)){
      const rows=await cached('全网搜索',query,()=>run('全网搜索',aiBase+'/coding_plan/search',{
        method:'POST',headers:{authorization:'Bearer '+aiKey,'content-type':'application/json'},
        body:JSON.stringify({q:query})},
        data=>(data.organic||[]).map(x=>({url:x.link,text:(x.title?x.title+'：':'')+(x.snippet||''),name:x.title||''}))));
      groups.push(rows);
    }
    merge(groups,6);
    general=refs.length>0;
  }
  if(!general&&key){
    merge(await Promise.all(news.slice(0,3).map(query=>cached('Tavily',query,()=>run('Tavily','https://api.tavily.com/search',{
      method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
      body:JSON.stringify({query,max_results:4,search_depth:'basic',include_answer:false,include_raw_content:false})},
      data=>(data.results||[]).map(x=>({url:x.url,text:x.content,name:x.title})))))),6);
    general=refs.length>0;
  }
  if(!general){
    if(!miniSearch&&!key)events.push({provider:'Tavily',code:'NOT_CONFIGURED',count:0,ms:0});
    // No search API key: 360's public result page as a best-effort fallback.
    const webHeaders={...headers,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36','Accept-Language':'zh-CN,zh;q=0.9,en;q=0.8','Accept':'text/html,application/xhtml+xml'};
    const stop=/^(the|and|for|with|from|quote|quotes|years?|what|how|why|all|about|that|this|are|is)$/;
    const relevant=(query,row)=>{
      const terms=String(query||'').toLowerCase().split(/[^a-z0-9\u3400-\u9fff]+/).filter(x=>x.length>=2&&!stop.test(x));
      if(!terms.length)return true;
      const hay=(row.name+' '+row.text).toLowerCase();
      return terms.some(t=>hay.includes(t));
    };
    const webGroups=[];
    for(const query of webQueries.slice(0,3)){
      const rows=await cached('360搜索',query,()=>run('360搜索','https://www.so.com/s?q='+encodeURIComponent(query),{headers:webHeaders,redirect:'follow'},parse360,true));
      webGroups.push(rows.filter(row=>relevant(query,row)));
      await new Promise(resolve=>setTimeout(resolve,220));
    }
    merge(webGroups,5);
  }
  const more=[];
  if(!general)for(const word of native.slice(0,2)){
    const host=/[\u3400-\u9fff]/.test(word)?'zh.wikipedia.org':'en.wikipedia.org';
    more.push(run('Wikipedia','https://'+host+'/w/api.php?'+new URLSearchParams({action:'query',list:'search',srsearch:word,srlimit:2,format:'json'}),{headers},
      data=>(data.query?.search||[]).filter(x=>tidy(x.title).toLowerCase().includes(word.toLowerCase())||word.length>4&&tidy(x.title).includes(word.slice(0,3))).map(x=>({name:x.title,url:'https://'+host+'/?curid='+Number(x.pageid),text:x.snippet}))));
  }
  if(science.length&&(!/马斯克|哈萨比斯/.test(subject)||science.length>1||hint?.medical?.length))more.push(run('EuropePMC','https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+new URLSearchParams({query:'('+science.map(x=>'TITLE_ABS:"'+x+'"').join(' AND ')+') AND HAS_ABSTRACT:Y',format:'json',resultType:'core',pageSize:4}),{headers},
    data=>(data.resultList?.result||[]).map(x=>({name:x.journalTitle||x.title,text:x.abstractText,url:x.doi?'https://doi.org/'+x.doi:'https://europepmc.org/article/'+encodeURIComponent(x.source)+'/'+encodeURIComponent(x.id)}))));
  merge(await Promise.all(more));
  for(const row of (await live).filter(Boolean)){
    const i=refs.findIndex(x=>x.url===row.url);if(i!==-1)refs.splice(i,1);
    refs.unshift(row);
  }
  refs.splice(10);
  return {refs,events,web:refs.length?'ok':events.some(x=>x.code==='EMPTY')?'empty':'unavailable'};
}
