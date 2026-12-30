// Walks through the page in a real browser, at phone, tablet and desktop width, with made-up people.
// Once: npm install --prefix shift/test. Then: node --test shift/test/ui.test.cjs. Needs Google Chrome.
const { describe, test, before, after } = require('node:test'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process'), path = require('node:path');
const { chromium } = require('playwright-core');

const SIZES = [['phone', 390, 844], ['tablet', 768, 1024], ['desktop', 1440, 900]];
let browser, total = 0;
before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser?.close(); console.log(`${total} checks`); });

// Every walkthrough has its own server, so its own spreadsheet.
async function start(t, port, width, height) {
  const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs')], { env: { ...process.env, PORT: port, DELAY: 150, SAMPLE: 1 }, stdio: ['ignore', 'ignore', 'inherit'] });
  const url = `http://127.0.0.1:${port}/`, failures = [], contexts = [];
  t.after(async () => { await Promise.all(contexts.map(c => c.close())); server.kill(); });
  for (let i = 0; ; i++) {
    assert.equal(server.exitCode, null, `server stopped, is port ${port} in use?`);
    if (await fetch(url).then(r => r.ok, () => false)) break;
    assert.ok(i < 100, 'server did not start');
    await new Promise(r => setTimeout(r, 50));
  }
  // A failed check is noted and the walk goes on, so one run shows everything that broke.
  const check = (name, ok, detail = '') => { total++; if (!ok) failures.push(`${name} ${detail}`.trim()); };

  async function open() {
    const context = await browser.newContext({ viewport: { width, height } }); contexts.push(context);
    const page = await context.newPage(); page.setDefaultTimeout(5000);
    page.on('pageerror', e => failures.push('js error: ' + e.message));
    await page.clock.setFixedTime(new Date('2027-03-02T10:00:00+08:00')); // inside the sample period
    await page.addInitScript(() => { // leave the real clipboard alone
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.copied = s; } } });
    });
    await page.goto(url);
    const u = {
      page,
      run: code => page.evaluate(code),
      idle: () => page.waitForFunction(() => !busy),
      text: (selector = '#app') => page.innerText(selector),
      error: () => page.locator('dialog .err').last().innerText(),
      tab: name => page.click(`[data-act=tab][data-arg=${name}]`),
      async act(selector) { await page.locator(selector).first().click(); await u.idle(); },
      async signIn(id, pw = 'test-pw') {
        await page.waitForSelector('[name=id]'); await page.fill('[name=id]', id); await page.fill('[name=pw]', pw);
        await u.act('form .main');
      },
      async reload(ready = '.sum') { await page.reload(); await page.waitForSelector(ready); },
      save: () => u.act('dialog .main'),
      // What the gear says, if it is on screen in the bottom left corner and lifted above panels.
      waiting: () => u.run(`(()=>{const r=waitEl.getBoundingClientRect();return r.width&&r.left<40&&r.bottom<innerHeight&&r.top>innerHeight/2&&waitEl.matches(':popover-open')?waitEl.textContent:''})()`),
      async addOn(day, from, to) {
        await u.run(`ui.day='${day}';render()`); await page.locator('[data-act=add]:visible').first().click();
        await page.selectOption('[name=start]', from); await page.selectOption('[name=end]', to);
      },
      async openShift(id) {
        await u.run(`ui.day=db.shifts.find(s=>s.id==='${id}').date;render()`);
        await page.locator(`[data-act=open][data-arg="${id}"]:visible`).click();
      },
      editPerson: n => page.locator('[data-act=person]:visible').filter({ hasText: '修改' }).nth(n).click(),
      short: () => u.run('totals(me).short'),
      async fits(name) { check('no sideways scroll: ' + name, await u.run('document.documentElement.scrollWidth<=innerWidth')); },
    };
    return u;
  }
  return { open, check, done: () => assert.deepEqual(failures, []) };
}

async function student({ open, check, done }) {
  const an = await open(), { page } = an;
  await an.signIn('nobody'); check('unknown ID', (await an.text()).includes('找不到這個 ID'));
  await an.signIn('an01', 'no'); check('wrong password', (await an.text()).includes('密碼不對'));
  await an.signIn('old03'); check('disabled person', (await an.text()).includes('停用'));
  await an.fits('sign in');
  await an.signIn('an01'); check('signed in', (await an.text()).includes('林予安'));
  const first = await an.short(); check('hours still short', first === 110 - 3 - 3.5 - 2, first);
  await an.fits('student');
  check('no IDs in the data', !/zhe02|ta01|an01/.test(await an.run('JSON.stringify(db)')));

  // Every Monday in March: 03-08, 03-15 and 03-22. 03-01 is past, 03-29 is taken out by hand.
  await an.addOn('2027-03-15', '09:00', '12:00'); await page.check('[name=repeat]');
  await page.click('[data-act=repday][data-arg="2027-03-29"]');
  await page.click('dialog .main'); check('button says it is saving', await an.text('dialog .main') === '儲存中…');
  check('gear while saving', (await an.waiting()) === '儲存中…'); await an.idle(); check('gear gone', !await an.waiting());
  const march = await an.run(`db.shifts.filter(s=>s.start==='09:00'&&s.date.startsWith('2027-03')).length`);
  check('weekly shifts', march === 3 && await an.short() === first - 9, `${march} ${await an.short()}`);
  check('dialog closed', !await an.run('dlg.open'));

  const id = await an.run(`db.shifts.find(s=>s.date==='2027-03-15').id`);
  await an.openShift(id); await page.selectOption('[name=end]', '11:00'); await page.fill('[name=note]', '<i>x'); await an.save();
  check('edit', await an.short() === first - 8);
  await an.openShift(id); await an.act('dialog [data-act=leave]'); check('leave', await an.short() === first - 6);
  await an.openShift(id); await an.act('dialog [data-act=del]'); check('delete', !await an.run(`db.shifts.some(s=>s.id==='${id}')`));
  await an.act('[data-act=undo]');
  check('undo keeps the leave', await an.run(`db.shifts.some(s=>s.date==='2027-03-15'&&s.leave)`) && await an.short() === first - 6);

  const other = await an.run('db.shifts.find(s=>s.pid!==me.id).id');
  await an.openShift(other); check('others are read only', (await an.text('dialog')).includes('只能看')); await page.click('[data-act=close]');
  await an.run(`send('deleteShift',{id:'${other}'})`); await an.idle();
  check('server refuses changing others', (await an.text('#toast')).includes('只能改自己的班'));
  await page.reload(); check('gear while reading', (await an.waiting()) === '讀取班表中…');
  await page.waitForSelector('.sum'); check('still signed in after reload', await an.short() === first - 6);

  // Nothing is blocked while saving: closing the panel and opening another one keeps that one open.
  await page.route('**/api', async r => { await new Promise(done => setTimeout(done, 1500)); await r.continue(); });
  await an.addOn('2027-03-24', '09:00', '10:00'); await page.click('dialog .main'); await page.click('[data-act=close]');
  check('gear after closing the panel', (await an.waiting()) === '儲存中…');
  await an.openShift('s1'); check('gear over the next panel', (await an.waiting()) === '儲存中…'); await an.idle();
  check('next panel stays open', await an.run('dlg.open') && await an.run(`db.shifts.some(s=>s.date==='2027-03-24')`)); await page.click('[data-act=close]'); await page.unroute('**/api');

  // Two people save at the same moment.
  const zhe = await open(); await zhe.signIn('zhe02');
  await Promise.all([an, zhe].map(u => u.addOn('2027-03-18', '14:00', '16:00')));
  await Promise.all([an, zhe].map(u => u.save()));
  await an.reload(); check('both were saved', await an.run(`db.shifts.filter(s=>s.date==='2027-03-18').length`) === 2);

  // The same person on two devices, the second one out of date.
  const old = await open(); await old.signIn('an01');
  await an.addOn('2027-03-19', '14:00', '16:00'); await an.save();
  await old.addOn('2027-03-19', '15:00', '17:00'); await old.save();
  check('overlap refused, form kept', (await old.error()).includes('重疊') && await old.run('dlg.open') && await old.page.locator('dialog .main').isEnabled());

  // A row deleted by hand in the sheet: signing in may show it for a moment, then it goes by itself.
  await fetch(page.url() + '班表/2', { method: 'DELETE' }); await an.reload();
  await page.waitForFunction(() => !db.copy); check('row deleted by hand disappears', !await an.run(`db.shifts.some(s=>s.id==='s1')`) && !await an.waiting());

  await page.route('**/api', r => r.abort());
  await an.addOn('2027-03-26', '14:00', '16:00'); await an.save(); check('offline message', (await an.error()).includes('連線中斷'));
  await page.unroute('**/api');
  check('gear gone after an error', !await an.waiting());
  await an.save(); check('retry works', await an.run(`db.shifts.some(s=>s.date==='2027-03-26')`));
  done();
}

async function assistant({ open, check, done }) {
  const an = await open(); await an.signIn('an01'); await an.addOn('2027-03-19', '14:00', '16:00'); await an.save();
  const ta = await open(), { page } = ta;
  await ta.signIn('ta01'); await ta.run(`ui.week='2027-03-01';render()`);
  check('days without anyone', /天沒有人/.test(await ta.text()));
  check('log', await ta.run(`db.log.some(l=>JSON.stringify(l).includes('林予安'))`) && (await ta.text()).includes('林予安'));
  await ta.fits('overview');

  await ta.tab('hours'); await page.locator('[data-act=gift][data-arg=zhe02]:visible').click();
  await page.fill('[name=hours]', '2.25'); await page.fill('[name=note]', '搬家具'); await ta.save();
  check('give hours', await ta.run(`totals(person('zhe02')).gift`) === 3.75); await ta.fits('hours');
  await ta.act('[data-act=ungift]'); await ta.act('[data-act=undo]'); check('undo taking hours back', await ta.run('db.gifts.length') === 3);

  await ta.tab('set'); check('missing ID shown', (await ta.text()).includes('還沒填')); await ta.fits('settings');
  await page.fill('[data-form=period] [name=hours]', '120'); await ta.act('[data-form=period] .btn'); check('period', await ta.run('db.period.hours') === 120);
  await page.fill('[name=place-main]', 'X 基地'); await ta.act('[data-form=places] .btn'); check('office name', await ta.run('db.places[0].name') === 'X 基地');
  await page.check('[data-change=lock][value="2027-03"]'); await ta.idle(); check('lock a month', await ta.run('db.locked.join()') === '2027-02,2027-03');

  // Someone who only has a name in the sheet gets an ID, a password and hours of their own.
  await ta.editPerson(4); await page.fill('[name=pid]', 'an01'); await ta.save(); check('ID already taken', (await ta.error()).includes('有人用了'));
  await page.fill('[name=pid]', 'kai06'); await page.fill('[name=secret]', 'ab'); await ta.save(); check('password too short', (await ta.error()).includes('8 到 30'));
  await page.click('[data-act=newpw]'); check('new random password', /^\w{4}-\w{4}$/.test(await page.inputValue('[name=secret]')));
  await page.fill('[name=secret]', 'kai-pass'); await page.fill('[name=target]', '60'); await ta.fits('person'); await ta.save();
  check('person filled in', await ta.run(`person('kai06').name`) === '蔡凱文' && await ta.run(`person('kai06').target`) === 60); await ta.fits('settings after saving');
  const kai = await open();
  await kai.signIn('kai06'); check("someone else's password refused", (await kai.text()).includes('密碼不對'));
  await kai.signIn('kai06', 'kai-pass'); check('own password works', (await kai.text()).includes('蔡凱文') && await kai.run('totals(me).target') === 60);
  await page.locator('[data-act=copy][data-arg=kai06]:visible').click(); await page.waitForFunction(() => window.copied);
  check('copy sign-in details', /ID：kai06\n密碼：kai-pass$/.test(await ta.run('copied')));
  await ta.run(`send('addShifts',{pid:'kai06',dates:['2027-04-14'],start:'09:00',end:'12:00',place:'xba',note:''})`);
  check('schedule someone else', await ta.run(`totals(person('kai06')).short`) === 57);

  await ta.editPerson(0); await page.fill('[name=pid]', 'boss'); await page.fill('[name=secret]', 'boss-pass'); await ta.save();
  await ta.reload('.tabs'); check('changing own ID keeps the session', await ta.run('me.id') === 'boss');
  await an.reload(); await an.run(`ui.day='2027-03-03';render()`); await an.page.locator('.fab .btn:visible, .tools .btn.main:visible').first().click();
  check('locked month refuses the student', (await an.text('dialog')).includes('已經結算'));
  done();
}

describe('page', { concurrency: 6 }, () => {
  SIZES.forEach(([size, width, height], i) => {
    test(`student, ${size}`, async t => student(await start(t, 4180 + i, width, height)));
    test(`assistant, ${size}`, async t => assistant(await start(t, 4183 + i, width, height)));
  });
});
