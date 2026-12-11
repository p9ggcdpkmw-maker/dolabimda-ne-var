/* Tarif ekleme ve düzenleme formu */
let editingId = null;
let photoData = '';
let formTags = new Set();
let formMeta = {};   // internetten gelen tarifin kaynak bilgisi vb.

function renderFormTags(){
  $('#fTags').innerHTML = TAGS.map(t =>
    `<button type="button" class="chip ${formTags.has(t) ? 'on' : ''}" data-ftag="${esc(t)}">${esc(t)}</button>`).join('');
}

function resizeImage(file, max = 720){
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onerror = reject;
    rd.onload = e => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.src = e.target.result;
    };
    rd.readAsDataURL(file);
  });
}

async function handlePhoto(file){
  if(!file || !file.type.startsWith('image/')) return;
  try{
    photoData = await resizeImage(file);
    $('#photoThumb').innerHTML = `<img src="${esc(photoData)}" alt="">`;
  }catch(e){ toast('Fotoğraf yüklenemedi.'); }
}

function ingToText(list){ return list.map(i => i.amount ? `${i.name} = ${i.amount}` : i.name).join('\n'); }
function textToIng(txt){
  return txt.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const [n, ...a] = l.split('=');
    return { name:n.trim(), amount:a.join('=').trim() };
  }).filter(i => i.name);
}

function fillForm(f){
  $('#fName').value = f.name || '';
  $('#fCat').value = f.cat || 'Ana Yemek';
  $('#fCuisine').value = f.cuisine || 'Türk';
  $('#fDiff').value = f.difficulty || 'Kolay';
  $('#fPrep').value = f.prepTime || 0;
  $('#fCook').value = f.cookTime || 0;
  $('#fServ').value = f.servings || 1;
  $('#fCal').value = f.cal || 0;
  $('#fPrice').value = f.price || 0;
  $('#fIng').value = ingToText(f.ingredients || []);
  $('#fSteps').value = (f.steps || []).join('\n');
  $('#fTip').value = f.tip || '';
  formTags = new Set(f.tags || []);
  photoData = f.photo || '';
  $('#photoThumb').innerHTML = photoData ? `<img src="${esc(photoData)}" alt="">` : uiIcon('camera');
  renderFormTags();
}

/* Yeni tarif formu; prefill verilirse (internetten gelen tarif gibi) alanlar doldurulur */
function openForm(prefill = null, editId = null){
  editingId = editId;
  formMeta = prefill ? { source:prefill.source || '', photo:prefill.photo || '', photoCredit:prefill.photoCredit || '', photoPage:prefill.photoPage || '' } : {};
  $('#foodForm').reset();
  fillForm(prefill || {});
  $('#formTitle').textContent = editId ? 'Tarifi Düzenle' : (prefill ? 'Tarifi Kontrol Et ve Ekle' : 'Yeni Tarif Ekle');
  $('#submitBtn').textContent = editId ? 'Değişiklikleri Kaydet' : 'Tarifi Ekle';
  openModal('formModal');
}

function editFood(id){
  const f = getFood(id); if(!f) return;
  if(f.user) openForm(f, id);
  else { openForm({ ...f, name:f.name + ' (benim)' }, null); toast('Hazır tarifin bir kopyasını düzenliyorsun.'); }
}

function deleteFood(id){
  if(!confirm('Bu tarif silinsin mi?')) return;
  userFoods = userFoods.filter(f => f.id !== id);
  favs.delete(id);
  currentMenu.items = currentMenu.items.filter(i => i.foodId !== id);
  saveUser(); saveFavs();
  closeModal('recipeModal');
  renderFilters(); refreshLists(); renderMenuItems();
  toast('Tarif silindi.');
}

function collectForm(){
  const name = $('#fName').value.trim();
  const steps = $('#fSteps').value.split('\n').map(s => s.trim()).filter(Boolean);
  const ingredients = textToIng($('#fIng').value);
  if(!name) return { error:'Yemek adı gerekli.' };
  if(!ingredients.length) return { error:'En az bir malzeme yaz.' };
  if(!steps.length) return { error:'En az bir yapılış adımı yaz.' };
  const n = (id, min = 0) => Math.max(min, parseFloat($(id).value) || 0);
  return { data:{
    name, cat:$('#fCat').value, cuisine:$('#fCuisine').value, difficulty:$('#fDiff').value,
    prepTime:n('#fPrep'), cookTime:n('#fCook'), servings:Math.round(n('#fServ', 1)),
    cal:n('#fCal'), price:n('#fPrice'), ingredients, steps,
    tip:$('#fTip').value.trim(), tags:[...formTags], photo:photoData, source:formMeta.source || '',
    // hazır tariften gelen fotoğraf değişmediyse lisans gereği kaynağı da korunur
    ...(photoData && photoData === formMeta.photo ? { photoCredit:formMeta.photoCredit, photoPage:formMeta.photoPage } : {})
  } };
}

function submitForm(e){
  e.preventDefault();
  const r = collectForm();
  if(r.error){ toast(r.error); return; }
  if(editingId){
    const i = userFoods.findIndex(f => f.id === editingId);
    if(i > -1) userFoods[i] = { ...userFoods[i], ...normalizeFood({ ...userFoods[i], ...r.data }), id:editingId, user:true };
    toast('Tarif güncellendi ✓');
  }else{
    userFoods.unshift({ ...normalizeFood({ ...r.data, id:'u-' + uid() }), user:true });
    toast('Tarif eklendi ✓');
  }
  if(!saveUser()) return;
  closeModal('formModal');
  renderFilters(); refreshLists(); renderMenuItems();
}

function initForm(){
  $('#addRecipeBtn').addEventListener('click', () => openForm());
  $('#foodForm').addEventListener('submit', submitForm);
  $('#cancelEdit').addEventListener('click', () => closeModal('formModal'));
  $('#formClose').addEventListener('click', () => closeModal('formModal'));
  $('#fTags').addEventListener('click', e => {
    const b = e.target.closest('[data-ftag]'); if(!b) return;
    const t = b.dataset.ftag; formTags.has(t) ? formTags.delete(t) : formTags.add(t);
    renderFormTags();
  });
  const drop = $('#photoDrop');
  drop.addEventListener('click', () => $('#photoInput').click());
  $('#photoInput').addEventListener('change', e => { handlePhoto(e.target.files[0]); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => handlePhoto(e.dataTransfer.files[0]));
  renderFormTags();
}
