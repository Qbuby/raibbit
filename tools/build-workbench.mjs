// Build only the new workbench. Keep the deployed radar bundle untouched.
import {readFileSync as read, mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const dir=fileURLToPath(new URL('../',import.meta.url));
const asset=f=>join(dir,'src',f);
const source=f=>read(asset(f),'utf8');
const dev=process.argv.includes('--fixture');
const app=['film.js','workbench-app.js'].map(source).join('\n');
let html=source('workbench.html').replace('<!--WB_APP-->',()=>'<script>\n'+app+'\n</script>');
for(const [key,f] of Object.entries({LOGO:'bitboth-logo',LOGO_DARK:'bitboth-logo-dark',MARK:'bitboth-mark',MARK_DARK:'bitboth-mark-dark',FAVICON:'bitboth-favicon',PAY_QR:'pay-qr'})){
  const data=dev?'data:image/svg+xml;base64,'+read(asset('bitboth.svg')).toString('base64'):'data:image/png;base64,'+read(asset(f+'.png')).toString('base64');
  html=html.replaceAll('{{'+key+'}}',data);
}
if(!html.includes('studio-v1')||!html.includes('root.BitFilm'))throw Error('Missing studio module');
mkdirSync(join(dir,'dist'),{recursive:true});
writeFileSync(join(dir,'dist','workbench.html'),html);
if(dev)console.warn('Fixture for local tests only. Brand and payment PNGs replaced with placeholders.');
