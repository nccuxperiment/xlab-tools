const { test } = require('node:test'), assert = require('node:assert/strict');
const { open, sample } = require('./fake-sheet.cjs');
const good = r => { assert.equal(r.ok, true, r.error); return r.data; };
const bad = (r, words) => { assert.equal(r.ok, false, 'should have been refused'); assert.match(r.error, words); };
const shift = { date: '2027-03-15', dates: ['2027-03-15'], start: '09:00', end: '12:00', place: 'xba', note: '' };

test('sign in: ID and password both have to match', () => {
  const s = open(sample());
  bad(s.as('nobody')('load'), /找不到這個 ID/); bad(s.as('')('load'), /找不到這個 ID/);
  bad(s.as('an01', 'x')('load'), /密碼不對/); bad(s.as('old03')('load'), /停用/);
  assert.equal(good(s.as(' AN01 ')('load')).people.length, 5);
});

test('students never receive other IDs, hours or the log', () => {
  const s = open(sample()); good(s.as('ta01')('setLock', { month: '2027-06', on: true }));
  const d = good(s.as('an01')('load')), raw = JSON.stringify(d);
  assert.doesNotMatch(raw, /ta01|an01|zhe02|old03|test-pw|場佈|115|資科/);
  assert.equal(d.shifts.length, 4); assert.equal(d.gifts.length, 1); assert.deepEqual(d.log, []);
  assert.equal(d.people.find(p => p.id === d.me).name, '林予安');
});

test('students write only as themselves, outside locked months', () => {
  const s = open(sample()), an = s.as('an01');
  good(an('addShifts', { ...shift, pid: 'zhe02' }));
  assert.equal(s.sheets.班表.cells.at(-1)[1], 'an01');
  for (const [a, x] of [['deleteShift', {}], ['setLeave', { leave: true }], ['editShift', shift]]) {
    bad(an(a, { ...x, id: 's2' }), /只能改自己的班/); bad(an(a, { ...x, id: 's3' }), /已經結算/);
  }
  bad(an('addShifts', { ...shift, dates: ['2027-02-25'] }), /已經結算/);
  bad(an('editShift', { ...shift, id: 's1', date: '2027-02-25' }), /已經結算/);
  for (const a of ['addGift', 'deleteGift', 'savePerson', 'savePeriod', 'savePlaces', 'setLock']) bad(an(a, {}), /只有助教/);
  bad(an('constructor', {}), /網頁版本/);
});

test('bad shifts are refused and nothing is written', () => {
  const s = open(sample()), an = s.as('an01'), n = s.sheets.班表.getLastRow();
  bad(an('addShifts', { ...shift, end: '09:00' }), /結束時間/); bad(an('addShifts', { ...shift, dates: [] }), /至少選一天/);
  bad(an('addShifts', { ...shift, dates: ['2027-07-01'] }), /之間/); bad(an('addShifts', { ...shift, place: 'zzz' }), /地點/);
  bad(an('addShifts', { ...shift, start: '16:00', end: '18:00', dates: ['2027-03-17', '2027-03-03'] }), /重疊/);
  assert.equal(s.sheets.班表.getLastRow(), n);
  good(an('addShifts', { ...shift, start: '13:00', end: '15:00', dates: ['2027-03-10'] })); // that day is on leave
  bad(an('setLeave', { id: 's4', leave: false }), /重疊/);
});

test('add, edit, leave, delete, undo leave a readable log', () => {
  const s = open(sample()), an = s.as('an01');
  let d = good(an('addShifts', { ...shift, dates: ['2027-03-15', '2027-03-22', '2027-03-15'], note: '=1+1' }));
  const mine = d.shifts.filter(x => x.date === '2027-03-22')[0];
  assert.equal(mine.note, '＝1+1');
  good(an('editShift', { ...shift, id: mine.id, date: '2027-03-23', place: 'main' }));
  good(an('setLeave', { id: mine.id, leave: true }));
  d = good(an('deleteShift', { id: mine.id })); assert.ok(!d.shifts.some(x => x.id === mine.id));
  bad(an('deleteShift', { id: mine.id }), /已經被刪掉/);
  d = good(an('addShifts', { ...shift, dates: ['2027-03-23'], leave: true, undo: true })); assert.ok(d.shifts.at(-1).leave);
  const log = good(s.as('ta01')('load')).log.map(l => l.text).reverse();
  assert.match(log[0], /^新增 2 班：2027\.03\.15、2027\.03\.22（一）09:00–12:00 校學士辦公室$/);
  assert.match(log[1], /^把 2027\.03\.22（一）.* 改成 2027\.03\.23（二）.*大辦公室$/); assert.match(log[4], /^復原 /);
  assert.equal(JSON.parse(s.sheets.異動紀錄.cells.at(-2)[3]).date, '2027-03-23');
});

test('assistant manages everyone', () => {
  const s = open(sample()), ta = s.as('ta01');
  good(ta('addShifts', { ...shift, pid: 'zhe02', dates: ['2027-02-22'] })); // locked month is fine
  bad(ta('addShifts', { ...shift, pid: 'u6' }), /填他的 ID/);
  bad(ta('addGift', { pid: 'an01', hours: 2, date: '2027-03-01', note: '' }), /原因/);
  assert.equal(good(ta('addGift', { pid: 'an01', hours: '2.25', date: '2027-03-01', note: '支援' })).gifts.at(-1).hours, 2.25);
  good(ta('deleteGift', { id: 'g2' }));
  const an = good(ta('load')).people.find(p => p.id === 'an01'), base = { key: an.key, was: an.name, pw: 'test-pw1', name: an.name, dept: an.dept, role: 'student', color: an.color, target: '' };
  bad(ta('savePerson', { ...base, id: 'ZHE02' }), /有人用了/); bad(ta('savePerson', { ...base, id: 'a b' }), /空格/);
  bad(ta('savePerson', { ...base, was: '別人', id: 'x' }), /名單剛剛有變動/);
  assert.equal(good(ta('savePerson', { ...base, id: 'an99' })).shifts.filter(x => x.pid === 'an99').length, 3);
  bad(s.as('an01')('load'), /找不到/); good(s.as('an99', 'test-pw1')('load'));
  const me = good(ta('load')).people[0];
  me.pw = 'boss-pass'; bad(ta('savePerson', { ...me, was: me.name, role: 'student' }), /不能停用自己/);
  assert.equal(good(ta('savePerson', { ...me, was: me.name, id: 'boss' })).me, 'boss');
  const boss = s.as('boss', 'boss-pass');
  good(boss('savePerson', { id: 'new07', name: '新同學', role: 'student', target: 50, pw: 'new-pass' })); good(s.as('new07', 'new-pass')('load'));
  bad(boss('savePeriod', { from: '2027-06', to: '2027-02', hours: 1 }), /之後/);
  assert.deepEqual(good(boss('savePeriod', { from: '2027-03', to: '2027-05', hours: 66 })).period, { from: '2027-03', to: '2027-05', hours: 66 });
  bad(boss('savePlaces', { names: { xba: 'A', main: 'A' } }), /不能一樣/); good(boss('savePlaces', { names: { xba: 'A', main: 'B' } }));
  assert.deepEqual(good(boss('setLock', { month: '2027-03', on: true })).locked, ['2027-02', '2027-03']);
});

test('passwords: everyone gets a random one, only the assistant sees them', () => {
  const old = sample(); old.人員 = old.人員.map(r => r.slice(0, 7)); // a sheet made before the column existed
  const s = open(old), col = () => s.sheets.人員.cells.slice(1).map(r => r[7]);
  bad(s.as('an01', '')('load'), /密碼不對/); // even the first visit cannot get in without one
  assert.equal(s.visit(), 'xlab-platform is running.');
  const first = col(); assert.equal(s.sheets.人員.cells[0][7], '密碼'); assert.equal(new Set(first).size, 5);
  first.forEach(x => assert.match(x, /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/));
  s.visit(); assert.deepEqual(col(), first); assert.equal(s.sheets.人員.cells[0].length, 8);
  const ta = s.as('ta01', first[0]), find = id => good(ta('load')).people.find(p => p.id === id), save = (p, x) => ta('savePerson', { ...p, was: p.name, ...x });
  const an = find('an01'); assert.equal(an.pw, first[1]);
  bad(s.as('zhe02', first[1])('load'), /密碼不對/);
  assert.doesNotMatch(JSON.stringify(good(s.as('an01', ` ${first[1]} `)('load'))), new RegExp(first.join('|') + '|"pw"'));
  for (const pw of ['', 'short', 'a b c d e f', '=1+1+1+1', '密碼密碼密碼密碼']) bad(save(an, { pw }), /密碼用 8 到 30/);
  good(save(an, { pw: 'pear-9999', target: 60 })); assert.equal(find('an01').target, 60);
  bad(s.as('an01', first[1])('load'), /密碼不對/); good(s.as('an01', 'pear-9999')('load'));
  assert.doesNotMatch(JSON.stringify(s.sheets.異動紀錄.cells), new RegExp(first[1] + '|pear-9999'));
});

test('rows typed by hand still work', () => {
  const t = sample();
  t.班表.push(['', 'AN01', '2027/3/8', '9:00', '10:30', 'main', 'v', ''], ['s1', 'an01', new Date('2027-03-09T00:00:00+08:00'), new Date('1899-12-30T09:00:00+08:00'), '12:00', 'main', '', ''], ['', 'an01', 'someday', '', '', '', '', '']);
  t.辦公室.push(['', '第三辦公室', '']); t.期間[1] = [new Date('2027-02-01T00:00:00+08:00'), '2027/6', '110'];
  t.班表 = t.班表.map(r => [r[7], ...r.slice(0, 7)]); // columns moved
  const s = open(t), d = good(s.as('ta01')('load'));
  assert.equal(d.shifts.length, 6); assert.equal(new Set(d.shifts.map(x => x.id)).size, 6);
  assert.deepEqual(d.shifts.slice(-2).map(x => [x.pid, x.date, x.start, x.leave]), [['an01', '2027-03-08', '09:00', true], ['an01', '2027-03-09', '09:00', false]]);
  assert.equal(d.places.length, 4); assert.equal(good(s.as('ta01')('load')).places[3].id, d.places[3].id);
});
