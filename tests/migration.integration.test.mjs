/* v20 → v21 D1 geçiş testi. Sunucu, v20 şeması + tests/fixtures/v20-legacy-seed.sql yüklenip 0002 göçü uygulanmış bir yerel D1 ile çalışıyor olmalı
 * (tests/run-all.sh bunu otomatik kurar). Eski kullanıcı: SHA-256(salt:parola) hash'li, düz metin oturum jetonlu, platform_admin rolünde. */
import test from 'node:test';
import assert from 'node:assert/strict';
const BASE = process.env.BASE || 'http://localhost:8787', ORIGIN = 'http://localhost:8080';
let n = 1;
const api = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: Object.assign({ 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': `198.18.0.${n++}` }, token ? { Authorization: 'Bearer ' + token } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null; try { data = await r.json(); } catch (e) {} return { status: r.status, data };
};
const S = {};

test('eski düz metin oturum jetonu artık GEÇERSİZ', async () => {
  const r = await api('/api/auth/me', { token: 'plain-old-token' });
  assert.equal(r.status, 401);
});
test('eski kullanıcı eski parolasıyla girebilir (SHA-256 → PBKDF2 sessiz yükseltme)', async () => {
  const bad = await api('/api/auth/login', { method: 'POST', body: { email: 'eski@test.local', password: 'yanlis' } });
  assert.equal(bad.status, 401);
  const r = await api('/api/auth/login', { method: 'POST', body: { email: 'eski@test.local', password: 'EskiSifre123' } });
  assert.equal(r.status, 200); S.token = r.data.accessToken;
  const again = await api('/api/auth/login', { method: 'POST', body: { email: 'eski@test.local', password: 'EskiSifre123' } });
  assert.equal(again.status, 200, 'yükseltmeden sonra da aynı parola çalışmalı');
});
test('eski "platform_admin" rolü otomatik KALMAZ (yalnızca PLATFORM_ADMIN_EMAILS ile)', async () => {
  const r = await api('/api/auth/me', { token: S.token });
  assert.equal(r.data.user.role, 'member');
});
test('eski kişisel mutfak ve v20 stok/alışveriş verisi okunur (veri kaybı yok)', async () => {
  const ks = await api('/api/kitchens', { token: S.token });
  const k = ks.data.kitchens.find(x => x.id === 'k_legacy_personal'); assert.ok(k);
  const r = await api(`/api/kitchens/${k.id}/sync`, { method: 'POST', token: S.token, body: { rev: -1, ops: [] } });
  assert.equal(r.status, 200);
  const milk = r.data.state.items.find(i => i.name === 'Süt');
  assert.ok(milk && milk.qty === 2 && milk.unit === 'lt' && milk.batches[0].expiryDate === '2027-01-01');
  assert.ok(r.data.state.shop.some(s => s.name === 'Ekmek'));
  const r2 = await api(`/api/kitchens/${k.id}/sync`, { method: 'POST', token: S.token, body: { rev: -1, ops: [] } });
  assert.deepEqual(r2.data.state.items.map(i => i.id), r.data.state.items.map(i => i.id), 'eski veriden üretilen kimlikler kararlı olmalı');
});
