/* Arayüz: pencereler, sekmeler, tema, uygulama yükleme */
function openModal(id){
  $('#' + id).classList.add('show');
  document.body.style.overflow = 'hidden';
}
function closeModal(id){
  $('#' + id).classList.remove('show');
  if(!$('.modal.show')) document.body.style.overflow = '';
}
function closeAllModals(){
  $$('.modal.show').forEach(m => m.classList.remove('show'));
  document.body.style.overflow = '';
}

/* Alt gezinmedeki sekme, kendi görünümüne VEYA data-also ile bağlı görünümlere açıksa etkindir (Tarifler = tarifler + menü oluştur + menülerim) */
function tabIsActive(t, name){
  return t.dataset.view === name || (t.dataset.also || '').split(' ').includes(name);
}
function switchTab(name){
  $$('.tab').forEach(t => t.classList.toggle('active', tabIsActive(t, name)));
  $$('.subtab').forEach(t => t.classList.toggle('active', t.dataset.view === name));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  window.scrollTo({ top:0, behavior:'smooth' });
  if(location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}

function applyTheme(t){
  document.documentElement.dataset.theme = t;
  $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙';
  const m = document.querySelector('meta[name="theme-color"]');
  if(m) m.content = t === 'dark' ? '#131A15' : '#F7F2E8';
}

function initUI(){
  $$('[data-view]').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.view)));
  initScanSheet();

  const saved = store.read(KEYS.theme, null);
  applyTheme(saved || 'light');   /* v22: açık tema varsayılan; koyu yalnızca kullanıcı seçerse */
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next); store.write(KEYS.theme, next);
  });

  document.addEventListener('keydown', e => { if(e.key === 'Escape') closeAllModals(); });
  ['shopModal', 'formModal'].forEach(id => {
    $('#' + id).addEventListener('click', e => { if(e.target.id === id) closeModal(id); });
  });
  $('#shopClose').addEventListener('click', () => closeModal('shopModal'));

  const off = () => { $('#offlineBar').hidden = navigator.onLine; };
  addEventListener('online', off); addEventListener('offline', off); off();

  const h = location.hash.slice(1);
  if(h && $('#view-' + h)) switchTab(h);
}

/* Tara sayfası: alttaki "Tara" düğmesi hızlı eylemleri açar; eylemler mevcut tarama düğmelerini tetikler (tarama mantığı scanner.js'te aynen durur) */
function initScanSheet(){
  const tab = $('#scanTab'), sheet = $('#scanSheet');
  if(!tab || !sheet) return;
  tab.addEventListener('click', () => openModal('scanSheet'));
  $('#scanSheetClose').addEventListener('click', () => closeModal('scanSheet'));
  sheet.addEventListener('click', e => { if(e.target.id === 'scanSheet') closeModal('scanSheet'); });
  $$('#scanSheet [data-scan]').forEach(b => b.addEventListener('click', () => {
    const target = b.dataset.scan;
    closeModal('scanSheet');
    if(target === 'manual'){
      switchTab('fridge');
      setTimeout(() => { const i = $('#pName'); if(i) i.focus(); }, 50);
      return;
    }
    const btn = $('#' + target);
    if(btn) btn.click(); else toast('Bu özellik şu an kullanılamıyor.');
  }));
}

/* "Uygulamayı Yükle" düğmesi (Chrome, Edge, Android) */
let installEvent = null;
function initInstall(){
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); installEvent = e; $('#installBtn').hidden = false;
  });
  addEventListener('appinstalled', () => { $('#installBtn').hidden = true; installEvent = null; toast('Uygulama yüklendi ✓'); });
  $('#installBtn').addEventListener('click', async () => {
    if(!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null; $('#installBtn').hidden = true;
  });
}
