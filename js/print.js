/* Yazdırma: menü, tarif ve alışveriş listesi */
function printHTML(html){
  $('#printArea').innerHTML = html;
  window.print();
}

function buildPrintMenu(m){
  const groups = {};
  (m.items || []).forEach(it => {
    const f = getFood(it.foodId); if(!f) return;
    (groups[f.cat] = groups[f.cat] || []).push({ f, qty:it.qty });
  });
  let cal = 0, price = 0, body = '';
  Object.keys(groups).forEach(cat => {
    body += `<div class="p-cat">${esc(cat)}</div>`;
    groups[cat].forEach(({ f, qty }) => {
      cal += f.cal * qty; price += f.price * qty;
      body += `<div class="p-item"><span class="nm">${esc(f.name)}</span><span class="dots"></span>
        <span class="amt">${num(qty)} porsiyon · ${Math.round(f.cal * qty)} kcal</span>
        <span class="pr">${money(f.price * qty)}</span></div>`;
    });
  });
  const perPerson = m.people > 1 ? ` · Kişi başı ${money(price / m.people)}` : '';
  return `<div class="p-menu"><div class="p-head"><h1>Menü</h1><div class="sub">${esc(m.name || '')}</div>
    <div class="pmeta">${esc(fmtDate(m.date))} · ${esc(m.meal)} · ${m.people} kişilik</div></div>
    ${body || '<p>Menü boş.</p>'}
    <div class="p-total"><span>TOPLAM</span><span>${Math.round(cal).toLocaleString('tr-TR')} kcal · ${money(price)}${perPerson}</span></div>
    <div class="p-foot">Afiyet olsun</div></div>`;
}

function buildPrintRecipe(f, servings){
  const k = servings ? servings / f.servings : 1;
  const ings = f.ingredients.map(i => {
    const a = scaleAmount(i.amount, k);
    return `<li>${esc(i.name)}${a ? ' — ' + esc(a) : ''}</li>`;
  }).join('');
  return `<div class="p-recipe"><h1>${esc(f.name)}</h1>
    <div class="p-recipe-meta">${esc(f.cat)} · ${fmtTime(totalTime(f))} · ${servings || f.servings} porsiyon · ${esc(f.difficulty)} · ${Math.round(f.cal)} kcal</div>
    ${ings ? `<h3>Malzemeler</h3><ul>${ings}</ul>` : ''}
    ${f.steps.length ? `<h3>Yapılışı</h3><ol>${f.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${f.tip ? `<div class="p-recipe-tip"><b>Püf noktası:</b> ${esc(f.tip)}</div>` : ''}</div>`;
}

function printMenu(m, withRecipes){
  let html = buildPrintMenu(m);
  if(withRecipes){
    const seen = new Set();
    (m.items || []).forEach(it => {
      const f = getFood(it.foodId);
      if(f && !seen.has(f.id)){ seen.add(f.id); html += buildPrintRecipe(f, 0); }
    });
  }
  printHTML(html);
}
const printRecipe = (f, servings) => printHTML(buildPrintRecipe(f, servings));

function printShoppingList(miss){
  printHTML(`<div class="p-shop"><h1>Alışveriş Listesi</h1>
    <div class="p-recipe-meta">${esc(fmtDate(today()))}</div><h3>Alınacaklar</h3>
    <ul>${miss.map(m => `<li>${esc(m.display)}${m.dishes.length ? ` <em style="color:#888;font-size:11px">— ${esc([...new Set(m.dishes)].join(', '))}</em>` : ''}</li>`).join('')}</ul></div>`);
}
