/* Başlatıcı: her şeyi doğru sırayla çalıştırır */
async function start(){
  initUI();
  initInstall();
  await loadData();
  initTips();
  initRecipes();
  initFridge();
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
