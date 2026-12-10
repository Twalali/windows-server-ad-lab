from playwright.sync_api import sync_playwright
import sys
res=[]
def ok(name,cond,extra=''):
    res.append((name,bool(cond)))
    if not cond: print('FAIL:',name,extra)
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1280,'height':760})
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','index.html'))+''); pg.wait_for_timeout(300)
    ev=lambda js: pg.evaluate(js)
    user=lambda sam: ev(f"(()=>{{const u=Lab.dir.resolve('{sam}');return u?{{en:u.enabled,c:u.container,name:u.name}}:null}})()")
    def dlg(): return pg.locator('.dlg').count()>0
    def btn(txt,scope='.dlg'): pg.locator(f"{scope} .btn:text-is('{txt}')").first.click()
    # ---------- ADUC ----------
    ev("Lab.wm.closeAll(); Lab.apps.aduc()"); pg.wait_for_timeout(150)
    pg.click(".tn:has-text('IT')"); pg.wait_for_timeout(80)
    row=pg.locator(".listpane tbody tr:has-text('Divine Irakoze')")
    # context menu items with REAL clicks
    row.click(button='right'); pg.click(".ctx button:text-is('Disable account')"); pg.wait_for_timeout(80)
    ok('ctx: Disable account', user('direakoze') is None and ev("Lab.dir.resolve('dirakoze').enabled===false"))
    pg.locator(".listpane tbody tr:has-text('Divine Irakoze')").click(button='right'); pg.click(".ctx button:text-is('Enable account')"); pg.wait_for_timeout(80)
    ok('ctx: Enable account', ev("Lab.dir.resolve('dirakoze').enabled===true"))
    pg.locator(".listpane tbody tr:has-text('Divine Irakoze')").click(button='right'); pg.click(".ctx button:text-is('Properties')")
    ok('ctx: Properties opens', dlg()); 
    for tab in ['Organization','Account','Member Of','General']:
        pg.click(f".dlg .tabs button:text-is('{tab}')")
    ok('props: tabs switch', pg.locator('.dlg .tabpane.on').count()==1)
    btn('Cancel'); pg.wait_for_timeout(50); ok('props: Cancel closes', not dlg())
    pg.locator(".listpane tbody tr:has-text('Divine Irakoze')").click(button='right'); pg.click(".ctx button:text-is('Reset password...')")
    ok('ctx: Reset password opens', 'Reset Password' in pg.locator('.dlg-title').inner_text())
    pw=pg.locator('.dlg input[type=password]'); pw.nth(0).fill('Brand#New7pw'); pw.nth(1).fill('Brand#New7pw'); btn('OK'); pg.wait_for_timeout(80)
    ok('reset password applied', ev("Lab.dir.resolve('dirakoze').password==='Brand#New7pw'"))
    btn('OK'); pg.wait_for_timeout(50)
    pg.locator(".listpane tbody tr:has-text('Divine Irakoze')").click(button='right'); pg.click(".ctx button:text-is('Move...')")
    pg.click(".dlg .listbox .row:has-text('Workstations')"); btn('OK'); pg.wait_for_timeout(80)
    ok('ctx: Move works', (user('dirakoze') or {}).get('c','').startswith('OU=Workstations'))
    # move back via toolbar
    pg.click(".tn:has-text('Workstations')"); pg.locator(".listpane tbody tr:has-text('Divine Irakoze')").click()
    pg.click(".tools .tb:has-text('Move...')"); pg.click(".dlg .listbox .row:has-text('IT')"); btn('OK'); pg.wait_for_timeout(80)
    ok('toolbar: Move works', (user('dirakoze') or {}).get('c','').startswith('OU=IT'))
    # right-click blank area -> New user
    pg.click(".tn:has-text('IT')"); pg.wait_for_timeout(50)
    box=pg.locator('.listpane').bounding_box(); pg.mouse.click(box['x']+box['width']-40, box['y']+box['height']-40, button='right')
    pg.click(".ctx button:text-is('New user...')"); ok('ctx blank: New user opens', dlg())
    inp=pg.locator('.dlg input[type=text]'); inp.nth(0).fill('Audit'); inp.nth(1).fill('Tester')
    pw=pg.locator('.dlg input[type=password]'); pw.nth(0).fill('Zz!Kx7901Qw'); pw.nth(1).fill('Zz!Kx7901Qw'); btn('Create'); pg.wait_for_timeout(80)
    ok('New user created', user('atester'))
    # error path: duplicate
    pg.click(".tools .tb:has-text('New user')"); inp=pg.locator('.dlg input[type=text]'); inp.nth(0).fill('Audit'); inp.nth(1).fill('Tester')
    pw=pg.locator('.dlg input[type=password]'); pw.nth(0).fill('Zz!Kx7901Qw'); pw.nth(1).fill('Zz!Kx7901Qw'); btn('Create')
    ok('dup user shows inline error, dialog stays', dlg() and 'already exists' in pg.locator('.dlg-err').inner_text()); btn('Cancel')
    # New group / computer / OU via toolbar
    pg.click(".tools .tb:has-text('New group')"); pg.locator('.dlg input[type=text]').nth(0).fill('Audit-Group'); btn('Create'); pg.wait_for_timeout(60)
    ok('New group created', ev("!!Lab.dir.resolve('Audit-Group')"))
    pg.click(".tools .tb:has-text('New computer')"); pg.locator('.dlg input[type=text]').nth(0).fill('AUD-PC1'); btn('Create'); pg.wait_for_timeout(60)
    ok('New computer created', ev("!!Lab.dir.resolve('AUD-PC1')"))
    pg.click(".tools .tb:has-text('New OU')"); pg.locator('.dlg input[type=text]').nth(0).fill('AuditOU'); btn('Create'); pg.wait_for_timeout(60)
    ok('New OU created under IT', ev("Lab.dir.data.ous.some(o=>o.dn==='OU=AuditOU,OU=IT,DC=corp,DC=local')"))
    # group membership via properties Members tab
    pg.click(".tn:text-is('IT')"); pg.locator(".listpane tbody tr:has-text('Audit-Group')").dblclick(); pg.wait_for_timeout(80)
    pg.click(".dlg .tabs button:text-is('Members')"); pg.click(".dlg .tabpane.on .btn:text-is('Add...')")
    pg.locator('.dlg').last.locator('input[type=text]').fill('atester'); pg.wait_for_timeout(80)
    pg.locator('.dlg').last.locator('.listbox .row').first.click(); pg.locator('.dlg').last.locator('.btn:text-is("OK")').click(); pg.wait_for_timeout(80)
    ok('group Add member works', ev("Lab.dir.membersOf(Lab.dir.resolve('Audit-Group')).length===1"))
    pg.locator('.dlg').first.locator('.tabpane.on .listbox .row').first.click(); pg.locator('.dlg').first.locator('.tabpane.on .btn:text-is("Remove")').click(); pg.wait_for_timeout(60)
    ok('group Remove member works', ev("Lab.dir.membersOf(Lab.dir.resolve('Audit-Group')).length===0"))
    pg.locator('.dlg .btn:text-is("Apply")').click(); pg.locator('.dlg .btn:text-is("OK")').click(); pg.wait_for_timeout(50)
    ok('props Apply+OK close', not dlg())
    # delete via context menu with confirm
    pg.click(".tn:text-is('IT')"); pg.locator(".listpane tbody tr:has-text('Audit-Group')").click(button='right'); pg.click(".ctx button:text-is('Delete')"); btn('Yes'); pg.wait_for_timeout(60)
    ok('ctx: Delete works', ev("!Lab.dir.resolve('Audit-Group')"))
    # delete key
    pg.click(".tn:has-text('IT')"); pg.locator(".listpane tbody tr:has-text('Audit Tester')").click(); pg.locator('.listpane').press('Delete'); btn('Yes'); pg.wait_for_timeout(60)
    ok('Delete key works', not user('atester'))
    # protected OU delete message, then unprotect and delete
    pg.click(".tn:has-text('IT')"); pg.locator(".listpane tbody tr:has-text('AuditOU')").click(); pg.click(".tools .tb:has-text('Delete')"); btn('Yes'); pg.wait_for_timeout(60)
    ok('protected OU delete blocked with message', 'protected' in pg.locator('.dlg').last.inner_text()); btn('OK')
    pg.locator(".listpane tbody tr:has-text('AuditOU')").dblclick(); pg.wait_for_timeout(50)
    ok('dblclick OU navigates into it', 'AuditOU' in pg.locator('.statusbar').inner_text())
    # multi-select with ctrl and shift
    pg.click(".tn:has-text('Sales')"); rows=pg.locator('.listpane tbody tr'); rows.nth(0).click(); rows.nth(2).click(modifiers=['Shift'])
    ok('shift-select range', pg.locator('.listpane tbody tr.sel').count()==3)
    rows.nth(4).click(modifiers=['Control']); ok('ctrl-select adds', pg.locator('.listpane tbody tr.sel').count()==4)
    # search
    pg.fill(".tools input[type=search]",'PC-02'); pg.wait_for_timeout(80)
    ok('search across domain', pg.locator('.listpane tbody tr').count()>=9); pg.fill(".tools input[type=search]",'')
    # tree toggle
    pg.click(".tn:has-text('corp.local') .tg"); pg.wait_for_timeout(50); ok('tree collapse', pg.locator('.tn').count()==1)
    pg.click(".tn:has-text('corp.local') .tg"); ok('tree expand', pg.locator('.tn').count()>3)
    # computers: enable/disable/props from context menu
    pg.click(".tn:has-text('Computers')"); pg.locator(".listpane tbody tr:has-text('PC-003')").click(button='right'); pg.click(".ctx button:text-is('Disable account')"); pg.wait_for_timeout(60)
    ok('ctx: disable computer', ev("Lab.dir.resolve('PC-003').enabled===false"))
    pg.locator(".listpane tbody tr:has-text('PC-003')").click(button='right'); pg.click(".ctx button:text-is('Enable account')")
    pg.locator(".listpane tbody tr:has-text('PC-003')").click(button='right'); pg.click(".ctx button:text-is('Properties')"); ok('computer properties opens', 'PC-003' in pg.locator('.dlg-title').inner_text()); btn('Cancel')
    pg.click(".tools .tb:has-text('Refresh')")
    # ---------- Server Manager ----------
    ev("Lab.wm.closeAll(); Lab.apps.servermanager()"); pg.wait_for_timeout(120)
    for nav in ['Local Server','AD DS','DNS','DHCP','Dashboard']:
        pg.click(f".sm-nav button:text-is('{nav}')")
    ok('SM nav pages', True)
    pg.click(".sm-head .btn:text-is('Tools')"); pg.click(".ctx button:text-is('Windows PowerShell')"); pg.wait_for_timeout(100)
    ok('SM Tools menu opens PowerShell', ev("[...Lab.wm.wins.keys()].some(k=>k.startsWith('ps'))"))
    pg.click(".sm-head .btn:text-is('Tools')") if pg.locator('.sm-head').count() else None
    # ---------- Lab Network ----------
    ev("Lab.wm.closeAll(); Lab.apps.network()"); pg.wait_for_timeout(100)
    pg.click(".pc:has-text('PC-012')"); ok('offline PC buttons disabled', pg.locator(".net-right .btn:text-is('Open Command Prompt')").is_disabled())
    pg.click(".net-right .btn:text-is('Power on')"); pg.wait_for_timeout(60); ok('Power on works', ev("Lab.dir.machineByName('PC-012').online"))
    pg.click(".net-right .btn:text-is('Sign in...')"); pg.fill('.dlg input[type=text]','.\\labadmin'); pg.fill('.dlg input[type=password]','Local#Admin1'); btn('Sign in'); pg.wait_for_timeout(150)
    ok('sign in opens session window', pg.locator('.win-name:text("PC-012")').count()>=1 and ev("Lab.dir.machineByName('PC-012').loggedOn")=='labadmin')
    pg.click(".session .btn:text-is('Command Prompt')"); pg.wait_for_timeout(120); ok('open CMD from session', ev("[...Lab.wm.wins.keys()].some(k=>k.startsWith('cmd'))"))
    pg.click(".net-right .btn:text-is('Power off')") if False else None
    ev("Lab.wm.closeAll(); Lab.apps.network()"); pg.wait_for_timeout(100); pg.click(".pc:has-text('DC01')"); pg.click(".net-right .btn:text-is('Power off')"); ok('DC power-off refused', 'must stay on' in pg.locator('.dlg').inner_text()); btn('OK')
    # ---------- Terminal ----------
    ev("Lab.wm.closeAll(); Lab.apps.terminal(Lab.dir.dcMachine(),'cmd')"); pg.wait_for_timeout(100)
    pg.keyboard.type('hostname'); pg.keyboard.press('Enter'); pg.keyboard.type('ipcon'); pg.keyboard.press('Tab'); pg.wait_for_timeout(30)
    ok('Tab completion', pg.locator('.term-row input').input_value().startswith('ipconfig'))
    pg.keyboard.press('Enter'); pg.keyboard.press('ArrowUp'); ok('history Up', pg.locator('.term-row input').input_value().strip()=='ipconfig'); pg.fill('.term-row input','')
    pg.keyboard.type('powershell'); pg.keyboard.press('Enter'); pg.keyboard.type('Get-ADUser -Fi'); pg.keyboard.press('Tab')
    ok('param Tab completion', '-Filter' in pg.locator('.term-row input').input_value()); pg.fill('.term-row input','')
    pg.keyboard.type('ping PC-003'); pg.keyboard.press('Enter'); pg.wait_for_timeout(3000)
    ok('ping prints replies', 'Reply from' in pg.locator('.term').inner_text())
    pg.keyboard.press('Control+l'); ok('Ctrl+L clears', pg.locator('.term .ln').count()<=1)
    pg.keyboard.type('exit'); pg.keyboard.press('Enter'); pg.keyboard.type('exit'); pg.keyboard.press('Enter'); pg.wait_for_timeout(80)
    ok('exit twice closes window', ev("![...Lab.wm.wins.keys()].some(k=>k.startsWith('cmd'))"))
    # ---------- shell: window controls / start menu ----------
    ev("Lab.wm.closeAll()"); pg.click('#start-btn'); ok('start menu opens', pg.locator('#start-menu.on').count()==1)
    pg.click("#start-menu button:has-text('Server Manager')"); pg.wait_for_timeout(80); ok('start: Server Manager', pg.locator('.win').count()==1)
    pg.click('.wb-min'); ok('minimize', pg.locator('.win.min').count()==1); pg.click('.tb-btn'); ok('taskbar restores', pg.locator('.win.min').count()==0)
    pg.click('.wb-max'); ok('maximize', pg.locator('.win.max').count()==1); pg.click('.wb-max')
    tb=pg.locator('.win-title').bounding_box(); x0=pg.locator('.win').bounding_box()['x']
    pg.mouse.move(tb['x']+200,tb['y']+10); pg.mouse.down(); pg.mouse.move(tb['x']+320,tb['y']+60,steps=5); pg.mouse.up()
    ok('window drag', abs(pg.locator('.win').bounding_box()['x']-x0)>60)
    pg.click('.wb-x'); ok('close', pg.locator('.win').count()==0)
    pg.click('.dicon:has-text("Command Prompt")'); pg.wait_for_timeout(80); ok('desktop icon single-click opens', pg.locator('.win').count()==1)
    pg.click('#start-btn'); pg.click("#start-menu button:has-text('Reset lab')"); btn('Reset'); pg.wait_for_timeout(150)
    ok('Reset lab restores data', ev("Lab.dir.data.users.length===23") and pg.locator('.win').count()==1)
    pg.click('#start-btn'); pg.click("#start-menu button:has-text('About')"); ok('About dialog', dlg()); btn('OK')

    # ---------- v2: sign-in, lockout, join, events, recycle bin, policy, lab builder ----------
    ev("Lab.wm.closeAll(); Lab.apps.network()"); pg.wait_for_timeout(100)
    pg.click(".pc:has-text('PC-025')"); pg.click(".net-right .btn:text-is('Sign in...')")
    pg.fill('.dlg input[type=text]','CORP\\aniyonkuru'); pg.fill('.dlg input[type=password]','wrong'); btn('Sign in')
    ok('bad password shows Windows message', 'user name or password is incorrect' in pg.locator('.dlg-err').inner_text())
    for i in range(4):
        pg.fill('.dlg input[type=password]','wrong'); btn('Sign in')
    pg.fill('.dlg input[type=password]','Welcome@2026'); btn('Sign in')
    ok('locked account refuses even right password', 'locked out' in pg.locator('.dlg-err').inner_text() and ev("Lab.dir.resolve('aniyonkuru').locked"))
    btn('Cancel')
    ev("Lab.dir.update(Lab.dir.resolve('aniyonkuru'),{locked:false})")
    pg.click(".net-right .btn:text-is('Sign in...')"); pg.fill('.dlg input[type=text]','CORP\\aniyonkuru'); pg.fill('.dlg input[type=password]','Welcome@2026'); btn('Sign in'); pg.wait_for_timeout(150)
    ok('domain sign-in works after unlock', ev("Lab.dir.machineByName('PC-025').loggedOn")=='aniyonkuru')
    pg.click(".session .btn:text-is('Sign out')"); pg.wait_for_timeout(100); ok('sign out closes session', ev("Lab.dir.machineByName('PC-025').loggedOn") is None)
    # expired password forces a change
    ev("Lab.wm.closeAll(); Lab.apps.signIn(Lab.dir.machineByName('PC-026'))"); pg.wait_for_timeout(100)
    pg.fill('.dlg input[type=text]','gniyonzima'); pg.fill('.dlg input[type=password]','Welcome@2026'); btn('Sign in'); pg.wait_for_timeout(100)
    ok('expired password opens change dialog', 'Change password' in pg.locator('.dlg-title').last.inner_text())
    pw=pg.locator('.dlg input[type=password]'); pw.nth(0).fill('Fresh#Start88'); pw.nth(1).fill('Fresh#Start88'); btn('OK'); pg.wait_for_timeout(150)
    ok('password change then signed in', ev("Lab.dir.machineByName('PC-026').loggedOn")=='gniyonzima')
    # Lab Builder: add PC, join domain from the PC
    ev("Lab.wm.closeAll(); Lab.apps.builder()"); pg.wait_for_timeout(100)
    pg.click(".tools .tb:has-text('Add PC')"); pg.fill('.dlg .form input[type=text]','NEW-PC1'); btn('Add'); pg.wait_for_timeout(80)
    ok('Lab Builder adds a workgroup PC', ev("(()=>{const m=Lab.dir.machineByName('NEW-PC1');return !!m && !m.joined})()"))
    ev("Lab.wm.closeAll(); Lab.apps.signIn(Lab.dir.machineByName('NEW-PC1'))"); pg.wait_for_timeout(100)
    pg.fill('.dlg input[type=text]','labadmin'); pg.fill('.dlg input[type=password]','Local#Admin1'); btn('Sign in'); pg.wait_for_timeout(120)
    pg.click(".session .btn:text-is('System properties...')"); btn('Change...')
    pg.locator('.dlg').last.locator('input[type=radio]').first.check(); pg.locator('.dlg').last.locator('.btn:text-is("OK")').click()
    pg.wait_for_timeout(100)
    cr=pg.locator('.dlg').last; cr.locator('input[type=text]').fill('CORP\\Administrator'); cr.locator('input[type=password]').fill('P@ssw0rd!2026'); cr.locator('.btn:text-is("OK")').click(); pg.wait_for_timeout(150)
    ok('join domain through System Properties', ev("Lab.dir.machineByName('NEW-PC1').joined") and ev("!!Lab.dir.resolve('NEW-PC1')"))
    pg.locator('.dlg').last.locator('.btn:text-is("Restart now")').click(); pg.wait_for_timeout(100)
    ok('restart signs the user out', ev("Lab.dir.machineByName('NEW-PC1').loggedOn") is None)
    if pg.locator('.dlg .btn:text-is("Close")').count(): pg.locator('.dlg .btn:text-is("Close")').click(); pg.wait_for_timeout(50)
    ok('no dialogs left open', pg.locator('.dlg').count()==0)
    # Event Viewer shows the lockout and its caller
    ev("Lab.wm.closeAll(); Lab.apps.eventviewer()"); pg.wait_for_timeout(150)
    pg.fill(".evv .tools input[type=text]",'4740'); pg.wait_for_timeout(80)
    pg.locator('.evv-list tbody tr').first.click(); pg.wait_for_timeout(60)
    ok('Event Viewer details show Caller Computer Name', 'Caller Computer Name' in pg.locator('.evv-detail').inner_text())
    pg.fill(".evv .tools input[type=text]",''); pg.select_option(".evv .tools select >> nth=1", 'Audit Failure'); pg.wait_for_timeout(60)
    ok('Event Viewer level filter', pg.locator('.evv-list tbody tr').count()>=5)
    # Recycle bin window
    ev("Lab.wm.closeAll(); Lab.apps.deleted()"); pg.wait_for_timeout(100)
    ok('Recycle Bin disabled banner', 'not enabled' in pg.locator('.note').first.inner_text())
    pg.click(".note .btn"); btn('Enable'); pg.wait_for_timeout(80)
    ok('Recycle Bin enable is permanent and works', ev("Lab.dir.data.features.recycleBin"))
    ev("Lab.dir.remove(Lab.dir.resolve('eniyonzima')||Lab.dir.resolve('ebigirimana'))"); pg.wait_for_timeout(80)
    pg.locator('.listpane tbody tr').first.click(); pg.click(".tools .tb:has-text('Restore') >> nth=0"); pg.wait_for_timeout(80)
    ok('Deleted Objects restore works', ev("!!Lab.dir.resolve('ebigirimana')"))
    # Domain policy window
    ev("Lab.wm.closeAll(); Lab.apps.policy()"); pg.wait_for_timeout(100)
    pg.locator('.panel .form input[type=text]').nth(3).fill('11'); pg.click(".panel .btn:text-is('Apply')"); pg.wait_for_timeout(60)
    ok('Policy window applies minimum length', ev("Lab.dir.policy.minLength")==11)
    pg.locator('.panel .form input[type=text]').nth(3).fill('99'); pg.click(".panel .btn:text-is('Apply')")
    ok('Policy window validates', 'between' in pg.locator('.panel .dlg-err').inner_text())
    pg.click(".panel .btn:text-is('Restore defaults')"); pg.wait_for_timeout(100)
    ok('Policy restore defaults', ev("Lab.dir.policy.minLength")==7)
    # Terminal upload + CSV bulk create + download dialog
    ev("Lab.wm.closeAll(); Lab.apps.terminal(Lab.dir.dcMachine(),'ps')"); pg.wait_for_timeout(120)
    pg.set_input_files('.term-tools input[type=file]', {'name':'staff.csv','mimeType':'text/csv','buffer':b'Name,Sam\r\nUp Loaded,uploaded1\r\n'}); pg.wait_for_timeout(200)
    pg.keyboard.type('Import-Csv .\\staff.csv | Measure-Object'); pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
    ok('Upload file then Import-Csv', 'Count' in pg.locator('.term').inner_text() and ev("Lab.vfs.read(Lab.dir.dcMachine(),['Users','Administrator','staff.csv'])!==null"))
    pg.click(".term-tools .btn:text-is('Download file...')"); pg.fill('.dlg input[type=text]','staff.csv')
    with pg.expect_download() as dl: btn('Download')
    ok('Download file', dl.value.suggested_filename=='staff.csv')


    # ---------- Lab Guide ----------
    ev("Lab.wm.closeAll()"); pg.click('.dicon:has-text("Lab Guide")'); pg.wait_for_timeout(150)
    ok('Lab Guide lists 14 exercises', pg.locator('.g-item').count()==14)
    pg.click(".g-item:has-text('Find who locked Yvette')"); pg.click(".g-actions .btn:has-text('Show a hint')"); pg.wait_for_timeout(50)
    ok('hint revealed', pg.locator('.g-hints li').count()==1)
    pg.click(".g-actions .btn:has-text('Check my work')"); ok('check fails before work is done', pg.locator('.g-main .note:not(.good)').count()>=1 and not ev("!!(Lab.dir.data.guide&&Lab.dir.data.guide.done&&Lab.dir.data.guide.done.ex4)"))
    pg.click(".g-actions .btn:has-text('Show solution')"); pg.wait_for_timeout(50)
    ok('solution steps shown', pg.locator('.g-steps li').count()>=3)
    pg.locator(".g-code-acts .btn:text-is('Send to PowerShell')").first.click(); pg.wait_for_timeout(200)
    ok('Send to PowerShell fills the terminal line', 'Search-ADAccount' in pg.locator('.term-row input').first.input_value())
    pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
    ok('sent command runs when Enter is pressed', 'ykamikazi' in pg.locator('.term').inner_text())
    ev("Lab.wm.focus('guide')")
    ev("Lab.dir.update(Lab.dir.resolve('ykamikazi'),{locked:false})")
    pg.fill(".g-quiz input", "pc-021"); pg.click(".g-actions .btn:has-text('Check my work')"); pg.wait_for_timeout(60)
    ok('check passes and exercise is marked done', pg.locator('.g-main .note.good').count()>=1 and ev("Lab.dir.data.guide.done.ex4===true") and pg.locator('.g-item .num.ok').count()==1)

    # persistence across reload
    ev("Lab.dir.createUser({name:'Keep Me',sam:'keepme',container:Lab.dir.DN_USERS})"); pg.reload(); pg.wait_for_timeout(300)
    ok('data persists after reload', ev("!!Lab.dir.resolve('keepme')"))
    ok('no JS errors', not errs, errs)
    b.close()
bad=[n for n,c in res if not c]
print(f"{len(res)-len(bad)}/{len(res)} passed"); 
if bad: print('FAILED:',bad); sys.exit(1)
