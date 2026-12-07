/* Çok Kullanıcılı Hesap ve Güvenli Oturum Yönetimi (v17)
 * - Herkese açık kayıt (E-posta + Şifre)
 * - Web Crypto API (SHA-256 + Salt) ile güvenli şifre özetleme (Asla düz metin saklanmaz!)
 * - E-posta doğrulama ve Şifre sıfırlama akışı
 * - 3 Rol Sistemi: 'platform_admin' | 'kitchen_admin' | 'member'
 * - Yönetim yetkileri ile özel mutfak verilerine erişim birbirinden tamamen ayrılmıştır.
 */
let currentSession = null;

/* Şifreleri asla düz metin saklamamak için Web Crypto SHA-256 + Salt özetleyici */
async function hashPassword(password, salt = 'dnv-salt-2026'){
  const enc = new TextEncoder();
  const data = enc.encode(`${salt}::${password}`);
  if(window.crypto && window.crypto.subtle){
    const buf = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Yedek deterministik özetleyici (eski tarayıcılar için)
  let h = 2166136261;
  const s = `${salt}::${password}`;
  for(let i = 0; i < s.length; i++){
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'fnv-' + (h >>> 0).toString(16);
}

function getAccounts(){
  const list = store.read(KEYS.accounts, []);
  return Array.isArray(list) ? list : [];
}

function saveAccounts(list){
  return store.write(KEYS.accounts, list);
}

function getCurrentUser(){
  return currentSession;
}

/* Açılışta oturum ve varsayılan mutfak kontrolü (Misafir veya kayıtlı kullanıcı) */
function bootstrapAuthAndKitchens(){
  let sess = store.read(KEYS.session, null);
  let accounts = getAccounts();

  if(!sess || !sess.id){
    // Cihazdaki mevcut verileri koruyan varsayılan yerel hesap oluştur (Kayıt olana kadar kişisel kullanım)
    const defaultUser = {
      id: 'u-local-owner',
      email: 'kisisel@dolabimda.local',
      displayName: 'Mutfağım (Kişisel)',
      passwordHash: '',
      emailVerified: true,
      platformRole: 'user',
      isGuest: true,
      createdAt: new Date().toISOString()
    };
    if(!accounts.some(a => a.id === defaultUser.id)){
      accounts.push(defaultUser);
      saveAccounts(accounts);
    }
    sess = {
      id: defaultUser.id,
      email: defaultUser.email,
      displayName: defaultUser.displayName,
      emailVerified: true,
      platformRole: defaultUser.platformRole,
      isGuest: true,
      token: 'local-' + uid()
    };
    store.write(KEYS.session, sess);
  }
  currentSession = sess;

  if(typeof ensureUserKitchens === 'function'){
    ensureUserKitchens(currentSession);
  }
}

/* Yeni Kullanıcı Kaydı (Herkese Açık Kayıt) */
async function registerAccount({ displayName, email, password }){
  displayName = String(displayName || '').trim();
  email = String(email || '').trim().toLowerCase();
  if(!displayName || displayName.length < 2) return { error:'Lütfen adınızı girin (en az 2 karakter).' };
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error:'Geçerli bir e-posta adresi girin.' };
  if(!password || password.length < 6) return { error:'Şifre en az 6 karakter olmalıdır.' };

  const accounts = getAccounts();
  if(accounts.some(a => a.email === email && !a.isGuest)){
    return { error:'Bu e-posta adresiyle zaten bir hesap bulunuyor.' };
  }

  const salt = 'salt-' + uid();
  const passwordHash = await hashPassword(password, salt);
  const verifyCode = String(Math.floor(100000 + Math.random() * 900000));
  const isFirstRealUser = !accounts.some(a => !a.isGuest);

  const newUser = {
    id: 'usr-' + uid(),
    email,
    displayName,
    salt,
    passwordHash,
    emailVerified: false,
    verifyCode,
    platformRole: isFirstRealUser ? 'platform_admin' : 'user',
    isGuest: false,
    createdAt: new Date().toISOString()
  };

  // Eğer şu an misafir (yerel) oturumdaysa, mevcut kişisel mutfağı yeni hesaba bağla
  const wasGuestId = currentSession && currentSession.isGuest ? currentSession.id : null;
  accounts.push(newUser);
  saveAccounts(accounts);

  currentSession = {
    id: newUser.id,
    email: newUser.email,
    displayName: newUser.displayName,
    emailVerified: newUser.emailVerified,
    platformRole: newUser.platformRole,
    isGuest: false,
    token: 'jwt-' + uid() + '-' + Date.now().toString(36)
  };
  store.write(KEYS.session, currentSession);

  if(typeof migrateGuestKitchenToUser === 'function' && wasGuestId){
    migrateGuestKitchenToUser(wasGuestId, newUser);
  }
  if(typeof ensureUserKitchens === 'function'){
    ensureUserKitchens(currentSession);
  }
  return { user: currentSession, verifyCode };
}

/* Kullanıcı Girişi */
async function loginAccount({ email, password }){
  email = String(email || '').trim().toLowerCase();
  const accounts = getAccounts();
  const acc = accounts.find(a => a.email === email && !a.isGuest);
  if(!acc) return { error:'Bu e-posta adresiyle kayıtlı kullanıcı bulunamadı.' };

  const hash = await hashPassword(password || '', acc.salt || 'dnv-salt-2026');
  if(hash !== acc.passwordHash){
    return { error:'E-posta veya şifre hatalı.' };
  }

  currentSession = {
    id: acc.id,
    email: acc.email,
    displayName: acc.displayName,
    emailVerified: !!acc.emailVerified,
    platformRole: acc.platformRole || 'user',
    isGuest: false,
    token: 'jwt-' + uid() + '-' + Date.now().toString(36)
  };
  store.write(KEYS.session, currentSession);
  if(typeof ensureUserKitchens === 'function'){
    ensureUserKitchens(currentSession);
  }
  await reloadActiveUserAndKitchenData();
  return { user: currentSession };
}

/* E-posta Doğrulama */
function verifyUserEmail(code){
  if(!currentSession) return { error:'Aktif oturum yok.' };
  const accounts = getAccounts();
  const acc = accounts.find(a => a.id === currentSession.id);
  if(!acc) return { error:'Hesap bulunamadı.' };
  if(String(code || '').trim() !== String(acc.verifyCode || '')){
    return { error:'Doğrulama kodu geçersiz.' };
  }
  acc.emailVerified = true;
  saveAccounts(accounts);
  currentSession.emailVerified = true;
  store.write(KEYS.session, currentSession);
  return { ok:true };
}

/* Şifre Sıfırlama Kodu Gönderme ve Yeni Şifre Belirleme */
function requestPasswordReset(email){
  email = String(email || '').trim().toLowerCase();
  const accounts = getAccounts();
  const acc = accounts.find(a => a.email === email && !a.isGuest);
  if(!acc) return { error:'Bu e-posta ile kayıtlı hesap bulunamadı.' };
  acc.resetCode = String(Math.floor(100000 + Math.random() * 900000));
  acc.resetExpires = Date.now() + 15 * 60 * 1000; // 15 dakika geçerli
  saveAccounts(accounts);
  return { ok:true, resetCode: acc.resetCode };
}

async function confirmPasswordReset({ email, code, newPassword }){
  email = String(email || '').trim().toLowerCase();
  if(!newPassword || newPassword.length < 6) return { error:'Yeni şifre en az 6 karakter olmalıdır.' };
  const accounts = getAccounts();
  const acc = accounts.find(a => a.email === email && !a.isGuest);
  if(!acc) return { error:'Hesap bulunamadı.' };
  if(!acc.resetCode || String(code || '').trim() !== acc.resetCode) return { error:'Sıfırlama kodu geçersiz.' };
  if(Date.now() > (acc.resetExpires || 0)) return { error:'Sıfırlama kodunun süresi dolmuş.' };

  acc.salt = 'salt-' + uid();
  acc.passwordHash = await hashPassword(newPassword, acc.salt);
  delete acc.resetCode;
  delete acc.resetExpires;
  saveAccounts(accounts);
  return { ok:true };
}

/* Oturumu Kapat veya Başka Hesaba Geç */
async function logoutAccount(){
  store.write(KEYS.session, null);
  currentSession = null;
  bootstrapAuthAndKitchens();
  await reloadActiveUserAndKitchenData();
}

/* Kullanıcı veya Mutfak değiştiğinde tüm ekranları izole verilerle yenile */
async function reloadActiveUserAndKitchenData(){
  const session = getCurrentUser();
  const arr = v => Array.isArray(v) ? v : [];
  if(session){
    userFoods = arr(store.read(`${KEYS.user}__${session.id}`, store.read(KEYS.user, []))).map(f => ({ ...normalizeFood(f), user:true }));
    favs = new Set(arr(store.read(`${KEYS.favs}__${session.id}`, store.read(KEYS.favs, []))));
  }
  loadKitchenMenus();
  loadPantry();
  if(typeof renderTopBarKitchenAndAuth === 'function') renderTopBarKitchenAndAuth();
  if(typeof renderFilters === 'function') renderFilters();
  if(typeof refreshLists === 'function') refreshLists();
  if(typeof renderMenuItems === 'function') renderMenuItems();
  if(typeof renderSaved === 'function') renderSaved();
  if(typeof refreshPantryViews === 'function') refreshPantryViews();
}

/* Hesap & Oturum Modalı (Giriş / Kayıt / Doğrulama / Şifre Sıfırlama / Profil) */
function openAuthModal(initialView = 'auto'){
  const u = getCurrentUser();
  const mode = initialView === 'auto' ? (u && !u.isGuest ? 'profile' : 'login') : initialView;
  renderAuthModalContent(mode);
  openModal('authModal');
}

function renderAuthModalContent(mode, extra = {}){
  const u = getCurrentUser();
  const box = $('#authBody'); if(!box) return;

  if(mode === 'profile' && u && !u.isGuest){
    const myKitchens = typeof getUserAccessibleKitchens === 'function' ? getUserAccessibleKitchens(u.id) : [];
    const roleBadge = u.platformRole === 'platform_admin'
      ? '<span class="badge" style="background:var(--accent);color:#fff">🛡️ Platform Yöneticisi</span>'
      : '<span class="badge">👤 Standart Kullanıcı</span>';
    const verBadge = u.emailVerified
      ? '<span class="st st-ok">✅ E-posta Doğrulandı</span>'
      : '<span class="st st-warn">⚠️ Doğrulama Bekliyor</span>';

    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:8px">👤 Hesabım</h2>
      <div class="card pad" style="background:var(--soft);margin-bottom:14px">
        <div class="row spread">
          <div>
            <b style="font-size:16px">${esc(u.displayName)}</b>
            <div class="muted">${esc(u.email)}</div>
          </div>
          <div class="row">${roleBadge} ${verBadge}</div>
        </div>
        ${!u.emailVerified ? `
          <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)">
            <small class="muted">E-posta doğrulama kodunuzu girin (Demo Kod: <b>${esc(getAccounts().find(a => a.id === u.id)?.verifyCode || '')}</b>):</small>
            <div class="add-row" style="margin-top:6px">
              <input id="authVerifyCodeInp" placeholder="6 haneli doğrulama kodu">
              <button type="button" class="btn sm" id="authVerifyBtn">Doğrula</button>
            </div>
          </div>` : ''}
      </div>

      <div class="card pad" style="margin-bottom:14px">
        <b>🏠 Üye Olduğum Mutfaklar (${myKitchens.length})</b>
        <p class="muted" style="margin:4px 0 10px">Her mutfağın stok, alışveriş listesi ve menü verileri birbirinden tamamen izoledir.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button type="button" class="btn sm" id="authGoKitchensBtn">🏠 Mutfakları &amp; Davetleri Yönet</button>
          <button type="button" class="btn ghost sm" id="authSwitchAccBtn">🔄 Başka Hesaba Geç</button>
          <button type="button" class="btn danger sm" id="authLogoutBtn">🚪 Çıkış Yap</button>
        </div>
      </div>

      ${u.platformRole === 'platform_admin' ? `
      <div class="card pad" style="background:var(--soft);border-left:4px solid var(--accent)">
        <b>🛡️ Platform Yöneticisi Notu (Gizlilik Garantisi)</b>
        <p class="muted" style="margin-top:4px">Platform yöneticisi genel katalog ve tarif standartlarını yönetebilir; ancak üyesi olmadığı kişisel veya ortak mutfakların özel stok verilerine erişemez.</p>
      </div>` : ''}`;

    if($('#authVerifyBtn')){
      $('#authVerifyBtn').onclick = () => {
        const res = verifyUserEmail($('#authVerifyCodeInp').value);
        if(res.error){ toast(res.error); return; }
        toast('E-posta adresiniz doğrulandı ✓');
        renderAuthModalContent('profile');
        renderTopBarKitchenAndAuth();
      };
    }
    $('#authGoKitchensBtn').onclick = () => { closeModal('authModal'); openKitchenModal(); };
    $('#authSwitchAccBtn').onclick = () => renderAuthModalContent('login');
    $('#authLogoutBtn').onclick = async () => {
      await logoutAccount();
      closeModal('authModal');
      toast('Oturum kapatıldı.');
    };
    return;
  }

  if(mode === 'register'){
    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:6px">✨ Yeni Hesap Oluştur</h2>
      <p class="muted" style="margin-bottom:14px">Kendi kişisel mutfağını yönetmek veya ailenle ortak mutfak kullanmak için ücretsiz kayıt ol.</p>
      <div class="form-grid">
        <label class="field"><span>Adınız / Takma Adınız *</span>
          <input id="regName" placeholder="Örn: Necat" required>
        </label>
        <label class="field"><span>E-posta Adresi *</span>
          <input type="email" id="regEmail" placeholder="ornek@eposta.com" required>
        </label>
        <label class="field"><span>Şifre (en az 6 karakter) *</span>
          <input type="password" id="regPass" placeholder="••••••" required>
        </label>
        <div class="row" style="margin-top:8px">
          <button type="button" class="btn" id="regSubmitBtn">Hesap Oluştur</button>
          <button type="button" class="btn ghost" id="goLoginBtn">Giriş Yap'a Dön</button>
        </div>
      </div>`;

    $('#regSubmitBtn').onclick = async () => {
      const res = await registerAccount({
        displayName: $('#regName').value,
        email: $('#regEmail').value,
        password: $('#regPass').value
      });
      if(res.error){ toast(res.error); return; }
      await reloadActiveUserAndKitchenData();
      toast(`Hoş geldin ${res.user.displayName}! Doğrulama kodun: ${res.verifyCode}`);
      renderAuthModalContent('profile');
    };
    $('#goLoginBtn').onclick = () => renderAuthModalContent('login');
    return;
  }

  if(mode === 'reset'){
    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:6px">🔑 Şifre Sıfırlama</h2>
      <p class="muted" style="margin-bottom:14px">Kayıtlı e-posta adresinize tek kullanımlık sıfırlama kodu gönderilir.</p>
      <div class="form-grid">
        <label class="field"><span>E-posta Adresi</span>
          <input type="email" id="rstEmail" value="${esc(extra.email || '')}" placeholder="ornek@eposta.com">
        </label>
        ${extra.codeSent ? `
          <div class="card pad" style="background:var(--soft)">
            <small class="muted">Demo Sıfırlama Kodunuz: <b>${esc(extra.resetCode)}</b></small>
          </div>
          <label class="field"><span>Sıfırlama Kodu</span>
            <input id="rstCode" placeholder="6 haneli kod">
          </label>
          <label class="field"><span>Yeni Şifre</span>
            <input type="password" id="rstNewPass" placeholder="En az 6 karakter">
          </label>
          <button type="button" class="btn" id="rstConfirmBtn">Şifreyi Güncelle</button>
        ` : `<button type="button" class="btn" id="rstSendBtn">Sıfırlama Kodu Gönder</button>`}
        <button type="button" class="btn ghost sm" id="rstBackBtn">Giriş Ekranına Dön</button>
      </div>`;

    if($('#rstSendBtn')){
      $('#rstSendBtn').onclick = () => {
        const em = $('#rstEmail').value;
        const r = requestPasswordReset(em);
        if(r.error){ toast(r.error); return; }
        toast('Sıfırlama kodu oluşturuldu.');
        renderAuthModalContent('reset', { email:em, codeSent:true, resetCode:r.resetCode });
      };
    }
    if($('#rstConfirmBtn')){
      $('#rstConfirmBtn').onclick = async () => {
        const r = await confirmPasswordReset({
          email: $('#rstEmail').value,
          code: $('#rstCode').value,
          newPassword: $('#rstNewPass').value
        });
        if(r.error){ toast(r.error); return; }
        toast('Şifreniz başarıyla güncellendi ✓ Giriş yapabilirsiniz.');
        renderAuthModalContent('login');
      };
    }
    $('#rstBackBtn').onclick = () => renderAuthModalContent('login');
    return;
  }

  // Varsayılan: 'login'
  const existingUsers = getAccounts().filter(a => !a.isGuest);
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🔐 Giriş Yap veya Kayıt Ol</h2>
    <p class="muted" style="margin-bottom:14px">Ortak mutfaklara katılmak, davet kodu kullanmak ve cihazlar arası eşitleme için hesabına giriş yap.</p>
    <div class="form-grid">
      <label class="field"><span>E-posta Adresi</span>
        <input type="email" id="logEmail" placeholder="ornek@eposta.com">
      </label>
      <label class="field"><span>Şifre</span>
        <input type="password" id="logPass" placeholder="••••••">
      </label>
      <div class="row" style="margin-top:6px">
        <button type="button" class="btn" id="logSubmitBtn">Giriş Yap</button>
        <button type="button" class="btn ghost" id="goRegBtn">✨ Yeni Hesap Oluştur</button>
        <button type="button" class="btn ghost sm" id="goRstBtn">Şifremi Unuttum</button>
      </div>
    </div>
    ${existingUsers.length ? `
      <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--line)">
        <small class="muted">Bu cihazdaki kayıtlı hesaplar (Hızlı test geçişi):</small>
        <div class="chips" style="margin-top:6px">
          ${existingUsers.map(acc => `<button type="button" class="chip" data-quickemail="${esc(acc.email)}">👤 ${esc(acc.displayName)} (${esc(acc.email)})</button>`).join('')}
        </div>
      </div>` : ''}`;

  $('#logSubmitBtn').onclick = async () => {
    const res = await loginAccount({ email: $('#logEmail').value, password: $('#logPass').value });
    if(res.error){ toast(res.error); return; }
    toast(`Hoş geldin, ${res.user.displayName} ✓`);
    renderAuthModalContent('profile');
  };
  $('#goRegBtn').onclick = () => renderAuthModalContent('register');
  $('#goRstBtn').onclick = () => renderAuthModalContent('reset', { email: $('#logEmail').value });
  box.querySelectorAll('[data-quickemail]').forEach(btn => {
    btn.onclick = () => { $('#logEmail').value = btn.dataset.quickemail; $('#logPass').focus(); };
  });
}

function initAuth(){
  if($('#authBtn')) $('#authBtn').addEventListener('click', () => openAuthModal('auto'));
  if($('#authClose')) $('#authClose').addEventListener('click', () => closeModal('authModal'));
  if($('#authModal')) $('#authModal').addEventListener('click', e => { if(e.target.id === 'authModal') closeModal('authModal'); });
}
