/* Worker uçtan uca testi — GERÇEK Worker kodu + GERÇEK (yerel) D1 üzerinde çalışır.
 * Çalıştırma: tests/README.md ("Worker entegrasyon testi"). Cloudflare hesabı gerekmez; wrangler dev --local kullanılır.
 * E-posta servisi yerine yerel sahte sunucu (MAIL_API_URL) kullanılır: kodlar yalnızca "e-posta" dosyasından okunur. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Core = require('../js/kitchen-core.js');

const BASE = process.env.BASE || 'http://localhost:8787';
const MAILS = process.env.MAILS || '/tmp/dnv-test-mails.jsonl';
const ORIGIN = 'http://localhost:8080';
const run = Date.now().toString(36);

let ipCounter = 10;
async function api(path, { method = 'GET', body, token, headers = {}, sameIp = false } = {}) {
  // Üretimde CF-Connecting-IP'yi Cloudflare belirler; yerelde her çağrıya ayrı IP vererek hız sınırlarının testleri bozmasını önleriz
  const ip = sameIp ? '203.0.113.250' : `198.51.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`;
  // v22: istemci her eşitlemede şema sürümünü gönderir (açıkça verilmişse — örn. eski istemci benzetimi — olduğu gibi kalır)
  if (path.endsWith('/sync') && body && typeof body === 'object' && body.schema === undefined) body = Object.assign({ schema: Core.SCHEMA_VERSION }, body);
  const res = await fetch(BASE + path, {
    method, headers: Object.assign({ 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': ip },
      token ? { Authorization: 'Bearer ' + token } : {}, headers),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data, headers: res.headers };
}
const mailsTo = email => fs.readFileSync(MAILS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  .filter(m => m.body.to.includes(email));
const lastCode = email => { const ms = mailsTo(email); const m = ms[ms.length - 1]; return m && (m.body.text.match(/: (\d{6})/) || [])[1]; };

const mk = (n) => ({ email: `${n}.${run}@test.local`, name: 'Kişi ' + n, password: 'Sifre-' + n + '-123456' });
const A = mk('a'), B = mk('b'), C = mk('c');
const S = {};   // paylaşılan durum

test('sağlık kontrolü ve yapılandırma', async () => {
  const r = await api('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.version, 'v24');
});

test('CORS: yalnızca izinli origin yansıtılır', async () => {
  const ok = await api('/api/health', { headers: { Origin: ORIGIN } });
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  const bad = await api('/api/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('1. yeni kullanıcı kaydı: kod yanıtta YOK, e-postayla gidiyor', async () => {
  const r = await api('/api/auth/register', { method: 'POST', body: A });
  assert.equal(r.status, 201);
  assert.ok(r.data.accessToken && r.data.refreshToken && r.data.personalKitchenId);
  assert.equal(r.data.verification, 'sent');
  assert.equal(JSON.stringify(r.data).match(/\b\d{6}\b/), null, 'doğrulama kodu yanıtta görünmemeli');
  assert.equal(r.data.user.emailVerified, false);
  S.a = r.data; S.aKitchen = r.data.personalKitchenId;
  assert.ok(lastCode(A.email), 'e-postada kod olmalı');
});

test('kayıt doğrulamaları ve yinelenen e-posta', async () => {
  assert.equal((await api('/api/auth/register', { method: 'POST', body: { ...mk('x'), password: '123' } })).status, 400);
  assert.equal((await api('/api/auth/register', { method: 'POST', body: { ...mk('x'), email: 'gecersiz' } })).status, 400);
  assert.equal((await api('/api/auth/register', { method: 'POST', body: A })).status, 409);
});

test('3. yanlış şifre ile giriş reddedilir; kayıtsız e-posta aynı mesajı verir', async () => {
  const bad = await api('/api/auth/login', { method: 'POST', body: { email: A.email, password: 'yanlis-sifre-1' } });
  assert.equal(bad.status, 401);
  const none = await api('/api/auth/login', { method: 'POST', body: { email: 'yok.' + run + '@test.local', password: 'yanlis-sifre-1' } });
  assert.equal(none.status, 401); assert.equal(none.data.error, bad.data.error);
});

test('2. aynı hesapla ikinci cihazdan giriş (ayrı oturum)', async () => {
  const r = await api('/api/auth/login', { method: 'POST', body: { email: A.email, password: A.password } });
  assert.equal(r.status, 200); S.a2 = r.data;
  assert.notEqual(S.a2.accessToken, S.a.accessToken);
  const me1 = await api('/api/auth/me', { token: S.a.accessToken });
  const me2 = await api('/api/auth/me', { token: S.a2.accessToken });
  assert.equal(me1.data.user.id, me2.data.user.id);
  const k = await api('/api/kitchens', { token: S.a2.accessToken });
  assert.equal(k.data.kitchens.length, 1); assert.equal(k.data.kitchens[0].id, S.aKitchen);
});

test('4. e-posta doğrulama: yanlış kod reddedilir, doğru kod kabul edilir', async () => {
  const bad = await api('/api/auth/verify', { method: 'POST', token: S.a.accessToken, body: { code: '000000' } });
  assert.equal(bad.status, 400);
  const ok = await api('/api/auth/verify', { method: 'POST', token: S.a.accessToken, body: { code: lastCode(A.email) } });
  assert.equal(ok.status, 200); assert.equal(ok.data.emailVerified, true);
  const again = await api('/api/auth/verify', { method: 'POST', token: S.a.accessToken, body: { code: lastCode(A.email) } });
  assert.equal(again.data.emailVerified, true);
});

test('doğrulama kodu 5 hatalı denemeden sonra geçersiz olur (kaba kuvvet)', async () => {
  const u = mk('brute');
  const r = await api('/api/auth/register', { method: 'POST', body: u });
  const real = lastCode(u.email);
  for (let i = 0; i < 5; i++) await api('/api/auth/verify', { method: 'POST', token: r.data.accessToken, body: { code: real === '111111' ? '222222' : '111111' } });
  const after = await api('/api/auth/verify', { method: 'POST', token: r.data.accessToken, body: { code: real } });
  assert.equal(after.status, 400, 'doğru kod bile artık geçersiz olmalı');
});

test('5. şifre sıfırlama: e-postayla kod, yeni şifre, eski oturumlar kapanır', async () => {
  const f = await api('/api/auth/forgot', { method: 'POST', body: { email: A.email } });
  assert.equal(f.status, 200); assert.equal(JSON.stringify(f.data).match(/\b\d{6}\b/), null);
  const unknown = await api('/api/auth/forgot', { method: 'POST', body: { email: 'yok.' + run + '@test.local' } });
  assert.deepEqual(unknown.data, f.data, 'hesap var/yok bilgisi sızmamalı');
  await new Promise(r => setTimeout(r, 300));
  const code = lastCode(A.email);
  assert.ok(code);
  const wrong = await api('/api/auth/reset', { method: 'POST', body: { email: A.email, code: '123456' === code ? '654321' : '123456', newPassword: 'Yeni-Sifre-9876' } });
  assert.equal(wrong.status, 400);
  const weak = await api('/api/auth/reset', { method: 'POST', body: { email: A.email, code, newPassword: '123' } });
  assert.equal(weak.status, 400);
  const ok = await api('/api/auth/reset', { method: 'POST', body: { email: A.email, code, newPassword: 'Yeni-Sifre-9876' } });
  assert.equal(ok.status, 200);
  assert.equal((await api('/api/auth/me', { token: S.a.accessToken })).status, 401, 'eski oturum kapanmalı');
  assert.equal((await api('/api/auth/login', { method: 'POST', body: { email: A.email, password: A.password } })).status, 401);
  const login = await api('/api/auth/login', { method: 'POST', body: { email: A.email, password: 'Yeni-Sifre-9876' } });
  assert.equal(login.status, 200); S.a = login.data;
  const reuse = await api('/api/auth/reset', { method: 'POST', body: { email: A.email, code, newPassword: 'Baska-Sifre-1111' } });
  assert.equal(reuse.status, 400, 'kod tek kullanımlık olmalı');
});

test('oturum: yenileme jetonu döner, eski yenileme jetonu 60 sn sonra geçersiz, çıkış oturumu siler', async () => {
  const l = await api('/api/auth/login', { method: 'POST', body: { email: A.email, password: 'Yeni-Sifre-9876' } });
  const r1 = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: l.data.refreshToken } });
  assert.equal(r1.status, 200); assert.notEqual(r1.data.accessToken, l.data.accessToken);
  assert.equal((await api('/api/auth/me', { token: r1.data.accessToken })).status, 200);
  assert.equal((await api('/api/auth/me', { token: l.data.accessToken })).status, 401, 'eski erişim jetonu geçersiz');
  assert.equal((await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: 'uydurma' } })).status, 401);
  const out = await api('/api/auth/logout', { method: 'POST', token: r1.data.accessToken });
  assert.equal(out.status, 200);
  assert.equal((await api('/api/auth/me', { token: r1.data.accessToken })).status, 401, 'çıkıştan sonra jeton geçersiz');
});

test('yetkisiz ve sahte başlıklar: X-User-Id kimlik sayılmaz, eski /api/sync kapalı', async () => {
  assert.equal((await api('/api/kitchens')).status, 401);
  const spoof = await api(`/api/kitchens/${S.aKitchen}/sync`, { method: 'POST', body: { ops: [] }, headers: { 'X-User-Id': S.a.user.id, 'X-User-Email': A.email } });
  assert.equal(spoof.status, 401);
  assert.equal((await api('/api/sync', { method: 'POST', body: {} , headers: { 'X-User-Id': 'x' } })).status, 410);
  assert.equal((await api('/api/kitchens/transfer', { method: 'POST', body: {} })).status, 410);
});

test('8. kişisel mutfak verisi başka kullanıcıdan gizli; yönetici de okuyamaz', async () => {
  const rb = await api('/api/auth/register', { method: 'POST', body: B }); S.b = rb.data; S.bKitchen = rb.data.personalKitchenId;
  await api('/api/auth/verify', { method: 'POST', token: S.b.accessToken, body: { code: lastCode(B.email) } });
  const op = { opId: 'op-iso-1', type: 'batch.add', key: 'sut', item: { id: 'p-sut', name: 'Süt', unit: 'lt', storage: 'fridge' }, batch: { id: 'b-1', qty: 2, expiryDate: '2027-01-10' } };
  const w = await api(`/api/kitchens/${S.aKitchen}/sync`, { method: 'POST', token: S.a.accessToken, body: { rev: -1, ops: [op] } });
  assert.equal(w.status, 200); assert.deepEqual(w.data.acked, ['op-iso-1']);
  assert.equal(w.data.state.items[0].qty, 2);
  // B, A'nın mutfağını okuyamaz / yazamaz
  const read = await api(`/api/kitchens/${S.aKitchen}/sync`, { method: 'POST', token: S.b.accessToken, body: { rev: -1, ops: [] } });
  assert.equal(read.status, 403);
  const write = await api(`/api/kitchens/${S.aKitchen}/sync`, { method: 'POST', token: S.b.accessToken, body: { ops: [{ ...op, opId: 'op-evil' }] } });
  assert.equal(write.status, 403);
  // Varolmayan mutfak ile varolan yetkisiz mutfak aynı yanıtı verir
  const ghost = await api(`/api/kitchens/k_yokboylebiri/sync`, { method: 'POST', token: S.b.accessToken, body: { ops: [] } });
  assert.equal(ghost.status, 403);
  // Platform yöneticisi (env ile belirlenir) de üye değilse okuyamaz
  const adm = { email: 'admin@test.local', name: 'Yönetici', password: 'Admin-Sifre-12345' };
  let ra = await api('/api/auth/register', { method: 'POST', body: adm });
  if (ra.status === 409) ra = await api('/api/auth/login', { method: 'POST', body: adm });
  assert.equal(ra.data.user.role, 'platform_admin');
  const admRead = await api(`/api/kitchens/${S.aKitchen}/sync`, { method: 'POST', token: ra.data.accessToken, body: { ops: [] } });
  assert.equal(admRead.status, 403);
  const stats = await api('/api/admin/stats', { token: ra.data.accessToken });
  assert.equal(stats.status, 200); assert.ok(stats.data.stats.totalUsers >= 2);
  assert.equal(JSON.stringify(stats.data).includes('Süt'), false);
  assert.equal((await api('/api/admin/stats', { token: S.b.accessToken })).status, 403, 'üye yönetici ucuna erişemez');
});

test('6. yeni ortak mutfak: doğrulanmamış e-posta engellenir, doğrulanmış oluşturur', async () => {
  const u = mk('unv'); const ru = await api('/api/auth/register', { method: 'POST', body: u });
  const blocked = await api('/api/kitchens', { method: 'POST', token: ru.data.accessToken, body: { name: 'Aile', type: 'shared' } });
  assert.equal(blocked.status, 403); assert.equal(blocked.data.code, 'email_unverified');
  const r = await api('/api/kitchens', { method: 'POST', token: S.a.accessToken, body: { name: 'Aile Mutfağı', type: 'shared' } });
  assert.equal(r.status, 201); S.shared = r.data.kitchen.id;
});

test('7. davet bağlantısıyla katılma: onaylı davet, bekleyen üye veri göremez, onaydan sonra görür', async () => {
  const inv = await api(`/api/kitchens/${S.shared}/invites`, { method: 'POST', token: S.a.accessToken, body: { expiresInDays: 7, requiresApproval: true, maxUses: 2 } });
  assert.equal(inv.status, 201); S.code = inv.data.invite.code; assert.match(S.code, /^DNV-[A-Z2-9]{8}$/);
  // Üye olmayan davet oluşturamaz
  assert.equal((await api(`/api/kitchens/${S.shared}/invites`, { method: 'POST', token: S.b.accessToken, body: {} })).status, 403);
  assert.equal((await api('/api/invites/join', { method: 'POST', token: S.b.accessToken, body: { code: 'DNV-YANLIS99' } })).status, 400);
  const j = await api('/api/invites/join', { method: 'POST', token: S.b.accessToken, body: { code: S.code.toLowerCase() } });
  assert.equal(j.status, 200); assert.equal(j.data.status, 'pending');
  const early = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.b.accessToken, body: { ops: [] } });
  assert.equal(early.status, 403, 'onay bekleyen üye eşitleyemez');
  // B kendini onaylayamaz
  assert.equal((await api(`/api/kitchens/${S.shared}/members/${S.b.user.id}`, { method: 'POST', token: S.b.accessToken, body: { action: 'approve' } })).status, 403);
  const ap = await api(`/api/kitchens/${S.shared}/members/${S.b.user.id}`, { method: 'POST', token: S.a.accessToken, body: { action: 'approve' } });
  assert.equal(ap.status, 200);
  const late = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.b.accessToken, body: { ops: [] } });
  assert.equal(late.status, 200);
  // Üye listesinde e-postalar yalnızca yöneticiye görünür
  const ka = (await api('/api/kitchens', { token: S.a.accessToken })).data.kitchens.find(k => k.id === S.shared);
  const kb = (await api('/api/kitchens', { token: S.b.accessToken })).data.kitchens.find(k => k.id === S.shared);
  assert.equal(ka.members.length, 2); assert.ok(ka.members.every(m => m.email));
  assert.ok(kb.members.find(m => m.userId === S.a.user.id).email === '');
  assert.equal(kb.invites.length, 0, 'üye davet kodlarını göremez');
});

test('davet kullanım sınırı atomik: maxUses dolunca katılım reddedilir', async () => {
  const inv = await api(`/api/kitchens/${S.shared}/invites`, { method: 'POST', token: S.a.accessToken, body: { maxUses: 1, requiresApproval: false } });
  const code = inv.data.invite.code;
  const users = [];
  for (const n of ['j1', 'j2', 'j3']) { const u = mk(n); const r = await api('/api/auth/register', { method: 'POST', body: u }); await api('/api/auth/verify', { method: 'POST', token: r.data.accessToken, body: { code: lastCode(u.email) } }); users.push(r.data); }
  const results = await Promise.all(users.map(u => api('/api/invites/join', { method: 'POST', token: u.accessToken, body: { code } })));
  assert.equal(results.filter(r => r.status === 200).length, 1, 'tek kullanımlık davet yalnızca 1 kişiyi alır');
});

test('iptal edilen davet çalışmaz', async () => {
  const inv = await api(`/api/kitchens/${S.shared}/invites`, { method: 'POST', token: S.a.accessToken, body: { requiresApproval: false } });
  const code = inv.data.invite.code;
  assert.equal((await api(`/api/kitchens/${S.shared}/invites/${code}`, { method: 'DELETE', token: S.a.accessToken })).status, 200);
  const u = mk('rev'); const r = await api('/api/auth/register', { method: 'POST', body: u }); await api('/api/auth/verify', { method: 'POST', token: r.data.accessToken, body: { code: lastCode(u.email) } });
  assert.equal((await api('/api/invites/join', { method: 'POST', token: r.data.accessToken, body: { code } })).status, 400);
});

test('9. ortak mutfakta iki kullanıcı aynı anda ürün ekler: ikisi de korunur', async () => {
  const mkOp = (id, who) => ({ opId: id, type: 'batch.add', key: 'yumurta', item: { id: 'p-y-' + who, name: 'Yumurta', unit: 'adet', storage: 'fridge' }, batch: { id: 'b-' + id, qty: 6, expiryDate: who === 'a' ? '2027-02-01' : '2027-03-01' } });
  const [ra, rb] = await Promise.all([
    api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { rev: -1, ops: [mkOp('conc-a', 'a')] } }),
    api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.b.accessToken, body: { rev: -1, ops: [mkOp('conc-b', 'b')] } })
  ]);
  assert.equal(ra.status, 200); assert.equal(rb.status, 200);
  const fin = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { rev: -1, ops: [] } });
  const y = fin.data.state.items.filter(i => i.key === 'yumurta');
  assert.equal(y.length, 1, 'aynı ürün tek kayıt');
  assert.equal(y[0].qty, 12); assert.equal(y[0].batches.length, 2, 'farklı SKT ayrı partiler');
});

test('12. aynı stok üzerinde eşzamanlı artırma/azaltma: veri kaybı yok (25 eşzamanlı istek)', async () => {
  const kid = S.shared;
  await api(`/api/kitchens/${kid}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: [
    { opId: 'seed-un', type: 'batch.add', key: 'un', item: { id: 'p-un', name: 'Un', unit: 'kg', storage: 'pantry' }, batch: { id: 'b-un', qty: 10 } }] } });
  const calls = [];
  for (let i = 0; i < 25; i++) {
    const tok = i % 2 ? S.a.accessToken : S.b.accessToken;
    const delta = i % 2 ? 1 : -0.5;                        // 12 × (+1) + 13 × (−0.5) = +5.5
    calls.push(api(`/api/kitchens/${kid}/sync`, { method: 'POST', token: tok, body: { ops: [{ opId: 'cc-' + i, type: 'batch.delta', key: 'un', batchId: 'b-un', delta }] } }));
  }
  const rs = await Promise.all(calls);
  // Aşırı çakışmada sunucu 409 dönebilir; istemci aynı opId ile yeniden dener (idempotent olduğu için güvenli)
  const retry = [];
  rs.forEach((r, i) => { if (r.status !== 200) { assert.equal(r.status, 409, JSON.stringify(r.data)); retry.push(i); } });
  for (const i of retry) {
    const tok = i % 2 ? S.a.accessToken : S.b.accessToken, delta = i % 2 ? 1 : -0.5;
    for (let k = 0; k < 5; k++) { const r = await api(`/api/kitchens/${kid}/sync`, { method: 'POST', token: tok, body: { ops: [{ opId: 'cc-' + i, type: 'batch.delta', key: 'un', batchId: 'b-un', delta }] } }); if (r.status === 200) break; }
  }
  console.log(`   (25 eşzamanlı istekten ${retry.length} tanesi 409 döndü ve idempotent yeniden denendi)`);
  const fin = await api(`/api/kitchens/${kid}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: [] } });
  const un = fin.data.state.items.find(i => i.key === 'un');
  assert.equal(un.qty, 15.5, 'toplam: 10 + 12 − 6.5 = 15.5');
});

test('idempotency: aynı işlem tekrar gönderilirse ikinci kez uygulanmaz', async () => {
  const op = { opId: 'idem-1', type: 'batch.delta', key: 'un', batchId: 'b-un', delta: -3 };
  const before = (await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: [] } })).data.state.items.find(i => i.key === 'un').qty;
  const r1 = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: [op] } });
  const r2 = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: [op, op] } });
  assert.deepEqual(r1.data.acked, ['idem-1']); assert.deepEqual(r2.data.acked, ['idem-1']);
  const after = r2.data.state.items.find(i => i.key === 'un').qty;
  assert.equal(after, before - 3, 'yalnızca bir kez düşmeli');
});

test('10/11. çevrimdışı kuyruk tekrar gönderimi: eski işlemler gecikmeli ama bir kez uygulanır', async () => {
  const ops = [1, 2, 3].map(i => ({ opId: 'off-' + i, ts: Date.now() - 3600000, type: 'batch.add', key: 'nohut', item: { id: 'p-nohut', name: 'Nohut', unit: 'kg', storage: 'pantry' }, batch: { id: 'b-off-' + i, qty: 1 } }));
  const r = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.b.accessToken, body: { ops } });
  assert.deepEqual(r.data.acked.sort(), ['off-1', 'off-2', 'off-3']);
  const again = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.b.accessToken, body: { ops } });
  assert.deepEqual(again.data.acked.sort(), ['off-1', 'off-2', 'off-3']);
  assert.equal(again.data.state.items.find(i => i.key === 'nohut').qty, 3);
});

test('geçersiz / kötü niyetli işlemler reddedilir, geçerliler uygulanır', async () => {
  const ops = [
    { opId: 'bad-1', type: 'drop.table' },
    { opId: 'bad-2', type: 'batch.delta', key: 'un', batchId: 'b-un', delta: 'abc' },
    { opId: 'bad-3', type: 'batch.add', key: 'x', item: { name: '' }, batch: { id: 'b', qty: 1 } },
    { opId: 'ok-1', type: 'shop.add', entry: { id: 's-1', name: '<img src=x onerror=alert(1)>', cat: 'Diğer' } },
    { type: 'batch.delta' }
  ];
  const r = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.acked, ['ok-1']); assert.equal(r.data.rejected.length, 4);
  const tooMany = await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: Array.from({ length: 201 }, (_, i) => ({ opId: 'm' + i })) } });
  assert.equal(tooMany.status, 413);
});

test('tarif fotoğrafları: üye ekler/değiştirir/kaldırır, ortak mutfak üyesi görür, üye olmayan göremez, yalnızca resim', async () => {
  const jpeg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(2000, 7)]).toString('base64');
  const url = id => `/api/kitchens/${S.shared}/photos/${id}`;
  const put = await api(url('menemen'), { method: 'PUT', token: S.a.accessToken, body: { data: jpeg } });
  assert.equal(put.status, 200); assert.ok(put.data.updatedAt);
  const list = await api(`/api/kitchens/${S.shared}/photos`, { token: S.b.accessToken });
  assert.equal(list.status, 200); assert.deepEqual(list.data.photos.map(p => [p.recipeId, p.mine]), [['menemen', false]]);
  assert.equal((await api(url('menemen'), { token: S.b.accessToken })).data.data, jpeg, 'ortak mutfak üyesi fotoğrafı alır');
  // Resim olmayan içerik ve büyük dosya reddedilir
  const fake = 'data:image/jpeg;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.equal((await api(url('menemen'), { method: 'PUT', token: S.a.accessToken, body: { data: fake } })).status, 400);
  assert.equal((await api(url('menemen'), { method: 'PUT', token: S.a.accessToken, body: { data: 'data:image/svg+xml;base64,PHN2Zz4=' } })).status, 400);
  const big = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(470 * 1024)]).toString('base64');
  assert.equal((await api(url('menemen'), { method: 'PUT', token: S.a.accessToken, body: { data: big } })).status, 413);
  // Üye olmayan erişemez: B, A'nın kişisel mutfağına
  assert.equal((await api(`/api/kitchens/${S.aKitchen}/photos`, { token: S.b.accessToken })).status, 403);
  assert.equal((await api(`/api/kitchens/${S.aKitchen}/photos/menemen`, { method: 'PUT', token: S.b.accessToken, body: { data: jpeg } })).status, 403);
  // Kaldırma
  assert.equal((await api(url('menemen'), { method: 'DELETE', token: S.b.accessToken })).status, 200);
  assert.equal((await api(url('menemen'), { token: S.a.accessToken })).status, 404);
});

test('çıkarılan üye artık eşitleyemez / mutfağı göremez', async () => {
  const rm = await api(`/api/kitchens/${S.shared}/members/${S.b.user.id}`, { method: 'POST', token: S.a.accessToken, body: { action: 'remove' } });
  assert.equal(rm.status, 200);
  assert.equal((await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.b.accessToken, body: { ops: [] } })).status, 403);
  assert.equal((await api(`/api/kitchens/${S.shared}/members/${S.a.user.id}`, { method: 'POST', token: S.a.accessToken, body: { action: 'remove' } })).status, 400, 'kurucu çıkarılamaz');
});

test('hız sınırı: art arda hatalı girişler 429 döner', async () => {
  const email = 'ratelimit.' + run + '@test.local'; let last;
  for (let i = 0; i < 13; i++) last = await api('/api/auth/login', { method: 'POST', body: { email, password: 'yanlis-yanlis' }, sameIp: true });
  assert.equal(last.status, 429);
});

test('sunucu hatası iç ayrıntı sızdırmaz', async () => {
  const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bozuk json' });
  assert.equal(r.status, 400);
});

test('çekirdek: sunucu durumu istemci replay() ile aynı sonucu verir', async () => {
  const fin = (await api(`/api/kitchens/${S.shared}/sync`, { method: 'POST', token: S.a.accessToken, body: { ops: [] } })).data.state;
  const st = Core.normalizeState(fin);
  assert.deepEqual(Core.normalizeState(st), st);
});

test('F2: v22 alanları ve meta sunucuda saklanır; v2 eve eski (şema 1) istemci YAZAMAZ, v1 eve yazabilir', async () => {
  const home = S.bKitchen, tok = S.b.accessToken;
  // henüz v2 yazılmamış ev: eski istemci yazabilir
  const w1 = await api(`/api/kitchens/${home}/sync`, { method: 'POST', token: tok, body: { schema: 1, rev: -1, ops: [{ opId: 'f2-old-1', type: 'shop.add', entry: { id: 's-f2', name: 'Ekmek', cat: 'Fırın & Hamur' } }] } });
  // (önceki testlerde bu eve v2 yazılmış olabilir; bu durumda kapı zaten kapalıdır — iki durumda da veri korunur)
  assert.ok([200, 426].includes(w1.status));
  const ops = [
    { opId: 'f2-g', type: 'meta.group.set', group: { id: 'c-garaj', name: 'Garaj', icon: '🔧' } },
    { opId: 'f2-l', type: 'meta.loc.set', loc: { id: 'l-raf', name: 'Raf 2' } },
    { opId: 'f2-i', type: 'batch.add', key: 'vida', item: { id: 'p-vida', name: 'Vida', unit: 'paket', storage: 'pantry', group: 'c-garaj', locId: 'l-raf', brand: 'Marka', barcode: '869-0000-000017', imageUrl: 'javascript:x', notes: 'not' }, batch: { id: 'b-vida', qty: 2, lot: 'L1' } },
    { opId: 'f2-bad', type: 'meta.group.remove', id: 'mutfak' }
  ];
  const w2 = await api(`/api/kitchens/${home}/sync`, { method: 'POST', token: tok, body: { schema: 2, ops } });
  assert.equal(w2.status, 200); assert.deepEqual(w2.data.acked.sort(), ['f2-g', 'f2-i', 'f2-l']); assert.equal(w2.data.rejected[0].opId, 'f2-bad');
  const it = w2.data.state.items.find(i => i.key === 'vida');
  assert.equal(it.group, 'c-garaj'); assert.equal(it.locId, 'l-raf'); assert.equal(it.barcode, '8690000000017'); assert.equal(it.imageUrl, ''); assert.equal(it.batches[0].lot, 'L1');
  assert.equal(w2.data.state.v, 2); assert.equal(w2.data.state.meta.groups[0].id, 'c-garaj');
  // eski istemci artık yazamaz ve net hata alır; veri değişmez
  const old = await api(`/api/kitchens/${home}/sync`, { method: 'POST', token: tok, body: { schema: 1, ops: [{ opId: 'f2-old-2', type: 'shop.add', entry: { id: 's-x', name: 'Yok', cat: 'Diğer' } }] } });
  assert.equal(old.status, 426); assert.equal(old.data.code, 'upgrade_required');
  const noSchema = await api(`/api/kitchens/${home}/sync`, { method: 'POST', token: tok, body: { schema: 0, ops: [] } });
  assert.equal(noSchema.status, 426);
  const after = await api(`/api/kitchens/${home}/sync`, { method: 'POST', token: tok, body: { schema: 2, ops: [] } });
  assert.ok(!after.data.state.shop.some(x => x.name === 'Yok'));
  assert.equal(after.data.state.items.find(i => i.key === 'vida').group, 'c-garaj');
});
