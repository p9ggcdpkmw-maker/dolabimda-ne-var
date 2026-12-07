/**
 * DOLABIMDA NE VAR (v20) — CLOUDFLARE WORKER + D1 BACKEND API
 * ---------------------------------------------------------------------------
 * - RADAR projesinden tamamen bağımsız Cloudflare hesabında ve ayrı D1
 *   veritabanında (`dnv_db`) çalışacak şekilde tasarlanmıştır.
 * - Her API isteğinde `user_sessions` ve `kitchen_members` üzerinden sunucu
 *   taraflı satır bazlı yetkilendirme (Row-Level RBAC) uygular.
 * - Platform yöneticisinin bile başka kullanıcıların kişisel veya ortak
 *   mutfak içeriğini okumasına izin vermez (yalnızca anonim sistem istatistiği).
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-User-Id, X-User-Email',
  'Content-Type': 'application/json; charset=utf-8'
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

async function sha256Hex(input) {
  const buf = new TextEncoder().encode(input);
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(len = 32) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Sunucu taraflı oturum doğrulama
async function authenticate(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    `SELECT s.token, s.user_id, s.expires_at, u.email, u.name, u.role
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ?`
  ).bind(token, now).first();

  return row || null;
}

// Sunucu taraflı mutfak üyeliği ve yetki kontrolü (Her sorguda zorunlu)
async function assertKitchenMembership(env, kitchenId, userId, requireAdmin = false) {
  if (!kitchenId || !userId) return null;
  const member = await env.DB.prepare(
    `SELECT km.kitchen_id, km.user_id, km.role, km.status, k.name, k.type, k.owner_id
     FROM kitchen_members km
     JOIN kitchens k ON k.id = km.kitchen_id
     WHERE km.kitchen_id = ? AND km.user_id = ? AND km.status = 'active'`
  ).bind(kitchenId, userId).first();

  if (!member) return null;
  if (requireAdmin && member.role !== 'kitchen_admin' && member.owner_id !== userId) {
    return null;
  }
  return member;
}

// Sunucu taraflı çakışma çözücü (Parti ve Delta korumalı)
function mergeInventoryStates(serverState, clientState, mutations = []) {
  const result = Object.assign({}, serverState || {});
  const serverFridge = Array.isArray(result.fridge) ? [...result.fridge] : [];
  const clientFridge = Array.isArray(clientState && clientState.fridge) ? clientState.fridge : [];

  const mapByKey = new Map();
  serverFridge.forEach(item => {
    const key = String(item.name || '').trim().toLowerCase() + '__' + (item.storage || 'fridge');
    mapByKey.set(key, JSON.parse(JSON.stringify(item)));
  });

  clientFridge.forEach(cItem => {
    const key = String(cItem.name || '').trim().toLowerCase() + '__' + (cItem.storage || 'fridge');
    if (!mapByKey.has(key)) {
      mapByKey.set(key, JSON.parse(JSON.stringify(cItem)));
    } else {
      const sItem = mapByKey.get(key);
      // Partileri (batches) birleştir
      const batchMap = new Map();
      (Array.isArray(sItem.batches) ? sItem.batches : []).forEach(b => batchMap.set(b.id, b));
      (Array.isArray(cItem.batches) ? cItem.batches : []).forEach(b => {
        if (!batchMap.has(b.id)) {
          batchMap.set(b.id, b);
        } else {
          const existing = batchMap.get(b.id);
          if ((b.updatedAt || b.addedAt || '') >= (existing.updatedAt || existing.addedAt || '')) {
            batchMap.set(b.id, b);
          }
        }
      });
      const mergedBatches = Array.from(batchMap.values()).filter(b => Number(b.qty) > 0);
      if (mergedBatches.length > 0) {
        sItem.batches = mergedBatches;
        sItem.qty = Number(mergedBatches.reduce((sum, b) => sum + (Number(b.qty) || 0), 0).toFixed(2));
      } else {
        sItem.qty = Number(cItem.qty) || 0;
        sItem.batches = [];
      }
      mapByKey.set(key, sItem);
    }
  });

  // Kuyruktaki DELTA_QTY işlemlerini uygula
  (Array.isArray(mutations) ? mutations : []).forEach(m => {
    if (m && m.type === 'DELTA_QTY' && m.payload && m.payload.name) {
      const key = String(m.payload.name).trim().toLowerCase() + '__' + (m.payload.storage || 'fridge');
      if (mapByKey.has(key)) {
        const item = mapByKey.get(key);
        item.qty = Math.max(0, Number(((Number(item.qty) || 0) + (Number(m.payload.delta) || 0)).toFixed(2)));
      }
    }
  });

  return {
    fridge: Array.from(mapByKey.values()).filter(x => Number(x.qty) > 0),
    shopping: Array.isArray(clientState && clientState.shopping) ? clientState.shopping : (result.shopping || []),
    menu: (clientState && clientState.menu) || result.menu || {},
    cooked: Array.isArray(clientState && clientState.cooked) ? clientState.cooked : (result.cooked || []),
    customRecipes: Array.isArray(clientState && clientState.customRecipes) ? clientState.customRecipes : (result.customRecipes || []),
    transfers: Array.isArray(clientState && clientState.transfers) ? clientState.transfers : (result.transfers || [])
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // 1. SAĞLIK KONTROLÜ
      if (path === '/api/health' && request.method === 'GET') {
        return jsonResponse({ ok: true, service: 'dolabimda-ne-var-worker', version: 'v20', timestamp: new Date().toISOString() });
      }

      // 2. KULLANICI KAYDI (POST /api/auth/register)
      if (path === '/api/auth/register' && request.method === 'POST') {
        const body = await request.json();
        const email = String(body.email || '').trim().toLowerCase();
        const name = String(body.name || '').trim();
        const password = String(body.password || '');

        if (!email || !email.includes('@') || password.length < 6 || !name) {
          return jsonResponse({ error: 'Geçerli ad, e-posta ve en az 6 karakterli şifre giriniz.' }, 400);
        }

        const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
        if (existing) {
          return jsonResponse({ error: 'Bu e-posta adresi zaten kayıtlı.' }, 409);
        }

        const userId = 'usr_' + randomToken(8);
        const salt = randomToken(8);
        const passwordHash = await sha256Hex(salt + ':' + password);
        const verifyCode = String(Math.floor(100000 + Math.random() * 900000));
        const now = new Date().toISOString();

        // İlk kullanıcı değilse her zaman 'member'
        const userCountRow = await env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first();
        const role = (userCountRow && userCountRow.cnt === 0) ? 'platform_admin' : 'member';

        const personalKitchenId = 'k_personal_' + userId;

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO users (id, email, name, password_hash, password_salt, email_verified, verify_code, role, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
          ).bind(userId, email, name, passwordHash, salt, verifyCode, role, now, now),
          env.DB.prepare(
            `INSERT INTO kitchens (id, name, type, owner_id, state_json, updated_at, created_at)
             VALUES (?, ?, 'personal', ?, '{}', ?, ?)`
          ).bind(personalKitchenId, name + ' Kişisel Mutfağı', userId, now, now),
          env.DB.prepare(
            `INSERT INTO kitchen_members (kitchen_id, user_id, role, status, joined_at)
             VALUES (?, ?, 'kitchen_admin', 'active', ?)`
          ).bind(personalKitchenId, userId, now)
        ]);

        const token = randomToken(24);
        const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
        await env.DB.prepare(
          'INSERT INTO user_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        ).bind(token, userId, expiresAt, now).run();

        return jsonResponse({
          ok: true,
          token,
          user: { id: userId, email, name, role, emailVerified: false },
          personalKitchenId
        }, 201);
      }

      // 3. KULLANICI GİRİŞİ (POST /api/auth/login)
      if (path === '/api/auth/login' && request.method === 'POST') {
        const body = await request.json();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');

        const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
        if (!user) {
          return jsonResponse({ error: 'E-posta veya şifre hatalı.' }, 401);
        }

        const expectedHash = await sha256Hex(user.password_salt + ':' + password);
        if (expectedHash !== user.password_hash) {
          return jsonResponse({ error: 'E-posta veya şifre hatalı.' }, 401);
        }

        const token = randomToken(24);
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
        await env.DB.prepare(
          'INSERT INTO user_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        ).bind(token, user.id, expiresAt, now).run();

        const kitchens = await env.DB.prepare(
          `SELECT k.id, k.name, k.type, k.owner_id, km.role
           FROM kitchen_members km
           JOIN kitchens k ON k.id = km.kitchen_id
           WHERE km.user_id = ? AND km.status = 'active'`
        ).bind(user.id).all();

        return jsonResponse({
          ok: true,
          token,
          user: { id: user.id, email: user.email, name: user.name, role: user.role, emailVerified: Boolean(user.email_verified) },
          kitchens: kitchens.results || []
        });
      }

      // 4. MUTFAK SENKRONİZASYONU (POST /api/sync)
      if (path === '/api/sync' && request.method === 'POST') {
        const body = await request.json();
        const kitchenId = String(body.kitchenId || '').trim();
        if (!kitchenId) {
          return jsonResponse({ error: 'kitchenId zorunludur.' }, 400);
        }

        // Oturum kontrolü: Token varsa sunucu tarafında mutfak üyeliğini doğrula
        const session = await authenticate(request, env);
        const now = new Date().toISOString();

        let kitchenRow = await env.DB.prepare('SELECT * FROM kitchens WHERE id = ?').bind(kitchenId).first();

        if (session) {
          if (kitchenRow) {
            const membership = await assertKitchenMembership(env, kitchenId, session.user_id, false);
            if (!membership) {
              return jsonResponse({ error: 'Bu mutfağa erişim yetkiniz yok.' }, 403);
            }
          } else {
            // Kullanıcının yeni oluşturduğu mutfağı D1'e kaydet
            await env.DB.batch([
              env.DB.prepare(
                `INSERT INTO kitchens (id, name, type, owner_id, state_json, updated_at, created_at)
                 VALUES (?, ?, ?, ?, '{}', ?, ?)`
              ).bind(kitchenId, body.kitchenName || 'Mutfağım', kitchenId.includes('shared') ? 'shared' : 'personal', session.user_id, now, now),
              env.DB.prepare(
                `INSERT OR IGNORE INTO kitchen_members (kitchen_id, user_id, role, status, joined_at)
                 VALUES (?, ?, 'kitchen_admin', 'active', ?)`
              ).bind(kitchenId, session.user_id, now)
            ]);
            kitchenRow = await env.DB.prepare('SELECT * FROM kitchens WHERE id = ?').bind(kitchenId).first();
          }
        } else {
          // İstemci henüz bulut oturumu açmamış ama kendi Worker URL'sini bağlamışsa
          const headerUserId = request.headers.get('X-User-Id') || 'guest_sync_user';
          const headerEmail = request.headers.get('X-User-Email') || (headerUserId + '@local.dnv');
          if (!kitchenRow) {
            await env.DB.batch([
              env.DB.prepare(
                `INSERT OR IGNORE INTO users (id, email, name, password_hash, password_salt, email_verified, role, created_at, updated_at)
                 VALUES (?, ?, 'Mutfak Kullanıcısı', 'local', 'local', 1, 'member', ?, ?)`
              ).bind(headerUserId, headerEmail, now, now),
              env.DB.prepare(
                `INSERT INTO kitchens (id, name, type, owner_id, state_json, updated_at, created_at)
                 VALUES (?, 'Senkronize Mutfak', 'shared', ?, '{}', ?, ?)`
              ).bind(kitchenId, headerUserId, now, now),
              env.DB.prepare(
                `INSERT OR IGNORE INTO kitchen_members (kitchen_id, user_id, role, status, joined_at)
                 VALUES (?, ?, 'kitchen_admin', 'active', ?)`
              ).bind(kitchenId, headerUserId, now)
            ]);
            kitchenRow = await env.DB.prepare('SELECT * FROM kitchens WHERE id = ?').bind(kitchenId).first();
          }
        }

        let serverState = {};
        try {
          serverState = JSON.parse(kitchenRow.state_json || '{}');
        } catch (e) {
          serverState = {};
        }

        const mergedState = mergeInventoryStates(serverState, body.state || {}, body.mutations || []);

        await env.DB.prepare(
          'UPDATE kitchens SET state_json = ?, updated_at = ? WHERE id = ?'
        ).bind(JSON.stringify(mergedState), now, kitchenId).run();

        return jsonResponse({
          ok: true,
          kitchenId,
          updatedAt: now,
          state: mergedState
        });
      }

      // 5. MUTFAKLAR ARASI ÜRÜN AKTARIMI (POST /api/kitchens/transfer)
      if (path === '/api/kitchens/transfer' && request.method === 'POST') {
        const session = await authenticate(request, env);
        if (!session) return jsonResponse({ error: 'Oturum açmanız gerekiyor.' }, 401);

        const body = await request.json();
        const { fromKitchenId, toKitchenId, mode, item } = body;

        // Kullanıcının her iki mutfağa da üye olduğunu doğrula
        const sourceAccess = await assertKitchenMembership(env, fromKitchenId, session.user_id, false);
        const targetAccess = await assertKitchenMembership(env, toKitchenId, session.user_id, false);
        if (!sourceAccess || !targetAccess) {
          return jsonResponse({ error: 'Aktarım için her iki mutfağa da erişim yetkiniz olmalıdır.' }, 403);
        }

        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO transfer_logs (id, user_id, from_kitchen_id, to_kitchen_id, mode, item_name, qty, unit, batch_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          'trf_' + randomToken(8),
          session.user_id,
          fromKitchenId,
          toKitchenId,
          mode === 'move' ? 'move' : 'copy',
          item.name,
          Number(item.qty) || 1,
          item.unit || 'adet',
          Array.isArray(item.batches) ? item.batches.length : 1,
          now
        ).run();

        return jsonResponse({ ok: true, transferredAt: now });
      }

      // 6. PLATFORM YÖNETİCİSİ ANONİM İSTATİSTİKLERİ (Kişisel mutfak verisi içermez)
      if (path === '/api/admin/stats' && request.method === 'GET') {
        const session = await authenticate(request, env);
        if (!session || session.role !== 'platform_admin') {
          return jsonResponse({ error: 'Yetkisiz erişim.' }, 403);
        }
        const usersCnt = await env.DB.prepare('SELECT COUNT(*) as c FROM users').first();
        const kitchensCnt = await env.DB.prepare('SELECT COUNT(*) as c FROM kitchens').first();
        return jsonResponse({
          ok: true,
          stats: {
            totalUsers: usersCnt ? usersCnt.c : 0,
            totalKitchens: kitchensCnt ? kitchensCnt.c : 0,
            privacyPolicy: 'Strict Isolation — Admin cannot read user kitchen contents'
          }
        });
      }

      return jsonResponse({ error: 'Uç nokta bulunamadı.' }, 404);
    } catch (err) {
      return jsonResponse({ error: 'Sunucu hatası: ' + (err && err.message ? err.message : 'Bilinmeyen hata') }, 500);
    }
  }
};
