'use strict';
// SatSet Dock panel: state and actions. Markup lives in index.html, rendering in layout.js.
const hsvRgb = (h, s, v) => {
  s /= 100; v /= 100;
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((c) => Math.round(c * 255));
};
const rgbHsv = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max * 100 : 0, v: max * 100 };
};
const rgbHex = (c) => '#' + c.map((k) => ('0' + k.toString(16)).slice(-2)).join('').toUpperCase();
const hexRgb = (hex) => { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = { tab: 1, layouts: { 1: ['anchor', 'layer', 'align', 'edit', 'timing', 'more'] }, editing: false, adding: false, alignTo: 'comp', distOpen: true, split: 1, dir: 0, dupOpen: false, dupCopies: 1, resizeOpen: false, resized: null, scaleNested: true, solidHex: '#4f7cff', moreOpen: false, offset: 3, step: 1, toast: '',
      settingsOpen: false, color: null, tips: true, sound: true, glow: true, cache: 'idle', checking: false, updateStatus: 'Last checked: not yet this session.', toastErr: false, cacheMB: '' };
    Object.assign(this.state, SatSet.load(), { sp: null });
    // Tools saved on the old tabs 2 and 3 join the single dock; tools that no longer exist are dropped.
    const saved = this.state.layouts || {}, tools = [];
    [1, 2, 3].forEach((n) => (saved[n] || []).forEach((id) => (id === 'transform' ? ['anchor', 'layer'] : [id]).forEach((k) => { if (k !== 'decurve' && tools.indexOf(k) < 0) tools.push(k); })));
    this.state.layouts = { 1: tools.length ? tools : ['anchor', 'layer', 'align', 'edit', 'timing', 'more'] };
    this.state.tab = 1;
  }
  componentDidMount() {
    SatSet.onReady(() => {
      this.estimateCache();
      this.cacheTimer = setInterval(() => { if (this.state.cache === 'idle') this.estimateCache(); }, 60000);
      SatSet.checkUpdate((status, ready, rel, ver) => { if (status) this.setState({ updateStatus: status, updateReady: ready, updateRel: rel || null, updateVer: ver || '' }); }, true);
    });
  }
  componentDidUpdate() {
    const s = this.state;
    SatSet.save(s);
  }
  componentWillUnmount() { clearInterval(this.cacheTimer); clearTimeout(this.tt); clearTimeout(this.ct); clearTimeout(this.ut); }
  // Follows a press with window listeners, so it survives leaving the element, re-renders and lost pointer capture.
  dragWith(e, move, end) {
    e.preventDefault();
    // preventDefault keeps focus where it was; a focused field would keep showing its old text through the drag.
    const t = e.currentTarget, f = document.activeElement;
    if (t && t.tabIndex >= 0) t.focus(); else if (f && f.tagName === 'INPUT') f.blur();
    // After Effects drops the release when it happens outside the panel; no button held means the drag is over.
    const onMove = (ev) => { if (ev.buttons === 0) stop(); else move(ev.clientX, ev.clientY, ev); };
    const types = ['pointermove', 'mousemove'], ends = ['pointerup', 'mouseup', 'pointercancel'];
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      types.forEach((t) => window.removeEventListener(t, onMove, true));
      ends.forEach((t) => window.removeEventListener(t, stop, true));
      window.removeEventListener('blur', stop);
      if (end) end();
    };
    try { if (t && e.pointerId !== undefined) t.setPointerCapture(e.pointerId); } catch (err) {}
    types.forEach((t) => window.addEventListener(t, onMove, true));
    ends.forEach((t) => window.addEventListener(t, stop, true));
    window.addEventListener('blur', stop);
  }
  // Hovering the solid tile shows the selected solid's colour in its swatch.
  peekSolid() {
    const now = Date.now();
    if (now - (this.solidPeekAt || 0) < 800) return;
    this.solidPeekAt = now;
    SatSet.peek('solidRead', [], (hex) => { if (hex && hex !== this.state.solidHex) this.setState({ solidHex: hex }); });
  }
  spOpen() {
    this.host('solidOpen', [], { done: (res) => {
      const [hex, count] = res.split('|'), hsv = rgbHsv(...hexRgb(hex)), rgb = hexRgb(hex);
      this.spPreviewed = false;
      this.setState({ sp: Object.assign(hsv, { rgb, old: hex.toUpperCase(), count: Number(count), preview: false }) });
      setTimeout(() => { const f = document.querySelector('input[aria-label="Hex colour"]'); if (f) { f.focus(); f.select(); } }, 30);
    } });
  }
  // The exact RGB is the colour; HSB stays unrounded so typed hex, RGB and eyedropper values round-trip.
  spSet(patch) {
    const sp = Object.assign({}, this.state.sp, patch);
    if (!patch.rgb) sp.rgb = hsvRgb(sp.h, sp.s, sp.v);
    this.setState({ sp });
    if (sp.preview) this.spPreview();
  }
  spColour(rgb) {
    const hsv = rgbHsv(...rgb);
    if (!hsv.s || !hsv.v) hsv.h = this.state.sp.h;
    if (!hsv.v) hsv.s = this.state.sp.s;
    this.spSet(Object.assign(hsv, { rgb }));
  }
  spPreview() {
    clearTimeout(this.spT);
    this.spT = setTimeout(() => {
      const sp = this.state.sp;
      if (!sp || !sp.preview) return;
      this.spPreviewed = true;
      SatSet.run('solidPreview', [rgbHex(sp.rgb)], () => {});
    }, 60);
  }
  // Preview edits happen outside an undo group, so put the old colours back before the one undoable change.
  spClose(commit) {
    const sp = this.state.sp, hex = sp && rgbHex(sp.rgb);
    clearTimeout(this.spT);
    this.setState({ sp: null });
    const back = () => { const b = document.querySelector('button[aria-label="Solid colour"]'); if (b) b.focus(); };
    const finish = () => {
      if (!commit) { back(); return; }
      this.host('solidColor', [hex], { done: (res) => { this.setState({ solidHex: hex }); this.say(res); back(); } });
    };
    if (this.spPreviewed) SatSet.run('solidRevert', [commit ? 'keep' : ''], finish); else finish();
  }
  estimateCache() {
    SatSet.run('cacheEstimate', [], (err, mb) => {
      const n = Number(mb);
      this.setState({ cacheMB: err || mb === '' || !isFinite(n) ? '' : n >= 1024 ? (n / 1024).toFixed(1) + ' GB' : Math.round(n) + ' MB' });
    });
  }
  focusFirst(scope, prefer) {
    setTimeout(() => { const d = document.querySelector(scope); const f = d && (d.querySelector(prefer) || d.querySelector('button, input, [tabindex="0"]')); if (f) f.focus(); }, 0);
  }
  // Close a panel and put keyboard focus back on the button that opened it.
  closeTo(e, key, sel) {
    const root = e.currentTarget.closest('.ch');
    this.setState({ [key]: false });
    setTimeout(() => { const b = root && root.querySelector(sel); if (b) b.focus(); }, 0);
  }
  say(msg, err) {
    clearTimeout(this.tt);
    this.setState({ toast: msg, toastErr: !!err });
    this.tt = setTimeout(() => this.setState({ toast: '' }), err ? 7000 : Math.max(2200, msg.length * 60));
  }
  // Downloads, checks and installs the found update; the dock restarts itself when it's done.
  installUpdate() {
    const rel = this.state.updateRel;
    if (!rel || this.state.installing) return;
    const step = (msg) => this.setState({ installing: msg, updateStatus: msg });
    step('Downloading…');
    SatSet.install(rel, step).catch((e) => { this.setState({ installing: '', updateStatus: e.message }); this.say(e.message, true); });
  }
  // Run a host command; the result text (or opts.msg) becomes the toast unless opts.done handles it.
  host(cmd, args, opts) {
    opts = opts || {};
    SatSet.sound('click');
    const slow = opts.quiet ? 0 : setTimeout(() => this.say('Working…'), 700);
    SatSet.run(cmd, args || [], (err, res) => {
      clearTimeout(slow);
      if (err) { this.say(err.message, true); return; }
      if (opts.sound) SatSet.sound(opts.sound);
      if (opts.done) opts.done(res);
      else this.say(res || opts.msg || 'Done');
    });
  }
  // Layout mode: the grabbed card follows the pointer, and the list reorders live as it passes other cards.
  cardGrab(e, id, list, setList, name) {
    if (this.lifting || e.button || e.target.closest('.lay-x')) return;
    const now = Date.now();
    if (now - (this.downAt || 0) < 250) return;
    this.downAt = now;
    // With a card picked up, a press on another card puts it in that card's place.
    const picked = this.state.picked;
    if (picked) {
      e.preventDefault();
      const root = e.currentTarget.closest('.ch');
      if (picked !== id && list.indexOf(picked) >= 0) {
        const next = list.filter((k) => k !== picked);
        next.splice(list.indexOf(id), 0, picked);
        setList(next, { picked: null });
        this.say(document.querySelector('[data-card="' + picked + '"]').getAttribute('aria-label') + ' moved to position ' + (next.indexOf(picked) + 1) + ' of ' + next.length);
      } else { this.setState({ picked: null }); this.say('Move cancelled'); }
      focusIn(root, '[data-card="' + picked + '"] .lay-grip');
      return;
    }
    const box = document.querySelector('.cards'), scroller = box.parentNode, card = () => box.querySelector('[data-card="' + id + '"]'), first = card();
    if (list.indexOf(id) < 0 || !first) return;
    e.preventDefault();
    this.lifting = true;
    getSelection().removeAllRanges();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
    const r0 = first.getBoundingClientRect(), gx = e.clientX - r0.left, gy = e.clientY - r0.top, before = list.slice();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, slots = () => [...box.children].filter((c) => c.dataset.card);
    let order = list.slice(), x = e.clientX, y = e.clientY, raf = 0, over = false, moved = false;
    const sx = e.clientX, sy = e.clientY;
    first.classList.add('lifted');
    // Offsets ignore transforms, so the slots read true while cards are still animating.
    const follow = () => {
      const el = card(), b = box.getBoundingClientRect();
      if (!el) return;
      const tx = x - gx - b.left - el.offsetLeft, ty = y - gy - b.top - el.offsetTop;
      this.lift = { id, tx, ty };
      el.style.transform = 'translate(' + tx + 'px, ' + ty + 'px)';
    };
    // A card swaps in once the pointer passes the middle of the one it is over, so it never flips back and forth.
    const target = () => {
      const b = box.getBoundingClientRect(), px = x - b.left, py = y - b.top, cur = order.indexOf(id), me = card();
      for (const el of slots()) {
        const k = el.dataset.card, L = el.offsetLeft, T = el.offsetTop, W = el.offsetWidth, H = el.offsetHeight;
        if (k === id || px < L || px > L + W || py < T || py > T + H) continue;
        const j = order.indexOf(k), row = me && Math.abs(me.offsetTop - T) < 4;
        return (row ? (j > cur ? px > L + W / 2 : px < L + W / 2) : (j > cur ? py > T + H / 2 : py < T + H / 2)) ? j : cur;
      }
      return cur;
    };
    const step = () => {
      const t = target();
      if (t === order.indexOf(id)) { follow(); return; }
      const was = {};
      slots().forEach((c) => { c.getAnimations().forEach((a) => a.cancel()); was[c.dataset.card] = [c.offsetLeft, c.offsetTop]; });
      order = order.filter((k) => k !== id); order.splice(t, 0, id);
      setList(order.slice());
      // Runs after the re-render: the passed cards glide from their old slots.
      Promise.resolve().then(() => {
        slots().forEach((c) => {
          const k = c.dataset.card, w = was[k];
          if (calm || k === id || !w) return;
          const dx = w[0] - c.offsetLeft, dy = w[1] - c.offsetTop;
          if (dx || dy) c.animate([{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'none' }], { duration: 170, easing: 'ease-out' });
        });
        follow();
      });
    };
    // Near the top or bottom edge the list scrolls, so a card can travel past what fits on screen.
    const edge = () => {
      const r = scroller.getBoundingClientRect(), v = y < r.top + 28 ? -1 : y > r.bottom - 28 ? 1 : 0;
      if (v && scroller.scrollHeight > scroller.clientHeight) { scroller.scrollTop += v * 7; step(); }
      raf = requestAnimationFrame(edge);
    };
    // Same listeners as dragWith: After Effects may send mouse events instead of pointer events, and drops releases outside the panel.
    const moveTo = (ev) => { if (ev.buttons === 0) { done(true); return; } x = ev.clientX; y = ev.clientY; if (Math.abs(x - sx) + Math.abs(y - sy) > 4) moved = true; step(); };
    const done = (keep) => {
      if (over) return;
      over = true;
      this.lifting = false;
      ['pointermove', 'mousemove'].forEach((t) => window.removeEventListener(t, moveTo, true));
      ['pointerup', 'mouseup'].forEach((t) => window.removeEventListener(t, up, true));
      window.removeEventListener('pointercancel', cancel, true); window.removeEventListener('keydown', esc, true);
      cancelAnimationFrame(raf);
      const lift = this.lift || {};
      this.lift = null;
      if (!keep) { order = before; setList(before); } else this.setState({});
      Promise.resolve().then(() => {
        const el = card();
        if (!el) return;
        el.classList.remove('lifted');
        el.style.transform = '';
        if (keep && !calm && (lift.tx || lift.ty)) el.animate([{ transform: 'translate(' + lift.tx + 'px, ' + lift.ty + 'px)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
      });
      if (keep && order.join() !== before.join()) this.say(name + ' moved to position ' + (order.indexOf(id) + 1) + ' of ' + order.length);
      // A press without movement picks the card up instead.
      else if (keep && !moved) {
        this.setState({ picked: id });
        this.say(name + ' picked up. Click the card whose place it should take, or press Escape.');
        const off = (ev) => {
          if (!this.state.picked) { window.removeEventListener('keydown', off, true); return; }
          if (ev.key !== 'Escape') return;
          ev.preventDefault(); ev.stopPropagation();
          window.removeEventListener('keydown', off, true);
          this.setState({ picked: null }); this.say('Move cancelled');
        };
        window.addEventListener('keydown', off, true);
      }
    };
    const up = () => done(true), cancel = () => done(false);
    const esc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false); } };
    ['pointermove', 'mousemove'].forEach((t) => window.addEventListener(t, moveTo, true));
    ['pointerup', 'mouseup'].forEach((t) => window.addEventListener(t, up, true));
    // No blur listener: the panel can lose focus on press, and a lost release already shows up as a move with no button held.
    window.addEventListener('pointercancel', cancel, true); window.addEventListener('keydown', esc, true);
    follow(); raf = requestAnimationFrame(edge);
  }
  renderVals() {
    const s = this.state;
    const accent = 'var(--accent)', ink = 'var(--accent-ink)';
    // Each tool keeps its own icon colour, grouped by what it does; header and chrome icons stay neutral.
    const HUE = { blue: 'var(--hue-blue)', cyan: 'var(--hue-cyan)', green: 'var(--hue-green)', orange: 'var(--hue-orange)', red: 'var(--hue-red)', purple: 'var(--hue-purple)', pink: 'var(--hue-pink)', yellow: 'var(--hue-yellow)', indigo: 'var(--hue-indigo)', teal: 'var(--hue-teal)', grey: 'var(--icon)' };
    const TINT = { precomp: 'indigo', uncomp: 'cyan', clone: 'green', 'to-shape': 'yellow', null: 'red', crop: 'teal', 'resize-comp': 'blue', 'along-path': 'pink', 'solid-color': 'orange',
      'flip-h': 'orange', 'flip-v': 'orange', swap: 'orange', 'smart-select': 'orange', 'split-text': 'orange',
      sequence: 'green', arrange: 'green', more: 'pink', 'paste-image': 'pink', screenshot: 'pink', folder: 'pink', 'clear-cache': 'orange' };
    const tint = (name) => HUE[TINT[name] || (/^anchor-/.test(name) ? 'blue' : /^(align|dist)-/.test(name) ? 'purple' : /^dir-/.test(name) ? 'green' : 'grey')];
    const on = (x) => x ? 'background: ' + accent + '; color: var(--on-accent)' : 'background: transparent; color: var(--muted)';
    // Phosphor Fill (MIT, notice in THIRD-PARTY-NOTICES.txt): precomp, clone, null, split, reload, broom, edit layout. Everything else is SatSet's own.
    const ICONS = window.SATSET_ICONS;
    const ic = (name) => ({ d: '', sd: '', sw: '0', gd: '', ...ICONS[name], c: tint(name) });
    const I = {};
    ['layout', 'settings', 'reload', 'caret', 'sequence', 'arrange', 'more', 'folder', 'plus', 'close', 'bell'].forEach((k) => { I[k] = ic(k); });
    I.cache = ic('clear-cache'); I.cut = ic('split-text'); I.solid = ic('solid-color');
    const tool = (label, name, tip, cmd, msg) => ({ label, s: '', ...ic(name), tip: tip || label, run: () => this.host(cmd[0], cmd.slice(1), { msg: msg || label + ' done' }) });
    const DIRS = [{ label: 'Bottom to top', i: ic('dir-up') }, { label: 'Top to bottom', i: ic('dir-down') }, { label: 'Random', i: ic('dir-random') }];
    const dir = DIRS[s.dir];
    const pts = [['top left', 'tl', 0, 0], ['top centre', 't', 0.5, 0], ['top right', 'tr', 1, 0], ['left centre', 'l', 0, 0.5], ['centre', 'c', 0.5, 0.5], ['right centre', 'r', 1, 0.5], ['bottom left', 'bl', 0, 1], ['bottom centre', 'b', 0.5, 1], ['bottom right', 'br', 1, 1]];
    const SPLIT = [['Char', 'characters', 'One layer per character'], ['Word', 'words', 'One layer per word'], ['Line', 'lines', 'One layer per line']];
    const PRESETS = [['16:9 HD', '1920×1080'], ['9:16 Reel', '1080×1920'], ['1:1 Square', '1080×1080']];
    const sel = (x) => x ? 'background: var(--btn-on); border-color: var(--line-strong)' : '';
    const target = s.alignTo === 'comp' ? 'the comp' : 'the selection';

    // The dock is one ordered list of tool cards the user can rearrange.
    const TOOLS = {
      anchor: { name: 'Anchor Point', short: 'Anchor', icon: 'anchor-c', desc: 'Move the anchor point of selected layers' },
      layer: { name: 'Layer', icon: 'precomp', desc: 'Precomp, null, crop, resize and more' },
      align: { name: 'Align', icon: 'align-hcenter', desc: 'Align and distribute layers' },
      edit: { name: 'Edit', icon: 'flip-h', desc: 'Flip, swap fill and stroke, split text' },
      timing: { name: 'Timing', icon: 'sequence', desc: 'Sequence and arrange layers in time' },
      more: { name: 'More tools', icon: 'more', desc: 'Paste image and screenshot' }
    };
    const DEFAULTS = { 1: ['anchor', 'layer', 'align', 'edit', 'timing', 'more'] };
    const list = s.layouts[s.tab] || [];
    const setList = (next, extra) => this.setState({ layouts: { ...s.layouts, [s.tab]: next }, ...extra });
    // Move focus once the target has rendered (retries briefly, since the new element may not exist yet).
    const focusIn = (root, sel, n = 0) => setTimeout(() => { const el = root && root.querySelector(sel); if (el) el.focus(); else if (n < 6) focusIn(root, sel, n + 1); }, n ? 40 : 0);
    const lay = {
      tabN: s.tab, editing: s.editing, viewing: !s.editing, adding: s.adding,
      editBtnS: s.editing ? 'background: var(--btn-on); border-color: var(--line-strong)' : '',
      editTip: s.editing ? 'Exit layout mode' : 'Edit layout', listCls: s.editing ? 'lay' + (s.picked ? ' picking' : '') : '',
      tabEmpty: list.length === 0 && !s.editing,
      showAdd: s.editing && Object.keys(TOOLS).some((id) => list.indexOf(id) < 0),
      footS: (list.length === 0 && !s.editing) || (s.editing && Object.keys(TOOLS).some((id) => list.indexOf(id) < 0)) ? 'padding: 0 8px 8px' : 'padding: 0',
      editLayout: (e) => { const root = e.currentTarget.closest('.ch'), opening = !s.editing; this.setState({ editing: opening, adding: false, picked: null }); if (opening) focusIn(root, '.lay-done'); },
      doneEditing: (e) => { const root = e.currentTarget.closest('.ch'); this.setState({ editing: false, picked: null }); focusIn(root, '.edit-lay'); },
      editKey: (e) => { if (e.key === 'Escape') { const root = e.currentTarget.closest('.ch'); this.setState({ editing: false }); focusIn(root, '.edit-lay'); } },
      resetTab: () => { setList(DEFAULTS[s.tab].slice()); this.say('The dock is back to its starting tools'); },
      cards: list.map((id, i) => {
        const T = TOOLS[id];
        const move = (dir) => (e) => {
          const root = e.currentTarget.closest('.ch'), j = i + dir;
          if (j < 0 || j >= list.length) return;
          const next = list.slice(); next[i] = list[j]; next[j] = id;
          setList(next);
          focusIn(root, '[data-card="' + id + '"] .lay-grip');
          this.say(T.name + ' moved to position ' + (j + 1) + ' of ' + list.length);
        };
        return {
          id, name: T.name, short: T.short || T.name, icon: ic(T.icon), pos: (i + 1) + '/' + list.length, first: i === 0, last: i === list.length - 1,
          isAnchor: id === 'anchor', isLayer: id === 'layer', isAlign: id === 'align', isEdit: id === 'edit', isTiming: id === 'timing', isMore: id === 'more',
          cls: 'card' + ((id === 'anchor' || id === 'layer') && [list[i - 1], list[i + 1]].indexOf(id === 'anchor' ? 'layer' : 'anchor') >= 0 ? ' half' : '') + (s.editing ? ' lay' : '') + (this.lift && this.lift.id === id ? ' lifted' : '') + (s.editing && s.picked === id ? ' picked' : ''),
          picked: !!(s.editing && s.picked === id),
          dragS: this.lift && this.lift.id === id ? 'transform: translate(' + this.lift.tx + 'px, ' + this.lift.ty + 'px)' : '',
          grab: (e) => this.cardGrab(e, id, list, setList, T.name),
          key: (e) => { if (e.key === 'Escape') { const root = e.currentTarget.closest('.ch'); this.setState({ editing: false, picked: null }); focusIn(root, '.edit-lay'); return; } const d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); move(d)(e); } },
          remove: (e) => {
            const root = e.currentTarget.closest('.ch'), next = list.filter((x) => x !== id), after = next[i] || next[i - 1];
            setList(next);
            focusIn(root, after ? '[data-card="' + after + '"] .lay-grip' : '.add-tool');
            this.say(T.name + ' removed. Add it back from Add a tool below.');
          }
        };
      }),
      avail: Object.keys(TOOLS).filter((id) => list.indexOf(id) < 0).map((id) => ({
        id, name: TOOLS[id].name, desc: TOOLS[id].desc, icon: ic(TOOLS[id].icon),
        add: (e) => {
          const root = e.currentTarget.closest('.ch');
          setList(list.concat([id]), { adding: false });
          focusIn(root, '[data-card="' + id + '"] .lay-grip');
          this.say(TOOLS[id].name + ' added to the dock');
        }
      })),
      allAdded: Object.keys(TOOLS).every((id) => list.indexOf(id) >= 0),
      openAdd: (e) => { const root = e.currentTarget.closest('.ch'); this.setState({ adding: true }); focusIn(root, '.add-pick .add-tool'); },
      closeAdd: (e) => { const root = e.currentTarget.closest('.ch'); this.setState({ adding: false }); focusIn(root, '.add-btn'); },
      addKey: (e) => { if (e.key === 'Escape') { const root = e.currentTarget.closest('.ch'); this.setState({ adding: false }); focusIn(root, '.add-btn'); e.stopPropagation(); } }
    };
    return {
      accent, ink, I, ...lay,
      settingsOpen: s.settingsOpen, settingsBtnS: s.settingsOpen ? 'background: var(--btn-on)' : '',
      toggleSettings: () => { const on = !s.settingsOpen; this.setState({ settingsOpen: on }); if (on) this.focusFirst('[role=dialog][aria-label="Settings"]', 'button[aria-pressed="true"]'); },
      closeSettings: (e) => this.closeTo(e, 'settingsOpen', 'button[aria-label="Settings"]'),
      settingsKey: (e) => { if (e.key === 'Escape') this.closeTo(e, 'settingsOpen', 'button[aria-label="Settings"]'); },
      tips: s.tips, sound: s.sound, glow: s.glow !== false, glowCls: s.glow === false ? 'no-glow' : '',
      toggleGlow: () => this.setState({ glow: s.glow === false }),
      toggleTips: () => this.setState({ tips: !s.tips }), toggleSound: () => this.setState({ sound: !s.sound }),
      checking: s.checking, reloadCls: s.checking ? 'spin' : '', checkLabel: s.installing || (s.checking ? 'Checking…' : s.updateReady ? 'Reload to update' : s.updateRel ? 'Download update' : 'Check for updates'),
      checkTip: s.updateReady ? 'Reload to update' : s.updateRel ? 'Download and install the update' : 'Check for a newer version',
      updateStatus: s.updateStatus,
      // The banner stays until the user acts or picks Not now; Not now hides only that version.
      showUpdate: !!s.updateVer && (s.updateReady || !!s.updateRel) && (s.skipUpdate !== s.updateVer || !!s.installing),
      bannerTitle: s.updateReady ? 'Version ' + s.updateVer + ' is installed' : 'SatSet Dock ' + s.updateVer + ' is available',
      bannerNote: s.updateReady ? 'Reload the panel to start using it.' : (s.updateRel && s.updateRel.notes) || 'A new version is ready to install.',
      bannerMeta: s.updateReady || !s.updateRel ? '' : [s.updateRel.title, s.updateRel.date && 'Released ' + new Date(s.updateRel.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        s.updateRel.size && Math.max(1, Math.round(s.updateRel.size / 1024)) + ' KB'].filter(Boolean).join(' · '),
      bannerLabel: s.installing || (s.updateReady ? 'Reload now' : 'Download update'),
      installing: !!s.installing, idle: !s.installing,
      bannerGo: () => { if (s.updateReady) SatSet.reload(); else this.installUpdate(); },
      skipBanner: () => { this.setState({ skipUpdate: s.updateVer }); this.say('You can still update from Settings.'); },
      version: SatSet.version,
      checkUpdates: () => {
        if (s.checking || s.installing) return;
        if (s.updateReady) { SatSet.reload(); return; }
        if (s.updateRel) { this.installUpdate(); return; }
        const started = Date.now();
        this.setState({ checking: true, updateStatus: 'Checking for a newer version…' });
        SatSet.checkUpdate((status, ready, rel, ver) => setTimeout(() => this.setState({ checking: false, updateStatus: status, updateReady: ready, updateRel: rel || null, updateVer: ver || '' }), Math.max(0, 1100 - (Date.now() - started))));
      },
      resetLayout: () => { this.setState({ layouts: { 1: DEFAULTS[1].slice() } }); this.say('The dock is back to its starting tools'); },
      resetSettings: () => { this.setState({ tips: true, sound: true, glow: true }); this.say('Settings reset'); },
      cacheIdle: s.cache === 'idle', cacheBusy: s.cache === 'busy', cacheDone: s.cache === 'done',
      cacheLabel: s.cache === 'busy' ? 'Clearing cache…' : 'Total cache: ' + (s.cacheMB || 'measuring…'),
      clearCache: () => {
        if (s.cache !== 'idle') return;
        const started = Date.now();
        this.setState({ cache: 'busy' });
        SatSet.run('cache', [], (err) => setTimeout(() => {
          if (err) { this.setState({ cache: 'idle' }); this.say(err.message, true); return; }
          SatSet.sound('cache');
          this.setState({ cache: 'done' });
          this.say('Cache cleared');
          this.ct = setTimeout(() => { this.setState({ cache: 'idle' }); this.estimateCache(); }, 1200);
        }, Math.max(0, 1400 - (Date.now() - started))));
      },
      anchors: pts.map((p) => ({ label: 'Anchor ' + p[0], tip: p[0][0].toUpperCase() + p[0].slice(1) + ' · Shift: align to comp · Alt: to selection', ...ICONS['anchor-' + p[1]], c: HUE.blue, run: (e) => (e.shiftKey || e.altKey) ? this.host('anchorAlign', [p[2], p[3], e.shiftKey ? 'comp' : 'selection'], { msg: 'Aligned by anchor ' + p[0] }) : this.host('anchor', [p[2], p[3]], { msg: 'Anchor moved to ' + p[0] }) })),
      layers: [
        tool('Precomp', 'precomp', 'nest the selection in a new comp', ['precomp']),
        tool('Uncomp', 'uncomp', 'unpack a precomp into this comp', ['uncomp']),
        { ...tool('Duplicate Comp', 'clone', 'copy a comp with everything inside it', []), s: sel(s.dupOpen), exp: String(!!s.dupOpen), run: () => { const on = !s.dupOpen; this.setState({ dupOpen: on }); if (on) this.focusFirst('section[aria-label="Duplicate comp"]', 'input'); } },
        tool('To Shape', 'to-shape', 'turn text or vector layers into shapes', ['shapes']),
        tool('Null', 'null', 'parent the selection to a null at the playhead', ['null']),
        tool('Crop Comp', 'crop', 'trim a precomp to its content', ['crop']),
        { ...tool('Resize Comp', 'resize-comp', 'switch to 16:9, 9:16 or 1:1', []), s: sel(s.resizeOpen), exp: String(!!s.resizeOpen), run: () => { const on = !s.resizeOpen; this.setState({ resizeOpen: on }); if (on) this.focusFirst('section[aria-label="Resize comp"]', 'button:not([aria-label="Close resize"])'); } },
        tool('Object Along Path', 'along-path', 'move a layer along a Pen path', ['alongPath'])
      ],
      dupOpen: s.dupOpen, dupCopies: s.dupCopies,
      closeDup: (e) => this.closeTo(e, 'dupOpen', 'button[aria-label="Duplicate Comp"]'),
      dupKey: (e) => {
        if (e.key === 'Escape') this.closeTo(e, 'dupOpen', 'button[aria-label="Duplicate Comp"]');
        else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); this.setState({ dupCopies: e.target.value }); this.host('duplicateComp', [e.target.value]); }
      },
      onCopies: (e) => this.setState({ dupCopies: e.target.value }),
      runDup: () => this.host('duplicateComp', [this.state.dupCopies]),
      resizeOpen: s.resizeOpen,
      closeResize: (e) => this.closeTo(e, 'resizeOpen', 'button[aria-label="Resize Comp"]'),
      resizeKey: (e) => { if (e.key === 'Escape') this.closeTo(e, 'resizeOpen', 'button[aria-label="Resize Comp"]'); },
      presets: PRESETS.map((r, i) => ({ label: r[0], dims: r[1], on: s.resized === i, s: s.resized === i ? 'background: ' + accent + '; color: var(--on-accent); border-color: ' + accent : '', pick: () => { const wh = r[1].split('×'); this.host('resizeComp', [wh[0], wh[1], s.scaleNested ? '1' : '0'], { done: (res) => { this.setState({ resized: i }); this.say(res); } }); } })),
      resizeStatus: s.resized === null ? 'Click a size to apply it' : 'Now ' + PRESETS[s.resized][1],
      scaleNested: s.scaleNested, toggleNested: () => this.setState({ scaleNested: !s.scaleNested }),
      undoOff: s.resized === null, undoResize: () => this.host('undo', [], { done: () => { this.setState({ resized: null }); this.say('Resize undone'); } }),
      solidHex: s.solidHex, peekSolid: () => this.peekSolid(),
      pickSolid: () => this.host('solidColor', [], { quiet: true, done: (res) => { if (!res) return; const i = res.indexOf('|'); this.setState({ solidHex: res.slice(0, i) }); this.say(res.slice(i + 1)); } }),
      openCredit: (e) => { e.preventDefault(); const url = 'https://www.tiktok.com/@afifridwan_'; try { window.cep.util.openURLInDefaultBrowser(url); } catch (err) { window.open(url); } },
      spOpen: !!s.sp, sp: s.sp ? (() => {
        const sp = s.sp, rgb = sp.rgb, hex = rgbHex(rgb), H = Math.round(sp.h) % 360, S = Math.round(sp.s), V = Math.round(sp.v), cl = (k, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(k) || 0)));
        const area = (sel) => document.querySelector(sel).getBoundingClientRect();
        const svAt = (cx, cy) => { const bb = area('.sp-sv'); this.spSet({ s: cl((cx - bb.left) / bb.width * 100, 0, 100), v: cl(100 - (cy - bb.top) / bb.height * 100, 0, 100) }); };
        const hueAt = (cx, cy) => { const bb = area('.sp-hue'); this.spSet({ h: cl(360 - (cy - bb.top) / bb.height * 360, 0, 360) % 360 }); };
        const num = (k, hi) => (e) => this.spSet({ [k]: cl(e.target.value, 0, hi) });
        const chan = (i) => (e) => { const c = rgb.slice(0); c[i] = cl(e.target.value, 0, 255); this.spColour(c); };
        const arrows = (e, dx, dy) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return null; e.preventDefault(); return [d[0] * dx, d[1] * dy]; };
        const modal = (e) => {
          if (e.key === 'Escape') { e.preventDefault(); this.spClose(false); return true; }
          if (e.key !== 'Tab') return false;
          const f = [...document.querySelectorAll('.sp button, .sp input, .sp [tabindex="0"]')], i = f.indexOf(document.activeElement);
          if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
          return true;
        };
        return {
          h: H, s: S, v: V, r: rgb[0], g: rgb[1], b: rgb[2], hex: hex.slice(1), newHex: hex, old: sp.old,
          count: sp.count === 1 ? '1 solid' : sp.count + ' solids', vTop: 100 - sp.v, hTop: (360 - sp.h) / 360 * 100,
          hueHex: rgbHex(hsvRgb(sp.h, 100, 100)), preview: sp.preview, eyedrop: typeof window.EyeDropper === 'function',
          svDown: (e) => { svAt(e.clientX, e.clientY); this.dragWith(e, svAt); },
          hueDown: (e) => { hueAt(e.clientX, e.clientY); this.dragWith(e, hueAt); },
          svKey: (e) => { if (modal(e)) return; const st = e.shiftKey ? 10 : 1, d = arrows(e, st, st); if (d) this.spSet({ s: cl(sp.s + d[0], 0, 100), v: cl(sp.v + d[1], 0, 100) }); },
          hueKey: (e) => { if (modal(e)) return; const d = arrows(e, 0, e.shiftKey ? 10 : 1); if (d) this.spSet({ h: (sp.h + d[1] + 360) % 360 }); },
          setH: num('h', 359), setS: num('s', 100), setV: num('v', 100), setR: chan(0), setG: chan(1), setB: chan(2),
          setHex: (e) => {
            const raw = e.target.value.trim().replace('#', ''), full = raw.length === 3 ? raw.split('').map((k) => k + k).join('') : raw;
            if (/^[0-9a-fA-F]{6}$/.test(full)) this.spColour(hexRgb(full));
            else { e.target.value = hex.slice(1); this.say('Enter a 3 or 6-digit hex colour.', true); }
          },
          hexKey: (e) => { if (modal(e)) return; if (e.key === 'Enter') { e.target.blur(); setTimeout(() => this.spClose(true), 0); } },
          restore: () => this.spColour(hexRgb(sp.old)),
          togglePreview: () => { const on = !sp.preview; this.spSet({ preview: on }); if (!on && this.spPreviewed) { this.spPreviewed = false; SatSet.run('solidRevert', ['keep'], () => {}); } },
          pick: () => new window.EyeDropper().open().then((r) => this.spColour(hexRgb(r.sRGBHex)), (err) => { if (err && err.name !== 'AbortError') this.say('The eyedropper could not read the screen.', true); }),
          ok: () => this.spClose(true), cancel: () => this.spClose(false),
          key: (e) => { modal(e); },
        };
      })() : null,
      alignTo: [['comp', 'Comp', 'Align to the comp frame'], ['selection', 'Selection', 'Align to the selection bounds']].map((m) => ({ label: m[1], tip: m[2], on: s.alignTo === m[0], s: on(s.alignTo === m[0]), pick: () => this.setState({ alignTo: m[0] }) })),
      alignTarget: target,
      aligns: [
        tool('Align left', 'align-left', 'to ' + target, ['align', 'x', 0, s.alignTo]), tool('Align horizontal centre', 'align-hcenter', 'to ' + target, ['align', 'x', 0.5, s.alignTo]), tool('Align right', 'align-right', 'to ' + target, ['align', 'x', 1, s.alignTo]),
        tool('Align centre', 'align-center', 'both ways, to ' + target, ['align', 'both', s.alignTo]), tool('Align top', 'align-top', 'to ' + target, ['align', 'y', 0, s.alignTo]), tool('Align vertical centre', 'align-vcenter', 'to ' + target, ['align', 'y', 0.5, s.alignTo]), tool('Align bottom', 'align-bottom', 'to ' + target, ['align', 'y', 1, s.alignTo])
      ],
      distOpen: s.distOpen, distChev: s.distOpen ? 'rotate(180deg)' : 'rotate(0deg)',
      toggleDist: () => this.setState({ distOpen: !s.distOpen }),
      dists: [
        tool('Distribute tops', 'dist-top', 'space the selected layers so their tops are evenly apart. Select three or more layers', ['distribute', 'y', 0]), tool('Distribute vertical centres', 'dist-vcenter', 'space the selected layers so their vertical centres are evenly apart. Select three or more layers', ['distribute', 'y', 0.5]), tool('Distribute bottoms', 'dist-bottom', 'space the selected layers so their bottoms are evenly apart. Select three or more layers', ['distribute', 'y', 1]),
        tool('Distribute lefts', 'dist-left', 'space the selected layers so their lefts are evenly apart. Select three or more layers', ['distribute', 'x', 0]), tool('Distribute horizontal centres', 'dist-hcenter', 'space the selected layers so their horizontal centres are evenly apart. Select three or more layers', ['distribute', 'x', 0.5]), tool('Distribute rights', 'dist-right', 'space the selected layers so their rights are evenly apart. Select three or more layers', ['distribute', 'x', 1])
      ],
      edits: [
        tool('Flip horizontal', 'flip-h', 'mirror left to right', ['flip', 0]), tool('Flip vertical', 'flip-v', 'mirror top to bottom', ['flip', 1]),
        tool('Swap fill and stroke', 'swap', 'text and shape layers', ['swap']), tool('Smart selection', 'smart-select', 'select layers like the first one', ['smart'])
      ],
      splitModes: SPLIT.map((m, i) => ({ label: m[0], tip: m[2], on: s.split === i, s: on(s.split === i), pick: () => this.setState({ split: i }) })),
      splitLabel: 'Split into ' + SPLIT[s.split][1],
      splitTip: 'One layer per ' + ['character', 'word', 'line'][s.split],
      seqTip: 'Stagger layers ' + s.offset + ' frames apart',
      split: { run: () => this.host('split', [[1, 0, 2][s.split]], { msg: 'Text split into ' + SPLIT[s.split][1] }) },
      offset: s.offset, step: s.step,
      onOffset: (e) => this.setState({ offset: e.target.value }), onStep: (e) => this.setState({ step: e.target.value }),
      seq: { run: () => this.host('sequence', [s.offset, s.step, s.dir], { msg: 'Sequenced with ' + s.offset + 'f offset, ' + dir.label.toLowerCase() }) },
      arrange: { run: () => this.host('arrange', [], { msg: 'Arranged to playhead' }) },
      dirLabel: 'Order: ' + dir.label.toLowerCase(), dirIcon: dir.i,
      cycleDir: () => this.setState({ dir: (s.dir + 1) % 3 }),
      moreOpen: s.moreOpen, moreChev: s.moreOpen ? 'rotate(180deg)' : 'rotate(0deg)',
      toggleMore: () => this.setState({ moreOpen: !s.moreOpen }),
      utils: [
        { ...tool('Paste Image', 'paste-image', 'Paste the copied image as a layer', ['paste'], 'Image pasted from the clipboard'), browse: 'browsePaste' },
        { ...tool('Screenshot', 'screenshot', 'Save this frame as a PNG', ['screenshot']), browse: 'browseScreenshot',
          run: () => this.host('screenshot', [], { sound: 'camera', done: (r) => this.say(r ? 'Screenshot saved: ' + r : 'Screenshot saved') }) }
      ].map((u) => ({ ...u, pickFolder: () => this.host(u.browse, [], { done: (r) => this.say(r ? u.label + ' folder: ' + r : 'Folder unchanged') }) })),
      hasToast: !!s.toast, toast: s.toast, toastBorder: s.toastErr ? 'var(--warn)' : 'var(--pop-line)'
    };
  }
}
window.SatSetApp = SatSetLayout.mount(Component, {});
