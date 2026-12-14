/* Player: Tizen AVPlay when available, HTML5/hls.js fallback for desktop preview. */
function assTime(s){
  const m = String(s||'').trim().match(/^(\d+):(\d\d):(\d\d)[.,](\d{2,3})$/);
  if (!m) return null;
  return (+m[1])*3600 + (+m[2])*60 + (+m[3]) + (+m[4]) / Math.pow(10, m[4].length);
}

const Player = {
  post: null, episode: null, server: null, stream: null, startTime: 0,
  av: null, video: null, hls: null,
  active: false, playing: false, duration: 0, current: 0,
  tickTimer: null, saveTimer: null, hideTimer: null,
  subs: [], subOn: true, subEl: null,
  onNext: null, onExit: null, next: null, controlsActive: false, controlEl: null,

  open: function(opts) {
    this.post = opts.post; this.episode = opts.episode; this.server = opts.server; this.stream = opts.stream;
    this.onNext = opts.onNext || null; this.onExit = opts.onExit || null; this.next = opts.next || null;
    this.active = true; this.playing = false; this.duration = 0; this.startTime = opts.startTime || 0; this.current = this.startTime;
    this.subs = []; this.subOn = true;
    this.controlsActive = false; this.controlEl = null;
    const url = Data.hlsURL(this.stream.link);
    $('#player').classList.remove('hidden');
    const fb = $('#pFeedback'); if (fb) { fb.classList.remove('show'); fb.textContent = ''; }
    const un = $('#upNext'); if (un) un.classList.add('hidden');
    if (window.Nav) Nav.invalidate();
    $('#pTitle').textContent = this.post.title || '';
    $('#pSub').textContent = (this.episode.name || ('Episode ' + this.episode.number)) + '  ·  ' + (this.server.name || 'Server');
    const q0 = localStorage.getItem('neko.quality') || '1080';
    const qEl0 = $('#pQuality'); if (qEl0) qEl0.textContent = q0 === 'auto' ? 'Auto' : q0 + 'p';
    const nb = $('#pNextBtn'); if (nb) nb.classList.toggle('hidden', !this.next);
    const sb = $('#pSubBtn'); if (sb) sb.classList.toggle('on', this.subOn);
    $('#pLoadingText').textContent = 'Loading…';
    $('#pLoading').classList.remove('hidden');
    $('#pLoading').classList.remove('error');
    const eb = $('#pErrorBack'); if (eb) eb.classList.add('hidden');
    $('#playerUI').classList.add('show');
    this.updatePlayState();
    const subSize = parseInt(localStorage.getItem('neko.subsize') || '36', 10);
    const subEl = $('#subtitle'); if (subEl) subEl.style.fontSize = (subSize || 36) + 'px';
    this.resetHide();
    log('info', 'play ' + url);
    this.setupSubtitles(this.stream.subtitles || []);
    const saved = localStorage.getItem('neko.engine');
    const isTizen6 = /Tizen 6\.0/.test(navigator.userAgent);
    const useHTML = saved === 'html5' || (!saved && isTizen6) || !(window.webapis && webapis.avplay);
    log('info', 'player engine=' + (useHTML ? 'html5' : 'avplay'));
    if (!useHTML) { const qa = $('#pQuality'); if (qa) qa.textContent = 'Auto'; }
    if (useHTML) this.startHTML(url);
    else this.startAV(url);
  },

  startAV: function(url) {
    const self = this;
    try {
      document.body.classList.add('avplay');
      const eng = $('#pEngine'); if (eng) eng.textContent = 'AVPlay';
      this.av = webapis.avplay;
      try { this.av.stop(); } catch(e) {}
      try { this.av.close(); } catch(e) {}
      this.av.open(url);
      this.av.setDisplayRect(0, 0, 1920, 1080);
      this.av.setListener({
        onbufferingstart: function(){ $('#pLoadingText').textContent = 'Buffering…'; $('#pLoading').classList.remove('hidden'); },
        onbufferingprogress: function(p){ $('#pLoadingText').textContent = 'Buffering ' + p + '%'; },
        onbufferingcomplete: function(){ $('#pLoading').classList.add('hidden'); $('#pLoadingText').textContent = 'Loading…'; },
        oncurrentplaytime: function(ms){ self.current = ms; self.paint(); },
        onstreamcompleted: function(){ self.finished(); },
        onerror: function(e){ log('error', 'AVPlay error ' + e); self.fail('Playback error: ' + e); }
      });
      this.av.prepareAsync(function(){
        try {
          log('info', 'AVPlay ready startTime=' + self.startTime);
          if (self.startTime > 5000) { try { self.av.seekTo(self.startTime); } catch(e) { log('warn','seek failed '+e); } }
          self.av.play();
          setTimeout(function(){ try { log('info','AVPlay current=' + self.av.getCurrentTime()); } catch(e) {} }, 6000);
          self.playing = true;
          self.updatePlayState();
          $('#pLoading').classList.add('hidden');
          self.duration = self.av.getTotalTime ? self.av.getTotalTime() : 0;
          self.startTicks();
        } catch(e) { self.fail('AVPlay play failed: ' + e); }
      }, function(e){ self.fail('AVPlay prepare failed: ' + e); });
    } catch (e) {
      log('error', 'AVPlay setup failed: ' + e);
      this.fail('AVPlay setup failed: ' + e);
    }
  },

  startHTML: function(url) {
    const self = this;
    document.body.classList.remove('avplay');
    const eng = $('#pEngine'); if (eng) eng.textContent = 'HTML5';
    const wrap = $('#videoWrap');
    wrap.innerHTML = '';
    const v = document.createElement('video');
    v.playsInline = true; v.autoplay = true; v.controls = false;
    wrap.appendChild(v);
    this.video = v;
    v.addEventListener('loadedmetadata', function(){ self.duration = (v.duration||0)*1000; if (self.startTime > 5000) { try { v.currentTime = self.startTime/1000; } catch(e) {} } $('#pLoading').classList.add('hidden'); self.startTicks(); self.updatePlayState(); });
    v.addEventListener('timeupdate', function(){ self.current = (v.currentTime||0)*1000; self.paint(); });
    v.addEventListener('play', function(){ self.playing = true; self.updatePlayState(); });
    v.addEventListener('pause', function(){ self.playing = false; self.updatePlayState(); });
    v.addEventListener('waiting', function(){ $('#pLoadingText').textContent = 'Buffering…'; $('#pLoading').classList.remove('hidden'); });
    v.addEventListener('playing', function(){ $('#pLoading').classList.add('hidden'); self.playing = true; self.updatePlayState(); });
    v.addEventListener('ended', function(){ self.finished(); });
    v.addEventListener('error', function(){ self.fail('Video error'); });
    if (window.Hls && Hls.isSupported()) {
      const q = parseInt(localStorage.getItem('neko.quality') || '1080', 10);
      this.hls = new Hls({maxBufferLength: 30, maxMaxBufferLength: 60, enableWorker: false});
      this.hls.loadSource(url); this.hls.attachMedia(v);
      this.hls.on(Hls.Events.MANIFEST_PARSED, function(){
        if (q > 0 && self.hls.levels && self.hls.levels.length) {
          let idx = -1;
          for (let i=0;i<self.hls.levels.length;i++) {
            const h = self.hls.levels[i].height || 0;
            if (h <= q && (idx < 0 || h > (self.hls.levels[idx].height || 0))) idx = i;
          }
          if (idx >= 0) { try { self.hls.currentLevel = idx; log('info','HLS lock '+self.hls.levels[idx].height+'p'); } catch(e) {} }
        }
        v.play().catch(function(){});
      });
      this.hls.on(Hls.Events.LEVEL_SWITCHED, function(ev, data){
        try {
          const lv = self.hls.levels[data.level];
          if (lv && lv.height) { const qEl = $('#pQuality'); if (qEl) qEl.textContent = lv.height + 'p'; log('info','HLS playing '+lv.height+'p'); }
        } catch(e) {}
      });
      this.hls.on(Hls.Events.ERROR, function(ev, data){ if (data && data.fatal) self.fail('HLS error: ' + data.type); });
    } else {
      v.src = url;
      v.play().catch(function(){});
    }
    this.playing = true;
  },

  startTicks: function() {
    const self = this;
    clearInterval(this.tickTimer);
    this.tickTimer = setInterval(function(){ self.tick(); }, 500);
    clearInterval(this.saveTimer);
    this.saveTimer = setInterval(function(){ self.persist(); }, 5000);
  },

  tick: function() {
    if (!this.active) return;
    if (this.av && this.av.getCurrentTime) {
      try { this.current = this.av.getCurrentTime() || this.current; } catch(e) {}
      try { this.duration = this.av.getTotalTime() || this.duration; } catch(e) {}
    }
    this.paint();
    this.paintSubs();
    this.paintUpNext();
  },

  paint: function() {
    const d = this.duration || 0, c = this.current || 0;
    const pct = d > 0 ? Math.min(100, c/d*100) : 0;
    const fill = $('#pFill'); if (fill) fill.style.width = pct + '%';
    const knob = $('#pKnob'); if (knob) knob.style.left = pct + '%';
    const cur = $('#pCur'); if (cur) cur.textContent = fmtTime(c);
    const dur = $('#pDur'); if (dur) dur.textContent = fmtTime(d);
    const buf = $('#pBuffer');
    if (buf) {
      let b = 0;
      try {
        if (this.video && this.video.buffered && this.video.buffered.length && d > 0) b = this.video.buffered.end(this.video.buffered.length - 1) * 1000;
      } catch(e) {}
      buf.style.width = (b > 0 ? Math.min(100, b/d*100) : 0) + '%';
    }
  },

  updatePlayState: function() {
    const paused = this.av ? !this.playing : (this.video ? this.video.paused : true);
    const center = $('#pCenter'); if (center) center.classList.toggle('show', paused);
    const icon = $('#pToggleIcon'); if (icon) icon.textContent = paused ? '▶' : '❚❚';
    const label = $('#pToggleLabel'); if (label) label.textContent = paused ? 'Play' : 'Pause';
  },

  toggle: function() {
    if (this.av) {
      try {
        if (this.playing) { this.av.pause(); this.playing = false; }
        else { this.av.play(); this.playing = true; }
      } catch(e) {}
    } else if (this.video) {
      if (this.video.paused) { this.video.play(); this.playing = true; }
      else { this.video.pause(); this.playing = false; }
    }
    this.updatePlayState();
    this.showUI();
  },

  seek: function(delta) {
    let t = Math.max(0, this.current + delta);
    if (this.duration && t > this.duration - 1000) t = this.duration - 1000;
    if (this.av && this.av.seekTo) { try { this.av.seekTo(t); } catch(e) {} }
    else if (this.video) { try { this.video.currentTime = t/1000; } catch(e) {} }
    this.current = t; this.paint(); this.showUI();
    this.showFeedback((delta < 0 ? '◀ ' : '▶ ') + Math.abs(delta/1000) + 's · ' + fmtTime(t) + ' / ' + fmtTime(this.duration));
  },

  seekTo: function(t) {
    if (this.av && this.av.seekTo) { try { this.av.seekTo(t); } catch(e) {} }
    else if (this.video) { try { this.video.currentTime = t/1000; } catch(e) {} }
    this.current = t; this.paint();
  },

  finished: function() {
    this.persist();
    if (this.onNext) this.onNext();
    else this.close();
  },

  fail: function(msg) {
    log('error', msg);
    const loading = $('#pLoading');
    if (loading) { loading.classList.remove('hidden'); loading.classList.add('error'); }
    const text = $('#pLoadingText'); if (text) text.textContent = msg;
    const eb = $('#pErrorBack'); if (eb) eb.classList.remove('hidden');
    toast(msg, 5000);
    this.showUI();
  },

  persist: function() {
    if (!this.post || !this.episode || !this.server) return;
    if (this.current > 5000) saveProgress(this.post, this.episode, this.server, this.current, this.duration);
  },

  close: function() {
    this.persist();
    this.active = false;
    document.body.classList.remove('avplay');
    clearInterval(this.tickTimer); clearInterval(this.saveTimer); clearTimeout(this.hideTimer);
    if (this.av) { try { this.av.stop(); } catch(e) {} try { this.av.close(); } catch(e) {} }
    if (this.hls) { try { this.hls.destroy(); } catch(e) {} this.hls = null; }
    if (this.video) { try { this.video.pause(); this.video.src = ''; } catch(e) {} }
    $('#videoWrap').innerHTML = '';
    $('#player').classList.add('hidden');
    if (window.Nav) Nav.invalidate();
    $('#subtitle').textContent = '';
    const un = $('#upNext'); if (un) un.classList.add('hidden');
    const center = $('#pCenter'); if (center) center.classList.remove('show');
    this.controlsActive = false; this.clearControlFocus();
    const loading = $('#pLoading'); if (loading) { loading.classList.add('hidden'); loading.classList.remove('error'); }
    const eb = $('#pErrorBack'); if (eb) eb.classList.add('hidden');
    if (this.onExit) { const f = this.onExit; this.onExit = null; f(); }
  },

  paintUpNext: function() {
    const el = $('#upNext'); if (!el) return;
    if (!this.next || !this.duration || this.duration - this.current > 30000) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const t = $('#unTitle'); if (t) t.textContent = this.next.name || ('Episode ' + this.next.number);
    const c = $('#unCount');
    if (c) c.textContent = 'Starts in ' + Math.max(0, Math.round((this.duration - this.current) / 1000)) + 's';
  },

  controlButtons: function() {
    return $$('.p-controls button').filter(function(b){ return !b.classList.contains('hidden') && b.offsetWidth > 0; });
  },

  enterControls: function() {
    const list = this.controlButtons();
    if (!list.length) return;
    this.controlsActive = true;
    $('#playerUI').classList.add('show');
    clearTimeout(this.hideTimer);
    let idx = 0;
    for (let i=0;i<list.length;i++) if (list[i].getAttribute('data-paction') === 'toggle') { idx = i; break; }
    this.focusControl(idx);
    const h = $('#pHint'); if (h) h.textContent = '←→ Move · Enter Select · ↑↓ Back';
  },

  exitControls: function() {
    this.controlsActive = false;
    this.clearControlFocus();
    const h = $('#pHint'); if (h) h.textContent = '↑↓ Controls · ←→ Seek';
    this.showUI();
  },

  focusControl: function(index) {
    const list = this.controlButtons();
    if (!list.length) return;
    this.clearControlFocus();
    const i = Math.max(0, Math.min(list.length - 1, index));
    this.controlEl = list[i];
    this.controlEl.classList.add('focused');
  },

  clearControlFocus: function() {
    if (this.controlEl) this.controlEl.classList.remove('focused');
    this.controlEl = null;
  },

  moveControl: function(dir) {
    const list = this.controlButtons();
    if (!list.length) return;
    let idx = list.indexOf(this.controlEl);
    if (idx < 0) idx = 0;
    this.focusControl(idx + dir);
  },

  activateControl: function() {
    if (!this.controlEl) { this.enterControls(); return; }
    this.controlEl.click();
  },

  showFeedback: function(text) {
    const el = $('#pFeedback'); if (!el) return;
    el.textContent = text; el.classList.add('show');
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(function(){ el.classList.remove('show'); }, 700);
  },

  showUI: function() {
    $('#playerUI').classList.add('show');
    this.resetHide();
  },
  resetHide: function() {
    const self = this;
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(function(){ if (self.active && self.playing && !self.controlsActive) $('#playerUI').classList.remove('show'); }, 4500);
  },

  setupSubtitles: function(list) {
    const self = this;
    this.subs = [];
    const s = (list || []).filter(function(x){ return x && x.file && String(x.lang||'').toUpperCase() !== 'OFF'; })[0];
    if (!s) return;
    fetch(Data.subtitleURL(s.file)).then(function(r){ return r.text(); }).then(function(text){
      self.subs = self.parseSubs(text);
      log('info', 'subtitles loaded: ' + self.subs.length);
    }).catch(function(e){ log('warn', 'subtitle load failed: ' + e); });
  },

  parseSubs: function(text) {
    text = text.replace(/\r/g, '');
    if (/\[Script Info\]/i.test(text) || /^Dialogue:/m.test(text)) {
      const out = [];
      text.split('\n').forEach(function(line){
        if (!/^Dialogue:/i.test(line)) return;
        const parts = line.replace(/^Dialogue:\s*/i, '').split(',');
        if (parts.length < 10) return;
        const start = assTime(parts[1]), end = assTime(parts[2]);
        if (start == null || end == null) return;
        let txt = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/\\n/gi, '\n');
        if (txt.trim()) out.push({start:start, end:end, text:txt.trim()});
      });
      return out;
    }
    if (!/^WEBVTT/.test(text)) {
      // SRT -> simple cue parser
      const blocks = text.split(/\n\n+/);
      const out = [];
      blocks.forEach(function(b){
        const lines = b.split('\n');
        const tm = lines.find(function(l){ return /\d\d:\d\d:\d\d[,.]\d\d\d\s*-->/.test(l); });
        if (!tm) return;
        const m = tm.match(/(\d\d):(\d\d):(\d\d)[,.](\d\d\d)\s*-->\s*(\d\d):(\d\d):(\d\d)[,.](\d\d\d)/);
        if (!m) return;
        const start = (+m[1])*3600 + (+m[2])*60 + (+m[3]) + (+m[4])/1000;
        const end = (+m[5])*3600 + (+m[6])*60 + (+m[7]) + (+m[8])/1000;
        out.push({start:start, end:end, text:lines.slice(lines.indexOf(tm)+1).join('\n').replace(/<[^>]+>/g,'')});
      });
      return out;
    }
    const lines = text.split('\n');
    const out = []; let cur = null;
    for (let i=0;i<lines.length;i++) {
      const l = lines[i];
      const m = l.match(/(\d\d):(\d\d):(\d\d)[.,](\d\d\d)\s*-->\s*(\d\d):(\d\d):(\d\d)[.,](\d\d\d)/);
      if (m) {
        if (cur) out.push(cur);
        cur = {start:(+m[1])*3600+(+m[2])*60+(+m[3])+(+m[4])/1000, end:(+m[5])*3600+(+m[6])*60+(+m[7])+(+m[8])/1000, text:''};
      } else if (cur && l.trim() && !/^(NOTE|STYLE|REGION)/.test(l)) {
        cur.text += (cur.text ? '\n' : '') + l.replace(/<[^>]+>/g,'');
      }
    }
    if (cur) out.push(cur);
    return out;
  },

  paintSubs: function() {
    if (!this.subs.length || !this.subOn) { $('#subtitle').textContent = ''; return; }
    const t = this.current / 1000;
    let s = '';
    for (let i=0;i<this.subs.length;i++) {
      if (t >= this.subs[i].start && t <= this.subs[i].end) { s = this.subs[i].text; break; }
    }
    $('#subtitle').textContent = s;
  },

  toggleSubs: function() {
    this.subOn = !this.subOn;
    if (!this.subOn) $('#subtitle').textContent = '';
    const b = $('#pSubBtn'); if (b) b.classList.toggle('on', this.subOn);
    toast(this.subOn ? 'Subtitles on' : 'Subtitles off');
  }
};
