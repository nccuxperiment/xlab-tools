/**
 * xlab-tools backend. Lives inside the Google Sheet (Extensions > Apps Script) and is
 * deployed as a web app; the page on GitHub Pages posts JSON to it.
 *
 * Every rule is enforced here, not in the page: who may edit what, locked months, overlaps.
 * An ID plus a password is a login, so students never receive other people's IDs, passwords,
 * target hours, granted hours or the change log. Anyone without a password gets a random one the next time the sheet is read.
 *
 * Ask for access to this one spreadsheet only, not every spreadsheet the owner has.
 * @OnlyCurrentDoc
 */

// Columns are found by header text, so they can be reordered in the sheet.
const TABS = {
  people: { name: '人員', cols: { id: 'ID', name: '姓名', dept: '系級', role: '角色', color: '顏色', target: '個別總時數', off: '停用', pw: '密碼' }, added: ['pw'] },
  shifts: { name: '班表', cols: { id: '編號', pid: '人員 ID', date: '日期', start: '開始', end: '結束', place: '辦公室編號', leave: '請假', note: '備註' } },
  gifts: { name: '送時數', cols: { id: '編號', pid: '人員 ID', date: '日期', hours: '時數', note: '備註', by: '送的人' } },
  period: { name: '期間', cols: { from: '開始月', to: '結束月', hours: '總時數' } },
  places: { name: '辦公室', cols: { id: '編號', name: '名稱', remote: '遠端' } },
  holidays: { name: '假日', cols: { date: '日期', name: '名稱' } },
  settings: { name: '設定', cols: { key: '項目', value: '內容' } },
  log: { name: '異動紀錄', cols: { t: '時間', who: '誰', text: '改了什麼', before: '原本的資料' } },
};
const NUMERIC = ['hours', 'target'];
const COLORS = ['#62c0ae', '#f5b642', '#eb88b6', '#ea6f4c', '#4dba68', '#7fb0e6', '#b09be8', '#cfa77c', '#bccf55', '#9fb0b8'];
const DOW = ['日', '一', '二', '三', '四', '五', '六'];
const LOG_SHOWN = 30;

// Opening the web app address once after deploying fills in everyone's password.
function doGet() {
  const lock = LockService.getScriptLock();
  let out = 'xlab-tools is running.';
  try {
    if (!lock.tryLock(20000)) throw fail('busy, try again');
    load();
    SpreadsheetApp.flush();
  } catch (err) {
    out = 'xlab-tools: ' + err.message;
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput(out);
}

function doPost(e) {
  const quick = fromCopy(e);
  if (quick) return reply({ ok: true, data: quick });
  const lock = LockService.getScriptLock();
  let out;
  try {
    // One request at a time: two people saving together must not overwrite each other.
    if (!lock.tryLock(20000)) throw fail('現在太多人在用，等幾秒再按一次');
    out = { ok: true, data: handle(JSON.parse(e.postData.contents)) };
    SpreadsheetApp.flush();
  } catch (err) {
    if (!err.isUser) console.error(err.stack || err);
    out = { ok: false, code: err.code || '', error: err.isUser ? err.message : '試算表出了問題：' + err.message };
  } finally {
    lock.releaseLock();
  }
  return reply(out);
}
const reply = out => ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);

function handle(req) {
  const db = load(), looking = !req.action || req.action === 'load';
  if (looking) keepCopy(db); // before signing in: someone removed from the sheet must leave the copy too
  const me = signIn(db, req);
  if (looking) return view(db, me);
  const act = Object.prototype.hasOwnProperty.call(ACTIONS, req.action) && ACTIONS[req.action];
  if (!act) throw fail('網頁版本太舊，重新整理一次');
  if (act.ta && me.role !== 'ta') throw fail('只有助教可以改');
  cache().remove(COPY);
  act.run(db, me, req.args || {});
  const next = load(db);
  keepCopy(next);
  // A person may have just changed their own ID.
  return view(next, next.people.find(p => p.row === me.row));
}

function fail(message, code) {
  const err = new Error(message);
  err.isUser = true;
  err.code = code;
  return err;
}

function signIn(db, req) {
  const id = String(req.id || '').trim().toLowerCase();
  const me = id && db.people.find(p => p.id.toLowerCase() === id);
  if (!me) throw fail('找不到這個 ID，請跟助教確認', 'auth');
  if (String(req.pw || '').trim() !== me.pw) throw fail('密碼不對', 'auth');
  if (me.off) throw fail('這個 ID 已經停用，請跟助教確認', 'auth');
  return me;
}

/* ---------- a copy for signing in fast ---------- */

// Reading every tab takes seconds, so the last read is kept for up to six hours. It is only ever
// used to show the schedule, never to check a change. Rows deleted by hand do not call onEdit, so
// the page asks again without `quick` right after showing a copy.
// The copy holds passwords: the script cache is private to this script, never return it as it is.
const COPY = 'copy';
const cache = () => CacheService.getScriptCache();

function keepCopy(db) {
  const inPeriod = r => r.date.slice(0, 7) >= db.period.from && r.date.slice(0, 7) <= db.period.to;
  const copy = Object.assign({}, db, { t: undefined, shifts: db.shifts.filter(inPeriod), gifts: db.gifts.filter(inPeriod) });
  try { cache().put(COPY, JSON.stringify(copy), 21600); }
  catch (err) { cache().remove(COPY); console.error('no copy kept: ' + err.message); } // over 100 KB
}
// Anything unusual, a wrong password included, is left to a real read of the sheet.
function fromCopy(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const kept = req.action === 'load' && req.quick && cache().get(COPY);
    if (!kept) return null;
    const db = JSON.parse(kept);
    return Object.assign(view(db, signIn(db, req)), { copy: true });
  } catch (err) {
    return null;
  }
}
// Google calls this when someone types in the sheet.
function onEdit() {
  cache().remove(COPY);
}

/* ---------- reading the sheet ---------- */

function table(key) {
  const def = TABS[key];
  const sheet = SpreadsheetApp.getActive().getSheetByName(def.name);
  if (!sheet) throw fail('試算表少了「' + def.name + '」分頁');
  const values = sheet.getDataRange().getValues();
  const head = values[0].map(v => String(v).trim());
  const at = {};
  for (const k in def.cols) {
    at[k] = head.indexOf(def.cols[k]);
    if (at[k] < 0 && (def.added || []).indexOf(k) >= 0) at[k] = addColumn(sheet, head, def.cols[k]);
    if (at[k] < 0) throw fail('「' + def.name + '」分頁少了「' + def.cols[k] + '」欄');
  }
  const rows = values.slice(1)
    .map((v, i) => { const r = { row: i + 2 }; for (const k in at) r[k] = v[at[k]] ?? ''; return r; })
    .filter(r => Object.keys(at).some(k => r[k] !== '' && r[k] !== false));
  return { sheet, at, rows, width: head.length };
}

// Sheets made before a column existed get it on the right, so nobody has to edit them by hand.
function addColumn(sheet, head, name) {
  const col = head.push(name);
  if (sheet.getMaxColumns() < col) sheet.insertColumnsAfter(sheet.getMaxColumns(), 1);
  sheet.getRange(1, col).setValue(name);
  return col - 1;
}

const text = v => v instanceof Date ? Utilities.formatDate(v, zone(), 'yyyy-MM-dd') : String(v == null ? '' : v).trim();
const yes = v => v === true || /^(是|v|✓|y|yes|true|1)$/i.test(String(v).trim());
const num = v => { const s = String(v == null ? '' : v).trim(); return s === '' || isNaN(Number(s)) ? null : Number(s); };
const pad = n => ('0' + n).slice(-2);
function zone() { return SpreadsheetApp.getActive().getSpreadsheetTimeZone(); }

// People also type into the sheet by hand, so accept 2027/1/5, 9:00 and real date cells.
function day(v) {
  if (v instanceof Date) return Utilities.formatDate(v, zone(), 'yyyy-MM-dd');
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(String(v).trim());
  if (!m) return '';
  const s = m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  const d = new Date(Number(m[1]), m[2] - 1, Number(m[3]));
  return d.getMonth() === m[2] - 1 && d.getDate() === Number(m[3]) ? s : '';
}
function month(v) {
  if (v instanceof Date) return Utilities.formatDate(v, zone(), 'yyyy-MM');
  const m = /^(\d{4})[-/.年](\d{1,2})/.exec(String(v).trim());
  return m && m[2] >= 1 && m[2] <= 12 ? m[1] + '-' + pad(m[2]) : '';
}
function clock(v) {
  if (v instanceof Date) return Utilities.formatDate(v, zone(), 'HH:mm');
  const m = /^(\d{1,2})[:：](\d{2})(:\d{2})?$/.exec(String(v).trim());
  return m && (m[1] < 24 || (m[1] == 24 && m[2] === '00')) && m[2] < 60 ? pad(m[1]) + ':' + m[2] : '';
}

// After a change, pass what was read before it: only the tabs that were written to are read again.
function load(before) {
  const t = {};
  for (const k in TABS) t[k] = before && !before.t[k].changed ? before.t[k] : table(k);
  ['shifts', 'gifts', 'places'].forEach(k => fillIds(t[k]));

  fillPasswords(t.people);

  const people = t.people.rows.map((r, i) => ({
    row: r.row, key: 'u' + r.row, id: text(r.id), name: text(r.name), dept: text(r.dept),
    role: text(r.role) === '助教' ? 'ta' : 'student',
    color: /^#[0-9a-f]{6}$/i.test(text(r.color)) ? text(r.color).toLowerCase() : COLORS[i % COLORS.length],
    target: num(r.target), off: yes(r.off), pw: text(r.pw),
  })).filter(p => p.name);
  const real = id => { const p = people.find(x => x.id && x.id.toLowerCase() === text(id).toLowerCase()); return p ? p.id : text(id); };

  const p = t.period.rows[0] || {};
  const period = { from: month(p.from), to: month(p.to), hours: num(p.hours) || 0 };
  if (!period.from || !period.to || period.from > period.to) throw fail('「期間」分頁的開始月、結束月要填成 2027-02 這種格式，結束不能早於開始');

  const setting = key => { const r = t.settings.rows.find(x => text(x.key) === key); return r ? r.value : ''; };
  const holidays = {};
  t.holidays.rows.forEach(r => { if (day(r.date)) holidays[day(r.date)] = text(r.name) || '假日'; });
  const places = t.places.rows.map(r => ({ row: r.row, id: text(r.id), name: text(r.name), remote: yes(r.remote) })).filter(x => x.name);
  if (!places.length) throw fail('「辦公室」分頁至少要有一列');

  return {
    t, people, period, places, holidays,
    locked: text(setting('鎖住的月份')).split(/[,，、\s]+/).map(month).filter(Boolean),
    shifts: t.shifts.rows.map(r => ({ row: r.row, id: text(r.id), pid: real(r.pid), date: day(r.date), start: clock(r.start), end: clock(r.end), place: text(r.place), leave: yes(r.leave), note: text(r.note) }))
      .filter(s => s.pid && s.date && s.start && s.end && s.start < s.end),
    gifts: t.gifts.rows.map(r => ({ row: r.row, id: text(r.id), pid: real(r.pid), date: day(r.date), hours: num(r.hours) || 0, note: text(r.note), by: text(r.by) }))
      .filter(g => g.pid && g.date),
    log: t.log.rows.slice(-LOG_SHOWN).reverse().map(r => ({ t: r.t instanceof Date ? Utilities.formatDate(r.t, zone(), 'yyyy-MM-dd HH:mm') : text(r.t), who: text(r.who), text: text(r.text) })),
  };
}

// Rows typed or copied by hand have no number, or a duplicated one; give them their own.
function fillIds(t) {
  const seen = {};
  t.rows.forEach(r => {
    const id = text(r.id);
    if (/^[^\s"'<>&|]+$/.test(id) && !seen[id]) { seen[id] = true; return; }
    r.id = uid();
    seen[r.id] = true;
    t.sheet.getRange(r.row, t.at.id + 1).setNumberFormat('@').setValue(r.id);
  });
}
function fillPasswords(t) {
  t.rows.forEach(r => {
    if (!text(r.name) || text(r.pw)) return;
    r.pw = newPassword();
    t.sheet.getRange(r.row, t.at.pw + 1).setNumberFormat('@').setValue(r.pw);
  });
}
// Eight random characters like k7mq-x3hd, without the ones that look alike (0 o, 1 i l).
function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789', hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const part = at => [0, 1, 2, 3].map(i => abc[parseInt(hex.substr(at + i * 3, 3), 16) % abc.length]).join('');
  return part(0) + '-' + part(32);
}
const uid = () => 'x' + Utilities.getUuid().replace(/-/g, '').slice(0, 9);

/* ---------- what each role receives ---------- */

function view(db, me) {
  const ta = me.role === 'ta';
  const byId = {};
  db.people.forEach(p => { if (p.id) byId[p.id] = p; });
  const ref = id => ta ? id : byId[id] ? byId[id].key : 'gone';
  const inPeriod = d => d.slice(0, 7) >= db.period.from && d.slice(0, 7) <= db.period.to;
  return {
    me: ref(me.id),
    people: db.people.map(p => {
      if (ta) return { key: p.key, id: p.id || p.key, noId: !p.id, name: p.name, dept: p.dept, role: p.role, color: p.color, target: p.target, off: p.off, pw: p.pw };
      const pub = { id: p.key, name: p.name, color: p.color, role: p.role };
      return p === me ? Object.assign(pub, { target: p.target }) : pub;
    }),
    shifts: db.shifts.filter(s => inPeriod(s.date)).map(s => ({ id: s.id, pid: ref(s.pid), date: s.date, start: s.start, end: s.end, place: s.place, leave: s.leave, note: s.note })),
    gifts: db.gifts.filter(g => inPeriod(g.date) && (ta || g.pid === me.id)).map(g => ({ id: g.id, pid: ref(g.pid), date: g.date, hours: g.hours, note: g.note })),
    period: db.period,
    places: db.places.map(p => ({ id: p.id, name: p.name, remote: p.remote })),
    holidays: db.holidays,
    locked: db.locked,
    log: ta ? db.log : [],
  };
}

/* ---------- writing the sheet ---------- */

// A leading = or + would turn a note into a formula.
const cell = v => typeof v === 'string' ? v.replace(/^=/, '＝').replace(/^\+/, '＋') : v === true ? '是' : v === false || v == null ? '' : v;

function insert(t, objs) {
  if (!objs.length) return;
  t.changed = true;
  const first = t.sheet.getLastRow() + 1, short = first + objs.length - 1 - t.sheet.getMaxRows();
  if (short > 0) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), short);
  const range = t.sheet.getRange(first, 1, objs.length, t.width);
  const blank = () => Array(t.width).fill('');
  const formats = blank().fill('@');
  NUMERIC.forEach(k => { if (k in t.at) formats[t.at[k]] = 'General'; });
  range.setNumberFormats(objs.map(() => formats));
  range.setValues(objs.map(o => { const r = blank(); for (const k in o) if (k in t.at) r[t.at[k]] = cell(o[k]); return r; }));
}
function update(t, row, obj) {
  t.changed = true;
  for (const k in obj) {
    if (!(k in t.at)) continue;
    t.sheet.getRange(row, t.at[k] + 1).setNumberFormat(NUMERIC.indexOf(k) < 0 ? '@' : 'General').setValue(cell(obj[k]));
  }
}
function remove(t, row) {
  t.changed = true;
  // Sheets refuses to delete the last unfrozen row.
  if (t.sheet.getMaxRows() - t.sheet.getFrozenRows() <= 1) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), 1);
  t.sheet.deleteRow(row);
}
function setSetting(db, key, value) {
  const r = db.t.settings.rows.find(x => text(x.key) === key);
  if (r) update(db.t.settings, r.row, { value }); else insert(db.t.settings, [{ key, value }]);
}
function log(db, me, what, before) {
  const keep = before ? JSON.stringify(before, (k, v) => k === 'row' || k === 'key' || k === 'pw' ? undefined : v) : '';
  insert(db.t.log, [{ t: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm'), who: me.name, text: what, before: keep }]);
}

/* ---------- rules and wording ---------- */

const mins = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const md = d => d.replace(/-/g, '.'); // 2026.12.28
const wd = d => DOW[new Date(Number(d.slice(0, 4)), d.slice(5, 7) - 1, Number(d.slice(8))).getDay()];
const mdw = d => md(d) + '（' + wd(d) + '）';
const ym = m => m.replace('-', '.');
const h = n => String(Math.round(n * 100) / 100);
const clip = (v, n) => text(v).slice(0, n);
const placeName = (db, id) => (db.places.find(p => p.id === id) || { name: '（已移除）' }).name;
const desc = (db, s) => mdw(s.date) + s.start + '–' + s.end + ' ' + placeName(db, s.place);
const whose = (db, me, pid) => pid === me.id ? '' : nameOf(db, pid) + '的';
const nameOf = (db, pid) => (db.people.find(p => p.id === pid) || { name: '（已移除）' }).name;

function checkMonth(db, me, date) {
  const m = date.slice(0, 7);
  if (m < db.period.from || m > db.period.to) throw fail('日期要在 ' + ym(db.period.from) + '–' + ym(db.period.to) + ' 之間');
  if (me.role !== 'ta' && db.locked.indexOf(m) >= 0) throw fail(ym(m) + ' 已經結算，要改請找助教');
}
function checkOverlap(db, s, skipId) {
  const hit = db.shifts.find(x => x.id !== skipId && x.pid === s.pid && x.date === s.date && !x.leave && mins(x.start) < mins(s.end) && mins(s.start) < mins(x.end));
  if (hit) throw fail('跟 ' + desc(db, hit) + ' 的班重疊了');
}
// Students always write as themselves, whatever the request says.
function readShift(db, me, a) {
  const pid = me.role === 'ta' ? text(a.pid) : me.id;
  if (!db.people.some(p => p.id && p.id === pid)) throw fail('找不到這個人，先到「人員與設定」填他的 ID');
  const s = { pid, start: clock(a.start || ''), end: clock(a.end || ''), place: text(a.place), note: clip(a.note, 60) };
  if (!s.start || !s.end || s.start >= s.end) throw fail('結束時間要比開始晚');
  if (!db.places.some(p => p.id === s.place)) throw fail('選一個地點');
  return s;
}
function ownShift(db, me, id) {
  const s = db.shifts.find(x => x.id === id);
  if (!s) throw fail('這一班已經被刪掉了，重新整理看看');
  if (me.role !== 'ta' && s.pid !== me.id) throw fail('只能改自己的班');
  checkMonth(db, me, s.date);
  return s;
}
function requirePerson(db, id) {
  const p = db.people.find(x => x.id && x.id === text(id));
  if (!p) throw fail('找不到這個人，先到「人員與設定」填他的 ID');
  return p;
}

const ACTIONS = {
  addShifts: {
    run(db, me, a) {
      const s = readShift(db, me, a);
      const dates = (Array.isArray(a.dates) ? a.dates : []).map(day).filter((d, i, all) => d && all.indexOf(d) === i).slice(0, 31);
      if (!dates.length) throw fail('至少選一天');
      dates.forEach(date => {
        checkMonth(db, me, date);
        if (!a.leave) checkOverlap(db, Object.assign({}, s, { date }));
      });
      insert(db.t.shifts, dates.map(date => Object.assign({ id: uid(), date, leave: !!a.leave }, s)));
      const verb = (a.undo ? '復原' : '新增') + whose(db, me, s.pid) + ' ';
      log(db, me, dates.length > 1
        ? verb + dates.length + ' 班：' + dates.map(md).join('、') + '（' + wd(dates[0]) + '）' + s.start + '–' + s.end + ' ' + placeName(db, s.place)
        : verb + desc(db, Object.assign({ date: dates[0] }, s)));
    },
  },
  editShift: {
    run(db, me, a) {
      const old = ownShift(db, me, a.id), date = day(a.date || '');
      const s = Object.assign(readShift(db, me, a), { date });
      if (!date) throw fail('填日期');
      checkMonth(db, me, date);
      if (!old.leave) checkOverlap(db, s, old.id);
      update(db.t.shifts, old.row, s);
      const from = desc(db, old), to = desc(db, s), moved = old.pid !== s.pid;
      log(db, me, from === to && !moved ? '修改' + whose(db, me, s.pid) + ' ' + from + ' 的備註'
        : '把' + whose(db, me, old.pid) + ' ' + from + ' 改成' + (moved ? nameOf(db, s.pid) + '的' : '') + ' ' + to, old);
    },
  },
  setLeave: {
    run(db, me, a) {
      const s = ownShift(db, me, a.id), leave = !!a.leave;
      if (!leave) checkOverlap(db, s, s.id);
      update(db.t.shifts, s.row, { leave });
      log(db, me, leave ? '把' + whose(db, me, s.pid) + ' ' + desc(db, s) + ' 標成請假' : '取消' + whose(db, me, s.pid) + ' ' + desc(db, s) + ' 的請假', s);
    },
  },
  deleteShift: {
    run(db, me, a) {
      const s = ownShift(db, me, a.id);
      remove(db.t.shifts, s.row);
      log(db, me, '刪除' + whose(db, me, s.pid) + ' ' + desc(db, s), s);
    },
  },
  addGift: {
    ta: true,
    run(db, me, a) {
      const p = requirePerson(db, a.pid), hours = num(a.hours), date = day(a.date || ''), note = clip(a.note, 60);
      if (!(hours > 0)) throw fail('填要送幾小時');
      if (!date) throw fail('填日期');
      checkMonth(db, me, date);
      if (!note) throw fail('寫一下原因');
      insert(db.t.gifts, [{ id: uid(), pid: p.id, date, hours, note, by: me.name }]);
      log(db, me, (a.undo ? '復原送' : '送') + p.name + ' ' + h(hours) + ' 小時：' + note);
    },
  },
  deleteGift: {
    ta: true,
    run(db, me, a) {
      const g = db.gifts.find(x => x.id === a.id);
      if (!g) throw fail('這筆已經被刪掉了，重新整理看看');
      remove(db.t.gifts, g.row);
      log(db, me, '刪除送' + nameOf(db, g.pid) + '的 ' + h(g.hours) + ' 小時', g);
    },
  },
  savePerson: {
    ta: true,
    run(db, me, a) {
      const old = a.key ? db.people.find(p => p.key === a.key) : null;
      // Keys follow the row number, so make sure the row still holds the same person.
      if (a.key && (!old || old.name !== a.was)) throw fail('人員名單剛剛有變動，重新整理後再改一次');
      const v = {
        id: clip(a.id, 20), name: clip(a.name, 10), dept: clip(a.dept, 12), role: a.role === 'ta' ? '助教' : '工讀生',
        color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : COLORS[db.people.length % COLORS.length], target: num(a.target), off: !!a.off, pw: text(a.pw),
      };
      if (!v.name) throw fail('填姓名');
      if (!v.id) throw fail('填 ID');
      if (/[\s"'<>&|]/.test(v.id)) throw fail('ID 只用英文、數字，中間不要空格');
      if (!/^[A-Za-z0-9._-]{8,30}$/.test(v.pw)) throw fail('密碼用 8 到 30 個英文或數字');
      if (v.target !== null && v.target < 0) throw fail('總時數不能小於 0');
      if (db.people.some(p => p !== old && p.id.toLowerCase() === v.id.toLowerCase())) throw fail('這個 ID 有人用了');
      if (old && old.row === me.row && (v.role !== '助教' || v.off)) throw fail('不能停用自己，也不能把自己改成工讀生');
      if (!old) insert(db.t.people, [v]);
      else {
        update(db.t.people, old.row, v);
        if (old.id && old.id !== v.id) ['shifts', 'gifts'].forEach(k => db[k].filter(r => r.pid === old.id).forEach(r => update(db.t[k], r.row, { pid: v.id })));
      }
      log(db, me, (old ? '修改' : '新增') + '人員 ' + v.name, old);
    },
  },
  savePeriod: {
    ta: true,
    run(db, me, a) {
      const from = month(a.from || ''), to = month(a.to || ''), hours = num(a.hours);
      if (!from || !to || from > to) throw fail('結束的月份要在開始之後');
      if (hours === null || hours < 0) throw fail('填總時數');
      const r = db.t.period.rows[0];
      update(db.t.period, r.row, { from, to, hours });
      log(db, me, '期間改成 ' + ym(from) + '–' + ym(to) + '，每人 ' + h(hours) + ' 小時', db.period);
    },
  },
  savePlaces: {
    ta: true,
    run(db, me, a) {
      const offices = db.places.filter(p => !p.remote), names = offices.map(o => clip((a.names || {})[o.id], 12));
      if (names.some(n => !n)) throw fail('每個辦公室都要有名稱');
      if (names.some((n, i) => names.indexOf(n) !== i)) throw fail('辦公室的名稱不能一樣');
      offices.forEach((o, i) => update(db.t.places, o.row, { name: names[i] }));
      log(db, me, '辦公室名稱改成 ' + names.join('、'), offices);
    },
  },
  setLock: {
    ta: true,
    run(db, me, a) {
      const m = month(a.month || '');
      if (!m) throw fail('月份不對');
      const list = db.locked.filter(x => x !== m).concat(a.on ? m : []).sort();
      setSetting(db, '鎖住的月份', list.join('、'));
      log(db, me, (a.on ? '鎖住 ' : '打開 ') + ym(m));
    },
  },
};
