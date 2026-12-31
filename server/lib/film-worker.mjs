import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {spawn,execFileSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {once} from 'node:events';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import '../../src/film.js';

const [dir,input,out]=process.argv.slice(2);
const d=JSON.parse(readFileSync(input,'utf8'));
const font=process.env.BITBOTH_FONT||fileURLToPath(new URL('../anim/kit/fonts/NotoSansSC-VF.ttf',import.meta.url));
if(existsSync(font))GlobalFonts.registerFromPath(font,'Bitboth SC');
else if(!GlobalFonts.families.some(x=>/CJK|PingFang|YaHei/.test(x.family)))throw Error('Missing CJK font');
const asset=async id=>id?loadImage(readFileSync(join(dir,id+'.png'))):null;
const bg=await asset(d.bg),logo=await asset(d.logo);
const canvas=createCanvas(1080,1920), seconds=d.slides.length*3, fps=30;
// Low-volume, pitched scene-change cues. No external samples.
const audio=d.sound?['-f','lavfi','-i','aevalsrc=0.048*sin(2*PI*440*t)*exp(-5*mod(t\\,3))+0.019*sin(2*PI*660*t)*exp(-3*mod(t\\,3)):s=48000:d='+seconds,'-c:a','aac','-b:a','128k']:[];
const ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1080x1920','-r','30','-i','pipe:0',...audio,'-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-threads','3','-movflags','+faststart',out],{stdio:['pipe','ignore','inherit']});
const close=once(ff,'close');
ff.stdin.on('error',()=>{});
try{
  for(let frame=0;frame<seconds*fps;frame++){
    BitFilm.draw(canvas,d,frame/fps,bg,logo);
    const data=canvas.data();
    await new Promise((ok,bad)=>ff.stdin.write(data,err=>err?bad(err):ok()));
    if(frame%30===0)console.log(Math.floor(frame*100/(seconds*fps)));
  }
  ff.stdin.end();
  if((await close)[0]!==0)throw Error('encoder failed');
}finally{if(ff.exitCode===null)ff.kill()}
const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',out],{timeout:12000})).streams[0];
if(meta.width!==1080||meta.height!==1920||meta.codec_name!=='h264'||+meta.nb_frames!==fps*seconds||Math.abs(+meta.duration-seconds)>.04)throw Error('Invalid MP4');
