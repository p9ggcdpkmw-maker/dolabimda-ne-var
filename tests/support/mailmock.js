/* Test amaçlı SAHTE e-posta servisi (Resend yerine). Worker'ın MAIL_API_URL değişkeni buraya yönlendirilir.
 * Gönderilen "e-postalar" OUT dosyasına satır satır JSON olarak yazılır; testler doğrulama/sıfırlama kodunu buradan okur. */
const http = require('http'), fs = require('fs');
const OUT = process.env.OUT || '/tmp/dnv-test-mails.jsonl', PORT = Number(process.env.MAIL_PORT || 8799);
http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c);
  req.on('end', () => {
    let body = {}; try { body = JSON.parse(b || '{}'); } catch (e) {}
    fs.appendFileSync(OUT, JSON.stringify({ auth: req.headers.authorization, body }) + '\n');
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"id":"mock"}');
  });
}).listen(PORT, '127.0.0.1', () => console.log('mailmock :' + PORT));
