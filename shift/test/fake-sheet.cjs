// Runs apps-script/Code.gs outside Google against an in-memory spreadsheet.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');

class Sheet {
  constructor(rows, name, reads) { this.name = name; this.reads = reads; this.cells = rows.map(r => [...r]); this.max = Math.max(rows.length, 3); }
  getDataRange() { this.reads.push(this.name); return this.getRange(1, 1, Math.max(this.getLastRow(), 1), this.cells[0].length); }
  getLastRow() { let n = this.cells.length; while (n && this.cells[n - 1].every(v => v === '' || v == null)) n--; return n; }
  getMaxRows() { return this.max; }
  getMaxColumns() { return this.cells[0].length; }
  insertColumnsAfter(at, n) { this.cells.forEach(r => { for (let i = 0; i < n; i++) r.push(''); }); }
  getFrozenRows() { return 1; }
  insertRowsAfter(at, n) { this.max += n; }
  deleteRow(r) {
    if (this.max - 1 <= 1) throw new Error('cannot delete all non-frozen rows');
    this.cells.splice(r - 1, 1); this.max--;
  }
  getRange(row, col, rows = 1, cols = 1) {
    if (row + rows - 1 > this.max) throw new Error('range outside the sheet');
    const width = this.cells[0].length, sheet = this;
    const at = r => (sheet.cells[r - 1] ||= Array(width).fill(''));
    return {
      getValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => at(row + i)[col - 1 + j] ?? '')),
      setValues(v) {
        if (v.length !== rows || v.some(x => x.length !== cols)) throw new Error('size mismatch');
        v.forEach((x, i) => x.forEach((y, j) => { at(row + i)[col - 1 + j] = y; })); return this;
      },
      setValue(v) { at(row)[col - 1] = v; return this; },
      setNumberFormat() { return this; },
      setNumberFormats() { return this; },
    };
  }
}

function open(tabs) {
  const reads = [], kept = new Map(); // every tab read, and what the script cache holds
  const sheets = Object.fromEntries(Object.entries(tabs).map(([k, rows]) => [k, new Sheet(rows, k, reads)]));
  const ss = { getSheetByName: n => sheets[n] || null, getSpreadsheetTimeZone: () => 'Asia/Taipei' };
  const context = vm.createContext({
    console,
    SpreadsheetApp: { getActive: () => ss, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({
      get: k => kept.get(k) ?? null, remove: k => { kept.delete(k); },
      put(k, v) { if (Buffer.byteLength(v) > 100 * 1024) throw new Error('Argument too large: value'); kept.set(k, v); },
    }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate(d, tz, f) {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
        return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute);
      },
    },
  });
  // Date and Array must be shared, or instanceof fails across contexts.
  Object.assign(context, { Date, Array, Error, JSON });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), context);
  const post = body => JSON.parse(context.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
  const visit = () => context.doGet().text;
  // Someone typing in the sheet. Deleting a row by hand does not reach onEdit, so tests do that on `sheets`.
  const type = (tab, row, col, v) => { sheets[tab].getRange(row, col).setValue(v); context.onEdit(); };
  return { sheets, reads, kept, type, post, visit, as: (id, pw = 'test-pw') => (action, args) => post({ id, pw, action, args }), quick: (id, pw = 'test-pw') => post({ id, pw, action: 'load', quick: true }) };
}

// Made-up people, same tabs as the real spreadsheet.
const sample = () => ({
  人員: [['ID', '姓名', '系級', '角色', '顏色', '個別總時數', '停用', '密碼'],
    ['ta01', '大總管', '', '助教', '#9fb0b8', '', '', 'test-pw'], ['an01', '林予安', '廣告三', '工讀生', '#62c0ae', '', '', 'test-pw'],
    ['zhe02', '許哲明', '資科二', '工讀生', '#f5b642', 115, '', 'test-pw'], ['old03', '周思羽', '哲學四', '工讀生', '#eb88b6', '', '是', 'test-pw'], ['', '蔡凱文', '社會二', '工讀生', '', '', '', '']],
  班表: [['編號', '人員 ID', '日期', '開始', '結束', '辦公室編號', '請假', '備註'],
    ['s1', 'an01', '2027-03-03', '13:30', '17:00', 'xba', '', ''], ['s2', 'zhe02', '2027-03-03', '10:00', '12:00', 'main', '', '帶鑰匙'],
    ['s3', 'an01', '2027-02-24', '09:00', '12:00', 'remote', '', ''], ['s4', 'an01', '2027-03-10', '13:30', '17:00', 'xba', '是', '']],
  送時數: [['編號', '人員 ID', '日期', '時數', '備註', '送的人'], ['g1', 'an01', '2027-03-05', 2, '搬設備', '大總管'], ['g2', 'zhe02', '2027-03-05', 1.5, '場佈', '大總管']],
  期間: [['開始月', '結束月', '總時數'], ['2027-02', '2027-06', 110]],
  辦公室: [['編號', '名稱', '遠端'], ['main', '大辦公室', ''], ['xba', '校學士辦公室', ''], ['remote', '遠端', '是']],
  假日: [['日期', '名稱'], ['2027-04-05', '清明節']],
  設定: [['項目', '內容'], ['鎖住的月份', '2027-02']],
  異動紀錄: [['時間', '誰', '改了什麼', '原本的資料']],
});

// Fuller made-up roster around today, for looking at the design.
function demo() {
  const t = sample(), now = new Date(), y = now.getFullYear(), m = now.getMonth(), p2 = n => String(n).padStart(2, '0');
  const day = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, mon = n => day(new Date(y, m + n, 1)).slice(0, 7);
  t.人員[4] = ['yu03', '周思羽', '哲學四', '工讀生', '#eb88b6', '', '', 'test-pw'];
  t.人員[5] = ['kai04', '蔡凱文', '社會二', '工讀生', '#ea6f4c', '', '', 'test-pw'];
  t.人員.push(['nan05', '方以南', '法律一', '工讀生', '#4dba68', '', '', 'test-pw']);
  t.期間[1] = [mon(0), mon(4), 110]; t.設定[1][1] = '';
  t.假日 = [['日期', '名稱'], ['2027-01-01', '元旦'], ['2027-02-05', '除夕'], ['2027-03-01', '和平紀念日補假'], ['2027-04-05', '清明節']];
  const weekly = [[1, 'an01', '09:00', '12:00', 'main'], [1, 'zhe02', '13:30', '17:00', 'main'], [1, 'yu03', '10:00', '12:00', 'xba'], [2, 'kai04', '13:30', '17:30', 'main'], [2, 'nan05', '09:00', '12:00', 'xba'], [2, 'an01', '14:00', '16:00', 'xba'], [2, 'yu03', '19:00', '21:00', 'remote'],
    [3, 'zhe02', '10:00', '12:00', 'main'], [4, 'yu03', '13:30', '17:00', 'main'], [4, 'nan05', '09:00', '12:00', 'xba'], [4, 'kai04', '14:00', '16:00', 'remote'], [5, 'an01', '09:00', '12:00', 'xba']];
  t.班表.length = 1; let n = 0;
  for (let d = new Date(y, m, 1); d <= new Date(y, m, now.getDate() + 45); d.setDate(d.getDate() + 1)) {
    if (t.假日.some(x => x[0] === day(d))) continue;
    for (const [w, ...s] of weekly) if (w === d.getDay()) t.班表.push(['d' + ++n, s[0], day(d), s[1], s[2], s[3], n % 17 === 0 ? '是' : '', n % 11 === 0 ? '帶鑰匙' : '']);
  }
  t.送時數 = [t.送時數[0], ['g1', 'an01', day(now), 2, '搬設備', '大總管'], ['g2', 'zhe02', day(now), 1.5, '場佈', '大總管']];
  return t;
}
module.exports = { open, sample, demo };
