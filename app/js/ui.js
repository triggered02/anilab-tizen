/* UI helpers + TV spatial navigation. */
const $ = function(s, r){ return (r||document).querySelector(s); };
const $$ = function(s, r){ return Array.prototype.slice.call((r||document).querySelectorAll(s)); };
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }

let toastTimer = null;
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ t.classList.remove('show'); }, ms || 2600);
}

const Nav = {
  current: null,
  _list: null,
  _scope: null,
  invalidate: function(){ this._list = null; this._scope = null; },
  scope: function(){
    if (!$('#modal').classList.contains('hidden')) return $('#modal');
    if (!$('#player').classList.contains('hidden')) return $('#player');
    return document;
  },
  items: function(){
    const scope = this.scope();
    if (this._list && this._scope === scope) return this._list;
    let list;
    if (scope === document) list = $$('#topbar [data-focusable], #screen [data-focusable]');
    else list = $$('[data-focusable]', scope);
    list = list.filter(function(e){
      return !e.disabled && e.offsetWidth > 2 && e.offsetHeight > 2;
    });
    this._list = list; this._scope = scope;
    return list;
  },
  focus: function(el, noScroll){
    if (!el) return;
    if (this.current && this.current !== el) this.current.classList.remove('focused');
    this.current = el;
    el.classList.add('focused');
    if (el.hasAttribute('data-card') && el.getAttribute('data-titled') !== '1') {
      const cid = el.getAttribute('data-id');
      el.setAttribute('data-titled','loading');
      Data.post(cid).then(function(p){
        if (p && p.title) { const t = el.querySelector('.c-title'); if (t) t.textContent = p.title; el.title = p.title; }
        el.setAttribute('data-titled','1');
      }).catch(function(){ el.setAttribute('data-titled','1'); });
    }
    if (!noScroll) {
      const r = el.getBoundingClientRect();
      const sr = $('#screen').getBoundingClientRect();
      const off = r.top < sr.top + 6 || r.bottom > sr.bottom - 6 || r.left < 8 || r.right > sr.right - 8;
      if (off) {
        const smooth = !document.documentElement.classList.contains('no-flex-gap');
        try { el.scrollIntoView({block:'nearest', inline:'center', behavior:smooth ? 'smooth' : 'auto'}); } catch(e){ el.scrollIntoView(); }
      }
    }
  },
  first: function(){
    const list = this.items();
    if (!list.length) return;
    const auto = list.filter(function(e){ return e.hasAttribute('data-autofocus'); });
    this.focus(auto[0] || list[0], true);
  },
  refresh: function(){
    const list = this.items();
    if (!list.length) { this.current = null; return; }
    if (!this.current || list.indexOf(this.current) < 0) this.focus(list[0], true);
  },
  move: function(dir){
    const list = this.items();
    if (!list.length) return;
    const cur = this.current && list.indexOf(this.current) >= 0 ? this.current : list[0];
    if (!cur) return;
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width/2, ay = a.top + a.height/2;
    let best = null, bestScore = Infinity;
    for (let i=0;i<list.length;i++) {
      const el = list[i]; if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const bx = b.left + b.width/2, by = b.top + b.height/2;
      let primary = 0, secondary = 0;
      if (dir === 'left') { if (bx >= ax - 2) continue; primary = ax - bx; secondary = Math.abs(ay - by); }
      if (dir === 'right') { if (bx <= ax + 2) continue; primary = bx - ax; secondary = Math.abs(ay - by); }
      if (dir === 'up') { if (by >= ay - 2) continue; primary = ay - by; secondary = Math.abs(ax - bx); }
      if (dir === 'down') { if (by <= ay + 2) continue; primary = by - ay; secondary = Math.abs(ax - bx); }
      const overlap = (dir === 'left' || dir === 'right')
        ? Math.max(0, Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top))
        : Math.max(0, Math.min(a.right,b.right) - Math.max(a.left,b.left));
      const score = primary + secondary * 1.7 - overlap * 0.8;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) this.focus(best);
  }
};

function cardHTML(post, opts) {
  opts = opts || {};
  const id = post.id;
  const title = post.title || post.name || '';
  return '<button class="card ' + (opts.cls||'') + '" data-focusable data-id="' + id + '" data-card="1" ' +
    (opts.autofocus ? 'data-autofocus ' : '') + (title ? 'data-titled="1" ' : '') + 'title="' + esc(title) + '">' +
    '<img loading="lazy" src="' + esc(img(post.poster)) + '" alt="' + esc(title) + '">' +
    '<div class="shade"></div>' +
    (post.age ? '<div class="c-age">' + esc(post.age) + '</div>' : '') +
    '<div class="c-title">' + esc(title) + '</div></button>';
}

function railHTML(title, posts, opts) {
  if (!posts || !posts.length) return '';
  opts = opts || {};
  let cards = '';
  for (let i=0;i<posts.length;i++) {
    cards += cardHTML(posts[i], {cls: opts.wide ? 'wide' : '', autofocus: opts.autofocus && i===0});
  }
  return '<section class="rail"><div class="rail-head"><h2>' + esc(title) + '</h2>' +
    (opts.sub ? '<span class="sub">' + esc(opts.sub) + '</span>' : '') + '</div>' +
    '<div class="rail-row">' + cards + '</div></section>';
}

function setBackdrop(url) {
  const bg = $('#bg');
  if (!url) { bg.style.backgroundImage = 'none'; return; }
  bg.style.backgroundImage = 'url("' + String(url).replace(/"/g,'%22') + '")';
}

async function ensureTitles(root) {
  const cards = $$('[data-card]', root || document);
  for (let i=0;i<cards.length;i++) {
    const c = cards[i];
    if (c.getAttribute('data-titled') === '1') continue;
    const id = c.getAttribute('data-id');
    if (!id) continue;
    c.setAttribute('data-titled','1');
    Data.post(id).then(function(p){
      const t = c.querySelector('.c-title');
      if (t && p && p.title) { t.textContent = p.title; c.title = p.title; }
    }).catch(function(){});
  }
}
