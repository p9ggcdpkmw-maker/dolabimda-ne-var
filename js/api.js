/* Bulut API istemcisi (v21): Cloudflare Worker ile konuşan TEK katman.
 * - Erişim jetonu süresi dolunca yenileme jetonuyla BİR KEZ yenileyip isteği tekrarlar (aynı anda tek yenileme).
 * - Ağ hatası / zaman aşımı ile sunucu hatası ayrı ayrı ayırt edilir (çevrimdışı çalışma için).
 * - Jetonlar yalnızca oturum kaydında (dnv_session) tutulur; kodda hiçbir gizli anahtar bulunmaz.
 */
const API_TIMEOUT_MS = 20000;
let apiRefreshPromise = null;

function getApiBase(){
  const st = typeof getSyncState === 'function' ? getSyncState() : null;
  const url = (st && st.apiUrl) || (typeof DNV_CONFIG !== 'undefined' ? DNV_CONFIG.apiBase : '') || '';
  return String(url).trim().replace(/\/+$/, '');
}
const apiEnabled = () => !!getApiBase();

class ApiError extends Error {
  constructor(message, { status = 0, code = '', offline = false } = {}){
    super(message); this.status = status; this.code = code; this.offline = offline;
  }
}

async function apiFetch(path, { method = 'GET', body, token = null } = {}){
  const base = getApiBase();
  if(!base) throw new ApiError('Bulut sunucusu bağlı değil.', { code:'no_api' });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), API_TIMEOUT_MS);
  let res;
  try{
    res = await fetch(base + path, {
      method,
      headers: Object.assign({ 'Content-Type':'application/json' }, token ? { 'Authorization':'Bearer ' + token } : {}),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
      cache: 'no-store',
      credentials: 'omit'
    });
  }catch(e){
    throw new ApiError('Sunucuya ulaşılamadı.', { offline:true, code:'network' });
  }finally{ clearTimeout(timer); }
  let data = null;
  try{ data = await res.json(); }catch(e){}
  if(!res.ok){
    throw new ApiError((data && data.error) || `Sunucu hatası (${res.status}).`, { status:res.status, code:(data && data.code) || '' });
  }
  return data || {};
}

/* Oturum gerektiren istek: süresi dolmuşsa yenile ve bir kez tekrar dene */
async function apiRequest(path, opts = {}){
  const sess = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if(!sess || sess.isGuest || !sess.accessToken) throw new ApiError('Oturum açmanız gerekiyor.', { status:401, code:'unauthorized' });
  const expiring = typeof sess.accessExp === 'number' && sess.accessExp - Date.now() < 30000;
  if(expiring) await apiRefreshSession().catch(() => {});
  const cur = getCurrentUser();
  try{
    return await apiFetch(path, Object.assign({}, opts, { token: cur && cur.accessToken }));
  }catch(e){
    // 401 (süre dolmuş ya da sunucuda oturum silinmiş): yenileme jetonuyla BİR kez yenile; yenileme de reddedilirse oturum sona erer
    if(e instanceof ApiError && e.status === 401 && getCurrentUser() && !getCurrentUser().isGuest){
      await apiRefreshSession();
      const again = getCurrentUser();
      return apiFetch(path, Object.assign({}, opts, { token: again && again.accessToken }));
    }
    throw e;
  }
}

/* Yenileme jetonuyla yeni jeton çifti al. Başarısız (401) olursa oturum sonlandırılır. */
function apiRefreshSession(){
  if(apiRefreshPromise) return apiRefreshPromise;
  apiRefreshPromise = (async () => {
    const sess = getCurrentUser();
    if(!sess || !sess.refreshToken) throw new ApiError('Oturum yenilenemedi.', { status:401, code:'unauthorized' });
    try{
      const d = await apiFetch('/api/auth/refresh', { method:'POST', body:{ refreshToken: sess.refreshToken } });
      applyServerTokens(d);
      return d;
    }catch(e){
      if(e instanceof ApiError && e.status === 401 && typeof handleSessionLost === 'function') handleSessionLost();
      throw e;
    }
  })().finally(() => { apiRefreshPromise = null; });
  return apiRefreshPromise;
}
