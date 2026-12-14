/* Data layer: talks to the companion proxy (and falls back to the public Anilab API for catalogue data). */
const DEFAULT_PROXY = 'http://192.168.1.100:8790';
const ANILAB_DIRECT = 'https://anilab2.amdapi.click/api';
const LS = {
  proxy: 'neko.proxy',
  list: 'neko.mylist',
  progress: 'neko.progress',
  seen: 'neko.seen',
  home: 'neko.home',
  searches: 'neko.searches'
};

function proxyBase() {
  let p = localStorage.getItem(LS.proxy) || DEFAULT_PROXY;
  return p.replace(/\/+$/, '');
}
function setProxy(p) { localStorage.setItem(LS.proxy, p.replace(/\/+$/, '')); }

function log(level, msg) {
  try { console.log('[neko]', level, msg); } catch (e) {}
  try {
    fetch(proxyBase() + '/log', {method:'POST', headers:{'Content-Type':'text/plain'}, body: JSON.stringify({level, msg:String(msg)})}).catch(function(){});
  } catch (e) {}
}

const _cache = new Map();
function cacheGet(k, ttl) {
  const v = _cache.get(k);
  if (v && Date.now() - v.t < ttl) return v.v;
  return null;
}
function cacheSet(k, v) { _cache.set(k, {t:Date.now(), v:v}); }

async function fetchJSON(url, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(function(){ ctrl.abort(); }, timeout || 30000);
  try {
    const r = await fetch(url, {signal: ctrl.signal, headers:{'Accept':'application/json'}});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function proxyJSON(path, ttl) {
  const key = 'p:' + path;
  const c = cacheGet(key, ttl || 0);
  if (c) return c;
  const data = await fetchJSON(proxyBase() + path, 45000);
  cacheSet(key, data);
  return data;
}

async function directJSON(path, ttl) {
  const key = 'd:' + path;
  const c = cacheGet(key, ttl || 0);
  if (c) return c;
  const data = await fetchJSON(ANILAB_DIRECT + '/' + path, 30000);
  cacheSet(key, data);
  return data;
}

/* Catalogue endpoints: prefer the proxy, fall back to Anilab direct (CORS is open). */
async function catalogue(path, ttl) {
  try { return await proxyJSON('/anilab/' + path, ttl); }
  catch (e) {
    log('warn', 'proxy catalogue failed, direct fallback: ' + e.message);
    return await directJSON(path, ttl);
  }
}

const Data = {
  home: async function(){
    try {
      const data = await catalogue('home', 300000);
      try { localStorage.setItem(LS.home, JSON.stringify(data)); } catch(err) {}
      return data;
    } catch (e) {
      try { const raw = localStorage.getItem(LS.home); if (raw) return JSON.parse(raw); } catch(err) {}
      throw e;
    }
  },
  latest: function(page){ return catalogue('latest?page=' + (page||1), 120000); },
  categories: function(){ return catalogue('categories', 3600000); },
  category: function(id, page){ return catalogue('category?id=' + encodeURIComponent(id) + '&page=' + (page||1), 120000); },
  post: function(id){ return catalogue('post?id=' + encodeURIComponent(id), 600000); },
  search: function(q, page){ return catalogue('search?query=' + encodeURIComponent(q) + '&page=' + (page||1), 120000); },

  episodes: function(id){ return proxyJSON('/kyoto/episodes?id=' + encodeURIComponent(id), 600000); },
  seasons: function(id){ return proxyJSON('/kyoto/seasons?id=' + encodeURIComponent(id), 600000); },
  servers: function(id, ep){ return proxyJSON('/kyoto/servers?id=' + encodeURIComponent(id) + '&episode=' + encodeURIComponent(ep), 300000); },
  stream: function(id, server){ return proxyJSON('/kyoto/stream?id=' + encodeURIComponent(id) + '&server=' + encodeURIComponent(server), 300000); },

  hlsURL: function(url){ return proxyBase() + '/hls?url=' + encodeURIComponent(url); },
  subtitleURL: function(url){ return proxyBase() + '/subtitle?url=' + encodeURIComponent(url); },
  health: function(){ return fetchJSON(proxyBase() + '/health', 5000); }
};

function img(url) {
  if (!url) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="100%" height="100%" fill="#151822"/><text x="50%" y="50%" fill="#394052" font-family="sans-serif" font-size="22" text-anchor="middle">NO IMAGE</text></svg>');
  return url;
}
function fmtTime(ms) {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms/1000), h = Math.floor(s/3600), m = Math.floor((s%3600)/60), ss = s%60;
  return (h ? h + ':' + String(m).padStart(2,'0') : m) + ':' + String(ss).padStart(2,'0');
}
function titleCase(s){ return (s||'').replace(/\b\w/g, function(c){return c.toUpperCase();}); }

function myList() { try { return JSON.parse(localStorage.getItem(LS.list) || '[]'); } catch(e){ return []; } }
function setMyList(a) { localStorage.setItem(LS.list, JSON.stringify(a)); }
function inList(id) { return myList().indexOf(String(id)) >= 0; }
function toggleList(id) {
  const a = myList(); const s = String(id); const i = a.indexOf(s);
  if (i >= 0) a.splice(i,1); else a.unshift(s);
  setMyList(a); return i < 0;
}
function progressAll() { try { return JSON.parse(localStorage.getItem(LS.progress) || '{}'); } catch(e){ return {}; } }
function saveProgress(post, ep, server, time, duration) {
  const p = progressAll();
  p[String(post.id)] = {postId:String(post.id), title:post.title, poster:post.poster, episodeId:ep.id, episodeName:ep.name || ('Episode ' + ep.number), server:server.id, time:time, duration:duration, updated:Date.now()};
  const keys = Object.keys(p).sort(function(a,b){return p[b].updated-p[a].updated;}).slice(0,30);
  const out = {}; keys.forEach(function(k){out[k]=p[k];});
  localStorage.setItem(LS.progress, JSON.stringify(out));
}
function getProgress(id) { return progressAll()[String(id)] || null; }
