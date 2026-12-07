/* v22 F2: çekirdek şema v2 — kayıpsız yükseltme, yeni alanlar, meta işlemleri, fark/yeniden oynatma sırası. */
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../js/kitchen-core.js');
const v1 = () => ({ v: 1, items: [
  { id: 'p-1', name: 'Süt', cat: 'Süt & Yumurta', storage: 'fridge', unit: 'lt', qty: 3, full: 3, min: 1,
    batches: [{ id: 'b1', qty: 1, expiryDate: '2027-01-01', dateType: 'SKT' }, { id: 'b2', qty: 2, expiryDate: '2027-02-01', dateType: 'SKT' }] },
  { id: 'p-2', name: 'Mercimek', cat: 'Bakliyat & Tahıl', storage: 'pantry', unit: 'kg', qty: 1, batches: [{ id: 'b3', qty: 1 }] }
], shop: [{ id: 's-1', name: 'Ekmek', cat: 'Fırın & Hamur' }], menus: [] });
const sum = s => ({ n: s.items.length, b: s.items.reduce((t, i) => t + i.batches.length, 0), q: s.items.reduce((t, i) => t + i.qty, 0), ids: s.items.map(i => i.id + ':' + i.batches.map(b => b.id)).join(), shop: s.shop.length });

test('SCHEMA_VERSION 2 ve v1 durum kayıpsız v2 olur', () => {
  assert.equal(C.SCHEMA_VERSION, 2);
  const a = C.normalizeState(v1());
  assert.equal(a.v, 2);
  assert.deepEqual(sum(a), { n: 2, b: 3, q: 4, ids: 'p-1:b1,b2,p-2:b3', shop: 1 });
  assert.equal(a.items[0].group, 'mutfak'); assert.equal(a.items[0].locId, 'fridge'); assert.equal(a.items[0].storage, 'fridge');
  assert.equal(a.items[1].locId, 'pantry'); assert.equal(a.items[0].barcode, ''); assert.deepEqual(a.meta, { groups: [], locations: [] });
  assert.deepEqual(C.normalizeState(a), a, 'ikinci normalize aynı sonucu verir (idempotent)');
});
test('yeni alanlar temizlenir: barkod rakam, görsel yalnızca https, tarih biçimi', () => {
  const it = C.sanitizeItemMeta({ name: 'X', barcode: '869-0000 000017', imageUrl: 'javascript:alert(1)', notes: 'n'.repeat(999), lastPurchase: '2026-13-40', brand: 'M' });
  assert.equal(it.barcode, '8690000000017'); assert.equal(it.imageUrl, ''); assert.equal(it.notes.length, 300); assert.equal(it.lastPurchase, '');
  assert.equal(C.sanitizeItemMeta({ name: 'Y', imageUrl: 'https://img.example.com/a.jpg' }).imageUrl, 'https://img.example.com/a.jpg');
  assert.equal(C.sanitizeItemMeta({ name: 'Z', barcode: '12' }).barcode, '');
});
test('yerleşik kategori/konum değiştirilemez ve silinemez', () => {
  assert.ok(C.validateOp({ opId: 'a', type: 'meta.group.set', group: { id: 'mutfak', name: 'x' } }).error);
  assert.ok(C.validateOp({ opId: 'a', type: 'meta.group.remove', id: 'temizlik' }).error);
  assert.ok(C.validateOp({ opId: 'a', type: 'meta.loc.set', loc: { id: 'fridge', name: 'x' } }).error);
  assert.ok(C.validateOp({ opId: 'a', type: 'meta.loc.remove', id: 'pantry' }).error);
  assert.equal(C.BUILTIN_GROUPS.map(g => g.id).join(), 'mutfak,temizlik,banyo,kisisel,evcil,diger');
});
test('kullanıcı kategorisi/konumu: ekle, ata, sil → ürün kaybolmaz', () => {
  const st = C.normalizeState(v1());
  const run = o => C.applyOp(st, C.validateOp(o).op);
  run({ opId: 'a', type: 'meta.group.set', group: { id: 'c-garaj', name: 'Garaj', icon: '🔧' } });
  run({ opId: 'b', type: 'meta.loc.set', loc: { id: 'l-dolap2', name: 'Üst dolap' } });
  run({ opId: 'c', type: 'item.set', key: 'mercimek', fields: { group: 'c-garaj', locId: 'l-dolap2' } });
  assert.equal(st.items[1].group, 'c-garaj'); assert.equal(st.items[1].locId, 'l-dolap2'); assert.equal(st.items[1].storage, 'pantry');
  run({ opId: 'd', type: 'meta.group.remove', id: 'c-garaj' }); run({ opId: 'e', type: 'meta.loc.remove', id: 'l-dolap2' });
  assert.equal(st.items[1].group, 'diger'); assert.equal(st.items[1].locId, 'pantry'); assert.equal(st.items.length, 2);
  assert.equal(C.normalizeState(Object.assign(C.cloneState(st), { items: st.items.map(i => Object.assign({}, i, { group: 'c-yok' })) })).items[0].group, 'diger');
});
test('storage ile locId tutarlı kalır (tarif/FEFO kodu storage okur)', () => {
  const st = C.normalizeState(v1());
  C.applyOp(st, C.validateOp({ opId: 'a', type: 'item.set', key: 'sut', fields: { storage: 'pantry' } }).op);
  assert.equal(st.items[0].locId, 'pantry');
  C.applyOp(st, C.validateOp({ opId: 'b', type: 'item.set', key: 'sut', fields: { locId: 'fridge' } }).op);
  assert.equal(st.items[0].storage, 'fridge');
});
test('fark: kategori işlemi, ona atanan ürün işleminden ÖNCE gelir ve yeniden oynatma doğru sonucu verir', () => {
  const a = C.normalizeState(v1()), b = C.cloneState(a);
  b.meta.groups.push({ id: 'c-x', name: 'Garaj', icon: '🔧' }); b.items[1].group = 'c-x'; b.items[1].brand = 'Marka'; b.items[0].batches[0].lot = 'L7';
  const ops = C.diffStates(a, b);
  assert.ok(ops.findIndex(o => o.type === 'meta.group.set') < ops.findIndex(o => o.type === 'item.set'));
  const r = C.replay(a, ops);
  assert.equal(r.items[1].group, 'c-x'); assert.equal(r.items[1].brand, 'Marka'); assert.equal(r.items[0].batches[0].lot, 'L7');
  assert.deepEqual(C.diffStates(r, b), [], 'oynatma sonrası fark kalmadı');
});
test('eski (v1) istemcinin op\'ları v2 alanlarını silmez', () => {
  const st = C.normalizeState(v1());
  C.applyOp(st, C.validateOp({ opId: 'a', type: 'item.set', key: 'sut', fields: { barcode: '8690000000017', group: 'banyo' } }).op);
  C.applyOp(st, C.validateOp({ opId: 'b', type: 'item.set', key: 'sut', fields: { min: 2 } }).op);   // v1 istemci yalnız min gönderir
  assert.equal(st.items[0].barcode, '8690000000017'); assert.equal(st.items[0].group, 'banyo'); assert.equal(st.items[0].min, 2);
});
test('sınırlar: kullanıcı kategorisi 30, konum 50', () => {
  const st = C.emptyState(); let ok = 0;
  for (let i = 0; i < 35; i++) ok += C.applyOp(st, C.validateOp({ opId: 'g' + i, type: 'meta.group.set', group: { id: 'c-' + i, name: 'G' + i } }).op) ? 1 : 0;
  assert.equal(ok, 30);
});
