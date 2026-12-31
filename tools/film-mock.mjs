// Isolated compatibility fixture. Never point a production account at it.
import {createServer} from 'node:http';
createServer(async(req,res)=>{
  const data=[];for await(const part of req)data.push(part);
  const {messages}=JSON.parse(Buffer.concat(data));
  const {draft,request,initial,scope,subject,count}=JSON.parse(messages[1].content);
  const answer=subject?subject.includes('排队')?{
    title:'排队为什么更快了？',
    slides:Array.from({length:count},(_,i)=>({
      head:['排队要多久？','窗口多了一个','快在哪儿？','两队一起走'][i],
      body:['早上，大家挤在一个窗口。','把排队的人分成两队。','两个窗口同时办，大家少等了一会儿。','办事的人手也增加了。'][i],
      kind:i?'flow':'contrast',a:'一个窗口',b:'两个窗口',ref:i?2:1
    }))}:{reply:'能提供出处吗？'}:initial?
    {reply:'已按材料编排',title:'排队为什么更快了？',edits:draft.slides.map((s,i)=>({index:i+1,head:['排队要多久？','先分两队','多开窗口','等候缩短'][i],body:['早上，大家挤在一个窗口。','先把队伍分开。','两个窗口同时办。','排队的人少等了一会儿。'][i],kind:i?'flow':'contrast',a:'一个窗口',b:'两个窗口',quote:draft.brief}))}:
    scope===2&&request.includes('第二幕')?{reply:'只调整第二幕标题',edits:[{index:2,head:'第二幕 · 信号怎么变？'}]}:{reply:'请指出需要修改的部分。'};
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)}}]}));
}).listen(48706,'127.0.0.1');
