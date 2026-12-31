// Browser preview and the server renderer share the same 1080 × 1920 design space.
(function(root) {
  const kinds = {digits:'千岁设问',clocks:'同步时钟',screen:'药物筛选',risk:'假设计算',flow:'过程',contrast:'对照',focus:'关键词',metric:'数字',pen:'手写轨迹',wave:'运动信号',decode:'识别字母',typing:'输入速度'};
  const demo = {
    source:'Willett 等，Nature 593，249–254（2021）',
    url:'https://doi.org/10.1038/s41586-021-03506-2',
    brief:'一名手部瘫痪的参与者想象自己握着笔，尝试手写字母。植入的电极记录运动皮层活动。尝试写不同字母时，神经活动模式不同。神经网络从这些信号中辨认字母，实时转成文字。他每分钟输入90个字符，在线原始准确率94.1%。仅一名参与者，任务是尝试书写，不能据此推断可以任意读心。',
    title:'手握不住笔，电脑怎么认出他的“笔迹”？',
    top:13,bottom:16,fit:'cover',tone:'paper',shade:82,sound:true,
    slides:[
      {head:'手握不住笔，\n电脑怎么认出字？',body:'手部瘫痪后，他想象自己握着笔，试着写下一个 a。',kind:'pen',a:'试着写 a',b:'',quote:'一名手部瘫痪的参与者想象自己握着笔'},
      {head:'写 a 和写 b，\n大脑也有“笔迹”。',body:'植入的电极记下了运动皮层的信号。换个字母，信号的节奏也跟着变。',kind:'wave',a:'写 a',b:'写 b',quote:'尝试写不同字母时，神经活动模式不同'},
      {head:'电脑学会了\n看信号认字。',body:'把每个字母和对应的信号配对练习。电脑学的是辨认写字动作，离读心还远。',kind:'decode',a:'运动信号',b:'字母 a',quote:'神经网络从这些信号中辨认字母'},
      {head:'键盘歇了，\n速度和准头呢？',body:'这是一名参与者的成绩。没开自动纠错，字符识别准确率已达 94.1%。',kind:'typing',a:'90',b:'字符 / 分钟',quote:'他每分钟输入90个字符，在线原始准确率94.1%'}
    ]
  };
  function example(seconds) {
    const d=structuredClone(demo);
    if(seconds===9){
      d.slides.splice(2,1);
      Object.assign(d.slides[1],{body:'电极记录运动皮层的信号，算法从不同的信号里认出不同的字母。',quote:'神经网络从这些信号中辨认字母'});
    }
    return d;
  }
  const clamp=x=>Math.min(1,Math.max(0,x));
  function draw(canvas,d,time,bg,logo) {
    const c=canvas.getContext('2d'), n=d.slides.length;
    const t=Math.max(0,Math.min(time,n*3-.001)), i=Math.floor(t/3), s=d.slides[i];
    const q=t-i*3, p=1-(1-clamp(q/1.95))**3;
    c.save(); c.scale(canvas.width/1080,canvas.height/1920);
    const dark=d.tone==='night', ink=dark?'#fcf5dd':'#133e35', paper=dark?'#0b282a':'#faf5e7', rust=dark?'#ffac70':'#af4029';
    const dim=dark?'#b2c9c0':'#476156', rule=dark?'#47635e':'#b8bda9';
    const ivory='#fffbef', gold='#ffbf69', mint='#80e0bd', pine='#092e2b';
    function box(x,y,w,h,r,color) {c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()}
    function line(x,y,X,Y,col,width=2) {c.strokeStyle=col;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.stroke()}
    function dot(x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
    function font(z,w=600) { c.font=w+' '+z+'px "Bitboth SC","Noto Sans CJK SC","PingFang SC","Microsoft YaHei","Noto Sans CJK JP",sans-serif' }
    function label(v,x,y,z,col,max=900,align='left',w=600) {
      font(z,w);c.fillStyle=col;c.textAlign=align;c.textBaseline='middle';
      c.fillText(String(v),x,y,max);
    }
    // Wrap on measured widths. Preserve explicit line breaks, forbid hanging punctuation.
    function lines(v,width,size,weight){
      font(size,weight);
      const result=[];
      for(const para of String(v).split('\n')){
        let row='';
        for(const ch of Array.from(para)){
          if(row && c.measureText(row+ch).width>width){
            if(/[，。？！、；：”）]/.test(ch)||/[“（]$/.test(row)){
              const a=Array.from(row),last=a.pop(); if(a.length)result.push(a.join(''));row=last;
            } else {result.push(row);row=''}
          }
          row+=ch;
        }
        if(row)result.push(row);
      }
      return result;
    }
    function para(v,x,middle,maxZ,width,h,col,w,rows){
      let z=maxZ,arr;
      do {arr=lines(v,width,z,w);if(arr.length<=rows && arr.length*z*1.32<=h)break; z-=2}while(z>22);
      if(arr.length*z*1.32>h+2)throw Error('文字超出底板，请缩短或减少留白');
      arr.forEach((a,k)=>label(a,x,middle+(k-(arr.length-1)/2)*z*1.32,z,col,width,'left',w));
    }
    box(0,0,1080,1920,0,paper);
    let top=d.top*19.2, end=1920-d.bottom*19.2, span=end-top;
    if(bg){
      let scale=Math[d.fit==='contain'?'min':'max'](1080/bg.width,1920/bg.height);
      c.drawImage(bg,(1080-bg.width*scale)/2,(1920-bg.height*scale)/2,bg.width*scale,bg.height*scale);
      c.save();c.globalAlpha=d.shade/100;box(52,top-12,976,span+24,20,paper);c.restore();
    } else {
      for(const x of [36,1044])line(x,38,x,1882,rule);
      for(const y of [38,1882])line(36,y,1044,y,rule);
      if(!logo){
        for(let j=0;j<3;j++){c.strokeStyle=ink;c.lineWidth=6;c.beginPath();c.ellipse(122,146,45-j*11,32-j*8,0,Math.PI*.86,Math.PI*2.14);c.stroke()}
        line(122,142,112,178,ink,6);line(122,142,132,178,ink,6);
        label('孢子AI',192,140,45,ink);
      }
      label('BITBOTH    /    图解笔记',984,143,30,dim,445,'right',500);
      line(84,209,996,209,ink,3);
      label('BITBOTH',88,1793,30,dim);
      for(let k=0;k<n;k++)box(637+k*(350/n),1790,350/n-13,7,3,k<=i?rust:rule);
    }
    if(logo){const k=Math.min(245/logo.width,105/logo.height);c.drawImage(logo,85,87,logo.width*k,logo.height*k)}
    const Y=top+span*.273, H=span*.405;
    para(s.head,90,top+.131*span,92,892,.245*span,ink,800,2);
    c.save();c.translate(78,Y);c.scale(924/924,H/560);
    const g=c.createLinearGradient(0,0,924,560);g.addColorStop(0,'#174e45');g.addColorStop(1,'#062523');
    box(0,0,924,560,32,g);
    for(let x=60;x<910;x+=40)for(let y=113;y<487;y+=40)dot(x,y,1.9,'#ffffff23');
    label('0'+(i+1)+'   /   0'+n,45,55,27,mint,180,'left',500);
    label(kinds[s.kind]+'  ·  示意',878,55,26,'#c0ded3',450,'right',400);
    function signal(x,y,len,phase,frac,col){
      c.lineCap='round';
      for(let k=0;k<len;k+=11){
        const u=k/len;
        const height=7+Math.pow(Math.sin(u*9+phase),4)*55+Math.sin(k*7+phase)*6;
        line(x+k,y-height,x+k,y+height,u<=frac?col:'#55736b',5);
      }
    }
    function arrow(x,y,width){
      line(x,y,x+width,y,'#a0c5af',4);
      for(const dir of [-1,1])line(x+width-18,y+dir*13,x+width,y,'#a0c5af',4);
      dot(x+width*clamp((q-.4)/1.1),y,8,gold);
    }
    if(s.kind==='digits'){
      // A mechanical counter stops at a question, never a claimed lifespan.
      const slots='1000';
      for(let j=0;j<4;j++){
        const x=69+j*156, y=126;
        box(x,y,142,215,16,'#ffffff16');
        const u=clamp((q-.08*j)/1.1);
        c.save();c.beginPath();c.rect(x,y,142,215);c.clip();
        const dy=Math.sin(u*Math.PI)*(1-u)*295;
        for(let k=0;k<3;k++)label(k===0?slots[j]:(j+3*k)%10,x+71,221+dy-k*165,147,ivory,133,'center',800);
        c.restore();
        line(x,y+108,x+142,y+108,'#0f312d77',3);
      }
      label('岁？',772,238,95,gold,190,'center');
      label('从哪一步，跳到了这个数字？',462,436,44,mint,800,'center');
    }else if(s.kind==='clocks'){
      line(282,241,642,241,'#93c0aa',3);
      dot(314+296*((q/1.5)%1),241,8,ivory);
      for(let j=0;j<2;j++){
        const x=256+412*j,y=241,r=141,col=j?gold:mint;
        dot(x,y,r+5,col);dot(x,y,r,pine);
        for(let k=0;k<60;k++){
          const a=k*Math.PI/30,rr=k%5?126:110;
          line(x+rr*Math.cos(a),y+rr*Math.sin(a),x+131*Math.cos(a),y+131*Math.sin(a),col,k%5?2:5);
        }
        c.lineCap='round';
        for(const [l,a] of [[66,2.55+q*.21],[96,-1.3+q*2.52]])line(x,y,x+l*Math.cos(a),y+l*Math.sin(a),ivory,9);
        dot(x,y,11,col);label(j?s.b:s.a,x,457,42,col,310,'center');
      }
      label('?',462,169,52,ivory,75,'center');
    }else if(s.kind==='screen'){
      for(let j=0;j<12;j++){
        const x=114+(j%4)*94,y=141+Math.floor(j/4)*94;
        c.save();c.translate(x,y);c.rotate(-.75);
        c.globalAlpha=j===6?1:1-p*.67;
        box(-34,-16,68,32,16,j===6?gold:mint);box(-33,-15,33,30,15,ivory);c.restore();
      }
      line(68+351*p,96,68+351*p,377,gold,4);
      arrow(467,233,111);
      box(625,132,226,207,25,ivory);
      label('?',738,225,135,pine,131,'center',800);
      label(s.a,255,453,46,mint,405,'center');label(s.b,738,453,46,gold,326,'center');
    }else if(s.kind==='risk'){
      // E[T] = 1 / p for a constant annual hazard in discrete time.
      label('假设每年死亡风险固定',462,146,44,ivory,790,'center');
      label('1  ÷  0.01%',462,256,94,mint,760,'center');
      line(136,339,136+652*p,339,gold,6);
      label(s.b,462,429,66,gold,775,'center');
    }else if(s.kind==='pen'){
      const path=[];
      for(const [x0,y0,x1,y1,x2,y2,x3,y3] of [[559,248,512,111,343,168,338,311],[338,311,328,471,506,378,557,185],[557,185,513,409,541,429,656,339]]){
        for(let j=0;j<=100;j++){const a=j/100,b=1-a;path.push([x0*b**3+3*x1*b*b*a+3*x2*b*a*a+x3*a**3,y0*b**3+3*y1*b*b*a+3*y2*b*a*a+y3*a**3])}
      }
      for(const y of [177,285,394])line(95,y,829,y,'#ffffff36');
      const stop=Math.round((path.length-1)*(.24+.76*clamp(q/2.2)));
      c.lineCap='round';
      for(let j=1;j<path.length;j++)line(...path[j-1],...path[j],j<=stop?gold:'#fff4dc50',j<=stop?20:5);
      dot(...path[stop],27,'#ffce8144');dot(...path[stop],11,ivory);
      label(s.a,462,480,38,ivory,760,'center');
    }else if(s.kind==='wave'){
      for(let j=0;j<2;j++){
        label(j?s.b:s.a,136,192+180*j,50,j?gold:mint,166,'center');
        signal(250,192+180*j,596,j*1.67,.09+q/2.7,j?gold:mint);
      }
      line(260+574*clamp(q/2.7),101,260+574*clamp(q/2.7),469,ivory,3);
    }else if(s.kind==='decode'){
      signal(76,265,325,0,p,mint);arrow(446,265,137);
      box(645,136,191,237,24,p>.85?ivory:'#ffffff25');
      label(p>.85?'a':'?',740,236,171,p>.85?pine:mint,151,'center',800);
      label(s.a,239,445,40,mint,358,'center');label(s.b,740,445,40,ivory,310,'center');
    }else if(['metric','typing'].includes(s.kind)){
      label(s.a,462,236,224,gold,770,'center',800);label(s.b,462,416,52,ivory,774,'center');
      if(s.kind==='typing'){
        for(let k=0;k<15;k++)box(128+45*k,482,31,10,5,k<=Math.floor(14*q/2.6)?mint:'#ffffff33');
      }else{box(127,487,670,7,3,'#ffffff33');box(127,487,1+669*q/3,7,3,mint)}
    }else if(s.kind==='contrast'){
      for(let k=0;k<2;k++){
        const x=242+440*k, color=k?gold:mint;
        c.beginPath();c.strokeStyle=color;c.lineWidth=6;c.arc(x,282,190,-1.57,-1.57+6.28*(.4+.6*p));c.stroke();
        label(k?s.b:s.a,x,283,56,color,338,'center');
      }
    }else if(s.kind==='focus'){
      label(s.a,462,232,102,ivory,795,'center',800);
      line(132,332,132+660*p,332,gold,8);
      label(s.b,462,410,46,mint,740,'center');
    }else{
      for(const x of [220,704])box(x-171,181,342,205,24,x===220?mint:gold);
      label(s.a,220,278,53,pine,306,'center');arrow(407,281,110);label(s.b,704,278,53,pine,306,'center');
    }
    c.restore();
    box(88,top+span*.724,72,8,2,rust);
    para(s.body,88,top+.823*span,50,894,.187*span,ink,500,4);
    line(88,top+.938*span,984,top+.938*span,rule);
    label(s.credit||d.source,88,top+.971*span,29,dim,876,'left',500);
    c.restore();
  }
  root.BitFilm={example,draw,kinds};
})(globalThis);
