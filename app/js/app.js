/* Tizen 6 / Chromium 76 does not support flex gap. Detect it and add fallback spacing. */
(function(){
  try {
    var f = document.createElement('div');
    f.style.display = 'flex'; f.style.gap = '1px';
    f.appendChild(document.createElement('div'));
    document.body.appendChild(f);
    var ok = getComputedStyle(f).gap === '1px';
    f.parentNode.removeChild(f);
    if (!ok) document.documentElement.classList.add('no-flex-gap');
  } catch (e) {
    document.documentElement.classList.add('no-flex-gap');
  }
})();

/* Neko Tizen app */
let backArmed = false;
const state = {
  screen: 'home', params: {}, stack: [],
  home: null, categories: null, currentPost: null, currentEpisodes: [],
  latestPage: 1, categoryPage: 1, searchPage: 1, searchQuery: '', episodeLimit: 60, lastDetailId: null
};

function setProxyStatus(ok){
  const d = $('#proxyDot'); if (!d) return;
  d.classList.remove('ok','bad','unknown');
  d.classList.add(ok ? 'ok' : 'bad');
  d.title = ok ? 'Companion proxy online' : 'Companion proxy offline';
}

function setScreen(html, after) {
  $('#screen').innerHTML = html;
  Nav.invalidate();
  $('#screen').scrollTop = 0;
  requestAnimationFrame(function(){
    Nav.refresh();
    if (after) after();
  });
}

function setActiveNav(name) {
  $$('#nav button').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-nav') === name); });
}

function go(screen, params, push) {
  if (push !== false) state.stack.push({screen: state.screen, params: state.params});
  state.screen = screen; state.params = params || {};
  setActiveNav(screen === 'category' ? 'genres' : screen);
  render();
}

function back() {
  if (!$('#modal').classList.contains('hidden')) { closeModal(); return; }
  if (Player.active) { Player.close(); return; }
  const prev = state.stack.pop();
  if (prev) { state.screen = prev.screen; state.params = prev.params; setActiveNav(state.screen === 'category' ? 'genres' : state.screen); render(); }
  else {
    if (backArmed) { try { tizen.application.getCurrentApplication().exit(); } catch(e) { toast('Exit'); } return; }
    backArmed = true; setTimeout(function(){ backArmed = false; }, 2200);
    toast('Press Back again to exit');
  }
}

function render() {
  const s = state.screen;
  try {
    if (s === 'home') renderHome();
    else if (s === 'latest') renderLatest();
    else if (s === 'genres') renderGenres();
    else if (s === 'category') renderCategory();
    else if (s === 'search') renderSearch();
    else if (s === 'mylist') renderMyList();
    else if (s === 'detail') renderDetail(state.params.id);
    else if (s === 'settings') renderSettings();
    else renderHome();
  } catch (e) {
    log('error', 'render ' + s + ': ' + e);
    setScreen('<div class="error">Something went wrong.<br><br>' + esc(e.message || e) + '<br><br>Check that the Neko companion proxy is running and that the proxy URL in Settings is correct.<br><br><button class="btn primary" data-focusable data-action="home">Retry</button></div>');
  }
}

/* ---------------- Home ---------------- */
async function renderHome() {
  if (state.home) { renderHomeFrom(state.home); return; }
  setScreen('<div class="loading">Loading Neko…</div>');
  const home = await Data.home();
  state.home = home;
  renderHomeFrom(home);
}

function renderHomeFrom(home) {
  const f = home.featured || {};
  setBackdrop(f.poster);
  let html = '';
  html += '<section class="hero">' +
    '<div class="hero-bg" style="background-image:url(\'' + esc(img(f.poster)) + '\')"></div><div class="hero-grad"></div>' +
    '<div class="hero-inner">' +
    '<div class="hero-kicker"><span class="dot"></span> Featured on Neko</div>' +
    '<h1>' + esc(f.title || 'Neko') + '</h1>' +
    '<div class="hero-meta">' +
      (f.type ? '<span class="pill">' + esc(f.type) + '</span>' : '') +
      (f.score ? '<span class="pill">★ ' + esc(f.score) + '</span>' : '') +
      (f.age ? '<span class="pill age">' + esc(f.age) + '</span>' : '') +
      (f.runtime ? '<span>' + esc(f.runtime) + '</span>' : '') +
      (f.premiered ? '<span>' + esc(f.premiered) + '</span>' : '') +
    '</div>' +
    '<p id="heroOverview">' + esc(f.genres || '') + (f.genres && f.genres.length ? ' · ' : '') + (f.status || '') + '</p>' +
    '<div class="hero-actions">' +
      '<button class="btn primary" data-focusable data-autofocus data-play="' + f.id + '">▶  Watch now</button>' +
      '<button class="btn ghost" data-focusable data-list="' + f.id + '">' + (inList(f.id) ? '✓ In My List' : '+ My List') + '</button>' +
    '</div></div></section>';

  const prog = progressAll();
  const recents = Object.keys(prog).map(function(k){return prog[k];}).sort(function(a,b){return b.updated-a.updated;}).slice(0,12);
  if (recents.length) {
    html += '<section class="rail"><div class="rail-head"><h2>Continue Watching</h2><span class="sub">Pick up where you left off</span></div><div class="rail-row">';
    recents.forEach(function(p){
      html += '<button class="card" data-focusable data-resume="' + esc(p.postId) + '" data-titled="1" title="' + esc(p.title) + '">' +
        '<img src="' + esc(img(p.poster)) + '"><div class="shade"></div><div class="c-title">' + esc(p.title) + '</div></button>';
    });
    html += '</div></section>';
  }

  (home.sections || []).forEach(function(sec){
    html += railHTML(sec.name, sec.posts || [], {});
  });

  setScreen(html);
  deferHydrate(8);
  Data.post(f.id).then(function(p){ const el = $('#heroOverview'); if (el && p && p.overview) el.textContent = p.overview; }).catch(function(){});
}

function deferHydrate(limit) {
  setTimeout(function(){ hydrateTitles(limit); }, 900);
}

function hydrateTitles(limit) {
  const cards = $$('[data-card]').filter(function(c){
    return c.getAttribute('data-titled') !== '1' && c.getAttribute('data-titled') !== 'loading';
  }).slice(0, limit || 24);
  let idx = 0, active = 0;
  function next() {
    while (active < 4 && idx < cards.length) {
      const c = cards[idx++];
      const id = c.getAttribute('data-id');
      if (!id) continue;
      c.setAttribute('data-titled','loading');
      active++;
      Data.post(id).then(function(p){
        const t = c.querySelector('.c-title');
        if (t && p && p.title) { t.textContent = p.title; c.title = p.title; }
        c.setAttribute('data-titled','1');
      }).catch(function(){ c.setAttribute('data-titled','1'); }).then(function(){ active--; next(); });
    }
  }
  next();
}

/* ---------------- Latest ---------------- */
async function renderLatest() {
  setScreen('<div class="loading">Loading latest…</div>');
  const data = await Data.latest(state.latestPage);
  const posts = data.posts || [];
  let html = '<div class="screen-head"><h1>Latest</h1><span class="sub">Fresh episodes and releases</span></div>';
  html += '<div class="grid">' + posts.map(function(p){return cardHTML(p,{});}).join('') + '</div>';
  if (posts.length >= 20) html += '<div style="padding:10px 0 40px"><button class="btn" data-focusable data-page="latest">Load more</button></div>';
  setScreen(html); deferHydrate(10);
}

/* ---------------- Genres ---------------- */
async function renderGenres() {
  setScreen('<div class="loading">Loading genres…</div>');
  const data = await Data.categories();
  state.categories = data.categories || [];
  let html = '<div class="screen-head"><h1>Genres</h1><span class="sub">Find your next obsession</span></div><div class="chips">';
  state.categories.forEach(function(c){
    html += '<button class="chip" data-focusable data-cat="' + c.id + '">' + esc(c.name) + '</button>';
  });
  html += '</div>';
  setScreen(html);
}

async function renderCategory() {
  setScreen('<div class="loading">Loading…</div>');
  const id = state.params.id, name = state.params.name || 'Genre';
  const data = await Data.category(id, state.categoryPage);
  const posts = data.posts || [];
  let html = '<div class="screen-head"><h1>' + esc(name) + '</h1><span class="sub">' + posts.length + ' titles</span></div>';
  html += '<div class="grid">' + posts.map(function(p){return cardHTML(p,{});}).join('') + '</div>';
  if (posts.length >= 20) html += '<div style="padding:10px 0 40px"><button class="btn" data-focusable data-page="category">Load more</button></div>';
  setScreen(html); deferHydrate(10);
}

/* ---------------- Search ---------------- */
function renderSearch() {
  let html = '<div class="screen-head"><h1>Search</h1><span class="sub">Search the Anilab catalogue</span></div>' +
    '<div class="searchbar"><input id="searchInput" type="text" placeholder="Type an anime title…" value="' + esc(state.searchQuery) + '">' +
    '<button class="btn primary" data-focusable data-search="1">Search</button></div><div id="searchResults"></div>';
  setScreen(html, function(){
    const inp = $('#searchInput');
    if (inp) { inp.focus(); }
    if (state.searchQuery) doSearch(state.searchQuery, state.searchPage);
  });
}

async function doSearch(q, page, append) {
  q = (q || '').trim();
  if (!q) return;
  state.searchQuery = q; state.searchPage = page || 1;
  const box = $('#searchResults');
  if (!box) return;
  if (!append) box.innerHTML = '<div class="loading">Searching…</div>';
  try {
    const data = await Data.search(q, state.searchPage);
    const posts = data.posts || [];
    const cards = posts.map(function(p){return cardHTML(p,{});}).join('');
    const oldMore = box.querySelector('[data-page="search"]');
    if (oldMore && oldMore.parentElement) oldMore.parentElement.remove();
    if (append) {
      let grid = box.querySelector('.grid');
      if (!grid) { grid = document.createElement('div'); grid.className = 'grid'; box.appendChild(grid); }
      grid.insertAdjacentHTML('beforeend', cards);
    } else {
      box.innerHTML = posts.length ? '<div class="grid">' + cards + '</div>' : '<div class="empty">No results for “' + esc(q) + '”.</div>';
    }
    if (posts.length >= 20) {
      const more = document.createElement('div');
      more.style.padding = '10px 0 40px';
      more.innerHTML = '<button class="btn" data-focusable data-page="search">Load more</button>';
      box.appendChild(more);
    }
    Nav.refresh(); deferHydrate(8);
  } catch (e) {
    if (!append) box.innerHTML = '<div class="error">Search failed: ' + esc(e.message || e) + '</div>';
    else toast('Search page failed: ' + e.message);
  }
}

/* ---------------- My List ---------------- */
async function renderMyList() {
  const ids = myList();
  if (!ids.length) { setScreen('<div class="screen-head"><h1>My List</h1></div><div class="empty">Your list is empty.<br>Press “+ My List” on any title.</div>'); return; }
  setScreen('<div class="loading">Loading your list…</div>');
  const results = await Promise.all(ids.map(function(id){ return Data.post(id).catch(function(){ return null; }); }));
  const posts = results.filter(function(p){ return p && p.id; });
  let html = '<div class="screen-head"><h1>My List</h1><span class="sub">' + posts.length + ' saved</span></div>';
  html += '<div class="grid">' + posts.map(function(p){return cardHTML(p,{});}).join('') + '</div>';
  setScreen(html);
}

/* ---------------- Detail ---------------- */
async function renderDetail(id) {
  setScreen('<div class="loading">Loading title…</div>');
  const post = await Data.post(id);
  state.currentPost = post;
  if (String(state.lastDetailId) !== String(post.id)) { state.episodeLimit = 60; state.lastDetailId = post.id; }
  setBackdrop(post.poster);
  let episodes = [], episodeError = null;
  try { const e = await Data.episodes(post.id); episodes = e.list || []; } catch (e) { episodeError = e.message; log('warn', 'episodes: ' + e.message); }
  state.currentEpisodes = episodes;
  const prog = getProgress(post.id);
  let html = '<div class="detail"><div class="detail-bg" style="background-image:url(\'' + esc(img(post.poster)) + '\')"></div><div class="detail-grad"></div><div class="detail-inner">' +
    '<img class="detail-poster" src="' + esc(img(post.poster)) + '">' +
    '<div class="detail-main">' +
    '<div class="hero-kicker"><span class="dot"></span> ' + esc(post.type || 'Anime') + '</div>' +
    '<h1>' + esc(post.title) + '</h1>' +
    '<div class="detail-meta">' +
      (post.score ? '<span class="pill">★ ' + esc(post.score) + '</span>' : '') +
      (post.age ? '<span class="pill age">' + esc(post.age) + '</span>' : '') +
      (post.runtime ? '<span>' + esc(post.runtime) + '</span>' : '') +
      (post.premiered ? '<span>' + esc(post.premiered) + '</span>' : '') +
      (post.status ? '<span>' + esc(post.status) + '</span>' : '') +
    '</div>' +
    '<div class="detail-genres">' + esc(post.genres || '') + '</div>' +
    '<div class="detail-overview">' + esc(post.overview || 'No synopsis available.') + '</div>' +
    '<div class="detail-actions">' +
      '<button class="btn primary" data-focusable data-autofocus data-play="' + post.id + '">' + (prog ? '▶  Resume' : '▶  Watch') + '</button>' +
      '<button class="btn ghost" data-focusable data-list="' + post.id + '">' + (inList(post.id) ? '✓ In My List' : '+ My List') + '</button>' +
      '<button class="btn ghost" data-focusable data-back="1">← Back</button>' +
    '</div></div></div>';

  if (episodes.length) {
    const shown = episodes.slice(0, state.episodeLimit || 60);
    html += '<h2 class="section-title">Episodes <span style="color:var(--muted);font-size:15px;font-weight:400">' + episodes.length + ' available</span></h2><div class="ep-grid">';
    shown.forEach(function(ep){
      const n = ep.number || '?';
      const name = ep.name || ('Episode ' + n);
      html += '<button class="ep" data-focusable data-ep="' + esc(ep.id) + '"><div class="n">EPISODE ' + esc(n) + '</div><div class="t">' + esc(name) + '</div></button>';
    });
    html += '</div>';
    if (episodes.length > shown.length) {
      html += '<div style="padding:4px 0 20px"><button class="btn" data-focusable data-more-eps="1">Show more episodes (' + (episodes.length - shown.length) + ' left)</button></div>';
    }
  } else if (episodeError) {
    html += '<div class="error">Playback service unavailable: ' + esc(episodeError) + '<br><br>Start the Neko companion proxy on your PC, then retry.<br><br><button class="btn primary" data-focusable data-action="settings">Open Settings</button></div>';
  } else {
    html += '<div class="empty">No playable episodes were returned for this title.</div>';
  }

  const seasons = (post.seasons || []).filter(function(s){return s && s.id && String(s.id) !== String(post.id);});
  if (seasons.length) html += railHTML('More Seasons & Stories', seasons, {});
  if (post.similar && post.similar.length) html += railHTML('You May Also Like', post.similar, {});
  html += '</div>';
  setScreen(html);
}

/* ---------------- Server picker ---------------- */
async function openServers(post, ep) {
  try {
    const data = await Data.servers(post.id, ep.id);
    const list = data.list || [];
    if (!list.length) { toast('No servers for this episode'); return; }
    const langOf = function(s){ return String(s.lang || String(s.id).split('/').pop() || '').toLowerCase(); };
    const isSub = function(s){ return langOf(s) === 'sub' || langOf(s) === 'jpn'; };
    const sub = list.filter(isSub), dub = list.filter(function(s){return !isSub(s);});
    let html = '<h2>' + esc(post.title) + '</h2><p class="m-sub">' + esc(ep.name || ('Episode ' + ep.number)) + ' · choose a server</p><div class="server-list">';
    sub.forEach(function(s, i){
      html += '<button class="server" data-focusable ' + (i===0?'data-autofocus ':'') + 'data-server="' + esc(s.id) + '" data-ep-id="' + esc(ep.id) + '"><span>' + esc(s.name || 'SUB Server') + '</span><span class="tag">SUB</span></button>';
    });
    dub.forEach(function(s){
      html += '<button class="server" data-focusable data-server="' + esc(s.id) + '" data-ep-id="' + esc(ep.id) + '"><span>' + esc(s.name || 'DUB Server') + '</span><span class="tag">DUB</span></button>';
    });
    html += '</div><div style="margin-top:18px"><button class="btn ghost" data-focusable data-back="1">Cancel</button></div>';
    showModal(html);
  } catch (e) {
    toast('Could not load servers: ' + e.message);
    log('error', 'servers: ' + e);
  }
}

async function playServer(post, ep, serverId) {
  closeModal();
  toast('Starting stream…', 5000);
  try {
    const stream = await Data.stream(post.id, serverId);
    if (!stream || !stream.link) throw new Error('No stream link');
    const server = {id:serverId, name:String(serverId).indexOf('/jpn') >= 0 ? 'Japanese' : 'Server'};
    const prog = getProgress(post.id);
    const startTime = (prog && String(prog.episodeId) === String(ep.id)) ? prog.time : 0;
    Player.open({
      post: post, episode: ep, server: server, stream: stream, startTime: startTime,
      onNext: function(){ nextEpisode(); },
      onExit: function(){ Nav.refresh(); }
    });
  } catch (e) {
    toast('Playback failed: ' + e.message, 5000);
    log('error', 'stream: ' + e);
  }
}

function nextEpisode() {
  const eps = state.currentEpisodes || [];
  const post = state.currentPost;
  if (!post || !eps.length) { Player.close(); return; }
  const curId = Player.episode && Player.episode.id;
  let idx = -1;
  for (let i=0;i<eps.length;i++) if (String(eps[i].id) === String(curId)) { idx = i; break; }
  const next = eps[idx+1];
  if (!next) { toast('Last episode'); Player.close(); return; }
  Player.close();
  setTimeout(function(){ openServers(post, next); }, 250);
}

async function watch(postId) {
  try {
    const post = await Data.post(postId);
    const epsData = await Data.episodes(post.id);
    const eps = epsData.list || [];
    if (!eps.length) { toast('No episodes available'); return; }
    state.currentPost = post; state.currentEpisodes = eps;
    const prog = getProgress(post.id);
    let ep = eps[0];
    if (prog) { for (let i=0;i<eps.length;i++) if (String(eps[i].id) === String(prog.episodeId)) { ep = eps[i]; break; } }
    await openServers(post, ep);
  } catch (e) {
    toast('Could not start: ' + e.message);
    log('error', 'watch: ' + e);
  }
}

/* ---------------- Settings ---------------- */
function renderSettings() {
  const savedEngine = localStorage.getItem('neko.engine');
  const engine = savedEngine || (/Tizen 6\.0/.test(navigator.userAgent) ? 'html5' : 'avplay');
  const quality = localStorage.getItem('neko.quality') || '1080';
  let html = '<div class="screen-head"><h1>Settings</h1><span class="sub">Neko for Samsung Tizen</span></div>' +
    '<div style="max-width:900px;line-height:1.6;color:#c9cdd6;font-size:18px">' +
    '<p>The TV cannot call the Kyoto API directly because Cloudflare blocks its browser TLS fingerprint. Neko uses a tiny companion proxy on your PC/phone.</p>' +
    '<p>Start the proxy on a computer on the same Wi-Fi, then set its address here.</p>' +
    '<div class="searchbar" style="margin-top:18px"><input id="proxyInput" type="text" value="' + esc(proxyBase()) + '" placeholder="http://192.168.1.100:8790">' +
    '<button class="btn primary" data-focusable data-proxy-save="1">Save</button>' +
    '<button class="btn" data-focusable data-proxy-test="1">Test</button></div>' +
    '<p style="color:var(--muted);font-size:15px">Default: <code>' + DEFAULT_PROXY + '</code> · current: <code>' + esc(proxyBase()) + '</code></p>' +
    '<div style="margin-top:24px"><div style="font-size:14px;color:var(--muted);letter-spacing:1px;text-transform:uppercase;margin-bottom:8px">Player engine</div>' +
    '<div style="display:flex;gap:12px;flex-wrap:wrap">' +
    '<button class="btn ' + (engine === 'html5' ? 'primary' : 'ghost') + '" data-focusable data-engine="html5">HTML5 / hls.js</button>' +
    '<button class="btn ' + (engine === 'avplay' ? 'primary' : 'ghost') + '" data-focusable data-engine="avplay">AVPlay</button>' +
    '</div><p style="color:var(--muted);font-size:14px;margin:8px 0 0">HTML5 is the compatibility player for Tizen 6. AVPlay uses the TV decoder.</p></div>' +
    '<div style="margin-top:20px"><div style="font-size:14px;color:var(--muted);letter-spacing:1px;text-transform:uppercase;margin-bottom:8px">Quality</div>' +
    '<div style="display:flex;gap:12px;flex-wrap:wrap">' +
    ['1080','720','360','auto'].map(function(q){ return '<button class="btn ' + (quality === q ? 'primary' : 'ghost') + '" data-focusable data-quality="' + q + '">' + (q === 'auto' ? 'Auto' : q + 'p') + '</button>'; }).join('') +
    '</div><p style="color:var(--muted);font-size:14px;margin:8px 0 0">HTML5 locks to the selected resolution. AVPlay chooses automatically.</p></div>' +
    '<div style="display:flex;gap:12px;margin-top:26px;flex-wrap:wrap">' +
    '<button class="btn ghost" data-focusable data-back="1">← Back</button>' +
    '<button class="btn ghost" data-focusable data-clear="1">Clear cache &amp; list</button>' +
    '</div>' +
    '<p style="color:var(--muted);font-size:14px;margin-top:30px">Neko 1.0 · data by Anilab · playback by Kyoto</p>' +
    '</div>';
  setScreen(html, function(){ const i = $('#proxyInput'); if (i) i.focus(); });
}

/* ---------------- Modal ---------------- */
function showModal(html) {
  $('#modalCard').innerHTML = html;
  $('#modal').classList.remove('hidden');
  Nav.invalidate();
  requestAnimationFrame(function(){ Nav.refresh(); });
}
function closeModal() {
  $('#modal').classList.add('hidden');
  $('#modalCard').innerHTML = '';
  Nav.invalidate();
  requestAnimationFrame(function(){ Nav.refresh(); });
}

/* ---------------- Events ---------------- */
document.addEventListener('click', function(e) {
  const t = e.target.closest ? e.target.closest('[data-quality],[data-engine],[data-more-eps],[data-resume],[data-card],[data-nav],[data-play],[data-list],[data-back],[data-cat],[data-ep],[data-server],[data-page],[data-search],[data-proxy-save],[data-proxy-test],[data-clear],[data-action],[data-paction]') : null;
  if (!t) return;
  if (t.hasAttribute('data-quality')) { localStorage.setItem('neko.quality', t.getAttribute('data-quality')); toast('Quality: ' + (t.getAttribute('data-quality') === 'auto' ? 'Auto' : t.getAttribute('data-quality') + 'p')); renderSettings(); return; }
  if (t.hasAttribute('data-engine')) { localStorage.setItem('neko.engine', t.getAttribute('data-engine')); toast('Player engine: ' + t.getAttribute('data-engine')); renderSettings(); return; }
  if (t.hasAttribute('data-more-eps')) { state.episodeLimit = (state.episodeLimit || 60) + 60; renderDetail(state.params.id); return; }
  if (t.hasAttribute('data-resume')) { watch(t.getAttribute('data-resume')); return; }
  if (t.hasAttribute('data-card')) { go('detail', {id: t.getAttribute('data-id')}); return; }
  if (t.hasAttribute('data-nav')) { go(t.getAttribute('data-nav'), {}); return; }
  if (t.hasAttribute('data-action') && t.getAttribute('data-action') === 'settings') { go('settings', {}); return; }
  if (t.hasAttribute('data-action') && t.getAttribute('data-action') === 'home') { go('home', {}); return; }
  if (t.hasAttribute('data-play')) { watch(t.getAttribute('data-play')); return; }
  if (t.hasAttribute('data-list')) {
    const id = t.getAttribute('data-list'); const added = toggleList(id);
    t.textContent = added ? '✓ In My List' : '+ My List';
    toast(added ? 'Added to My List' : 'Removed from My List');
    return;
  }
  if (t.hasAttribute('data-back')) { back(); return; }
  if (t.hasAttribute('data-cat')) { state.categoryPage = 1; go('category', {id: t.getAttribute('data-cat'), name: t.textContent}, true); return; }
  if (t.hasAttribute('data-ep')) {
    const epId = t.getAttribute('data-ep');
    const ep = (state.currentEpisodes || []).filter(function(x){return String(x.id) === String(epId);})[0];
    if (ep && state.currentPost) openServers(state.currentPost, ep);
    return;
  }
  if (t.hasAttribute('data-server')) {
    const serverId = t.getAttribute('data-server');
    const epId = t.getAttribute('data-ep-id');
    const ep = (state.currentEpisodes || []).filter(function(x){return String(x.id) === String(epId);})[0];
    if (ep && state.currentPost) playServer(state.currentPost, ep, serverId);
    return;
  }
  if (t.hasAttribute('data-page')) {
    const kind = t.getAttribute('data-page');
    if (kind === 'latest') { state.latestPage++; renderLatest(); }
    if (kind === 'category') { state.categoryPage++; renderCategory(); }
    if (kind === 'search') { state.searchPage++; doSearch(state.searchQuery, state.searchPage, true); }
    return;
  }
  if (t.hasAttribute('data-search')) { const i = $('#searchInput'); doSearch(i ? i.value : ''); return; }
  if (t.hasAttribute('data-proxy-save')) {
    const i = $('#proxyInput'); if (i && i.value.trim()) { setProxy(i.value.trim()); toast('Proxy saved'); renderSettings(); }
    return;
  }
  if (t.hasAttribute('data-proxy-test')) {
    Data.health().then(function(){ setProxyStatus(true); toast('Proxy OK'); }).catch(function(e){ setProxyStatus(false); toast('Proxy failed: ' + e.message, 5000); });
    return;
  }
  if (t.hasAttribute('data-clear')) {
    localStorage.removeItem(LS.list); localStorage.removeItem(LS.progress); _cache.clear();
    toast('Cleared'); renderSettings(); return;
  }
  if (t.hasAttribute('data-paction')) { playerAction(t.getAttribute('data-paction')); return; }
});

function playerAction(a) {
  if (a === 'back') Player.close();
  else if (a === 'toggle') Player.toggle();
  else if (a === 'rew') Player.seek(-10000);
  else if (a === 'ff') Player.seek(10000);
  else if (a === 'sub') Player.toggleSubs();
  else if (a === 'next') nextEpisode();
}

document.addEventListener('keydown', function(e) {
  const k = e.keyCode;
  if (Player.active) {
    if (k === 10009 || e.key === 'GoBack' || k === 8) { e.preventDefault(); Player.close(); return; }
    if (k === 13) { e.preventDefault(); Player.toggle(); return; }
    if (k === 37) { e.preventDefault(); Player.seek(-10000); return; }
    if (k === 39) { e.preventDefault(); Player.seek(10000); return; }
    if (k === 38 || k === 40) { e.preventDefault(); Player.showUI(); return; }
    if (k === 415 || k === 19 || k === 179) { e.preventDefault(); Player.toggle(); return; }
    return;
  }
  const modalOpen = !$('#modal').classList.contains('hidden');
  const inInput = e.target && e.target.tagName === 'INPUT';
  if (k === 10009 || e.key === 'GoBack' || k === 8) {
    if (inInput) return;
    e.preventDefault(); back(); return;
  }
  if (inInput) return;
  if (k === 37) { e.preventDefault(); Nav.move('left'); }
  else if (k === 39) { e.preventDefault(); Nav.move('right'); }
  else if (k === 38) { e.preventDefault(); Nav.move('up'); }
  else if (k === 40) { e.preventDefault(); Nav.move('down'); }
  else if (k === 13) {
    e.preventDefault();
    if (Nav.current) Nav.current.click();
  }
});

document.addEventListener('keydown', function(e) {
  if (e.keyCode === 13 && e.target && e.target.id === 'searchInput') {
    e.preventDefault(); doSearch(e.target.value); 
  }
});

/* Tizen media keys */
try {
  if (window.tizen && tizen.tvinputdevice) {
    ['MediaPlayPause','MediaRewind','MediaFastForward','MediaStop'].forEach(function(k){ try { tizen.tvinputdevice.registerKey(k); } catch(e){} });
  }
} catch(e) {}

/* Clock */
function tickClock() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2,'0'), mm = String(d.getMinutes()).padStart(2,'0');
  const el = $('#clock'); if (el) el.textContent = hh + ':' + mm;
}
setInterval(tickClock, 10000); tickClock();

/* Boot */
(async function boot(){
  go('home', {}, false);
  try {
    const h = await Data.health();
    setProxyStatus(true);
    log('info', 'proxy ok ' + JSON.stringify(h));
  } catch (e) {
    setProxyStatus(false);
    log('warn', 'proxy health failed: ' + e.message);
    toast('Companion proxy offline — check Settings', 6000);
  }
})();
