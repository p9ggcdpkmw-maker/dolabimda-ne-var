/**
 * DOLABIMDA NE VAR (v21) — CLOUDFLARE WORKER + D1 API
 * ---------------------------------------------------------------------------
 * RADAR projesinden tamamen bağımsız Cloudflare hesabı / D1 veritabanı için tasarlanmıştır.
 *
 * KİMLİK DOĞRULAMA
 *  - Parola: PBKDF2-SHA256 (100.000 yineleme, kullanıcıya özel 16 bayt tuz). Düz metin veya hızlı SHA-256 saklanmaz.
 *  - Oturum: kısa ömürlü erişim jetonu (1 saat) + döndürülen yenileme jetonu (30 gün). Sunucuda yalnızca
 *    jeton ÖZETİ (SHA-256) saklanır; çıkışta oturum silinir. İstemcinin gönderdiği X-User-Id benzeri başlıklar
 *    ASLA kimlik olarak kabul edilmez.
 *  - E-posta doğrulama ve şifre sıfırlama: 6 haneli kod, yalnızca HMAC özeti saklanır, e-posta ile gönderilir,
 *    API yanıtında ASLA dönmez. Deneme sayısı ve süre sınırlıdır.
 * YETKİLENDİRME
 *  - Her mutfak isteğinde kullanıcının o mutfağa aktif üyeliği sunucuda D1'den doğrulanır.
 *  - Platform yöneticisi yalnızca anonim sayıları görür; mutfak içeriğine üyelik olmadan erişemez.
 * SENKRONİZASYON
 *  - Tek protokol: POST /api/kitchens/:id/sync  { rev, ops:[...] }  (js/kitchen-core.js ile ortak mantık).
 *  - İşlemler opId ile tekrar-güvenli (idempotent); durum güncellemesi sürüm (version) denetimli ve atomiktir.
 */
import Core from '../js/kitchen-core.js';

const VERSION = 'v24';
const ACCESS_TTL_MS = 60 * 60 * 1000;               // 1 saat
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;    // 30 gün
const REFRESH_GRACE_MS = 60 * 1000;                 // yanıtı kaybolan yenilemeyi tolere et
const PBKDF2_ITER = 100000;                         // Workers üst sınırı
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;
const OP_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_BODY = 1024 * 1024;
const MAX_KITCHENS_PER_USER = 20;
const MAX_MEMBERS = 20;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/* ============================================================ yardımcılar */
class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code || ''; }
}
const nowIso = () => new Date().toISOString();

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}
function baseHeaders(request, env) {
  return Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  }, corsHeaders(request, env));
}
function json(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: baseHeaders(request, env) });
}

async function readJson(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw new HttpError(413, 'İstek çok büyük.');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'İstek çok büyük.');
  if (!text) return {};
  try { const v = JSON.parse(text); return (v && typeof v === 'object') ? v : {}; }
  catch (e) { throw new HttpError(400, 'Geçersiz JSON.'); }
}

const enc = new TextEncoder();
const toHex = buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function b64url(buf) { return b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

async function sha256Hex(input) { return toHex(await crypto.subtle.digest('SHA-256', enc.encode(input))); }
function randomBytes(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
function randomToken(n = 32) { return b64url(randomBytes(n)); }
function randomId(prefix) { return prefix + toHex(randomBytes(9)); }

function timingSafeEqual(a, b) {
  const x = String(a), y = String(b);
  if (x.length !== y.length) return false;
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return r === 0;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

async function pbkdf2(password, saltBytes, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations }, key, 256);
}
async function hashPassword(password) {
  const salt = randomBytes(16);
  const bits = await pbkdf2(password, salt, PBKDF2_ITER);
  return { hash: b64(bits), salt: b64(salt), iter: PBKDF2_ITER };
}
async function verifyPassword(user, password) {
  if (user.pw_iter && user.pw_iter > 0) {
    const bits = await pbkdf2(password, unb64(user.password_salt), user.pw_iter);
    return timingSafeEqual(b64(bits), user.password_hash);
  }
  // v20'den kalan eski (hızlı SHA-256) kayıtlar: doğrula, başarılıysa çağıran PBKDF2'ye yükseltir
  const legacy = await sha256Hex(user.password_salt + ':' + password);
  return timingSafeEqual(legacy, user.password_hash);
}

function sixDigitCode() {
  // Modulo yanlılığı olmadan 000000-999999
  const limit = 4294967296 - (4294967296 % 1000000);
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= limit);
  return String(a[0] % 1000000).padStart(6, '0');
}

function clientIp(request) { return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown'; }

function requireSecret(env) {
  if (!env.SERVER_SECRET || String(env.SERVER_SECRET).length < 32) {
    throw new HttpError(503, 'Sunucu yapılandırması eksik (SERVER_SECRET).', 'not_configured');
  }
}

/* ============================================================ hız sınırı (D1) */
async function rateLimit(env, key, limit, windowMs) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN reset_at <= ?3 THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
     RETURNING count, reset_at`
  ).bind(key, now + windowMs, now).first();
  if (row && row.count > limit) {
    const wait = Math.max(1, Math.ceil((row.reset_at - now) / 1000));
    throw new HttpError(429, `Çok fazla deneme. ${wait} saniye sonra tekrar deneyin.`, 'rate_limited');
  }
}

/* ============================================================ e-posta */
async function sendMail(env, to, subject, text) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return false;
  const url = env.MAIL_API_URL || 'https://api.resend.com/emails';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text })
    });
    return res.ok;
  } catch (e) { return false; }
}
const mailVerify = code => ({
  subject: 'Dolabımda Ne Var — e-posta doğrulama kodu',
  text: `Doğrulama kodunuz: ${code}\n\nBu kod 24 saat geçerlidir. Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz.`
});
const mailReset = code => ({
  subject: 'Dolabımda Ne Var — şifre sıfırlama kodu',
  text: `Şifre sıfırlama kodunuz: ${code}\n\nBu kod 15 dakika geçerlidir. Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmedi.`
});

/* ============================================================ oturum */
function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, emailVerified: !!u.email_verified };
}

async function issueSession(env, user, request) {
  const access = randomToken(32), refresh = randomToken(32);
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO user_sessions (id, user_id, access_hash, refresh_hash, access_expires_at, refresh_expires_at, created_at, last_used_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(randomId('ses_'), user.id, await sha256Hex(access), await sha256Hex(refresh),
    new Date(now + ACCESS_TTL_MS).toISOString(), new Date(now + REFRESH_TTL_MS).toISOString(),
    nowIso(), nowIso(), String(request.headers.get('User-Agent') || '').slice(0, 160)).run();
  return { accessToken: access, refreshToken: refresh, expiresIn: Math.floor(ACCESS_TTL_MS / 1000) };
}

async function roleFor(env, email) {
  const admins = String(env.PLATFORM_ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return admins.includes(email) ? 'platform_admin' : 'member';
}

async function authenticate(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token || token.length > 200) throw new HttpError(401, 'Oturum açmanız gerekiyor.', 'unauthorized');
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.access_expires_at, u.id, u.email, u.name, u.role, u.email_verified
     FROM user_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.access_hash = ?`
  ).bind(await sha256Hex(token)).first();
  if (!row) throw new HttpError(401, 'Oturum geçersiz.', 'unauthorized');
  if (row.access_expires_at <= nowIso()) throw new HttpError(401, 'Oturum süresi doldu.', 'token_expired');
  return row;
}

async function membership(env, kitchenId, userId) {
  return env.DB.prepare(
    `SELECT km.role, km.status, k.id, k.name, k.type, k.owner_id
     FROM kitchen_members km JOIN kitchens k ON k.id = km.kitchen_id
     WHERE km.kitchen_id = ? AND km.user_id = ?`
  ).bind(kitchenId, userId).first();
}
async function requireMember(env, kitchenId, userId, needAdmin = false) {
  const m = await membership(env, kitchenId, userId);
  // Üye olmayan ile mutfağı olmayan aynı yanıtı alır (mutfak kimliği sızdırılmaz)
  if (!m || m.status !== 'active') throw new HttpError(403, 'Bu mutfağa erişim yetkiniz yok.', 'forbidden');
  if (needAdmin && m.role !== 'kitchen_admin' && m.owner_id !== userId) throw new HttpError(403, 'Bu işlem için mutfak yöneticisi olmalısınız.', 'forbidden');
  return m;
}

/* ============================================================ doğrulama kodları */
async function createCode(env, userId, purpose, ttlMs) {
  requireSecret(env);
  const code = sixDigitCode();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_codes WHERE user_id = ? AND purpose = ?').bind(userId, purpose),
    env.DB.prepare('INSERT INTO auth_codes (id, user_id, purpose, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
      .bind(randomId('cd_'), userId, purpose, await hmacHex(env.SERVER_SECRET, `${purpose}:${userId}:${code}`),
        new Date(Date.now() + ttlMs).toISOString(), nowIso())
  ]);
  return code;
}
async function consumeCode(env, userId, purpose, code) {
  requireSecret(env);
  const row = await env.DB.prepare('SELECT * FROM auth_codes WHERE user_id = ? AND purpose = ?').bind(userId, purpose).first();
  if (!row || row.expires_at <= nowIso()) throw new HttpError(400, 'Kod geçersiz veya süresi dolmuş.', 'bad_code');
  if (row.attempts >= 5) {
    await env.DB.prepare('DELETE FROM auth_codes WHERE id = ?').bind(row.id).run();
    throw new HttpError(400, 'Çok fazla hatalı deneme. Yeni kod isteyin.', 'bad_code');
  }
  const expect = await hmacHex(env.SERVER_SECRET, `${purpose}:${userId}:${String(code || '').trim()}`);
  if (!timingSafeEqual(expect, row.code_hash)) {
    await env.DB.prepare('UPDATE auth_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
    throw new HttpError(400, 'Kod geçersiz veya süresi dolmuş.', 'bad_code');
  }
  await env.DB.prepare('DELETE FROM auth_codes WHERE id = ?').bind(row.id).run();
}

/* ============================================================ doğrulayıcılar */
function validEmail(e) { return typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function cleanName(n) { return String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
function validPassword(p) { return typeof p === 'string' && p.length >= 8 && p.length <= 128; }
function validKitchenId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(id); }

/* ============================================================ AUTH uç noktaları */
async function register(request, env, ctx) {
  requireSecret(env);
  await rateLimit(env, 'reg:ip:' + clientIp(request), 10, 3600000);
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  const name = cleanName(b.name);
  const password = b.password;
  if (!validEmail(email)) throw new HttpError(400, 'Geçerli bir e-posta adresi girin.');
  if (name.length < 2) throw new HttpError(400, 'Adınız en az 2 karakter olmalıdır.');
  if (!validPassword(password)) throw new HttpError(400, 'Şifre 8 ile 128 karakter arasında olmalıdır.');

  const dup = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (dup) throw new HttpError(409, 'Bu e-posta adresiyle zaten bir hesap bulunuyor.', 'email_taken');

  const pw = await hashPassword(password);
  const userId = randomId('usr_');
  const kitchenId = randomId('k_');
  const now = nowIso();
  const role = await roleFor(env, email);
  // Yalnızca tanıdık kişilerin (aile) kullandığı kurulumlar için: SKIP_EMAIL_VERIFY="1" ise hesap doğrulanmış açılır. Varsayılan: doğrulama gerekir.
  const preVerified = env.SKIP_EMAIL_VERIFY === '1' ? 1 : 0;
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO users (id, email, name, password_hash, password_salt, pw_iter, email_verified, role, created_at, updated_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(userId, email, name, pw.hash, pw.salt, pw.iter, preVerified, role, now, now),
      env.DB.prepare(`INSERT INTO kitchens (id, name, type, owner_id, state_json, version, updated_at, created_at)
                      VALUES (?, ?, 'personal', ?, ?, 0, ?, ?)`).bind(kitchenId, `${name} — Kişisel Mutfak`, userId, JSON.stringify(Core.emptyState()), now, now),
      env.DB.prepare(`INSERT INTO kitchen_members (kitchen_id, user_id, role, status, joined_at) VALUES (?, ?, 'kitchen_admin', 'active', ?)`)
        .bind(kitchenId, userId, now)
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) throw new HttpError(409, 'Bu e-posta adresiyle zaten bir hesap bulunuyor.', 'email_taken');
    throw e;
  }

  let mailOk = false;
  if (!preVerified) {
    const code = await createCode(env, userId, 'verify', VERIFY_TTL_MS);
    const m = mailVerify(code);
    mailOk = await sendMail(env, email, m.subject, m.text);   // kod yalnızca e-postayla gider, yanıta konmaz
  }
  const session = await issueSession(env, { id: userId }, request);
  return {
    status: 201,
    body: { ok: true, ...session, user: { id: userId, email, name, role, emailVerified: !!preVerified },
      personalKitchenId: kitchenId, verification: preVerified ? 'skipped' : (mailOk ? 'sent' : 'unavailable') }
  };
}

async function login(request, env) {
  requireSecret(env);
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  await rateLimit(env, 'login:ip:' + clientIp(request), 40, 900000);
  await rateLimit(env, 'login:em:' + email.slice(0, 254), 10, 900000);
  if (!validEmail(email) || !password || password.length > 128) throw new HttpError(401, 'E-posta veya şifre hatalı.', 'bad_credentials');

  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (!user) {
    await pbkdf2(password, randomBytes(16), PBKDF2_ITER);   // zamanlama farkını gizle
    throw new HttpError(401, 'E-posta veya şifre hatalı.', 'bad_credentials');
  }
  if (!(await verifyPassword(user, password))) throw new HttpError(401, 'E-posta veya şifre hatalı.', 'bad_credentials');

  if (!user.pw_iter) {   // eski SHA-256 kaydını sessizce PBKDF2'ye yükselt
    const pw = await hashPassword(password);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, pw_iter = ?, updated_at = ? WHERE id = ?')
      .bind(pw.hash, pw.salt, pw.iter, nowIso(), user.id).run();
  }
  const role = await roleFor(env, email);
  if (role !== user.role) {
    await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(role, user.id).run();
    user.role = role;
  }
  const session = await issueSession(env, user, request);
  return { status: 200, body: { ok: true, ...session, user: publicUser(user) } };
}

async function refresh(request, env) {
  const b = await readJson(request);
  const token = typeof b.refreshToken === 'string' ? b.refreshToken : '';
  if (!token || token.length > 200) throw new HttpError(401, 'Oturum yenilenemedi.', 'unauthorized');
  await rateLimit(env, 'refresh:ip:' + clientIp(request), 60, 900000);
  const h = await sha256Hex(token);
  const now = nowIso();
  const s = await env.DB.prepare(
    `SELECT id, user_id, refresh_hash, refresh_expires_at, prev_refresh_hash, prev_valid_until FROM user_sessions
     WHERE refresh_hash = ?1 OR (prev_refresh_hash = ?1 AND prev_valid_until > ?2)`
  ).bind(h, now).first();
  if (!s || s.refresh_expires_at <= now) throw new HttpError(401, 'Oturum yenilenemedi. Lütfen tekrar giriş yapın.', 'unauthorized');

  const access = randomToken(32), nextRefresh = randomToken(32);
  const t = Date.now();
  await env.DB.prepare(
    `UPDATE user_sessions SET access_hash = ?, refresh_hash = ?, prev_refresh_hash = ?, prev_valid_until = ?,
       access_expires_at = ?, last_used_at = ? WHERE id = ?`
  ).bind(await sha256Hex(access), await sha256Hex(nextRefresh), s.refresh_hash, new Date(t + REFRESH_GRACE_MS).toISOString(),
    new Date(t + ACCESS_TTL_MS).toISOString(), now, s.id).run();
  const user = await env.DB.prepare('SELECT id, email, name, role, email_verified FROM users WHERE id = ?').bind(s.user_id).first();
  return { status: 200, body: { ok: true, accessToken: access, refreshToken: nextRefresh, expiresIn: Math.floor(ACCESS_TTL_MS / 1000), user: publicUser(user) } };
}

async function logout(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (token) await env.DB.prepare('DELETE FROM user_sessions WHERE access_hash = ?').bind(await sha256Hex(token)).run();
  return { status: 200, body: { ok: true } };
}

async function verifyEmail(request, env, user) {
  const b = await readJson(request);
  await rateLimit(env, 'verify:' + user.id, 20, 3600000);
  if (user.email_verified) return { status: 200, body: { ok: true, emailVerified: true } };
  await consumeCode(env, user.id, 'verify', b.code);
  await env.DB.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').bind(nowIso(), user.id).run();
  return { status: 200, body: { ok: true, emailVerified: true } };
}

async function resendVerification(request, env, user) {
  if (user.email_verified) return { status: 200, body: { ok: true, emailVerified: true } };
  await rateLimit(env, 'resend:' + user.id, 3, 600000);
  const code = await createCode(env, user.id, 'verify', VERIFY_TTL_MS);
  const m = mailVerify(code);
  const ok = await sendMail(env, user.email, m.subject, m.text);
  return { status: 200, body: { ok: true, verification: ok ? 'sent' : 'unavailable' } };
}

async function forgotPassword(request, env, ctx) {
  requireSecret(env);
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  await rateLimit(env, 'forgot:ip:' + clientIp(request), 20, 3600000);
  if (validEmail(email)) {
    await rateLimit(env, 'forgot:em:' + email, 5, 3600000);
    const user = await env.DB.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first();
    if (user) {
      const code = await createCode(env, user.id, 'reset', RESET_TTL_MS);
      const m = mailReset(code);
      const p = sendMail(env, user.email, m.subject, m.text);
      if (ctx && ctx.waitUntil) ctx.waitUntil(p);   // yanıt süresi kullanıcı var/yok bilgisini sızdırmaz
      else await p;
    }
  }
  // Hesap var mı yok mu belli etmeyen sabit yanıt
  return { status: 200, body: { ok: true, message: 'Bu e-posta kayıtlıysa sıfırlama kodu gönderildi.' } };
}

async function resetPassword(request, env) {
  requireSecret(env);
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  await rateLimit(env, 'reset:ip:' + clientIp(request), 20, 3600000);
  await rateLimit(env, 'reset:em:' + email, 10, 3600000);
  if (!validPassword(b.newPassword)) throw new HttpError(400, 'Yeni şifre 8 ile 128 karakter arasında olmalıdır.');
  const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (!user) throw new HttpError(400, 'Kod geçersiz veya süresi dolmuş.', 'bad_code');
  await consumeCode(env, user.id, 'reset', b.code);
  const pw = await hashPassword(b.newPassword);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, pw_iter = ?, email_verified = 1, updated_at = ? WHERE id = ?')
      .bind(pw.hash, pw.salt, pw.iter, nowIso(), user.id),
    env.DB.prepare('DELETE FROM user_sessions WHERE user_id = ?').bind(user.id)    // tüm cihazlardaki oturumlar kapanır
  ]);
  return { status: 200, body: { ok: true } };
}

/* ============================================================ MUTFAKLAR */
async function listKitchens(env, user) {
  // Sorgu sayısı sabit tutulur (D1 ücretsiz plan: istek başına en fazla 50 sorgu)
  const rows = await env.DB.prepare(
    `SELECT k.id, k.name, k.type, k.owner_id, k.version, km.role, km.status
     FROM kitchen_members km JOIN kitchens k ON k.id = km.kitchen_id
     WHERE km.user_id = ? ORDER BY k.created_at`
  ).bind(user.id).all();
  const mine = rows.results || [];
  const memRows = await env.DB.prepare(
    `SELECT km2.kitchen_id, km2.user_id, km2.role, km2.status, km2.joined_at, u.name, u.email
     FROM kitchen_members km1
     JOIN kitchen_members km2 ON km2.kitchen_id = km1.kitchen_id
     JOIN users u ON u.id = km2.user_id
     WHERE km1.user_id = ? AND km1.status = 'active' ORDER BY km2.joined_at`
  ).bind(user.id).all();
  const invRows = await env.DB.prepare(
    `SELECT i.kitchen_id, i.code, i.expires_at, i.max_uses, i.uses_count, i.requires_approval
     FROM kitchen_invites i
     JOIN kitchen_members km ON km.kitchen_id = i.kitchen_id AND km.user_id = ? AND km.status = 'active' AND km.role = 'kitchen_admin'
     WHERE i.revoked = 0 AND i.expires_at > ? ORDER BY i.created_at DESC`
  ).bind(user.id, nowIso()).all();
  return mine.map(k => {
    if (k.status !== 'active') return { id: k.id, name: k.name, type: k.type, status: k.status, members: [] };
    const isAdmin = k.role === 'kitchen_admin' || k.owner_id === user.id;
    return {
      id: k.id, name: k.name, type: k.type, ownerId: k.owner_id, role: k.role, status: k.status, rev: k.version,
      members: (memRows.results || []).filter(m => m.kitchen_id === k.id).map(m => ({
        userId: m.user_id, displayName: m.name, role: m.role, status: m.status, joinedAt: m.joined_at,
        email: isAdmin || m.user_id === user.id ? m.email : ''     // e-posta yalnızca yöneticilere / kişinin kendisine
      })),
      invites: isAdmin ? (invRows.results || []).filter(i => i.kitchen_id === k.id).slice(0, 20).map(i => ({
        code: i.code, expiresAt: i.expires_at, maxUses: i.max_uses, uses: i.uses_count, requiresApproval: !!i.requires_approval
      })) : []
    };
  });
}

async function createKitchen(request, env, user) {
  await rateLimit(env, 'mkk:' + user.id, 10, 3600000);
  const b = await readJson(request);
  const name = cleanName(b.name);
  const type = b.type === 'personal' ? 'personal' : 'shared';
  if (name.length < 2) throw new HttpError(400, 'Mutfak adı en az 2 karakter olmalıdır.');
  if (type === 'shared' && !user.email_verified) throw new HttpError(403, 'Ortak mutfak oluşturmak için önce e-posta adresinizi doğrulayın.', 'email_unverified');
  const cnt = await env.DB.prepare(`SELECT COUNT(*) AS c FROM kitchen_members WHERE user_id = ? AND status = 'active'`).bind(user.id).first();
  if (cnt && cnt.c >= MAX_KITCHENS_PER_USER) throw new HttpError(400, 'Üye olunabilecek en fazla mutfak sayısına ulaştınız.');
  const id = randomId('k_');
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO kitchens (id, name, type, owner_id, state_json, version, updated_at, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`)
      .bind(id, name, type, user.id, JSON.stringify(Core.emptyState()), now, now),
    env.DB.prepare(`INSERT INTO kitchen_members (kitchen_id, user_id, role, status, joined_at) VALUES (?, ?, 'kitchen_admin', 'active', ?)`).bind(id, user.id, now)
  ]);
  return { status: 201, body: { ok: true, kitchen: { id, name, type } } };
}

function newInviteCode() {
  const a = randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += INVITE_ALPHABET[a[i] % 32];     // 32 harf: modulo yanlılığı yok
  return 'DNV-' + s;
}

async function createInvite(request, env, user, kitchenId) {
  const m = await requireMember(env, kitchenId, user.id, true);
  if (m.type !== 'shared') throw new HttpError(400, 'Kişisel mutfaklara üye davet edilemez. Ortak mutfak oluşturun.');
  if (!user.email_verified) throw new HttpError(403, 'Davet oluşturmak için önce e-posta adresinizi doğrulayın.', 'email_unverified');
  await rateLimit(env, 'inv:' + user.id, 20, 3600000);
  const b = await readJson(request);
  const days = Math.min(30, Math.max(1, Math.round(Number(b.expiresInDays) || 7)));
  const maxUses = Math.min(20, Math.max(1, Math.round(Number(b.maxUses) || 10)));
  const code = newInviteCode();
  await env.DB.prepare(
    `INSERT INTO kitchen_invites (code, kitchen_id, created_by, expires_at, max_uses, uses_count, requires_approval, revoked, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)`
  ).bind(code, kitchenId, user.id, new Date(Date.now() + days * 86400000).toISOString(), maxUses, b.requiresApproval === false ? 0 : 1, nowIso()).run();
  return { status: 201, body: { ok: true, invite: { code, expiresInDays: days, maxUses, requiresApproval: b.requiresApproval !== false } } };
}

async function revokeInvite(env, user, kitchenId, code) {
  await requireMember(env, kitchenId, user.id, true);
  await env.DB.prepare('UPDATE kitchen_invites SET revoked = 1 WHERE code = ? AND kitchen_id = ?').bind(String(code).toUpperCase(), kitchenId).run();
  return { status: 200, body: { ok: true } };
}

async function joinByInvite(request, env, user) {
  await rateLimit(env, 'join:user:' + user.id, 10, 3600000);
  await rateLimit(env, 'join:ip:' + clientIp(request), 30, 3600000);
  if (!user.email_verified) throw new HttpError(403, 'Bir mutfağa katılmak için önce e-posta adresinizi doğrulayın.', 'email_unverified');
  const b = await readJson(request);
  const code = String(b.code || '').trim().toUpperCase();
  if (!/^DNV-[A-Z0-9]{4,12}$/.test(code)) throw new HttpError(400, 'Geçersiz veya süresi dolmuş davet kodu.');
  const inv = await env.DB.prepare(
    `SELECT i.code, i.kitchen_id, i.requires_approval, k.name FROM kitchen_invites i JOIN kitchens k ON k.id = i.kitchen_id
     WHERE i.code = ? AND i.revoked = 0 AND i.expires_at > ? AND i.uses_count < i.max_uses AND k.type = 'shared'`
  ).bind(code, nowIso()).first();
  if (!inv) throw new HttpError(400, 'Geçersiz veya süresi dolmuş davet kodu.');

  const existing = await membership(env, inv.kitchen_id, user.id);
  if (existing) {
    return { status: 200, body: { ok: true, already: true, status: existing.status, kitchenId: inv.kitchen_id, kitchenName: inv.name } };
  }
  const cnt = await env.DB.prepare(`SELECT COUNT(*) AS c FROM kitchen_members WHERE kitchen_id = ?`).bind(inv.kitchen_id).first();
  if (cnt && cnt.c >= MAX_MEMBERS) throw new HttpError(400, 'Bu mutfak üye sınırına ulaşmış.');
  const mine = await env.DB.prepare(`SELECT COUNT(*) AS c FROM kitchen_members WHERE user_id = ?`).bind(user.id).first();
  if (mine && mine.c >= MAX_KITCHENS_PER_USER) throw new HttpError(400, 'Üye olunabilecek en fazla mutfak sayısına ulaştınız.');

  // Kullanım sayacı atomik artırılır; sınır aşıldıysa güncelleme 0 satır etkiler
  const upd = await env.DB.prepare(
    `UPDATE kitchen_invites SET uses_count = uses_count + 1 WHERE code = ? AND uses_count < max_uses AND revoked = 0 AND expires_at > ?`
  ).bind(code, nowIso()).run();
  if (!upd.meta || upd.meta.changes !== 1) throw new HttpError(400, 'Geçersiz veya süresi dolmuş davet kodu.');
  const status = inv.requires_approval ? 'pending' : 'active';
  await env.DB.prepare(`INSERT OR IGNORE INTO kitchen_members (kitchen_id, user_id, role, status, joined_at) VALUES (?, ?, 'member', ?, ?)`)
    .bind(inv.kitchen_id, user.id, status, nowIso()).run();
  return { status: 200, body: { ok: true, status, kitchenId: inv.kitchen_id, kitchenName: inv.name } };
}

async function memberAction(request, env, user, kitchenId, targetUserId) {
  const m = await requireMember(env, kitchenId, user.id, true);
  const b = await readJson(request);
  const action = String(b.action || '');
  const target = await membership(env, kitchenId, targetUserId);
  if (!target) throw new HttpError(404, 'Üye bulunamadı.');
  if (action === 'approve') {
    await env.DB.prepare(`UPDATE kitchen_members SET status = 'active' WHERE kitchen_id = ? AND user_id = ?`).bind(kitchenId, targetUserId).run();
  } else if (action === 'make_admin') {
    if (target.status !== 'active') throw new HttpError(400, 'Önce üyeliği onaylayın.');
    await env.DB.prepare(`UPDATE kitchen_members SET role = 'kitchen_admin' WHERE kitchen_id = ? AND user_id = ?`).bind(kitchenId, targetUserId).run();
  } else if (action === 'remove') {
    if (targetUserId === m.owner_id) throw new HttpError(400, 'Mutfak kurucusu çıkarılamaz.');
    await env.DB.prepare('DELETE FROM kitchen_members WHERE kitchen_id = ? AND user_id = ?').bind(kitchenId, targetUserId).run();
  } else throw new HttpError(400, 'Geçersiz işlem.');
  return { status: 200, body: { ok: true } };
}

async function leaveKitchen(env, user, kitchenId) {
  const m = await membership(env, kitchenId, user.id);
  if (!m) throw new HttpError(404, 'Mutfak bulunamadı.');
  if (m.owner_id === user.id) throw new HttpError(400, 'Mutfak kurucusu mutfaktan ayrılamaz.');
  await env.DB.prepare('DELETE FROM kitchen_members WHERE kitchen_id = ? AND user_id = ?').bind(kitchenId, user.id).run();
  return { status: 200, body: { ok: true } };
}

/* ============================================================ SENKRONİZASYON */
const isConflict = e => /malformed JSON/i.test(String(e && e.message));
const isMissingCol = e => /no column named|has no column|no such column/i.test(String(e && e.message));
/* Hareket geçmişi: kitchen_ops'a ürün anahtarı ve kısa özet yazılır (migrations/0003_hareket_gecmisi.sql).
 * Migrasyon çalıştırılmamış veritabanında eski INSERT'e düşülür, eşitleme bozulmaz. */
let opsDetailCols = true;

/* İşlemin "kim ne yaptı" özeti: yalnızca ürün adı, miktar ve değişen alan adları (en fazla 300 karakter) */
function opActivity(op, state) {
  const key = op.key || (op.item && op.item.key) || (op.entry && op.entry.key) || '';
  const d = {};
  // Silme gibi adı taşımayan işlemlerde ad, işlem uygulanmadan önceki durumdan alınır
  try {
    if (state && key) {
      const it = Array.isArray(state.items) && state.items.find(i => i.key === key);
      const sh = !it && Array.isArray(state.shop) && state.shop.find(e => e.key === key);
      if (it && it.name) { d.n = it.name; if (it.unit) d.u = it.unit; }
      else if (sh && sh.name) d.n = sh.name;
    }
  } catch (e) { /* ad bulunamazsa anahtar kullanılır */ }
  if (op.item && op.item.name) { d.n = op.item.name; d.u = op.item.unit; }
  if (op.entry && op.entry.name) d.n = op.entry.name;
  if (op.type === 'batch.add' && op.batch) d.q = op.batch.qty;
  if (op.type === 'batch.delta') d.d = op.delta;
  if (op.fields) d.f = Object.keys(op.fields).slice(0, 8);
  if (op.type === 'shop.set' && op.fields && 'done' in op.fields) d.done = !!op.fields.done;
  let x = JSON.stringify(d);
  if (x.length > 300) x = JSON.stringify({ n: String(d.n || '').slice(0, 80) });
  return { k: String(key).slice(0, 120), x };
}

async function syncKitchen(request, env, user, kitchenId) {
  await requireMember(env, kitchenId, user.id);
  await rateLimit(env, 'sync:' + user.id, 240, 60000);
  const b = await readJson(request);
  const clientRev = Number.isInteger(b.rev) ? b.rev : -1;
  const clientSchema = Number.isInteger(b.schema) ? b.schema : 1;
  const rawOps = Array.isArray(b.ops) ? b.ops : [];
  if (rawOps.length > Core.LIMITS.maxOpsPerSync) throw new HttpError(413, `Tek istekte en fazla ${Core.LIMITS.maxOpsPerSync} işlem gönderilebilir.`);

  const rejected = [];
  const valid = [];
  const minTs = Date.now() - OP_RETENTION_MS;
  const seenIds = new Set();
  for (const raw of rawOps) {
    const v = Core.validateOp(raw);
    if (v.error) { rejected.push({ opId: String(raw && raw.opId || '').slice(0, 64), error: v.error }); continue; }
    if (seenIds.has(v.op.opId)) continue;
    seenIds.add(v.op.opId);
    const ts = Number(raw.ts);
    if (isFinite(ts) && ts > 0 && ts < minTs) { rejected.push({ opId: v.op.opId, error: 'İşlemin süresi dolmuş (90 günden eski).' }); continue; }
    valid.push(v.op);
  }

  let acked = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 5 + Math.random() * 35 * attempt));   // çakışmada rastgele bekle
    const row = await env.DB.prepare('SELECT state_json, version FROM kitchens WHERE id = ?').bind(kitchenId).first();
    if (!row) throw new HttpError(404, 'Mutfak bulunamadı.');
    let state, storedV = 1;
    try { const raw = JSON.parse(row.state_json || '{}'); storedV = Number(raw && raw.v) || 1; state = Core.normalizeState(raw); } catch (e) { state = Core.emptyState(); }
    // R1: v22 alanlarına geçmiş bir eve eski (şema 1) istemci yazamaz; v22 verisini sessizce bozmasın diye net hata verilir
    if (storedV >= 2 && clientSchema < 2) throw new HttpError(426, 'Bu ev uygulamanın yeni sürümüne geçti. Lütfen uygulamayı güncelleyin (sayfayı yenileyin).', 'upgrade_required');

    const done = new Map();
    if (valid.length) {
      const ex = await env.DB.prepare(
        `SELECT op_id, ok, error FROM kitchen_ops WHERE kitchen_id = ? AND op_id IN (SELECT value FROM json_each(?))`
      ).bind(kitchenId, JSON.stringify(valid.map(o => o.opId))).all();
      (ex.results || []).forEach(r => done.set(r.op_id, r));
    }

    const records = [];
    const attemptAcked = [];
    const attemptRejected = [];
    for (const op of valid) {
      const prior = done.get(op.opId);
      if (prior) {                         // tekrar gönderilmiş işlem: aynı sonucu ver, TEKRAR UYGULAMA
        if (prior.ok) attemptAcked.push(op.opId); else attemptRejected.push({ opId: op.opId, error: prior.error || 'Reddedildi.' });
        continue;
      }
      const act = opActivity(op, state);
      const ok = Core.applyOp(state, op);
      records.push({ i: op.opId, t: op.type, ok: ok ? 1 : 0, e: ok ? null : 'Sınır aşıldı.', k: act.k, x: act.x });
      if (ok) attemptAcked.push(op.opId); else attemptRejected.push({ opId: op.opId, error: 'Mutfak boyut/adet sınırı aşıldı.' });
    }

    if (!records.length) {
      acked = attemptAcked;
      attemptRejected.forEach(r => rejected.push(r));
      return finishSync(request, env, clientRev, row.version, state, acked, rejected, false);
    }

    const stateJson = JSON.stringify(state);
    if (stateJson.length > Core.LIMITS.maxStateBytes) throw new HttpError(413, 'Mutfak veri boyutu sınırı aşıldı.');
    const now = nowIso();
    try {
      await env.DB.batch([
        // Sürüm değiştiyse (başka cihaz yazdıysa) bu ifade hata verir ve TÜM toplu işlem geri alınır
        env.DB.prepare(`SELECT CASE WHEN (SELECT version FROM kitchens WHERE id = ?1) = ?2 THEN 1 ELSE json('version-conflict') END AS ok`).bind(kitchenId, row.version),
        env.DB.prepare('UPDATE kitchens SET state_json = ?, version = version + 1, updated_at = ? WHERE id = ?').bind(stateJson, now, kitchenId),
        opsDetailCols
          ? env.DB.prepare(
            `INSERT OR IGNORE INTO kitchen_ops (kitchen_id, op_id, user_id, type, ok, error, applied_at, item_key, detail)
             SELECT ?1, json_extract(value, '$.i'), ?2, json_extract(value, '$.t'), json_extract(value, '$.ok'), json_extract(value, '$.e'), ?3,
                    json_extract(value, '$.k'), json_extract(value, '$.x')
             FROM json_each(?4)`
          ).bind(kitchenId, user.id, now, JSON.stringify(records))
          : env.DB.prepare(
            `INSERT OR IGNORE INTO kitchen_ops (kitchen_id, op_id, user_id, type, ok, error, applied_at)
             SELECT ?1, json_extract(value, '$.i'), ?2, json_extract(value, '$.t'), json_extract(value, '$.ok'), json_extract(value, '$.e'), ?3
             FROM json_each(?4)`
          ).bind(kitchenId, user.id, now, JSON.stringify(records))
      ]);
    } catch (e) {
      if (isConflict(e)) { console.warn('sync: sürüm çakışması, yeniden deneniyor', kitchenId, attempt); continue; }
      if (opsDetailCols && isMissingCol(e)) { console.warn('sync: hareket kolonları yok (0003 migrasyonu çalıştırılmamış), eski kayda dönülüyor'); opsDetailCols = false; attempt--; continue; }   // başka yazar araya girdi: güncel durumu oku, yeniden uygula
      throw e;
    }
    acked = attemptAcked;
    attemptRejected.forEach(r => rejected.push(r));
    if (Math.random() < 0.02) {              // eski işlem kayıtlarını ara sıra temizle
      env.DB.prepare('DELETE FROM kitchen_ops WHERE applied_at < ?').bind(new Date(Date.now() - OP_RETENTION_MS).toISOString()).run().catch(() => {});
    }
    return finishSync(request, env, clientRev, row.version + 1, state, acked, rejected, true);
  }
  throw new HttpError(409, 'Mutfak şu anda yoğun, lütfen tekrar deneyin.', 'conflict');
}

/* Ortak mutfak hareket geçmişi: son 90 günün başarılı stok ve alışveriş işlemleri, kimin yaptığıyla */
async function kitchenActivity(request, env, user, kitchenId) {
  await requireMember(env, kitchenId, user.id);
  await rateLimit(env, 'activity:' + user.id, 60, 60000);
  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 80));
  try {
    const rows = await env.DB.prepare(
      `SELECT o.type, o.item_key, o.detail, o.applied_at, o.user_id, u.name AS user_name
       FROM kitchen_ops o LEFT JOIN users u ON u.id = o.user_id
       WHERE o.kitchen_id = ? AND o.ok = 1 AND o.detail IS NOT NULL
         AND (o.type LIKE 'batch.%' OR o.type LIKE 'item.%' OR o.type LIKE 'shop.%')
       ORDER BY o.applied_at DESC LIMIT ?`
    ).bind(kitchenId, limit).all();
    const activity = (rows.results || []).map(r => {
      let d = {}; try { d = JSON.parse(r.detail || '{}') || {}; } catch (e) {}
      return { type: r.type, key: r.item_key || '', d, at: r.applied_at, userId: r.user_id, userName: r.user_name || 'Eski üye', me: r.user_id === user.id };
    });
    return { status: 200, body: { ok: true, activity } };
  } catch (e) {
    if (isMissingCol(e)) return { status: 200, body: { ok: true, activity: [], needsMigration: true } };
    throw e;
  }
}

/* ============================================================ TARİF FOTOĞRAFLARI
 * Üyenin bir tarife eklediği kendi fotoğrafı mutfağa bağlı saklanır (migrations/0004_tarif_fotograflari.sql).
 * Yalnızca JPEG/PNG/WebP kabul edilir; içerik baştaki imza baytlarıyla da denetlenir. Tablo yoksa needsMigration döner. */
const PHOTO_MAX_BYTES = 450 * 1024;
const PHOTO_MAX_PER_KITCHEN = 300;
const PHOTO_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const isMissingTable = e => /no such table/i.test(String(e && e.message));
function photoNeedsMigration(e) {
  if (isMissingTable(e)) throw new HttpError(503, 'Fotoğraf saklama henüz açılmadı.', 'needs_migration');
  throw e;
}
function checkImageData(data) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof data === 'string' ? data : '');
  if (!m) throw new HttpError(400, 'Yalnızca JPEG, PNG ya da WebP fotoğraf yüklenebilir.', 'bad_image');
  const b64s = m[2];
  const size = Math.floor(b64s.length * 3 / 4) - (b64s.endsWith('==') ? 2 : b64s.endsWith('=') ? 1 : 0);
  if (size > PHOTO_MAX_BYTES) throw new HttpError(413, 'Fotoğraf çok büyük.', 'too_large');
  let head;
  try { head = unb64(b64s.slice(0, 16)); } catch (e) { throw new HttpError(400, 'Fotoğraf okunamadı.', 'bad_image'); }
  const ok = m[1] === 'jpeg' ? (head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF)
    : m[1] === 'png' ? (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47)
    : (String.fromCharCode(...head.slice(0, 4)) === 'RIFF' && String.fromCharCode(...head.slice(8, 12)) === 'WEBP');
  if (!ok) throw new HttpError(400, 'Dosya bir fotoğraf değil.', 'bad_image');
  return size;
}
async function listRecipePhotos(env, user, kitchenId) {
  await requireMember(env, kitchenId, user.id);
  await rateLimit(env, 'photos:' + user.id, 120, 60000);
  try {
    const rows = await env.DB.prepare(
      'SELECT recipe_id, updated_at, user_id FROM recipe_photos WHERE kitchen_id = ? ORDER BY updated_at DESC'
    ).bind(kitchenId).all();
    const photos = (rows.results || []).map(r => ({ recipeId: r.recipe_id, updatedAt: r.updated_at, mine: r.user_id === user.id }));
    return { status: 200, body: { ok: true, photos } };
  } catch (e) {
    if (isMissingTable(e)) return { status: 200, body: { ok: true, photos: [], needsMigration: true } };
    throw e;
  }
}
async function getRecipePhoto(env, user, kitchenId, recipeId) {
  if (!PHOTO_ID_RE.test(recipeId)) throw new HttpError(400, 'Geçersiz tarif.');
  await requireMember(env, kitchenId, user.id);
  await rateLimit(env, 'photos:' + user.id, 120, 60000);
  let row;
  try {
    row = await env.DB.prepare('SELECT data, updated_at FROM recipe_photos WHERE kitchen_id = ? AND recipe_id = ?').bind(kitchenId, recipeId).first();
  } catch (e) { photoNeedsMigration(e); }
  if (!row) throw new HttpError(404, 'Fotoğraf bulunamadı.', 'not_found');
  return { status: 200, body: { ok: true, recipeId, data: row.data, updatedAt: row.updated_at } };
}
async function putRecipePhoto(request, env, user, kitchenId, recipeId) {
  if (!PHOTO_ID_RE.test(recipeId)) throw new HttpError(400, 'Geçersiz tarif.');
  await requireMember(env, kitchenId, user.id);
  await rateLimit(env, 'photo-put:' + user.id, 30, 60000);
  const body = await readJson(request);
  const size = checkImageData(body.data);
  const at = nowIso();
  try {
    const exists = await env.DB.prepare('SELECT 1 AS x FROM recipe_photos WHERE kitchen_id = ? AND recipe_id = ?').bind(kitchenId, recipeId).first();
    if (!exists) {
      const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM recipe_photos WHERE kitchen_id = ?').bind(kitchenId).first();
      if (c && c.c >= PHOTO_MAX_PER_KITCHEN) throw new HttpError(409, `Bir mutfakta en çok ${PHOTO_MAX_PER_KITCHEN} tarif fotoğrafı saklanabilir.`, 'photo_limit');
    }
    await env.DB.prepare(
      `INSERT INTO recipe_photos (kitchen_id, recipe_id, data, size, user_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(kitchen_id, recipe_id) DO UPDATE SET data = excluded.data, size = excluded.size, user_id = excluded.user_id, updated_at = excluded.updated_at`
    ).bind(kitchenId, recipeId, body.data, size, user.id, at).run();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    photoNeedsMigration(e);
  }
  return { status: 200, body: { ok: true, recipeId, updatedAt: at } };
}
async function deleteRecipePhoto(env, user, kitchenId, recipeId) {
  if (!PHOTO_ID_RE.test(recipeId)) throw new HttpError(400, 'Geçersiz tarif.');
  await requireMember(env, kitchenId, user.id);
  await rateLimit(env, 'photo-put:' + user.id, 30, 60000);
  try {
    await env.DB.prepare('DELETE FROM recipe_photos WHERE kitchen_id = ? AND recipe_id = ?').bind(kitchenId, recipeId).run();
  } catch (e) { photoNeedsMigration(e); }
  return { status: 200, body: { ok: true, recipeId } };
}

function finishSync(request, env, clientRev, rev, state, acked, rejected, changed) {
  const body = { ok: true, rev, acked, rejected, serverTime: nowIso() };
  // İstemci zaten güncelse (aynı sürüm ve yeni değişiklik yok) tüm durumu tekrar göndermeye gerek yok
  if (changed || clientRev !== rev) body.state = state; else body.notModified = true;
  return { status: 200, body };
}

/* ============================================================ YÖNETİCİ (anonim) */
async function adminStats(env, user) {
  if (user.role !== 'platform_admin') throw new HttpError(403, 'Yetkisiz erişim.');
  const u = await env.DB.prepare('SELECT COUNT(*) AS c FROM users').first();
  const k = await env.DB.prepare('SELECT COUNT(*) AS c FROM kitchens').first();
  return { status: 200, body: { ok: true, stats: { totalUsers: u ? u.c : 0, totalKitchens: k ? k.c : 0,
    privacy: 'Yönetici yalnızca toplam sayıları görür; mutfak içeriklerine erişemez.' } } };
}

/* ============================================================ yönlendirme */
async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;
  let m;

  if (path === '/api/health' && method === 'GET') {
    return { status: 200, body: { ok: true, service: 'dolabimda-ne-var-worker', version: VERSION, timestamp: nowIso(),
      configured: { secret: !!(env.SERVER_SECRET && String(env.SERVER_SECRET).length >= 32), mail: !!(env.RESEND_API_KEY && env.MAIL_FROM),
        cors: !!env.ALLOWED_ORIGINS } } };
  }

  // Herkese açık uç noktalar
  if (path === '/api/auth/register' && method === 'POST') return register(request, env, ctx);
  if (path === '/api/auth/login' && method === 'POST') return login(request, env);
  if (path === '/api/auth/refresh' && method === 'POST') return refresh(request, env);
  if (path === '/api/auth/logout' && method === 'POST') return logout(request, env);
  if (path === '/api/auth/forgot' && method === 'POST') return forgotPassword(request, env, ctx);
  if (path === '/api/auth/reset' && method === 'POST') return resetPassword(request, env);

  // Eski (v20) güvensiz uç noktalar kapatıldı
  if (path === '/api/sync' || path === '/api/kitchens/transfer') {
    throw new HttpError(410, 'Bu uç nokta kaldırıldı. Uygulamayı v21 sürümüne güncelleyin.', 'gone');
  }

  // Buradan sonrası oturum ister
  const user = await authenticate(request, env);

  if (path === '/api/auth/me' && method === 'GET') return { status: 200, body: { ok: true, user: publicUser(user) } };
  if (path === '/api/auth/verify' && method === 'POST') return verifyEmail(request, env, user);
  if (path === '/api/auth/resend-verification' && method === 'POST') return resendVerification(request, env, user);
  if (path === '/api/admin/stats' && method === 'GET') return adminStats(env, user);
  if (path === '/api/invites/join' && method === 'POST') return joinByInvite(request, env, user);
  if (path === '/api/kitchens' && method === 'GET') return { status: 200, body: { ok: true, kitchens: await listKitchens(env, user) } };
  if (path === '/api/kitchens' && method === 'POST') return createKitchen(request, env, user);

  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/sync$/)) && method === 'POST') return syncKitchen(request, env, user, m[1]);
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/activity$/)) && method === 'GET') return kitchenActivity(request, env, user, m[1]);
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/photos$/)) && method === 'GET') return listRecipePhotos(env, user, m[1]);
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/photos\/([A-Za-z0-9_-]{1,80})$/))) {
    if (method === 'GET') return getRecipePhoto(env, user, m[1], m[2]);
    if (method === 'PUT') return putRecipePhoto(request, env, user, m[1], m[2]);
    if (method === 'DELETE') return deleteRecipePhoto(env, user, m[1], m[2]);
  }
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/invites$/)) && method === 'POST') return createInvite(request, env, user, m[1]);
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/invites\/([A-Za-z0-9-]{4,20})$/)) && method === 'DELETE') return revokeInvite(env, user, m[1], m[2]);
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/members\/([A-Za-z0-9_-]{4,64})$/)) && method === 'POST') return memberAction(request, env, user, m[1], m[2]);
  if ((m = path.match(/^\/api\/kitchens\/([A-Za-z0-9_-]{6,64})\/leave$/)) && method === 'POST') return leaveKitchen(env, user, m[1]);

  throw new HttpError(404, 'Uç nokta bulunamadı.');
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    try {
      const r = await route(request, env, ctx);
      return json(request, env, r.body, r.status);
    } catch (err) {
      if (err instanceof HttpError) {
        const res = { error: err.message };
        if (err.code) res.code = err.code;
        return json(request, env, res, err.status);
      }
      console.error('worker error', err && err.stack || err);
      return json(request, env, { error: 'Sunucu hatası. Lütfen daha sonra tekrar deneyin.' }, 500);   // iç ayrıntı sızdırılmaz
    }
  }
};
