/* kitchen-core.js birim testleri (Node: node --test tests/) — ağ/depolama yok, saf mantık */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/kitchen-core.js');

const item = (name, extra = {}) => Object.assign({ id: 'p-' + C.normKey(name).replace(/\s/g, ''), name, cat: 'Süt & Yumurta', storage: 'fridge', unit: 'adet', full: 6, min: 2, netWeight: 0, netUnit: 'g', expiryPolicy: 'optional', dateType: 'SKT', batches: [] }, extra);
const batch = (id, qty, expiryDate = '') => ({ id, qty, pkgCount: 0, netWeight: 0, netUnit: 'g', expiryDate, dateType: 'SKT', addedAt: '2026-12-01' });
const state = (...items) => C.normalizeState({ items });
function apply(st, ops) { const s = C.normalizeState(st); ops.forEach(o => { const v = C.validateOp(o); assert.ok(v.op, JSON.stringify(v)); assert.ok(C.applyOp(s, v.op)); }); return s; }
const qty = (st, name) => (st.items.find(i => i.key === C.normKey(name)) || { qty: 0 }).qty;

test('normKey: Türkçe büyük/küçük harf ve aksan farkları aynı ürün sayılır', () => {
  assert.equal(C.normKey('SÜT'), C.normKey('süt'));
  assert.equal(C.normKey('Süt '), 'sut');
  assert.equal(C.normKey('Çiğ Köfte (Acılı)'), 'cig kofte acili');
  assert.equal(C.normKey('IRMIK'), C.normKey('ırmık'));
});

test('diff → apply: yerel değişiklik, taban durumdan aynı yerel duruma geri üretilir', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 2, '2027-01-01')] }), item('Un', { unit: 'kg', batches: [batch('b2', 5)] }));
  const next = C.cloneState(base);
  next.items[0].batches[0].qty = 1;                    // 1 lt tüketildi
  next.items[1].batches.push(batch('b3', 2, '2027-05-05'));
  next.items.push(item('Yumurta', { batches: [batch('b4', 10)] }));
  next.shop.push({ id: 's1', name: 'Ekmek', cat: 'Fırın & Hamur', pantryKey: '', auto: false, reason: '', done: false });
  const ops = C.diffStates(base, next);
  assert.deepEqual(C.normalizeState(apply(base, ops)), C.normalizeState(next));
});

test('diff: değişiklik yoksa işlem üretilmez (kuyruğu şişirmez)', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 2)] }));
  assert.equal(C.diffStates(base, C.cloneState(base)).length, 0);
});

test('stok azaltma FARK olarak taşınır (mutlak değer değil)', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 5)] }));
  const next = C.cloneState(base); next.items[0].batches[0].qty = 4;
  const ops = C.diffStates(base, next);
  assert.equal(ops.length, 1); assert.equal(ops[0].type, 'batch.delta'); assert.equal(ops[0].delta, -1);
});

test('iki cihaz aynı partiden eşzamanlı düşer: toplam kaybolmaz (son yazan ezmez)', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 10)] }));
  const devA = C.cloneState(base); devA.items[0].batches[0].qty = 7;   // A: −3
  const devB = C.cloneState(base); devB.items[0].batches[0].qty = 9;   // B: −1
  const opsA = C.diffStates(base, devA), opsB = C.diffStates(base, devB);
  const server = apply(apply(base, opsA), opsB);
  assert.equal(qty(server, 'Süt'), 6);
  assert.equal(qty(apply(apply(base, opsB), opsA), 'Süt'), 6, 'sıra önemli değil (değişmeli)');
});

test('aynı üründe iki cihaz farklı SKT ile ekler: tek ürün, iki ayrı parti', () => {
  const base = C.emptyState();
  const a = state(item('Yumurta', { batches: [batch('bA', 6, '2027-02-01')] }));
  const b = state(item('Yumurta', { id: 'p-baska', batches: [batch('bB', 6, '2027-03-01')] }));
  const srv = apply(apply(base, C.diffStates(base, a)), C.diffStates(base, b));
  assert.equal(srv.items.length, 1);
  assert.equal(srv.items[0].batches.length, 2);
  assert.equal(srv.items[0].qty, 12);
});

test('FEFO: yerelde önce SKT yakın partiden düşen değişiklik doğru partiye delta olur', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('eski', 1, '2026-12-10'), batch('yeni', 1, '2027-02-01')] }));
  const next = C.cloneState(base); next.items[0].batches = next.items[0].batches.filter(b => b.id === 'yeni');
  const srv = apply(base, C.diffStates(base, next));
  assert.equal(srv.items[0].batches.length, 1); assert.equal(srv.items[0].batches[0].id, 'yeni');
});

test('başka cihaz partiyi tüketmişken eklenen miktar SKT ile yeniden oluşturulur', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 1, '2027-01-01')] }));
  const mine = C.cloneState(base); mine.items[0].batches[0].qty = 3;           // +2 (çevrimdışı)
  const opsMine = C.diffStates(base, mine);
  const afterOther = apply(base, [{ opId: 'o1', type: 'batch.delta', key: 'sut', batchId: 'b1', delta: -1 }]); // diğer cihaz bitirdi
  assert.equal(afterOther.items[0].batches.length, 0);
  const srv = apply(afterOther, opsMine);
  assert.equal(qty(srv, 'Süt'), 2); assert.equal(srv.items[0].batches[0].expiryDate, '2027-01-01');
});

test('azaltma sıfırın altına inmez; silinen üründeki gecikmiş işlem sessizce yok sayılır', () => {
  const st = apply(state(item('Süt', { unit: 'lt', batches: [batch('b1', 1)] })), [{ opId: 'o', type: 'batch.delta', key: 'sut', batchId: 'b1', delta: -5 }]);
  assert.equal(qty(st, 'Süt'), 0);
  const st2 = apply(C.emptyState(), [{ opId: 'o2', type: 'batch.delta', key: 'yok', batchId: 'x', delta: -1 }]);
  assert.equal(st2.items.length, 0);
});

test('item.remove yalnızca silenin bildiği partileri siler (aradan gelen yeni parti korunur)', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 1)] }));
  const next = C.emptyState();
  const del = C.diffStates(base, next);
  const withNew = apply(base, [{ opId: 'x', type: 'batch.add', key: 'sut', item: base.items[0], batch: batch('b2', 3) }]);
  const srv = apply(withNew, del);
  assert.equal(qty(srv, 'Süt'), 3);
});

test('seviye birimi 0–4 arasına sıkıştırılır', () => {
  const st = apply(C.emptyState(), [{ opId: 'a', type: 'batch.add', key: 'tuz', item: item('Tuz', { unit: 'seviye' }), batch: batch('b', 4) },
    { opId: 'b', type: 'batch.delta', key: 'tuz', batchId: 'b', delta: 3 }]);
  assert.equal(qty(st, 'Tuz'), 4);
});

test('alışveriş listesi: yinelenen ürün tekilleştirilir, işaretleme ve silme çalışır', () => {
  const e = { id: 's1', name: 'Süt', cat: 'Süt & Yumurta', pantryKey: 'sut', auto: true, reason: 'bitti', done: false };
  let st = apply(C.emptyState(), [{ opId: '1', type: 'shop.add', entry: e }, { opId: '2', type: 'shop.add', entry: { ...e, id: 's2' } }]);
  assert.equal(st.shop.length, 1);
  st = apply(st, [{ opId: '3', type: 'shop.set', key: 'p:sut', fields: { done: true } }]);
  assert.equal(st.shop[0].done, true);
  st = apply(st, [{ opId: '4', type: 'shop.remove', key: 'p:sut' }]);
  assert.equal(st.shop.length, 0);
});

test('menüler: ekle, güncelle, sil', () => {
  const m = { id: 'm1', name: 'Pazar', date: '2026-12-13', meal: 'Akşam Yemeği', people: 4, items: [{ foodId: 'mercimek-corbasi', qty: 1 }], updated: 1 };
  let st = apply(C.emptyState(), [{ opId: '1', type: 'menu.set', menu: m }]);
  st = apply(st, [{ opId: '2', type: 'menu.set', menu: { ...m, name: 'Pazar 2', updated: 2 } }]);
  assert.equal(st.menus.length, 1); assert.equal(st.menus[0].name, 'Pazar 2');
  st = apply(st, [{ opId: '3', type: 'menu.remove', id: 'm1' }]);
  assert.equal(st.menus.length, 0);
});

test('doğrulama: bilinmeyen tür, bozuk sayı, eksik anahtar, aşırı büyük değer reddedilir', () => {
  assert.ok(C.validateOp({ opId: 'a', type: 'rm -rf' }).error);
  assert.ok(C.validateOp({ opId: 'a', type: 'batch.delta', key: 'x', batchId: 'b', delta: NaN }).error);
  assert.ok(C.validateOp({ opId: 'a', type: 'batch.delta', key: 'x', batchId: 'b', delta: 1e12 }).error);
  assert.ok(C.validateOp({ type: 'batch.delta', key: 'x', batchId: 'b', delta: 1 }).error);
  assert.ok(C.validateOp({ opId: 'a b', type: 'menu.remove', id: 'x' }).error, 'opId karakter kümesi');
  assert.ok(C.validateOp({ opId: 'a', type: 'batch.add', item: { name: '' }, batch: { id: 'b', qty: 1 } }).error);
});

test('replay(): kuyruk, taban üzerine yeniden uygulanınca yerel görünümle aynı olur', () => {
  const base = state(item('Süt', { unit: 'lt', batches: [batch('b1', 4)] }));
  const local = C.cloneState(base); local.items[0].batches[0].qty = 3; local.items.push(item('Un', { unit: 'kg', batches: [batch('b9', 1)] }));
  const pending = C.diffStates(base, local);
  const serverMoved = apply(base, [{ opId: 'srv', type: 'batch.delta', key: 'sut', batchId: 'b1', delta: -2 }]);   // başkası 2 düştü
  const view = C.replay(serverMoved, pending);
  assert.equal(qty(view, 'Süt'), 1); assert.equal(qty(view, 'Un'), 1);
});

test('normalizeState: bozuk veri güvenle temizlenir ve sınırlanır', () => {
  const st = C.normalizeState({ items: [{ name: '  ', batches: [] }, { name: 'X', unit: 'zzz', storage: 'jj', batches: [{ id: 'b', qty: -5 }, { id: 'b2', qty: 1e99 }, 'str'] }], shop: [null, { name: 'A' }], menus: 5 });
  assert.equal(st.items.length, 1); assert.equal(st.items[0].unit, 'adet'); assert.equal(st.items[0].storage, 'pantry');
  assert.ok(st.items[0].qty <= C.LIMITS.maxQty);
  assert.equal(st.shop.length, 1);
});

test('v20 Worker biçimi (fridge/shopping) kayıpsız dönüştürülür ve kimlikler kararlıdır', () => {
  const legacy = { fridge: [{ name: 'Süt', qty: 2, unit: 'lt', batches: [{ qty: 2, expiryDate: '2027-01-01' }] }], shopping: [{ name: 'Ekmek' }] };
  const a = C.normalizeState(legacy), b = C.normalizeState(legacy);
  assert.deepEqual(a, b); assert.equal(a.items[0].qty, 2); assert.equal(a.shop.length, 1);
});

test('compactOps: aynı partiye art arda deltalar toplanır, birbirini sıfırlayanlar düşer', () => {
  const ops = [{ opId: '1', type: 'batch.delta', key: 'sut', batchId: 'b', delta: 1 }, { opId: '2', type: 'batch.delta', key: 'sut', batchId: 'b', delta: -1 },
    { opId: '3', type: 'batch.delta', key: 'un', batchId: 'c', delta: 2 }, { opId: '4', type: 'batch.delta', key: 'un', batchId: 'c', delta: 3 }];
  const out = C.compactOps(ops);
  assert.equal(out.length, 1); assert.equal(out[0].delta, 5);
});
