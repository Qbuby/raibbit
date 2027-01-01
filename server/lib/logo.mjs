// Many uploaded logos are opaque exports (a mark on a white or coloured square). Pasting that
// onto a cover leaves a visible box, so the flat backdrop around the mark is removed first.
// Only backdrop that is connected to the image border is removed, so white details enclosed by
// the mark (text inside a badge, for example) survive.
import {createCanvas} from '@napi-rs/canvas';

const hasAlpha=px=>{for(let i=3;i<px.length;i+=4)if(px[i]<250)return true;return false};

export function stripBackdrop(img){
  const w=img.width,h=img.height,cv=createCanvas(w,h),ctx=cv.getContext('2d');
  ctx.drawImage(img,0,0);
  const id=ctx.getImageData(0,0,w,h),px=id.data;
  if(hasAlpha(px))return finish(cv,px,w,h,'alpha');
  // The backdrop colour is the median of the border pixels.
  const rs=[],gs=[],bs=[];
  const push=i=>{rs.push(px[i]);gs.push(px[i+1]);bs.push(px[i+2])};
  for(let x=0;x<w;x++){push(x*4);push(((h-1)*w+x)*4)}
  for(let y=0;y<h;y++){push(y*w*4);push((y*w+w-1)*4)}
  const med=a=>{a.sort((p,q)=>p-q);return a[a.length>>1]};
  const bg=[med(rs),med(gs),med(bs)];
  const dist=i=>Math.max(Math.abs(px[i]-bg[0]),Math.abs(px[i+1]-bg[1]),Math.abs(px[i+2]-bg[2]));
  const T=52,R=2,total=w*h;
  const near=new Uint8Array(total);
  for(let p=0;p<total;p++)if(dist(p*4)<T)near[p]=1;
  // Flood from the border through near-backdrop pixels.
  const mask=new Uint8Array(total),q=new Int32Array(total);let qt=0;
  const seed=p=>{if(near[p]&&!mask[p]){mask[p]=1;q[qt++]=p}};
  for(let x=0;x<w;x++){seed(x);seed((h-1)*w+x)}
  for(let y=0;y<h;y++){seed(y*w);seed(y*w+w-1)}
  for(let qh=0;qh<qt;qh++){
    const p=q[qh],x=p%w,y=(p-x)/w;
    if(x>0)seed(p-1);if(x<w-1)seed(p+1);if(y>0)seed(p-w);if(y<h-1)seed(p+w);
  }
  // A line-art mark (mostly backdrop) also shows backdrop through enclosed gaps, such as
  // between an animal's legs; remove those too. A solid badge keeps its white lettering.
  let cleared=0;
  for(let p=0;p<total;p++)if(mask[p])cleared++;
  const lineArt=cleared/total>=.5;
  if(lineArt)for(let p=0;p<total;p++)if(near[p]&&!mask[p]){mask[p]=1;cleared++}
  // Dilate the backdrop mask by R pixels so edge pixels can be found in one pass.
  const ring=new Uint8Array(total);
  for(let y=0;y<h;y++){
    let run=-1e9;
    for(let x=0;x<w;x++){if(mask[y*w+x])run=x;if(x-run<=R)ring[y*w+x]=1}
    run=1e9;
    for(let x=w-1;x>=0;x--){if(mask[y*w+x])run=x;if(run-x<=R)ring[y*w+x]=1}
  }
  for(let x=0;x<w;x++){
    let run=-1e9;
    for(let y=0;y<h;y++){const p=y*w+x;if(mask[p])run=y;if(y-run<=R)ring[p]=1}
    run=1e9;
    for(let y=h-1;y>=0;y--){const p=y*w+x;if(mask[p])run=y;if(run-y<=R)ring[p]=1}
  }
  let touched=0;
  for(let p=0;p<total;p++){
    const i=p*4;
    if(mask[p]){px[i+3]=0;touched++;continue}
    if(!ring[p])continue;
    // Anti-aliased edges mix mark and backdrop: turn that mix into partial opacity and
    // un-premultiply the colour so no light halo remains on dark covers.
    const a=Math.min(1,Math.max(0,(dist(i)-14)/(110-14)));
    if(a>=1)continue;
    for(let c=0;c<3;c++)px[i+c]=Math.max(0,Math.min(255,bg[c]+(px[i+c]-bg[c])/a));
    px[i+3]=Math.round(a*255);
  }
  // Nothing reachable from the border looked like backdrop: the image may be a photo or a
  // framed logo, so leave it untouched rather than punching holes in it.
  if(cleared<total*.02)return {canvas:(()=>{ctx.drawImage(img,0,0);return cv})(),mode:'none'};
  ctx.putImageData(id,0,0);
  return finish(cv,px,w,h,'stripped',{bg,share:+(cleared/total).toFixed(3)});
}
// Picks the calmest corner of a cover for the mark, so it never lands on the headline.
// Bottom-right is preferred when several corners are equally quiet.
export function pickCorner(img,{slotW=330,slotH=250,margin=56}={}){
  const w=img.width,h=img.height,sw=108,sh=Math.round(sw*h/w);
  const small=createCanvas(sw,sh);
  small.getContext('2d').drawImage(img,0,0,sw,sh);
  const px=small.getContext('2d').getImageData(0,0,sw,sh).data;
  const lum=new Float32Array(sw*sh),energy=new Float32Array(sw*sh);
  for(let p=0;p<sw*sh;p++)lum[p]=px[p*4]*.299+px[p*4+1]*.587+px[p*4+2]*.114;
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){
    const p=y*sw+x;
    energy[p]=(x<sw-1?Math.abs(lum[p]-lum[p+1]):0)+(y<sh-1?Math.abs(lum[p]-lum[p+sw]):0);
  }
  const bw=Math.ceil((slotW+margin)/w*sw),bh=Math.ceil((slotH+margin)/h*sh);
  // Bottom corners sit next to the subject and read as part of the poster; prefer them
  // unless they are clearly busier than a top corner.
  const weight={br:.6,bl:.9,tr:1,tl:1};
  const corners=[['br',1,1],['tl',0,0],['tr',1,0],['bl',0,1]].map(([name,cx,cy])=>{
    let sum=0,bright=0,n=0;
    const x0=cx?Math.max(0,sw-bw):0,y0=cy?Math.max(0,sh-bh):0;
    for(let y=y0;y<Math.min(sh,y0+bh);y++)for(let x=x0;x<Math.min(sw,x0+bw);x++){sum+=energy[y*sw+x];bright+=lum[y*sw+x];n++}
    return {name,score:(sum/n+(bright/n>175?40:0))*weight[name]};
  });
  corners.sort((a,b)=>a.score-b.score);
  return corners[0].name;
}
// Trim transparent margins so the mark, not its padding, decides how large it appears.
function finish(cv,px,w,h,mode,extra={}){
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(px[(y*w+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  if(x1<0||x1-x0+1>=w-4&&y1-y0+1>=h-4)return {canvas:cv,mode,trimmed:false,...extra};
  const pad=Math.max(2,Math.round(Math.max(x1-x0,y1-y0)*.03));
  x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(w-1,x1+pad);y1=Math.min(h-1,y1+pad);
  const out=createCanvas(x1-x0+1,y1-y0+1);
  out.getContext('2d').drawImage(cv,x0,y0,x1-x0+1,y1-y0+1,0,0,x1-x0+1,y1-y0+1);
  return {canvas:out,mode,trimmed:true,...extra};
}
