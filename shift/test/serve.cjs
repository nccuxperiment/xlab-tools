// Local preview with made-up people: node shift/test/serve.cjs, then http://localhost:4173 (an01 or ta01, password test-pw).
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { open, sample, demo } = require('./fake-sheet.cjs');
const book = open(process.env.SHEET ? JSON.parse(fs.readFileSync(process.env.SHEET)) : process.env.SAMPLE ? sample() : demo());
const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = ''; req.on('data', c => { body += c; });
    req.on('end', () => setTimeout(() => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(book.post(body))); }, +process.env.DELAY || 0));
    return;
  }
  // For the tests: DELETE /班表/2 removes that row the way someone would by hand in the sheet.
  if (req.method === 'DELETE') { const [, tab, row] = decodeURI(req.url).split('/'); book.sheets[tab].deleteRow(+row); return res.end(); }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8').replace(/const API = '.*';/, "const API = '/api';"));
});
server.listen(+process.env.PORT || 4173, '127.0.0.1');
