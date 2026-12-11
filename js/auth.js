/* Hesap ve Oturum Yönetimi (v21) — hesaplar SUNUCUDA tutulur (Cloudflare Worker + D1)
 * - Kayıt / giriş / doğrulama / şifre sıfırlama doğrudan Worker API'sine gider (js/api.js).
 * - Şifre yalnızca HTTPS ile sunucuya gider; sunucuda PBKDF2 ile saklanır. İstemcide şifre veya özeti SAKLANMAZ.
 * - Doğrulama / sıfırlama kodları yalnızca e-posta ile gelir; ekranda gösterilmez.
 * - Oturum: kısa ömürlü erişim jetonu + dönen yenileme jetonu. Çıkışta sunucudaki oturum silinir.
 * - API adresi yoksa veya hesap açılmadıysa "misafir (yerel)" modu: veriler yalnızca bu cihazda, hiçbir şey kaybolmaz.
 * - Eski (v17–v20) yerel hesaplar: veriler korunur, aynı e-postayla sunucuda hesap açınca/giriş yapınca aktarılır.
 */
let currentSession = null;
const GUEST_ID = 'u-local-owner';

function getCurrentUser(){ return currentSession; }

function makeGuestSession(){
  return { id: GUEST_ID, email:'kisisel@dolabimda.local', displayName:'Mutfağım (Kişisel)', emailVerified:true, platformRole:'user', isGuest:true };
}

/* Açılışta oturum ve varsayılan mutfak kontrolü */
function bootstrapAuthAndKitchens(){
  let sess = store.read(KEYS.session, null);
  if(sess && sess.id && !sess.isGuest && !sess.refreshToken){
    // v17–v20 yerel (sahte jetonlu) oturum: sunucu oturumu değil. Verileri misafir kişisel mutfağa bağla, e-postayı hatırla.
    store.write('dnv_legacy_email', String(sess.email || '').toLowerCase());
    if(typeof rebindLegacyKitchensToGuest === 'function') rebindLegacyKitchensToGuest(sess.id);
    sess = null;
  }
  if(!sess || !sess.id){
    sess = makeGuestSession();
    store.write(KEYS.session, sess);
  }
  currentSession = sess;
  if(typeof ensureUserKitchens === 'function') ensureUserKitchens(currentSession);
}

/* ---------- jeton yönetimi (api.js tarafından çağrılır) ---------- */
function applyServerTokens(d){
  const cur = currentSession || {};
  const u = d.user || {};
  currentSession = {
    id: u.id || cur.id,
    email: u.email || cur.email,
    displayName: u.name || cur.displayName,
    emailVerified: u.emailVerified !== undefined ? !!u.emailVerified : !!cur.emailVerified,
    platformRole: u.role || cur.platformRole || 'member',
    isGuest: false,
    accessToken: d.accessToken,
    refreshToken: d.refreshToken,
    accessExp: Date.now() + (Number(d.expiresIn) || 900) * 1000
  };
  store.write(KEYS.session, currentSession);
  return currentSession;
}

/* Yenileme jetonu geçersiz (başka cihazdan çıkış, şifre sıfırlama, süre doldu): yerel moda dön, bekleyen işlemleri koru */
function handleSessionLost(){
  const was = currentSession;
  if(!was || was.isGuest) return;
  store.write('dnv_last_email', was.email);
  currentSession = null;
  store.write(KEYS.session, null);
  bootstrapAuthAndKitchens();
  if(typeof detachRemoteKitchens === 'function') detachRemoteKitchens();
  if(typeof reloadActiveUserAndKitchenData === 'function') reloadActiveUserAndKitchenData();
  if(typeof toast === 'function') toast('Oturumunuz sona erdi. Verilerinizi eşitlemek için tekrar giriş yapın.');
}

function setPendingAdoption(flag){ store.write('dnv_adopt_pending', !!flag); }

/* Girişten sonra: sunucudaki mutfakları çek, yerel verileri (istenirse) aktar, ekranları yenile */
async function afterAuth(adoptLocal){
  try{ await refreshKitchensFromServer(); }catch(e){ console.warn('mutfaklar alınamadı', e); }
  if(typeof ensureUserKitchens === 'function') ensureUserKitchens(currentSession);
  if(adoptLocal && typeof adoptLocalDataIntoAccount === 'function') adoptLocalDataIntoAccount();
  await reloadActiveUserAndKitchenData();
  if(typeof consumePendingInvite === 'function') await consumePendingInvite();
  if(typeof syncAllKitchens === 'function') syncAllKitchens().catch(() => {});
}

function localDataExists(){
  return typeof hasLocalGuestData === 'function' && hasLocalGuestData();
}

/* Yeni Kullanıcı Kaydı */
async function registerAccount({ displayName, email, password, adoptLocal = true }){
  displayName = String(displayName || '').trim();
  email = String(email || '').trim().toLowerCase();
  if(!displayName || displayName.length < 2) return { error:'Lütfen adınızı girin (en az 2 karakter).' };
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error:'Geçerli bir e-posta adresi girin.' };
  if(!password || password.length < 8) return { error:'Şifre en az 8 karakter olmalıdır.' };
  if(!apiEnabled()) return { error:'Bulut sunucusu ayarlı değil. "Senkron" ekranından sunucu adresini girin.' };
  try{
    const d = await apiFetch('/api/auth/register', { method:'POST', body:{ email, name: displayName, password } });
    applyServerTokens(d);
    if(typeof ensureStubPersonalKitchen === 'function') ensureStubPersonalKitchen(d.personalKitchenId);
    await afterAuth(adoptLocal);
    return { user: currentSession, verification: d.verification };
  }catch(e){ return { error: e.offline ? 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.' : e.message }; }
}

/* Kullanıcı Girişi */
async function loginAccount({ email, password, adoptLocal = true }){
  email = String(email || '').trim().toLowerCase();
  if(!apiEnabled()) return { error:'Bulut sunucusu ayarlı değil. "Senkron" ekranından sunucu adresini girin.' };
  try{
    const d = await apiFetch('/api/auth/login', { method:'POST', body:{ email, password: password || '' } });
    applyServerTokens(d);
    await afterAuth(adoptLocal);
    return { user: currentSession };
  }catch(e){ return { error: e.offline ? 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.' : e.message }; }
}

/* E-posta doğrulama (kod yalnızca e-postayla gelir) */
async function verifyUserEmail(code){
  try{
    await apiRequest('/api/auth/verify', { method:'POST', body:{ code: String(code || '').trim() } });
    currentSession.emailVerified = true;
    store.write(KEYS.session, currentSession);
    return { ok:true };
  }catch(e){ return { error: e.message }; }
}
async function resendVerificationCode(){
  try{
    const d = await apiRequest('/api/auth/resend-verification', { method:'POST', body:{} });
    return { ok:true, verification: d.verification };
  }catch(e){ return { error: e.message }; }
}

/* Şifre sıfırlama: kod e-postayla gelir; yanıt hesap var/yok bilgisi vermez */
async function requestPasswordReset(email){
  email = String(email || '').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error:'Geçerli bir e-posta adresi girin.' };
  try{ await apiFetch('/api/auth/forgot', { method:'POST', body:{ email } }); return { ok:true }; }
  catch(e){ return { error: e.offline ? 'Sunucuya ulaşılamadı.' : e.message }; }
}
async function confirmPasswordReset({ email, code, newPassword }){
  if(!newPassword || newPassword.length < 8) return { error:'Yeni şifre en az 8 karakter olmalıdır.' };
  try{
    await apiFetch('/api/auth/reset', { method:'POST', body:{ email: String(email || '').trim().toLowerCase(), code: String(code || '').trim(), newPassword } });
    return { ok:true };
  }catch(e){ return { error: e.offline ? 'Sunucuya ulaşılamadı.' : e.message }; }
}

/* Çıkış: önce bekleyen işlemleri göndermeyi dene; sunucudaki oturumu geçersiz kıl; yerel gizli önbelleği temizle */
async function logoutAccount(){
  const u = getCurrentUser();
  if(u && !u.isGuest){
    try{ if(typeof syncAllKitchens === 'function') await syncAllKitchens(); }catch(e){}
    const pending = typeof totalPending === 'function' ? totalPending() : 0;
    if(pending > 0 && !confirm(`${pending} değişiklik henüz sunucuya gönderilemedi. Çıkış yaparsanız bu değişiklikler cihazda saklanır ve bu hesaba tekrar giriş yapınca gönderilir. Çıkılsın mı?`)){
      return { cancelled:true };
    }
    try{ await apiFetch('/api/auth/logout', { method:'POST', body:{}, token: u.accessToken }); }catch(e){ /* sunucu kapalıysa yerel çıkış yine yapılır */ }
  }
  currentSession = null;
  store.write(KEYS.session, null);
  bootstrapAuthAndKitchens();
  if(typeof detachRemoteKitchens === 'function') detachRemoteKitchens(true);
  await reloadActiveUserAndKitchenData();
  return { ok:true };
}

/* Uygulama açılışında oturumu ve mutfakları sunucudan tazele */
async function refreshAccountState(){
  const u = getCurrentUser();
  if(!u || u.isGuest || !apiEnabled() || !navigator.onLine) return;
  try{
    const d = await apiRequest('/api/auth/me');
    if(d.user){
      currentSession.emailVerified = !!d.user.emailVerified;
      currentSession.displayName = d.user.name || currentSession.displayName;
      currentSession.platformRole = d.user.role || currentSession.platformRole;
      store.write(KEYS.session, currentSession);
    }
    await refreshKitchensFromServer();
    if(typeof renderTopBarKitchenAndAuth === 'function') renderTopBarKitchenAndAuth();
  }catch(e){ if(!e.offline) console.warn('hesap durumu alınamadı', e.message); }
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
  if(typeof renderSyncBadge === 'function') renderSyncBadge();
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
      ? '<span class="badge" style="background:var(--accent);color:#fff">' + uiIcon('shield-check') + ' Platform Yöneticisi</span>'
      : '<span class="badge">' + uiIcon('user') + ' Standart Kullanıcı</span>';
    const verBadge = u.emailVerified
      ? '<span class="st st-ok">' + uiIcon('circle-check') + ' E-posta Doğrulandı</span>'
      : '<span class="st st-warn">' + uiIcon('triangle-alert') + ' Doğrulama Bekliyor</span>';

    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:8px">${uiIcon('user')} Hesabım</h2>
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
            <small class="muted">E-posta adresinize gönderilen 6 haneli doğrulama kodunu girin (ortak mutfak kurmak ve davetle katılmak için gerekir):</small>
            <div class="add-row" style="margin-top:6px">
              <input id="authVerifyCodeInp" inputmode="numeric" maxlength="6" placeholder="6 haneli doğrulama kodu" autocomplete="one-time-code">
              <button type="button" class="btn sm" id="authVerifyBtn">Doğrula</button>
              <button type="button" class="btn ghost sm" id="authResendBtn">Kodu yeniden gönder</button>
            </div>
          </div>` : ''}
      </div>

      <div class="card pad" style="margin-bottom:14px">
        <b>${uiIcon('house')} Üye Olduğum Mutfaklar (${myKitchens.length})</b>
        <p class="muted" style="margin:4px 0 10px">Her mutfağın stok, alışveriş listesi ve menü verileri birbirinden tamamen izoledir.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button type="button" class="btn sm" id="authGoKitchensBtn">${uiIcon('house')} Mutfakları &amp; Davetleri Yönet</button>
          <button type="button" class="btn ghost sm" id="authSwitchAccBtn">${uiIcon('refresh-cw')} Başka Hesaba Geç</button>
          <button type="button" class="btn danger sm" id="authLogoutBtn">${uiIcon('log-out')} Çıkış Yap</button>
        </div>
      </div>

      ${u.platformRole === 'platform_admin' ? `
      <div class="card pad" style="background:var(--soft);border-left:4px solid var(--accent)">
        <b>${uiIcon('shield-check')} Platform Yöneticisi Notu (Gizlilik Garantisi)</b>
        <p class="muted" style="margin-top:4px">Platform yöneticisi genel katalog ve tarif standartlarını yönetebilir; ancak üyesi olmadığı kişisel veya ortak mutfakların özel stok verilerine erişemez.</p>
      </div>` : ''}`;

    if($('#authVerifyBtn')){
      $('#authVerifyBtn').onclick = async () => {
        const res = await verifyUserEmail($('#authVerifyCodeInp').value);
        if(res.error){ toast(res.error); return; }
        toast('E-posta adresiniz doğrulandı ✓');
        renderAuthModalContent('profile');
        renderTopBarKitchenAndAuth();
      };
      $('#authResendBtn').onclick = async () => {
        const res = await resendVerificationCode();
        toast(res.error ? res.error : (res.verification === 'sent' ? 'Doğrulama kodu e-postanıza gönderildi.' : 'E-posta servisi şu an kullanılamıyor; daha sonra tekrar deneyin.'));
      };
    }
    $('#authGoKitchensBtn').onclick = () => { closeModal('authModal'); openKitchenModal(); };
    $('#authSwitchAccBtn').onclick = () => renderAuthModalContent('login');
    $('#authLogoutBtn').onclick = async () => {
      const r = await logoutAccount();
      if(r && r.cancelled) return;
      closeModal('authModal');
      toast('Oturum kapatıldı.');
    };
    return;
  }

  if(mode === 'register'){
    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('sparkles')} Yeni Hesap Oluştur</h2>
      <p class="muted" style="margin-bottom:14px">Kendi kişisel mutfağını yönetmek veya ailenle ortak mutfak kullanmak için ücretsiz kayıt ol.</p>
      <div class="form-grid">
        <label class="field"><span>Adınız / Takma Adınız *</span>
          <input id="regName" placeholder="Örn: Necat" required>
        </label>
        <label class="field"><span>E-posta Adresi *</span>
          <input type="email" id="regEmail" placeholder="ornek@eposta.com" required>
        </label>
        <label class="field"><span>Şifre (en az 8 karakter) *</span>
          <input type="password" id="regPass" placeholder="••••••••" autocomplete="new-password" required>
        </label>
        ${localDataExists() ? `<label class="field" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" id="regAdopt" checked style="width:auto"> <span>Bu cihazdaki stok, alışveriş listesi ve menülerimi hesabıma aktar</span></label>` : ''}
        <div class="row" style="margin-top:8px">
          <button type="button" class="btn" id="regSubmitBtn">Hesap Oluştur</button>
          <button type="button" class="btn ghost" id="goLoginBtn">Giriş Yap'a Dön</button>
        </div>
      </div>`;

    $('#regSubmitBtn').onclick = async () => {
      const btn = $('#regSubmitBtn'); btn.disabled = true;
      const res = await registerAccount({
        displayName: $('#regName').value,
        email: $('#regEmail').value,
        password: $('#regPass').value,
        adoptLocal: $('#regAdopt') ? $('#regAdopt').checked : false
      });
      btn.disabled = false;
      if(res.error){ toast(res.error); return; }
      toast(res.verification === 'sent'
        ? `Hoş geldin ${res.user.displayName}! Doğrulama kodu e-postana gönderildi.`
        : `Hoş geldin ${res.user.displayName}! E-posta servisi şu an kullanılamıyor; profilinden kodu yeniden isteyebilirsin.`);
      renderAuthModalContent('profile');
    };
    $('#goLoginBtn').onclick = () => renderAuthModalContent('login');
    return;
  }

  if(mode === 'reset'){
    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('key-round')} Şifre Sıfırlama</h2>
      <p class="muted" style="margin-bottom:14px">Kayıtlı e-posta adresinize tek kullanımlık sıfırlama kodu gönderilir.</p>
      <div class="form-grid">
        <label class="field"><span>E-posta Adresi</span>
          <input type="email" id="rstEmail" value="${esc(extra.email || '')}" placeholder="ornek@eposta.com">
        </label>
        ${extra.codeSent ? `
          <div class="card pad" style="background:var(--soft)">
            <small class="muted">Bu e-posta kayıtlıysa 6 haneli kod gönderildi (15 dakika geçerli). Gelen kutunuzu ve spam klasörünü kontrol edin.</small>
          </div>
          <label class="field"><span>Sıfırlama Kodu</span>
            <input id="rstCode" inputmode="numeric" maxlength="6" placeholder="6 haneli kod" autocomplete="one-time-code">
          </label>
          <label class="field"><span>Yeni Şifre</span>
            <input type="password" id="rstNewPass" placeholder="En az 8 karakter" autocomplete="new-password">
          </label>
          <button type="button" class="btn" id="rstConfirmBtn">Şifreyi Güncelle</button>
        ` : `<button type="button" class="btn" id="rstSendBtn">Sıfırlama Kodu Gönder</button>`}
        <button type="button" class="btn ghost sm" id="rstBackBtn">Giriş Ekranına Dön</button>
      </div>`;

    if($('#rstSendBtn')){
      $('#rstSendBtn').onclick = async () => {
        const em = $('#rstEmail').value;
        const r = await requestPasswordReset(em);
        if(r.error){ toast(r.error); return; }
        toast('Bu e-posta kayıtlıysa sıfırlama kodu gönderildi.');
        renderAuthModalContent('reset', { email:em, codeSent:true });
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
  const legacyEmail = store.read('dnv_legacy_email', '') || store.read('dnv_last_email', '');
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('lock-keyhole')} Giriş Yap veya Kayıt Ol</h2>
    <p class="muted" style="margin-bottom:14px">Ortak mutfaklara katılmak, davet kodu kullanmak ve cihazlar arası eşitleme için hesabına giriş yap.</p>
    <div class="form-grid">
      <label class="field"><span>E-posta Adresi</span>
        <input type="email" id="logEmail" value="${esc(legacyEmail)}" placeholder="ornek@eposta.com">
      </label>
      <label class="field"><span>Şifre</span>
        <input type="password" id="logPass" placeholder="••••••••" autocomplete="current-password">
      </label>
      <div class="row" style="margin-top:6px">
        <button type="button" class="btn" id="logSubmitBtn">Giriş Yap</button>
        <button type="button" class="btn ghost" id="goRegBtn">${uiIcon('sparkles')} Yeni Hesap Oluştur</button>
        <button type="button" class="btn ghost sm" id="goRstBtn">Şifremi Unuttum</button>
      </div>
    </div>
    ${store.read('dnv_legacy_email', '') ? `<p class="muted" style="margin-top:12px">${uiIcon('info')} Bu cihazdaki eski yerel hesap verileriniz korunuyor. Aynı e-postayla sunucuda hesap açtığınızda (veya giriş yaptığınızda) bu veriler hesabınıza aktarılabilir.</p>` : ''}`;

  $('#logSubmitBtn').onclick = async () => {
    const btn = $('#logSubmitBtn'); btn.disabled = true;
    const res = await loginAccount({ email: $('#logEmail').value, password: $('#logPass').value, adoptLocal: false });
    btn.disabled = false;
    if(res.error){ toast(res.error); return; }
    if(localDataExists() && confirm('Bu cihazda hesapsız kullandığınız stok/alışveriş/menü verileri var. Hesabınızdaki kişisel mutfağa eklensin mi? (Sunucudaki mevcut veriler silinmez; yalnızca eklenir.)')){
      adoptLocalDataIntoAccount(); await reloadActiveUserAndKitchenData(); syncAllKitchens().catch(() => {});
    }
    toast(`Hoş geldin, ${res.user.displayName} ✓`);
    renderAuthModalContent('profile');
  };
  $('#goRegBtn').onclick = () => renderAuthModalContent('register');
  $('#goRstBtn').onclick = () => renderAuthModalContent('reset', { email: $('#logEmail').value });
}

function initAuth(){
  if($('#authBtn')) $('#authBtn').addEventListener('click', () => openAuthModal('auto'));
  if($('#authClose')) $('#authClose').addEventListener('click', () => closeModal('authModal'));
  if($('#authModal')) $('#authModal').addEventListener('click', e => { if(e.target.id === 'authModal') closeModal('authModal'); });
}
