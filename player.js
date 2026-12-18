const HELPER = 'http://127.0.0.1:8765', YT = 'https://www.youtube-nocookie.com';
const $ = id => document.getElementById(id);
let videoId = null, engine = null, helperUp = false, loadSeq = 0;
let A = null, B = null, loopOn = true, view = [0, 1], drag = null;
const fps = () => +$('fps').value;

// ---------- time / TC ----------
const pad = n => String(n).padStart(2, '0');
function tc(t) {
  t = Math.max(0, t || 0); const f = fps(), fr = Math.floor(t * f + 1e-6);
  return `${pad(Math.floor(fr / (3600 * f)))}:${pad(Math.floor(fr / (60 * f)) % 60)}:${pad(Math.floor(fr / f) % 60)}:${pad(fr % f)}`;
}
function short(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return t >= 3600 ? `${Math.floor(t / 3600)}:${pad(m % 60)}:${pad(s)}` : `${m}:${pad(s)}`; }
const hms = t => { if (/^\d+(\.\d+)?$/.test(t)) return +t; const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/); return m ? (+(m[1]||0))*3600 + (+(m[2]||0))*60 + (+(m[3]||0)) : null; };
function parseT(s) {
  s = (s || '').trim(); if (!s) return null;
  if (/[a-z]{3,}|\//i.test(s)) { try { const u = new URL(s.startsWith('http') ? s : 'https://' + s); const t = u.searchParams.get('t') || u.searchParams.get('start'); return t ? hms(t) : null; } catch (e) { return null; } }
  const p = s.split(/[:;]/).map(Number); if (p.some(isNaN)) return null;
  if (p.length === 4) return p[0] * 3600 + p[1] * 60 + p[2] + p[3] / fps();
  return p.reduce((a, b) => a * 60 + b, 0);
}
function parseId(s) {
  s = (s || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s.startsWith('http') ? s : 'https://' + s);
    if (u.hostname.endsWith('youtu.be')) return u.pathname.slice(1, 12);
    const v = u.searchParams.get('v'); if (v) return v.slice(0, 11);
    const m = u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{11})/); if (m) return m[2];
  } catch (e) {}
  return null;
}

// =====================================================================
// Engine 1: native — helper resolves the real stream, we play it in <video>
// No YouTube player at all, so no ads; frame-accurate; quality is real.
// =====================================================================
function NativeEngine(id, start, info) {
  const v = $('vid'), a = $('aud');
  const e = { kind: 'native', full: true, dur: info.duration || 0, muted: v.muted, label: `${info.height || '?'}p · ${String(info.vcodec || '').split('.')[0]}` };
  v.hidden = false; v.src = info.video;
  a.src = info.audio || ''; v.muted = !!info.audio ? true : e.muted;  // video carries no audio when split
  const useA = !!info.audio;
  v.currentTime = start; if (useA) a.currentTime = start;
  const sync = () => { if (useA && !v.paused && Math.abs(a.currentTime - v.currentTime) > 0.08) a.currentTime = v.currentTime; };
  const syncT = setInterval(sync, 400);
  v.onloadedmetadata = () => { e.dur = v.duration || e.dur; fit(); };
  v.onwaiting = () => useA && a.pause();
  v.onplaying = () => { if (useA) { a.currentTime = v.currentTime; a.play().catch(() => {}); } };
  v.onpause = () => useA && a.pause();
  v.onerror = () => fallback(`stream failed (${v.error?.code}) — using frame`);
  Object.assign(e, {
    t: () => v.currentTime,
    playing: () => !v.paused && !v.ended,
    loaded: () => v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0,
    play: () => { v.play().catch(() => {}); },
    pause: () => { v.pause(); },
    seek: (t, scrubbing) => { if (scrubbing && v.fastSeek && false) v.fastSeek(t); else v.currentTime = t; if (useA) a.currentTime = t; },
    rate: r => { v.playbackRate = r; a.playbackRate = r; },
    mute: m => { e.muted = m; if (useA) a.muted = m; else v.muted = m; },
    destroy: () => { clearInterval(syncT); v.pause(); a.pause(); v.removeAttribute('src'); a.removeAttribute('src'); v.load(); a.load(); v.hidden = true; },
  });
  e.mute(false);
  v.play().catch(() => {});
  return e;
}

// =====================================================================
// Engine 2: frame — yout-ube.com in an iframe (ad-free, but no API).
// We can only (re)load it at a whole second, so: seek/loop = reload,
// pause = stop the frame and show the thumbnail, playhead = our clock.
// =====================================================================
function FrameEngine(id, start) {
  const box = $('video');
  let iframe = null, t0 = 0, base = start, playing = false, reloadT = null;
  const e = { kind: 'frame', full: false, dur: 0, muted: false, label: 'yout-ube frame · limited' };
  const STARTUP = 1.2; // s the embed needs before playback actually starts (estimate)
  function mount(t) {
    iframe?.remove(); base = Math.floor(t);
    iframe = document.createElement('iframe');
    iframe.allow = 'autoplay *; encrypted-media *';      // '*' so it survives yout-ube's redirect to youtube-nocookie
    iframe.src = `https://www.yout-ube.com/watch?v=${id}&t=${base}`;
    box.prepend(iframe);
    $('poster').hidden = true;
    t0 = performance.now() / 1000 + STARTUP; playing = true;
  }
  function unmount() { iframe?.remove(); iframe = null; $('poster').hidden = false; playing = false; }
  // duration: ask a hidden, muted API embed once, then throw it away
  const probe = document.createElement('iframe');
  probe.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-10px';
  probe.src = `${YT}/embed/${id}?enablejsapi=1&mute=1&autoplay=0&origin=${encodeURIComponent(location.origin)}`;
  const onMsg = m => {
    if (m.source !== probe.contentWindow) return;
    try { const d = JSON.parse(m.data); if (d.info?.duration) { e.dur = d.info.duration; fit(); probe.remove(); removeEventListener('message', onMsg); } } catch (_) {}
  };
  addEventListener('message', onMsg);
  probe.onload = () => [0, 800, 2000].forEach(ms => setTimeout(() => probe.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT), ms));
  document.body.appendChild(probe);
  $('poster').src = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
  $('poster').onerror = () => { $('poster').src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`; };
  Object.assign(e, {
    t: () => playing ? base + Math.max(0, performance.now() / 1000 - t0) : base,
    playing: () => playing,
    loaded: () => 0,
    play: () => mount(e.t()),
    pause: () => { base = e.t(); unmount(); },
    seek: (t, scrubbing) => {
      base = t;
      if (!playing) return;
      t0 = performance.now() / 1000 + STARTUP;
      clearTimeout(reloadT); reloadT = setTimeout(() => mount(t), scrubbing ? 250 : 0);
    },
    rate: () => {}, mute: () => {},
    destroy: () => { clearTimeout(reloadT); unmount(); $('poster').hidden = true; probe.remove(); removeEventListener('message', onMsg); },
  });
  mount(start);
  return e;
}

// ---------- loading ----------
async function load(id, start = 0) {
  const seq = ++loadSeq;                                   // a newer load cancels this one
  engine?.destroy(); engine = null;
  document.querySelectorAll('.video iframe').forEach(f => f.remove());
  videoId = id; view = [0, 1];
  $('empty').hidden = true; $('shield').hidden = false;
  save();
  $('title').textContent = '';
  fetch(`https://noembed.com/embed?url=https://www.youtube.com/watch?v=${id}`).then(r => r.json())
    .then(j => { if (j.title && videoId === id) { $('title').textContent = j.title; document.title = j.title + ' · yt'; } }).catch(() => {});
  await ping();
  if (seq !== loadSeq) return;
  if (helperUp) {
    setMode('resolving stream…', '');
    try {
      const q = $('q').value, h = /^\d+$/.test(q) ? q : '';
      const r = await fetch(`${HELPER}/resolve?id=${id}&h=${h}`);
      const info = await r.json();
      if (!r.ok || !info.video) throw new Error(info.error || 'resolve failed');
      if (seq !== loadSeq) return;
      engine = NativeEngine(id, start, info);
    } catch (err) { if (seq !== loadSeq) return; log('native playback unavailable: ' + err.message); engine = FrameEngine(id, start); }
  } else engine = FrameEngine(id, start);
  setMode(engine.label, engine.kind);
  applyCaps(); fit();
}
function fallback(msg) { if (!videoId || engine?.kind !== 'native') return; const t = engine.t(); log(msg); engine.destroy(); engine = FrameEngine(videoId, t); setMode(engine.label, 'frame'); applyCaps(); }
function setMode(text, kind) { $('mode').textContent = text; $('mode').className = 'mode ' + kind; $('mode').title = kind === 'frame' ? 'Start the helper (python ytseg.py) for ad-free native playback with frame stepping, speed and quality' : ''; }
function applyCaps() {
  const full = engine?.full;
  ['stepB', 'stepF', 'rate', 'mute'].forEach(id => $(id).disabled = !full);
  $('rate').value = '1';
}

// ---------- transport wrappers ----------
const dur = () => engine?.dur || 0;
const now = () => engine ? engine.t() : 0;
function seek(t, scrubbing = false) { if (!engine) return; t = Math.max(0, Math.min(t, dur() ? dur() - 0.04 : t)); engine.seek(t, scrubbing); render(); }
const play = () => engine?.play(), pause = () => engine?.pause();
const toggle = () => { if (!engine) return; engine.playing() ? pause() : play(); flash(engine.playing() ? '▶' : '❚❚'); render(); };
const step = n => { if (!engine?.full) return; pause(); seek(Math.round(now() * fps() + n) / fps()); };

// ticker: render + loop
function tick() {
  if (engine && loopOn && engine.playing() && !drag) {
    const t = now(), a = A ?? 0;
    if (B != null && t >= B) seek(a);
    else if (A != null && t < a - 0.5) seek(a);
  }
  render();
  requestAnimationFrame(tick);
}

// ---------- timeline ----------
const tl = $('tl');
const vSpan = () => view[1] - view[0];
const x2t = x => { const r = tl.getBoundingClientRect(); return (view[0] + Math.min(1, Math.max(0, (x - r.left) / r.width)) * vSpan()) * dur(); };
const pct = t => dur() ? ((t / dur() - view[0]) / vSpan() * 100) : 0;
function fit() { view = [0, 1]; drawRuler(); }
function zoomTo(a, b) { if (!dur()) return; const p = (b - a) * 0.08; view = [Math.max(0, (a - p) / dur()), Math.min(1, (b + p) / dur())]; drawRuler(); }
function drawRuler() {
  const r = $('ruler'); r.textContent = '';
  if (!dur()) return;
  const span = vSpan() * dur(), w = tl.clientWidth || 1;
  const steps = [1 / fps(), 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  const major = steps.find(s => w / (span / s) >= 90) || 3600;
  const minor = major / (major >= 60 ? 6 : major >= 10 ? 5 : major >= 1 ? 4 : 5);
  const t0 = Math.floor(view[0] * dur() / minor) * minor;
  for (let t = t0; t <= view[1] * dur() + 1e-9; t += minor) {
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const d = document.createElement('div'); d.className = 'tick' + (isMajor ? '' : ' minor');
    d.style.left = pct(t) + '%';
    if (isMajor) { const s = document.createElement('span'); s.textContent = major < 1 ? tc(t).slice(3) : short(t); d.appendChild(s); }
    r.appendChild(d);
  }
}
new ResizeObserver(drawRuler).observe(tl);

const ICON_PLAY = '<path d="M4 2l10 6-10 6z"/>', ICON_PAUSE = '<path d="M3 2h4v12H3zm6 0h4v12H9z"/>';
function render() {
  const t = now(), p = engine?.playing();
  $('clock').textContent = tc(t);
  $('clockDur').textContent = '/ ' + tc(dur());
  const ic = p ? ICON_PAUSE : ICON_PLAY; if ($('ppIcon').dataset.i !== ic) { $('ppIcon').innerHTML = ic; $('ppIcon').dataset.i = ic; }
  $('muteIcon').style.opacity = engine?.muted ? .35 : 1;
  $('ph').style.left = pct(t) + '%';
  $('buffer').style.width = Math.max(0, pct(engine?.loaded() || 0)) + '%';
  const a = A ?? 0, b = B ?? dur();
  $('seg').style.left = pct(a) + '%'; $('seg').style.width = (pct(b) - pct(a)) + '%';
  $('seg').classList.toggle('off', A == null && B == null);
  $('hIn').style.left = pct(a) + '%'; $('hOut').style.left = pct(b) + '%';
  $('loop').classList.toggle('on', loopOn);
}

function startDrag(kind, e) {
  if (!dur()) return;
  e.preventDefault(); e.stopPropagation();
  drag = { kind, wasPlaying: engine.playing() };
  if (engine.full) pause();
  tl.setPointerCapture(e.pointerId);
  (kind === 'ph' ? $('ph') : kind === 'in' ? $('hIn') : $('hOut')).classList.add('drag');
  moveDrag(e);
}
function moveDrag(e) {
  if (!drag) return;
  let t = Math.round(x2t(e.clientX) * fps()) / fps();
  if (drag.kind === 'in') { if (B != null) t = Math.min(t, B - 1 / fps()); A = t; syncFields(); }
  if (drag.kind === 'out') { t = Math.max(t, (A ?? 0) + 1 / fps()); B = Math.min(t, dur()); syncFields(); }
  if (engine.full || drag.kind === 'ph') seek(t, true);
  hoverAt(e.clientX);
}
function endDrag() {
  if (!drag) return;
  document.querySelectorAll('.drag').forEach(n => n.classList.remove('drag'));
  if (drag.kind !== 'ph') { save(); if (drag.wasPlaying || !engine.full) seek(drag.kind === 'out' ? (A ?? 0) : A ?? 0); }
  if (drag.wasPlaying && engine.full) play();
  drag = null;
}
$('hIn').addEventListener('pointerdown', e => startDrag('in', e));
$('hOut').addEventListener('pointerdown', e => startDrag('out', e));
$('ph').addEventListener('pointerdown', e => startDrag('ph', e));
tl.addEventListener('pointerdown', e => startDrag('ph', e));
tl.addEventListener('pointermove', e => { drag ? moveDrag(e) : hoverAt(e.clientX); });
tl.addEventListener('pointerup', endDrag); tl.addEventListener('pointercancel', endDrag);
tl.addEventListener('pointerleave', () => { if (!drag) $('hover').style.display = $('hoverTc').style.display = 'none'; });
function hoverAt(x) {
  if (!dur()) return;
  const r = tl.getBoundingClientRect(), px = Math.min(r.width, Math.max(0, x - r.left));
  $('hover').style.display = $('hoverTc').style.display = 'block';
  $('hover').style.left = px + 'px'; $('hoverTc').style.left = px + 'px';
  $('hoverTc').textContent = tc(x2t(x));
}
tl.addEventListener('wheel', e => {
  if (!dur()) return; e.preventDefault();
  const r = tl.getBoundingClientRect(), f = (e.clientX - r.left) / r.width, c = view[0] + f * vSpan();
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    const d = (e.deltaX || e.deltaY) / r.width * vSpan(); let a = view[0] + d, b = view[1] + d;
    if (a < 0) { b -= a; a = 0; } if (b > 1) { a -= b - 1; b = 1; } view = [a, b];
  } else {
    const span = Math.min(1, Math.max(20 / fps() / dur(), vSpan() * Math.exp(e.deltaY * 0.002)));
    let a = c - f * span, b = a + span; if (a < 0) { a = 0; b = span; } if (b > 1) { b = 1; a = 1 - span; } view = [a, b];
  }
  drawRuler(); hoverAt(e.clientX);
}, { passive: false });
tl.addEventListener('dblclick', fit);

// ---------- in / out ----------
function syncFields() {
  if (document.activeElement !== $('tIn')) $('tIn').value = A != null ? tc(A) : '';
  if (document.activeElement !== $('tOut')) $('tOut').value = B != null ? tc(B) : '';
  const a = A ?? 0, b = B ?? dur();
  const seg = A != null || B != null;
  $('segLen').textContent = seg ? '⟷ ' + tc(Math.max(0, b - a)) : 'whole video';
  $('dl').textContent = seg ? 'Download segment' : 'Download video';
}
function commitField(which) {
  const el = which === 'in' ? $('tIn') : $('tOut'), t = parseT(el.value);
  if (which === 'in') A = t == null ? null : Math.max(0, t); else B = t == null ? null : (dur() ? Math.min(t, dur()) : t);
  if (A != null && B != null && B <= A) { if (which === 'in') B = null; else A = null; }
  el.blur(); syncFields(); save(); if (t != null) seek(which === 'in' ? A : B);
}
['tIn', 'tOut'].forEach((id, k) => {
  const which = k ? 'out' : 'in';
  $(id).addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') commitField(which); if (e.key === 'Escape') { e.target.blur(); syncFields(); } });
  $(id).addEventListener('change', () => commitField(which));
  $(id).addEventListener('paste', () => setTimeout(() => commitField(which), 0));
});
function markIn() { A = now(); if (B != null && B <= A) B = null; syncFields(); save(); }
function markOut() { B = now(); if (A != null && A >= B) A = null; syncFields(); save(); if (loopOn) seek(A ?? 0); }
function clearIO() { A = B = null; syncFields(); save(); }

// ---------- buttons / keys ----------
$('pp').onclick = toggle;
$('stepB').onclick = () => step(-1); $('stepF').onclick = () => step(1);
$('goIn').onclick = () => seek(A ?? 0); $('goOut').onclick = () => seek(B ?? dur() - 0.05);
$('loop').onclick = () => { loopOn = !loopOn; render(); };
$('rate').onchange = () => engine?.rate(+$('rate').value);
$('mute').onclick = () => engine?.mute(!engine.muted);
$('fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('video').requestFullscreen();
$('setIn').onclick = markIn; $('setOut').onclick = markOut; $('clear').onclick = clearIO;
$('fps').onchange = () => { syncFields(); drawRuler(); save(); };
$('shield').onclick = toggle;
$('shield').ondblclick = () => $('fs').click();
$('q').onchange = () => { save(); if (engine?.kind === 'native') { const t = now(), p = engine.playing(); load(videoId, t).then(() => { if (!p) pause(); }); } };
function flash(s) { const f = $('flash'); f.textContent = s; f.classList.add('show'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('show'))); }

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('dlhelp').hidden) { $('dlhelp').hidden = true; return; }
  if (e.target.matches('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey || !engine) return;
  const k = e.key.toLowerCase(), S = e.shiftKey;
  const map = {
    ' ': toggle, k: toggle,
    j: () => seek(now() - 1), l: () => seek(now() + 1),
    arrowleft: () => S || !engine.full ? seek(now() - 1) : step(-1), arrowright: () => S || !engine.full ? seek(now() + 1) : step(1),
    i: () => S ? seek(A ?? 0) : markIn(), o: () => S ? seek(B ?? dur() - 0.05) : markOut(),
    x: clearIO, r: () => $('loop').click(), m: () => $('mute').click(), f: () => $('fs').click(),
    z: () => (A != null || B != null) ? zoomTo(A ?? 0, B ?? dur()) : fit(),
    home: () => seek(0), end: () => seek(dur() - 0.05),
    d: () => S && copyCmd(),
  };
  if (map[k]) { e.preventDefault(); map[k](); }
});

$('url').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); });
$('url').addEventListener('paste', () => setTimeout(go, 0));
function go() {
  const id = parseId($('url').value);
  if (!id) { $('url').value = ''; $('url').placeholder = 'No YouTube video found in that link'; return; }
  if (id !== videoId) { A = B = null; syncFields(); }
  load(id, parseT($('url').value) || 0);
  $('url').blur();
}

// ---------- download ----------
function save() {
  if (!videoId) return;
  const p = new URLSearchParams({ v: videoId });
  if (A != null) p.set('in', A.toFixed(3).replace(/\.?0+$/, ''));
  if (B != null) p.set('out', B.toFixed(3).replace(/\.?0+$/, ''));
  if ($('q').value !== 'best') p.set('q', $('q').value);
  if ($('fps').value !== '25') p.set('fps', $('fps').value);
  history.replaceState(null, '', '?' + p);
}
const job = () => ({ id: videoId, start: A, end: B, fmt: $('q').value, exact: true });
function command(j) {
  const f = j.fmt === 'audio' ? '-x --audio-format mp3'
          : j.fmt === 'best' ? '-f "bv*+ba/b" --merge-output-format mp4'
          : `-f "bv*[height<=${j.fmt}]+ba/b[height<=${j.fmt}]" --merge-output-format mp4`;
  const r3 = x => +x.toFixed(3);
  const seg = j.start != null || j.end != null, r = `${r3(j.start ?? 0)}-${j.end != null ? r3(j.end) : 'inf'}`;
  return ['yt-dlp', f, seg ? `--download-sections "*${r}" --force-keyframes-at-cuts` : '',
    `-o "%(title)s [%(id)s]${seg ? ' ' + r.replace('inf', 'end') : ''}.%(ext)s"`,
    `https://www.youtube.com/watch?v=${j.id}`].filter(Boolean).join(' ');
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }
}
async function copyCmd() { if (!videoId) return; log(await copyText(command(job())) ? 'yt-dlp command copied' : 'copy failed'); }
function showHelp() { $('dlCmd').textContent = command(job()); $('dlhelp').hidden = false; }
$('dlClose').onclick = () => $('dlhelp').hidden = true;
$('dlhelp').onclick = e => { if (e.target.id === 'dlhelp') $('dlhelp').hidden = true; };
document.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { b.textContent = await copyText($(b.dataset.copy).textContent) ? 'Copied ✓' : 'Select & copy'; setTimeout(() => b.textContent = 'Copy', 1500); });
function log(s) { $('log').textContent = s; }

async function ping() {
  const was = helperUp;
  try { helperUp = (await fetch(HELPER + '/ping', { cache: 'no-store' })).ok; } catch (e) { helperUp = false; }
  $('dot').classList.toggle('on', helperUp);
  $('dot').title = helperUp ? 'Helper running: native ad-free playback + downloads' : 'Helper not running (python ytseg.py) — frame playback, Download copies the yt-dlp command';
  if (helperUp && !was && engine?.kind === 'frame') { load(videoId, now()); }   // upgrade when helper appears
}
ping(); setInterval(ping, 5000);

$('dl').onclick = async () => {
  if (!videoId) return;
  await ping();
  if (!helperUp) return showHelp();
  log('starting…'); $('prog').style.width = '0';
  let jid, error;
  try { ({ job: jid, error } = await (await fetch(HELPER + '/download', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(job()) })).json()); } catch (e) { return log('✘ helper unreachable: ' + e.message); }
  if (error) return log('✘ ' + error);
  const poll = setInterval(async () => {
    const s = await (await fetch(`${HELPER}/status?job=${jid}`, { cache: 'no-store' })).json();
    $('prog').style.width = (s.percent || 0) + '%';
    log(s.log.slice(-1)[0] || '');
    if (s.done) {
      clearInterval(poll);
      $('prog').style.width = s.ok ? '100%' : '0';
      log(s.ok ? '✔ saved to ' + s.dir : '✘ ' + (s.log.slice(-1)[0] || 'failed'));
      if (s.ok) { fetch(HELPER + '/open'); setTimeout(() => $('prog').style.width = '0', 2500); }
    }
  }, 600);
};

// ---------- boot ----------
const qs = new URLSearchParams(location.search);
if (qs.get('q')) $('q').value = qs.get('q');
if (qs.get('fps')) $('fps').value = qs.get('fps');
A = qs.get('in') != null ? +qs.get('in') : null;
B = qs.get('out') != null ? +qs.get('out') : null;
syncFields();
const boot = parseId(qs.get('v') || decodeURIComponent(location.hash.slice(1)));
if (boot) { $('url').value = 'https://www.youtube.com/watch?v=' + boot; load(boot, A || 0); }
render();
requestAnimationFrame(tick);
