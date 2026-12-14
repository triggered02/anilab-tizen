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

/* Known adult titles are removed from recommendations and catalogue rails. */
const NSFW_IDS = {
  '1000006487':1, '1000001288':1, '1000002448':1, '1000006080':1,
  '1000004819':1, '1000004006':1, '1000006534':1, '1000006537':1
};
const NSFW_TITLE_RE = /interspecies reviewers|do you like big girls|even the student council has its holes|what she fell on|simple yet sexy|overflow|my girlfriend.?s friend|i.?m dating a dark summoner/i;
function isNSFW(p) {
  if (!p) return false;
  if (NSFW_IDS[String(p.id)]) return true;
  if (String(p.age || '').toUpperCase() === 'RX') return true;
  const g = String(p.genres || '').toLowerCase();
  if (/\b(hentai|erotica)\b/.test(g)) return true;
  return NSFW_TITLE_RE.test(String(p.title || ''));
}

function setProxyStatus(ok){
  const d = $('#proxyDot'); if (!d) return;
  d.classList.remove('ok','bad','unknown');
  d.classList.add(ok ? 'ok' : 'bad');
  document.body.classList.toggle('proxy-off', !ok);
  const s = $('#proxyStatus');
  if (s) s.textContent = ok ? '' : 'Relay offline';
}

function setScreen(html, after) {
  $('#screen').innerHTML = html;
  Nav.invalidate();
  $('#screen').scrollTop = 0;
  observeCards();
  requestAnimationFrame(function(){
    const restore = state.restoreScroll;
    state.restoreScroll = 0;
    if (restore) $('#screen').scrollTop = restore;
    const focusId = state.restoreFocus;
    state.restoreFocus = '';
    let restored = null;
    if (focusId) {
      const all = $$('#screen [data-id], #screen [data-resume]');
      for (let i=0;i<all.length;i++) {
        const v = all[i].getAttribute('data-id') || all[i].getAttribute('data-resume');
        if (v === focusId) { restored = all[i]; break; }
      }
    }
    if (restored) Nav.focus(restored, true); else Nav.first();
    positionFocusRing();
    if (after) after();
  });
}

function setActiveNav(name) {
  $$('#nav button').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-nav') === name); });
}

function go(screen, params, push) {
  if (push !== false) {
    state.stack.push({
      screen: state.screen,
      params: state.params,
      scroll: $('#screen').scrollTop,
      focus: Nav.current ? (Nav.current.getAttribute('data-id') || Nav.current.getAttribute('data-resume') || '') : ''
    });
  }
  state.screen = screen; state.params = params || {};
  if (screen !== 'detail') setBackdrop(null);
  setActiveNav(screen === 'category' ? 'genres' : screen);
  render();
}

function back() {
  if (!$('#modal').classList.contains('hidden')) { closeModal(); return; }
  if (Player.active) { Player.close(); return; }
  const prev = state.stack.pop();
  if (prev) {
    state.restoreScroll = prev.scroll;
    state.restoreFocus = prev.focus;
    state.screen = prev.screen; state.params = prev.params;
    if (state.screen !== 'detail') setBackdrop(null);
    setActiveNav(state.screen === 'category' ? 'genres' : state.screen);
    render();
  } else {
    if (backArmed) { try { tizen.application.getCurrentApplication().exit(); } catch(e) { toast('Exit'); } return; }
    backArmed = true; setTimeout(function(){ backArmed = false; }, 2200);
    toast('Press Back again to exit');
  }
}

function render() {
  const s = state.screen;
  try {
    if (s !== 'home' && window.Hero) Hero.stop();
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
    setScreen('<div class="error"><h2>We lost the signal</h2><p>Check that the Neko relay is running and that the relay address in Settings is correct.</p><button class="btn primary" data-focusable data-action="home">Retry</button><details><summary>Details</summary><p>' + esc(e.message || e) + '</p></details></div>');
  }
}

/* ---------------- Home / hero ---------------- */
const Hero = {
  items: [], index: 0, timer: null, paused: false,
  start: function(){
    this.stop();
    if (this.items.length < 2) return;
    const self = this;
    this.timer = setInterval(function(){ if (!self.paused) self.next(); }, 8000);
  },
  stop: function(){ clearInterval(this.timer); this.timer = null; },
  pause: function(){ this.paused = true; },
  resume: function(){ this.paused = false; },
  next: function(){ if (this.items.length < 2) return; this.set((this.index + 1) % this.items.length); },
  set: function(i){
    if (!this.items.length) return;
    this.index = Math.max(0, Math.min(this.items.length - 1, i));
    const item = this.items[this.index];
    const bg = $('#heroBg'), poster = $('#heroPoster'), title = $('#heroTitle');
    if (bg) bg.style.backgroundImage = 'url("' + String(img(item.poster)).replace(/"/g,'%22') + '")';
    if (poster) poster.src = img(item.poster);
    if (title) title.textContent = item.title || 'Neko';
    const meta = $('#heroMeta');
    if (meta) meta.innerHTML = heroMetaHTML(item);
    const ov = $('#heroOverview');
    if (ov) ov.textContent = item.overview || item.genres || '';
    const actions = $('#heroActions');
    if (actions) actions.innerHTML = heroActionsHTML(item);
    $$('#heroDots button').forEach(function(b, n){ b.classList.toggle('on', n === this.index); }, this);
    if (window.Nav) Nav.invalidate();
    positionFocusRing();
  },
  renderDots: function(){
    const box = $('#heroDots');
    if (!box) return;
    if (this.items.length < 2) { box.innerHTML = ''; return; }
    let html = '';
    for (let i=0;i<this.items.length;i++) {
      html += '<button data-focusable data-hero-dot="' + i + '" aria-label="Featured ' + (i+1) + '"><span></span></button>';
    }
    box.innerHTML = html;
    if (window.Nav) Nav.invalidate();
    $$('#heroDots button').forEach(function(b, n){
      b.classList.toggle('on', n === this.index);
    }, this);
  }
};

function heroMetaHTML(item) {
  return (item.type ? '<span class="pill">' + esc(item.type) + '</span>' : '') +
    (item.score ? '<span class="pill">★ ' + esc(item.score) + '</span>' : '') +
    (item.age ? '<span class="pill age">' + esc(item.age) + '</span>' : '') +
    (item.runtime ? '<span>' + esc(item.runtime) + '</span>' : '') +
    (item.premiered ? '<span>' + esc(item.premiered) + '</span>' : '');
}

function heroActionsHTML(item) {
  const recents = state.recents || [];
  let html = '<button class="btn primary" data-focusable data-autofocus data-play="' + item.id + '">▶  Watch now</button>' +
    '<button class="btn ghost" data-focusable data-list="' + item.id + '">' + (inList(item.id) ? '✓ In My List' : '+ My List') + '</button>';
  if (recents.length && recents.length < 3) {
    html += '<button class="btn ghost" data-focusable data-resume="' + esc(recents[0].postId) + '">▶  Continue ' + esc(recents[0].title) + '</button>';
  }
  return html;
}

function heroHTML(item) {
  return '<section class="hero">' +
    '<div id="heroBg" class="hero-bg" style="background-image:url(\'' + esc(img(item.poster)) + '\')"></div>' +
    '<div class="hero-grad"></div>' +
    '<div class="hero-inner">' +
    '<div class="hero-poster"><img id="heroPoster" src="' + esc(img(item.poster)) + '" width="160" height="240" alt=""></div>' +
    '<div class="hero-copy">' +
    '<div class="hero-kicker"><span class="dot"></span> Featured on Neko</div>' +
    '<h1 id="heroTitle">' + esc(item.title || 'Neko') + '</h1>' +
    '<div id="heroMeta" class="hero-meta">' + heroMetaHTML(item) + '</div>' +
    '<p id="heroOverview">' + esc(item.overview || item.genres || '') + '</p>' +
    '<div id="heroActions" class="hero-actions">' + heroActionsHTML(item) + '</div>' +
    '</div></div>' +
    '<div id="heroDots" class="hero-dots"></div>' +
    '</section>';
}

async function hydrateHero(candidates) {
  for (let i=0;i<candidates.length;i++) {
    try {
      const p = await Data.post(candidates[i].id);
      if (p && p.title) {
        Hero.items.push({id:p.id, title:p.title, poster:p.poster || candidates[i].poster, age:p.age, type:p.type, score:p.score, runtime:p.runtime, premiered:p.premiered, overview:p.overview, genres:p.genres});
        Hero.renderDots();
        Hero.start();
      }
    } catch(e) {}
  }
}

async function renderHome() {
  if (state.home) { renderHomeFrom(state.home); return; }
  setScreen('<div class="home-skeleton"><div class="skeleton hero-skeleton"></div><div class="skeleton rail-skeleton"></div><div class="skeleton rail-skeleton"></div></div>');
  const home = await Data.home();
  state.home = home;
  renderHomeFrom(home);
}

function renderHomeFrom(home) {
  let f = home.featured || {};
  if (isNSFW(f)) {
    const secs = home.sections || [];
    for (let i=0;i<secs.length && isNSFW(f);i++) {
      const ps = secs[i].posts || [];
      for (let j=0;j<ps.length;j++) {
        if (ps[j] && ps[j].id && !isNSFW(ps[j])) { f = {id:ps[j].id, poster:ps[j].poster, age:ps[j].age, title:'Featured'}; break; }
      }
    }
  }
  const prog = progressAll();
  const recents = Object.keys(prog).map(function(k){return prog[k];}).filter(function(p){ return !isNSFW({id:p.postId, title:p.title}); }).sort(function(a,b){return b.updated-a.updated;}).slice(0,12);
  state.recents = recents;
  Hero.items = [{id:f.id, title:f.title, poster:f.poster, age:f.age, type:f.type, score:f.score, runtime:f.runtime, premiered:f.premiered, overview:f.overview, genres:f.genres}];
  Hero.index = 0;
  Hero.stop();
  let html = heroHTML(Hero.items[0]);

  const seen = {};
  seen[f.id] = 1;
  recents.forEach(function(p){ seen[p.postId] = 1; });

  if (recents.length >= 3) {
    html += '<section class="rail"><div class="rail-head"><h2>Continue Watching</h2><span class="sub">Pick up where you left off</span><div class="rail-focus"></div></div><div class="rail-scroll"><div class="rail-track">';
    recents.slice(0,10).forEach(function(p, i){
      html += progressCardHTML({id:p.postId, title:p.title, poster:p.poster, time:p.time, duration:p.duration, episodeName:p.episodeName, badge:i===0}, {});
    });
    html += '</div></div></section>';
  }

  const sections = home.sections || [];
  const heroCandidates = [];
  for (let i=0;i<sections.length && heroCandidates.length<3;i++) {
    const ps = sections[i].posts || [];
    for (let j=0;j<ps.length && heroCandidates.length<3;j++) {
      const p = ps[j];
      if (p && p.id && !seen[p.id] && !isNSFW(p)) { seen[p.id] = 1; heroCandidates.push(p); }
    }
  }
  let railCount = 0;
  for (let i=0;i<sections.length && railCount<6;i++) {
    const posts = (sections[i].posts || []).filter(function(p){ return p && p.id && !seen[p.id] && !isNSFW(p); });
    posts.forEach(function(p){ seen[p.id] = 1; });
    if (posts.length >= 3) {
      html += railHTML(sections[i].name, posts, {});
      railCount++;
    }
  }
  if (!railCount) html += '<div class="empty">No rails available right now.</div>';
  setScreen(html);
  Hero.renderDots();
  Hero.start();
  hydrateHero(heroCandidates);
}

function skeletonGrid(n){
  let h = '<div class="grid grid-skeleton">';
  for (let i=0;i<(n||12);i++) h += '<div class="skeleton card-skeleton"></div>';
  return h + '</div>';
}

/* ---------------- Latest ---------------- */
async function renderLatest() {
  setScreen(skeletonGrid(12));
  const data = await Data.latest(state.latestPage);
  const posts = data.posts || [];
  let html = '<div class="screen-head"><h1>Latest</h1><span class="sub">Fresh episodes and releases</span></div>';
  html += '<div class="grid">' + posts.map(function(p){return cardHTML(p,{});}).join('') + '</div>';
  if (posts.length >= 20) html += '<div style="padding:10px 0 40px"><button class="btn" data-focusable data-page="latest">Load more</button></div>';
  setScreen(html);
}

/* ---------------- Genres ---------------- */
async function renderGenres() {
  setScreen(skeletonGrid(8));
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
  setScreen(skeletonGrid(12));
  const id = state.params.id, name = state.params.name || 'Genre';
  const data = await Data.category(id, state.categoryPage);
  const posts = data.posts || [];
  let html = '<div class="screen-head"><h1>' + esc(name) + '</h1><span class="sub">' + posts.length + ' titles</span></div>';
  html += '<div class="grid">' + posts.map(function(p){return cardHTML(p,{});}).join('') + '</div>';
  if (posts.length >= 20) html += '<div style="padding:10px 0 40px"><button class="btn" data-focusable data-page="category">Load more</button></div>';
  setScreen(html);
}

/* ---------------- Search ---------------- */
function recentSearches(){
  try { const a = JSON.parse(localStorage.getItem(LS.searches) || '[]'); return Array.isArray(a) ? a : []; } catch(e){ return []; }
}
function saveSearch(q){
  q = (q || '').trim(); if (!q) return;
  const a = recentSearches().filter(function(x){ return x.toLowerCase() !== q.toLowerCase(); });
  a.unshift(q);
  try { localStorage.setItem(LS.searches, JSON.stringify(a.slice(0,8))); } catch(e) {}
}
function searchSuggestionsHTML(){
  const recents = recentSearches();
  const popular = ['Action','Fantasy','Romance','Comedy','Isekai','Sci-Fi'];
  let html = '<div class="suggest-block"><div class="suggest-title">Recent searches</div><div class="chips">';
  if (recents.length) {
    recents.forEach(function(q){ html += '<button class="chip" data-focusable data-search-chip="' + esc(q) + '">' + esc(q) + '</button>'; });
  } else {
    html += '<div class="suggest-empty">Nothing yet — try a title.</div>';
  }
  html += '</div></div><div class="suggest-block"><div class="suggest-title">Popular now</div><div class="chips">';
  popular.forEach(function(q){ html += '<button class="chip" data-focusable data-search-chip="' + esc(q) + '">' + esc(q) + '</button>'; });
  html += '</div></div>';
  return html;
}
function renderSearch() {
  let html = '<div class="screen-head"><h1>Search</h1><span class="sub">Search the Anilab catalogue</span></div>' +
    '<div class="searchbar"><input id="searchInput" type="text" placeholder="Type an anime title…" value="' + esc(state.searchQuery) + '">' +
    '<button class="btn primary" data-focusable data-search="1">Search</button></div>' +
    '<div id="searchSuggestions">' + (state.searchQuery ? '' : searchSuggestionsHTML()) + '</div><div id="searchResults"></div>';
  setScreen(html, function(){
    const inp = $('#searchInput');
    if (inp) {
      inp.focus();
      let t = null;
      inp.addEventListener('input', function(){
        clearTimeout(t);
        const q = inp.value.trim();
        if (!q) { $('#searchSuggestions').innerHTML = searchSuggestionsHTML(); $('#searchResults').innerHTML = ''; return; }
        t = setTimeout(function(){ doSearch(q, 1, false); }, 350);
      });
      inp.addEventListener('keydown', function(e){
        if (e.keyCode === 40) { e.preventDefault(); const first = $('#searchResults .card'); if (first) Nav.focus(first, true); }
      });
    }
    if (state.searchQuery) doSearch(state.searchQuery, state.searchPage);
  });
}

async function doSearch(q, page, append) {
  q = (q || '').trim();
  if (!q) return;
  state.searchQuery = q; state.searchPage = page || 1;
  saveSearch(q);
  const sug = $('#searchSuggestions'); if (sug) sug.innerHTML = '';
  const box = $('#searchResults');
  if (!box) return;
  if (!append) box.innerHTML = skeletonGrid(6);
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
    observeCards();
    if (!(document.activeElement && document.activeElement.tagName === 'INPUT')) Nav.refresh();
  } catch (e) {
    if (!append) box.innerHTML = '<div class="error">Search failed: ' + esc(e.message || e) + '</div>';
    else toast('Search page failed: ' + e.message);
  }
}

/* ---------------- My List ---------------- */
async function renderMyList() {
  const ids = myList();
  if (!ids.length) { setScreen('<div class="screen-head"><h1>My List</h1></div><div class="empty">Your list is empty.<br>Press “+ My List” on any title.</div>'); return; }
  setScreen(skeletonGrid(12));
  const results = await Promise.all(ids.map(function(id){ return Data.post(id).catch(function(){ return null; }); }));
  const posts = results.filter(function(p){ return p && p.id; });
  let html = '<div class="screen-head"><h1>My List</h1><span class="sub">' + posts.length + ' saved</span></div>';
  html += '<div class="grid">' + posts.map(function(p){return cardHTML(p,{});}).join('') + '</div>';
  setScreen(html);
}

/* ---------------- Detail ---------------- */
async function renderDetail(id) {
  setScreen('<div class="detail"><div class="detail-inner"><div class="skeleton" style="width:260px;height:390px;border-radius:var(--r-md)"></div><div style="flex:1;margin-left:24px"><div class="skeleton" style="height:54px;width:60%;margin-bottom:18px"></div><div class="skeleton" style="height:24px;width:40%;margin-bottom:24px"></div><div class="skeleton" style="height:100px;width:90%"></div></div></div></div>');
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
      '<button class="btn primary" data-focusable data-autofocus data-play="' + post.id + '">' + (prog ? '▶  Continue ' + esc(prog.episodeName || 'watching') : '▶  Start watching') + '</button>' +
      '<button class="btn ghost" data-focusable data-list="' + post.id + '">' + (inList(post.id) ? '✓ In My List' : '+ My List') + '</button>' +
      '<button class="btn ghost" data-focusable data-back="1">← Back</button>' +
    '</div></div></div>';

  if (episodes.length) {
    const shown = episodes.slice(0, state.episodeLimit || 60);
    html += '<section class="rail"><div class="rail-head"><h2>Episodes</h2><span class="sub">' + episodes.length + ' available</span><div class="rail-focus"></div></div><div class="rail-scroll"><div class="rail-track">';
    shown.forEach(function(ep){
      const n = ep.number || '?';
      const name = ep.name || ('Episode ' + n);
      html += '<button class="rail-item ep-tile" data-focusable data-ep="' + esc(ep.id) + '" data-title="' + esc('Episode ' + n + ' · ' + name) + '"><div class="num">Episode ' + esc(n) + '</div><div class="name">' + esc(name) + '</div><div class="bar"><span style="width:0%"></span></div></button>';
    });
    html += '</div></div></section>';
    if (episodes.length > shown.length) {
      html += '<div style="padding:4px 0 20px"><button class="btn" data-focusable data-more-eps="1">More episodes (' + (episodes.length - shown.length) + ' left)</button></div>';
    }
  } else if (episodeError) {
    html += '<div class="error"><h2>Playback service unavailable</h2><p>Check the relay in Settings, then retry.</p><button class="btn primary" data-focusable data-action="settings">Open Settings</button><details><summary>Details</summary><p>' + esc(episodeError) + '</p></details></div>';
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
    let nextEp = null;
    const all = state.currentEpisodes || [];
    for (let i=0;i<all.length;i++) if (String(all[i].id) === String(ep.id)) { nextEp = all[i+1] || null; break; }
    Player.open({
      post: post, episode: ep, server: server, stream: stream, startTime: startTime, next: nextEp,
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
  const subsize = localStorage.getItem('neko.subsize') || '36';
  function opt(list, active, attr) {
    return list.map(function(q){
      return '<button class="btn ' + (active === q ? 'primary' : 'ghost') + '" data-focusable data-' + attr + '="' + q + '">' + (q === 'auto' ? 'Auto' : q + (attr === 'subsize' ? ' px' : 'p')) + '</button>';
    }).join('');
  }
  let html = '<div class="screen-head"><h1>Settings</h1><span class="sub">Neko for Samsung Tizen</span></div>' +
    '<div class="settings">' +
    '<div class="settings-row"><div class="settings-label">Relay address<span class="hint">The 24/7 relay that signs Kyoto playback requests. Press ↓ for Save; Back leaves the field.</span></div>' +
    '<div class="settings-actions"><input id="proxyInput" class="settings-input" data-focusable type="text" value="' + esc(proxyBase()) + '" placeholder="http://192.168.1.100:8790">' +
    '<button class="btn primary" data-focusable data-proxy-save="1">Save</button><button class="btn ghost" data-focusable data-proxy-test="1">Test</button></div></div>' +
    '<div class="settings-row"><div class="settings-label">Player engine<span class="hint">HTML5 is the Tizen 6 compatibility player. AVPlay uses the TV decoder.</span></div>' +
    '<div class="settings-actions">' + opt(['html5','avplay'], engine, 'engine') + '</div></div>' +
    '<div class="settings-row"><div class="settings-label">Quality<span class="hint">HTML5 locks to the selected resolution.</span></div>' +
    '<div class="settings-actions">' + opt(['1080','720','360','auto'], quality, 'quality') + '</div></div>' +
    '<div class="settings-row"><div class="settings-label">Subtitle size<span class="hint">Applied to the next playback.</span></div>' +
    '<div class="settings-actions">' + opt(['28','36','44'], subsize, 'subsize') + '</div></div>' +
    '<div class="settings-row"><div class="settings-label">Local data<span class="hint">My List, resume positions, recent searches and cached home.</span></div>' +
    '<div class="settings-actions"><button class="btn ghost" data-focusable data-clear="1">Clear data</button></div></div>' +
    '<div class="settings-row"><div class="settings-label">Status<span class="hint">Relay health is shown by the dot in the top bar.</span></div>' +
    '<div class="settings-value">' + (document.body.classList.contains('proxy-off') ? 'Relay offline' : 'Relay online') + '</div></div>' +
    '<div class="settings-foot"><button class="btn ghost" data-focusable data-back="1">← Back</button></div>' +
    '<p style="color:var(--text-2);font-size:16px;margin-top:30px">Neko 1.0 · data by Anilab · playback by Kyoto</p>' +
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


document.addEventListener('focusin', function(e){
  if (e.target && e.target.tagName === 'INPUT') {
    const ring = $('#focusRing'); if (ring) ring.classList.remove('show');
  }
});
document.addEventListener('focusout', function(e){
  if (e.target && e.target.tagName === 'INPUT') setTimeout(positionFocusRing, 0);
});

/* Screen scroll + focus ring updates */
const screenEl = $('#screen');
screenEl.addEventListener('scroll', function(){
  document.body.classList.toggle('scrolled', screenEl.scrollTop > 40);
  positionFocusRing();
}, {passive:true});
window.addEventListener('resize', positionFocusRing);

/* Repeat acceleration for directional keys */
let repeatDelay = null, repeatTimer = null, repeatDir = null;
function stopRepeat(){ clearTimeout(repeatDelay); clearInterval(repeatTimer); repeatDelay = null; repeatTimer = null; repeatDir = null; }

/* ---------------- Events ---------------- */
document.addEventListener('click', function(e) {
  const t = e.target.closest ? e.target.closest('[data-subsize],[data-search-chip],[data-hero-dot],[data-quality],[data-engine],[data-more-eps],[data-resume],[data-card],[data-nav],[data-play],[data-list],[data-back],[data-cat],[data-ep],[data-server],[data-page],[data-search],[data-proxy-save],[data-proxy-test],[data-clear],[data-action],[data-paction]') : null;
  if (!t) return;
  if (t.hasAttribute('data-subsize')) { localStorage.setItem('neko.subsize', t.getAttribute('data-subsize')); toast('Subtitle size: ' + t.getAttribute('data-subsize') + ' px'); renderSettings(); return; }
  if (t.hasAttribute('data-search-chip')) { const q = t.getAttribute('data-search-chip'); const i = $('#searchInput'); if (i) i.value = q; doSearch(q, 1, false); return; }
  if (t.hasAttribute('data-hero-dot')) { Hero.set(parseInt(t.getAttribute('data-hero-dot'), 10) || 0); return; }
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
    if (k === 415 || k === 19 || k === 179) { e.preventDefault(); Player.toggle(); return; }
    if (k === 412 || e.key === 'MediaRewind') { e.preventDefault(); Player.seek(-10000); return; }
    if (k === 413 || e.key === 'MediaFastForward') { e.preventDefault(); Player.seek(10000); return; }
    if (k === 403) { e.preventDefault(); Player.toggleSubs(); return; }
    if (k === 404) { e.preventDefault(); nextEpisode(); return; }
    if (Player.controlsActive) {
      if (k === 37) { e.preventDefault(); Player.moveControl(-1); return; }
      if (k === 39) { e.preventDefault(); Player.moveControl(1); return; }
      if (k === 38 || k === 40) { e.preventDefault(); Player.exitControls(); return; }
      if (k === 13) { e.preventDefault(); Player.activateControl(); return; }
      return;
    }
    if (k === 38 || k === 40) { e.preventDefault(); Player.enterControls(); return; }
    if (k === 13) { e.preventDefault(); Player.toggle(); return; }
    if (k === 37) { e.preventDefault(); Player.seek(-10000); return; }
    if (k === 39) { e.preventDefault(); Player.seek(10000); return; }
    return;
  }
  const modalOpen = !$('#modal').classList.contains('hidden');
  const inInput = e.target && e.target.tagName === 'INPUT';
  if (inInput) {
    if (k === 10009 || e.key === 'GoBack' || k === 8) {
      e.preventDefault();
      e.target.blur();
      if (e.target.id === 'proxyInput') {
        const save = $('[data-proxy-save]'); if (save) Nav.focus(save, true);
      } else {
        Nav.first();
      }
      return;
    }
    if (e.target.id === 'proxyInput' && k === 40) {
      e.preventDefault(); e.target.blur();
      const save = $('[data-proxy-save]'); if (save) Nav.focus(save, true);
      return;
    }
    if (e.target.id === 'proxyInput' && k === 38) {
      e.preventDefault(); e.target.blur();
      const backBtn = $('[data-back]'); if (backBtn) Nav.focus(backBtn, true);
      return;
    }
    if (e.target.id === 'proxyInput' && k === 13) {
      e.preventDefault(); e.target.blur();
      const save = $('[data-proxy-save]'); if (save) Nav.focus(save, true);
      return;
    }
    return;
  }
  if (k === 10009 || e.key === 'GoBack' || k === 8) {
    e.preventDefault(); back(); return;
  }
  if (k === 37 || k === 39 || k === 38 || k === 40) {
    e.preventDefault();
    if (k === 38 && Nav.current && Nav.current.hasAttribute('data-proxy-save')) {
      const pi = $('#proxyInput'); if (pi) { Nav.focus(pi, true); return; }
    }
    if (e.repeat) return;
    const dir = k === 37 ? 'left' : k === 39 ? 'right' : k === 38 ? 'up' : 'down';
    Nav.move(dir);
    stopRepeat();
    repeatDir = dir;
    repeatDelay = setTimeout(function(){
      repeatTimer = setInterval(function(){ if (Nav.current) Nav.move(dir); }, 80);
    }, 400);
  } else if (k === 13) {
    e.preventDefault();
    stopRepeat();
    if (Nav.current) Nav.current.click();
  }
});

document.addEventListener('keydown', function(e) {
  if (e.keyCode === 13 && e.target && e.target.id === 'searchInput') {
    e.preventDefault(); doSearch(e.target.value);
  }
});

document.addEventListener('keyup', function(e){
  if (e.keyCode === 37 || e.keyCode === 39 || e.keyCode === 38 || e.keyCode === 40) stopRepeat();
});
window.addEventListener('blur', stopRepeat);

/* Tizen media keys */
try {
  if (window.tizen && tizen.tvinputdevice) {
    ['MediaPlayPause','MediaRewind','MediaFastForward','MediaStop','ColorF0Red','ColorF1Green','ColorF2Yellow','ColorF3Blue'].forEach(function(k){ try { tizen.tvinputdevice.registerKey(k); } catch(e){} });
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
