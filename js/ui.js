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

function switchTab(name){
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === name));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  window.scrollTo({ top:0, behavior:'smooth' });
  if(location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}

function applyTheme(t){
  document.documentElement.dataset.theme = t;
  $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙';
  const m = document.querySelector('meta[name="theme-color"]');
  if(m) m.content = t === 'dark' ? '#17130f' : '#e0692a';
}

function initUI(){
  $$('.tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.view)));

  const saved = store.read(KEYS.theme, null);
  applyTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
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
