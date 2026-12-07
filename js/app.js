/* Başlatıcı: her şeyi doğru sırayla çalıştırır (v17) */
async function start(){
  try{ v22TakeBackup(); }catch(e){ console.warn('v22 yedeği hata', e); }   // her şeyden ÖNCE: uygulama açılışta stoğu yeniden kaydedebilir
  initUI();
  initInstall();
  await loadData();
  try{ const m = runV22Migration(); if(m && m.ok === false) console.warn('v22 geçişi uygulanmadı:', m.reason); }catch(e){ console.warn('v22 geçişi hata', e); }
  if(typeof initAuth === 'function') initAuth();
  if(typeof initKitchen === 'function') initKitchen();
  initTips();
  initRecipes();
  initFridge();
  initHomeMeta();
  if(typeof initScanner === "function") initScanner();
  initShop();
  initCook();
  initSuggest();
  initMenu();
  initForm();
  initBackup();
  if(typeof initSync === 'function') initSync();
  initOnline();
  initRecipeModal();
  const fv = document.getElementById('footVer');
  if(fv && typeof APP_VERSION !== 'undefined') fv.textContent = ' · Sürüm ' + APP_VERSION;
  if(loadError) toast('Tarifler yüklenemedi. Siteyi bir web sunucusundan açın.');
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', start);
