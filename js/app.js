/* Başlatıcı: her şeyi doğru sırayla çalıştırır (v17) */
async function start(){
  initUI();
  initInstall();
  await loadData();
  if(typeof initAuth === 'function') initAuth();
  if(typeof initKitchen === 'function') initKitchen();
  if(typeof initSync === 'function') initSync();
  initTips();
  initRecipes();
  initFridge();
  if(typeof initScanner === "function") initScanner();
  initShop();
  initCook();
  initSuggest();
  initMenu();
  initForm();
  initBackup();
  initOnline();
  initRecipeModal();
  if(loadError) toast('Tarifler yüklenemedi. Siteyi bir web sunucusundan açın.');
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', start);
