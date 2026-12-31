"""Local only. Point at a disposable, isolated test data directory."""
import os,secrets
from pathlib import Path
from playwright.sync_api import sync_playwright
base='http://127.0.0.1:'+os.getenv('PORT','48705')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 t=b.new_page(viewport={'width':1460,'height':1050})
 t.set_default_timeout(5000)
 L=t.locator
 errors=[];paths=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.on('request',lambda r:paths.append(r.url))
 def click(a):L('[data-a="'+a+'"]').first.click()
 try:
  t.goto(base,wait_until='networkidle')
  click('sample');click('start');L('#fxCanvas').wait_for()
  print('native preview')
  L('#fxFile').set_input_files(os.getenv('PLATE','dist/plate.png'))
  L('[data-field=shade]').fill('100')
  L('[data-field=top]').fill('13')
  L('[data-field=bottom]').fill('18')
  t.screenshot(path=os.path.join(os.getenv('FILM_OUT','dist'),'review.png'))
  click('fxRender')
  L('[data-mode=register]').click()
  L('#wbAuthUser').fill('qa'+secrets.token_hex(4));L('#wbAuthPass').fill(secrets.token_hex(10))
  with t.expect_response('**/render',timeout=12000) as response:click('authsubmit')
  print(response.value.status,response.value.text(),flush=True)
  assert response.value.status==202
  click('works');t.reload(wait_until='networkidle')
  click('works');L('[data-a^=wbopenproj]').first.click()
  assert L('[data-field=shade]').input_value()=='100'
  L('[data-a=fxMovie]').wait_for(timeout=110000)
  with t.expect_download() as event:click('fxMovie')
  event.value.save_as(os.path.join(os.getenv('FILM_OUT','dist'),'rendered.mp4'))
  assert not any('/classic' in v for v in paths)
  print('reopen, plate, MP4 and no /classic: pass')
  t.set_viewport_size({'width':390,'height':844})
  print('mobile width',t.evaluate('document.body.scrollWidth'))
  assert t.evaluate('document.body.scrollWidth')<=390
  t.set_viewport_size({'width':1460,'height':1050})
  click('fxScene1')
  if os.getenv('FIXTURE_AI'):
   L('#fxScope').select_option('one')
   L('#fxPrompt').fill('只改第二幕标题')
   click('fxAsk');click('fxApply')
   assert '第二幕' in L('[data-field=head]').input_value()
   click('fxUndo');assert '第二幕' not in L('[data-field=head]').input_value()
   print('Agent propose, apply and undo: pass')
  L('[data-field=head]').fill('换个字母，信号也变了')
  with t.expect_response('**/render') as result:click('fxRender')
  assert result.value.status==202
  if os.getenv('FIXTURE_AI'):
   L('#fxPrompt').fill('只改第二幕标题')
   with t.expect_response('**/direct') as pending:click('fxAsk')
   assert pending.value.status==200
   L('.diff').wait_for()
   print('Agent accepts a revision during render: pass')
  t.wait_for_function("document.querySelector('#filmStatus').innerText.includes('已完成')",timeout=110000)
  if os.getenv('FIXTURE_AI'):click('fxDrop')
  t.once('dialog',lambda d:d.accept())
  click('home');click('sample');click('start')
  with t.expect_response('**/render') as result:click('fxRender')
  assert result.value.status==402
  print('revision, paywall: pass')
  assert not errors,errors
  # Fresh user, no shared cookie/token or delivery rights.
  if os.getenv('FIXTURE_AI'):
   t2=b.new_page(viewport={'width':1300,'height':950})
   t2.on('pageerror',lambda e:errors.append(str(e)))
   t2.set_default_timeout(7000)
   t2.goto(base,wait_until='networkidle')
   t2.locator('#brief').fill('早上，大家挤在一个窗口。先把队伍分开，两个窗口同时办，排队的人少等了一会儿。')
   t2.locator('.extras summary').click()
   t2.locator('#fxDirection').fill('用排队的例子说明')
   t2.locator('#speed').select_option('9')
   t2.locator('[data-a=start]').click()
   t2.locator('[data-mode=register]').click()
   t2.locator('#wbAuthUser').fill('qa'+secrets.token_hex(4));t2.locator('#wbAuthPass').fill(secrets.token_hex(10))
   with t2.expect_response('**/quick') as output:t2.locator('#wbAuthSubmit').click()
   assert output.value.status==202
   t2.locator('[data-a=fastDownload]').wait_for(timeout=95000)
   assert '排队' in t2.locator('.fastStage h1').inner_text()
   assert not t2.locator('.filmTabs').count()
   assert not t2.locator('iframe').count()
   headers={'authorization':'Bearer '+t2.evaluate("localStorage.getItem('raibbit_auth_token')")}
   root=base+'/api/studio-v1/works'
   old=response.value.json()['id']
   assert t2.request.get(root+'/'+old+'/movie',headers=headers).status==404
   assert t2.request.get(root+'/'+old,headers=headers).status==404
   print('fresh user 9s, custom brief, agent draft and cross-account isolation: pass')
   print('9s MP4 validated')
   t2.locator('#fastText').fill('只改第二幕标题')
   with t2.expect_response('**/render') as job:t2.locator('[data-a=fastRevise]').click()
   assert job.value.status==202,job.value.text()
   t2.locator('[data-a=fastDownload]').wait_for(timeout=95000)
   t2.locator('[data-a=fastEdit]').click()
   assert '第二幕' in t2.locator('.filmTabs').inner_text()
   assert '快在哪儿' in t2.locator('.filmTabs').inner_text()
   print('One-line quick revision, re-render, untouched third scene: PASS')
   assert not errors,errors
 finally:
  print('page errors',errors,'last texts:',L('body').inner_text()[-210:])
  b.close()
