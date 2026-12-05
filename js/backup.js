/* Yedek alma, yükleme ve sıfırlama */
function exportBackup(){
  const data = { app:'dolabimda-ne-var', version:2, exported:new Date().toISOString(),
    userFoods, favs:[...favs], menus, fridge };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type:'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `dolabimda-ne-var-yedek-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Yedek indirildi ✓');
}

function importBackup(file){
  const rd = new FileReader();
  rd.onerror = () => toast('Dosya okunamadı.');
  rd.onload = ev => {
    try{
      const d = JSON.parse(ev.target.result);
      const list = d.userFoods || d.foods;     // eski sürüm yedeği de açılsın
      if(!Array.isArray(list)) throw new Error('Geçersiz yedek dosyası.');
      if(!confirm('Kendi tariflerin, favorilerin, menülerin ve buzdolabın bu yedekle değiştirilecek. Devam edilsin mi?')) return;
      userFoods = list.map(f => ({ ...normalizeFood(f), user:true }));
      favs = new Set(Array.isArray(d.favs) ? d.favs : []);
      menus = Array.isArray(d.menus) ? d.menus : [];
      fridge = Array.isArray(d.fridge) ? d.fridge.map(String) : [];
      saveUser(); saveFavs(); saveMenus(); saveFridge();
      renderFilters(); refreshLists(); renderMenuItems(); renderSaved(); renderFridge(); renderFridgeRecipes();
      toast('Yedek yüklendi ✓');
    }catch(err){ toast('Yedek yüklenemedi: ' + err.message); }
  };
  rd.readAsText(file);
}

function resetUserData(){
  if(!confirm('Kendi eklediğin tarifler, favoriler, menüler ve buzdolabı silinecek. Hazır tarifler korunur. Devam edilsin mi?')) return;
  userFoods = []; favs = new Set(); menus = []; fridge = [];
  saveUser(); saveFavs(); saveMenus(); saveFridge();
  startMenu({});
  renderFilters(); refreshLists(); renderSaved(); renderFridge(); renderFridgeRecipes();
  toast('Verilerin sıfırlandı.');
}

function initBackup(){
  $('#exportBtn').addEventListener('click', exportBackup);
  $('#importBtn').addEventListener('click', () => $('#importInput').click());
  $('#importInput').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if(f) importBackup(f); });
  $('#resetBtn').addEventListener('click', resetUserData);
}
