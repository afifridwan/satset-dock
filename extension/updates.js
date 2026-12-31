// Bridge to After Effects: loads the host script, runs commands, keeps settings, plays sounds and finds installed updates.
(function () {
  'use strict';
  var version = document.querySelector('meta[name="satset-version"]').content;
  var required = ['CSXS/manifest.xml', 'index.html', 'panel.css', 'icons.js', 'panel.js', 'layout.js', 'updates.js', 'jsx/host.jsx'];
  var STORE = 'satset-v3-state';
  var KEEP = ['tab', 'layouts', 'color', 'tips', 'sound', 'glow', 'skipUpdate', 'alignTo', 'distOpen', 'split', 'dir', 'offset', 'step', 'dupCopies', 'moreOpen', 'scaleNested',
    'solidHex'];
  var connected = false, failed = false, busy = false, peeking = false, waiting = [], saved = '', soundOn = true, players = {}, readyFns = [], reloading = false;
  var LATEST = { solidPreview: true };
  // Releases are announced by latest.json in this GitHub repo; tools/release.py fills it in.
  var FEED_REPO = 'afifridwan/satset-dock';
  // Public half of the signing key: only a feed signed with satset-dock.key is believed.
  var FEED_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu1XhGNSE6+fHI6iazqnqTjPLj5piNpe/Ccr7CNqfK+sz/iisfif2kQO4tWO+RFJPFpZTHPhvKCfY6FlVIoWvYhzSyuRYqLlXS2zy3gFJvRR5fIznZAbc8Hf1b1Q2l1U0iaXT2+UVZ0x4DkZUVtzGYxgqHncxo3oO8ewmZoQooG3rWajMHbS+o/e/2JMeD4JAnJfSasLye02Q4y/eBLFksEm31z2MYozPwTzyOeMTSRSm3orOPrc7KkV8Cl8l0kYYcuNMaIMJQNv5KksripHIrmUIQ8RwGV2N/3PWxCd9xpItjyGh6NZMGD2di19UoQERsS1IDf6C9hAhv8J8gBxvMQIDAQAB';
  var FEED_CHECKED = 'satset-v3-feed-checked', FEED_FOUND = 'satset-v3-feed-found', DAY = 24 * 60 * 60 * 1000;
  // Keys a custom control handles; without this, After Effects takes them whenever focus is not in a text field.
  var KEYS = /Mac/.test(navigator.platform) ? [36, 76, 48, 53, 123, 124, 125, 126, 115, 119, 116, 121] : [13, 9, 27, 37, 38, 39, 40, 36, 35, 33, 34];
  var keysOn = null;
  function keyInterest(on) {
    var c = cep();
    if (on === keysOn || !c || typeof c.registerKeyEventsInterest !== 'function') return;
    keysOn = on;
    var list = [];
    if (on) KEYS.forEach(function (k) { list.push({ keyCode: k }, { keyCode: k, shiftKey: true }, { keyCode: k, altKey: true }); });
    try { c.registerKeyEventsInterest(JSON.stringify(list)); } catch (e) {}
  }
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    keyInterest(!!(t && t.closest && t.closest('[role=slider], [role=separator], [role=dialog], [aria-modal], .sp')));
  });
  document.addEventListener('focusout', function (e) { if (!e.relatedTarget) keyInterest(false); });
  var soundFiles = { click: 'audio/click.wav', cache: 'audio/cache.wav', camera: 'audio/camera.wav' };

  function cep() { return window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === 'function' ? window.__adobe_cep__ : null; }
  function extensionRoot() {
    if (!cep() || !cep().getSystemPath) throw new Error('Open SatSet Dock inside After Effects.');
    var root = decodeURI(cep().getSystemPath('extension'));
    root = root.replace(/^file:\/\/\/(?=[A-Za-z]:)/, '').replace(/^file:\/\//, '');
    if (!root || !/^(\/|[A-Za-z]:[\\/])/.test(root)) throw new Error('Could not locate SatSet Dock.');
    return root.replace(/[\\/]$/, '');
  }
  function read(name) {
    if (!window.cep || !window.cep.fs || !window.cep.fs.readFile) throw new Error('Open SatSet Dock inside After Effects.');
    var result = window.cep.fs.readFile(extensionRoot() + '/' + name);
    if (!result || result.err !== 0 || typeof result.data !== 'string' || !result.data.length)
      throw new Error('Update files are still being installed. Check again in a moment.');
    return result.data;
  }
  function parts(value) { return typeof value === 'string' && /^\d+(?:\.\d+){1,3}$/.test(value) ? value.split('.').map(Number) : null; }
  function newer(candidate) {
    var next = parts(candidate), current = parts(version);
    if (!next || !current) return false;
    for (var i = 0; i < 4; i++) { var diff = (next[i] || 0) - (current[i] || 0); if (diff) return diff > 0; }
    return false;
  }
  function installedVersion() {
    var xml = new DOMParser().parseFromString(read('CSXS/manifest.xml'), 'application/xml'), m = xml.documentElement;
    if (xml.querySelector('parsererror') || m.nodeName !== 'ExtensionManifest' || m.getAttribute('ExtensionBundleId') !== 'com.satset.dock')
      throw new Error('Update files are still being installed. Check again in a moment.');
    return m.getAttribute('ExtensionBundleVersion');
  }
  // Every executable file must match the release inventory, so a half-copied install never reloads.
  function verifyFiles(target) {
    var inventory;
    try { inventory = JSON.parse(read('update.json')); } catch (e) { return Promise.reject(new Error('Update files are still being installed. Check again in a moment.')); }
    if (!inventory || inventory.version !== target || !inventory.files) return Promise.reject(new Error('Update files are still being installed. Check again in a moment.'));
    return Promise.all(required.map(function (name) {
      var expected = inventory.files[name];
      if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('The installed update is incomplete.');
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(read(name))).then(function (digest) {
        var hex = Array.prototype.map.call(new Uint8Array(digest), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        if (hex !== expected) throw new Error('Update files are still being installed. Check again in a moment.');
      });
    }));
  }
  function bytes(b64) { var s = atob(b64), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  // Fetches and verifies latest.json; raw.githubusercontent.com allows the panel's cross-origin read.
  function feed() {
    var url = 'https://raw.githubusercontent.com/' + FEED_REPO + '/main/latest.json?t=' + Date.now();
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('Could not reach the update server (' + r.status + '). Try again later.');
      return r.json();
    }, function () { throw new Error('Could not reach GitHub. Check your connection and try again.'); }).then(function (f) {
      if (!f || typeof f.payload !== 'string' || typeof f.sig !== 'string') throw new Error('The update notice was unreadable.');
      var payload = bytes(f.payload);
      return crypto.subtle.importKey('spki', bytes(FEED_KEY), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']).then(function (k) {
        return crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, bytes(f.sig), payload);
      }).then(function (ok) {
        if (!ok) throw new Error('The update notice was not signed by SatSet. It was ignored.');
        var rel = JSON.parse(new TextDecoder().decode(payload));
        if (!parts(rel.version) || typeof rel.url !== 'string' || rel.url.indexOf('https://github.com/' + FEED_REPO + '/releases/') !== 0)
          throw new Error('The update notice was unreadable.');
        return rel;
      });
    });
  }
  // The latest GitHub release supplies the title, notes and zip; the signed feed supplies the hash the zip must match.
  function release() {
    return fetch('https://api.github.com/repos/' + FEED_REPO + '/releases/latest', { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
      if (!r.ok) throw new Error('Could not read the latest release (' + r.status + '). Try again later.');
      return r.json();
    }, function () { throw new Error('Could not reach GitHub. Check your connection and try again.'); }).then(function (r) {
      var asset = (r.assets || []).filter(function (a) { return /^SatSet-Dock-\d+\.\d+\.\d+\.zip$/.test(a.name); })[0];
      var found = ((r.name || '') + ' ' + (r.tag_name || '') + ' ' + (asset ? asset.name : '')).match(/\d+\.\d+\.\d+/);
      var zip = asset && asset.browser_download_url;
      if (!found || !zip || zip.indexOf('https://github.com/' + FEED_REPO + '/releases/download/') !== 0) return null;
      return { version: found[0], title: r.name || r.tag_name || '', notes: plain(r.body), date: r.published_at || '', zip: zip, size: asset.size || 0 };
    });
  }
  // Release notes are Markdown; the banner shows them as plain text.
  function plain(md) {
    return String(md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_`>]+/g, '')
      .replace(/^\s*[-+]\s+/gm, '').replace(/\s+/g, ' ').trim().slice(0, 280);
  }
  function usable(rel) { return !!(rel && parts(rel.version) && rel.zip && /^[a-f0-9]{64}$/.test(rel.sha256 || '')); }
  function hostCall(command, args) {
    return new Promise(function (resolve, reject) { window.SatSet.run(command, args, function (err, res) { if (err) reject(err); else resolve(res); }); });
  }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function drain() {
    if (busy || !waiting.length) return;
    var next = waiting.shift();
    window.SatSet.run(next[0], next[1], next[2]);
  }
  function callHost(command, args, done) {
    if (!cep()) { done(new Error('Open SatSet Dock inside After Effects.')); return; }
    var values = [command].concat(args || []).map(function (x) { return JSON.stringify(String(x)); });
    cep().evalScript('$.global.SatSetDockCEP.run(' + values.join(',') + ')', function (result) {
      if (typeof result !== 'string' || result.indexOf('OK:') !== 0)
        done(new Error(typeof result === 'string' && result ? result.replace(/^ERROR:\s*(Error:\s*)?/, '') : 'After Effects did not return a result.'));
      else done(null, result.slice(3));
    });
  }
  // CEP keeps the ExtendScript engine alive across panel reloads, so load the installed host file explicitly.
  function connect(attempt) {
    var root;
    try { root = extensionRoot(); } catch (e) { failed = true; return; }
    var script = '(function(){try{var f=new File(' + JSON.stringify(root + '/jsx/host.jsx') + ');if(!f.exists)return "ERROR:missing";' +
      '$.evalFile(f);return "OK:"+$.global.SatSetDockCEP.version;}catch(e){return "ERROR:"+e.toString();}}())';
    cep().evalScript(script, function (result) {
      if (result === 'OK:' + version) {
        connected = true; failed = false;
        readyFns.splice(0).forEach(function (fn) { fn(); });
        return;
      }
      if (attempt >= 8) failed = true;
      setTimeout(function () { connect(Math.min(attempt + 1, 8)); }, attempt < 8 ? 400 : 5000);
    });
  }

  window.SatSet = {
    version: version,
    load: function () {
      try { var s = JSON.parse(localStorage.getItem(STORE) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; }
    },
    save: function (state) {
      soundOn = state.sound !== false;
      var keep = {};
      KEEP.forEach(function (k) { if (state[k] !== undefined) keep[k] = state[k]; });
      var json = JSON.stringify(keep);
      if (json === saved) return;
      saved = json;
      try { localStorage.setItem(STORE, json); } catch (e) {}
    },
    onReady: function (fn) { if (connected) fn(); else readyFns.push(fn); },
    run: function (command, args, done) {
      if (!connected) { done(new Error(failed ? 'Could not connect to After Effects. Close and reopen SatSet Dock.' : 'SatSet Dock is still connecting to After Effects.')); return; }
      // Actions wait their turn; a newer live update replaces one still waiting, so only the latest value is sent.
      if (busy) {
        if (LATEST[command]) waiting = waiting.filter(function (w) { return w[0] !== command; });
        waiting.push([command, args, done]);
        return;
      }
      busy = true;
      callHost(command, args, function (err, res) { busy = false; done(err, res); drain(); });
    },
    // Background read: skipped while anything else runs, never reports errors.
    peek: function (command, args, done) {
      if (!connected || busy) return;
      busy = true; peeking = true;
      callHost(command, args, function (err, res) {
        busy = false; peeking = false;
        if (!err) done(res);
        drain();
      });
    },
    isBusy: function () { return busy; },
    sound: function (name) {
      if (!soundOn || !soundFiles[name]) return;
      try {
        var p = players[name] || (players[name] = new Audio(soundFiles[name]));
        p.pause(); p.currentTime = 0;
        var r = p.play(); if (r && r.catch) r.catch(function () {});
      } catch (e) {}
    },
    // done(status, reloadReady, release, version). With auto set, GitHub is asked at most once a day and silence means nothing new.
    checkUpdate: function (done, auto) {
      Promise.resolve().then(function () {
        var target = installedVersion();
        if (newer(target)) return verifyFiles(target).then(function () { done('Version ' + target + ' is installed. Reload the panel to use it.', true, '', target); });
        if (!FEED_REPO) return done(auto ? null : 'You have the latest version (v' + version + ').', false);
        var last = Number(localStorage.getItem(FEED_CHECKED)) || 0;
        var kept = localStorage.getItem(FEED_FOUND), found = null;
        try { found = JSON.parse(kept); } catch (e) {}
        var offer = function (rel) { done('Version ' + rel.version + ' is available' + (rel.notes ? ': ' + rel.notes : '.'), false, rel, rel.version); };
        // The last checked release is kept, so a restart inside the day still shows the update.
        if (auto && (found === null ? kept === 'null' : usable(found)) && Date.now() - last < DAY) return found && newer(found.version) ? offer(found) : done(null, false);
        return Promise.all([feed(), release()]).then(function (got) {
          var signed = got[0], rel = got[1];
          localStorage.setItem(FEED_CHECKED, String(Date.now()));
          if (rel && newer(rel.version) && signed.version === rel.version) {
            rel.sha256 = signed.sha256;
            if (!rel.notes) rel.notes = signed.notes || '';
            localStorage.setItem(FEED_FOUND, JSON.stringify(rel));
            return offer(rel);
          }
          localStorage.setItem(FEED_FOUND, 'null');
          if (rel && newer(rel.version)) done(auto ? null : 'Version ' + rel.version + ' is on GitHub, but its update notice isn\'t signed yet. Try again later.', false);
          else done(auto ? null : 'You have the latest version (v' + version + ').', false);
        });
      }).catch(function (e) { done(auto ? null : e.message, false); });
    },
    // Downloads the release zip through After Effects, checks it against the signed hash, installs it and reloads.
    install: function (rel, step) {
      if (!usable(rel)) return Promise.reject(new Error('This update can\'t be installed from the dock. Download it from GitHub instead.'));
      step('Downloading ' + rel.version + '…');
      return hostCall('updateDownload', [rel.zip]).then(function (path) {
        var data = window.cep.fs.readFile(path, window.cep.encoding.Base64);
        if (data.err !== 0) throw new Error('Could not read the download.');
        return crypto.subtle.digest('SHA-256', bytes(data.data)).then(function (d) {
          if (hex(d) !== rel.sha256) throw new Error('The download didn\'t match the signed release, so nothing was installed.');
          step('Installing ' + rel.version + '…');
          return hostCall('updateInstall', [path, rel.version, extensionRoot()]);
        });
      }).then(function () {
        if (installedVersion() !== rel.version) throw new Error('The update did not install. Try again.');
        return verifyFiles(rel.version);
      }).then(function () {
        localStorage.setItem(FEED_FOUND, 'null');
        step('Restarting the dock…');
        setTimeout(window.SatSet.reload, 600);
      });
    },
    openRelease: function (url) {
      if (!/^https:\/\/github\.com\//.test(url)) return;
      try { window.cep.util.openURLInDefaultBrowser(url); } catch (e) { window.open(url); }
    },
    reload: function () {
      if (reloading) return;
      if (busy) { setTimeout(window.SatSet.reload, 250); return; }
      reloading = true;
      var url = new URL(window.location.href);
      url.searchParams.set('satsetReload', String(Date.now()));
      window.location.replace(url.href);
    }
  };
  if (cep()) connect(0);
}());

// Panel-drawn tooltips for [data-tip]: after a short hover, or at once on keyboard focus.
(function () {
  'use strict';
  var box = null, owner = null, timer = 0, lastHide = 0;
  function el() {
    if (!box) { box = document.createElement('div'); box.className = 'ss-tip'; box.id = 'ss-tip'; box.setAttribute('role', 'tooltip'); document.body.appendChild(box); }
    return box;
  }
  function place(target) {
    var r = target.getBoundingClientRect(), b = el(), w = window.innerWidth, h = window.innerHeight;
    b.style.left = '0px'; b.style.top = '0px';
    var bw = b.offsetWidth, bh = b.offsetHeight;
    var x = Math.max(4, Math.min(w - bw - 4, r.left + r.width / 2 - bw / 2));
    var y = r.bottom + 6 + bh <= h - 4 ? r.bottom + 6 : Math.max(4, r.top - bh - 6);
    b.style.left = Math.round(x) + 'px'; b.style.top = Math.round(y) + 'px';
  }
  function show(target) {
    var text = target.getAttribute('data-tip');
    if (!text || !document.contains(target)) return;
    owner = target;
    var b = el(); b.textContent = text; place(target); b.classList.add('on');
  }
  function hide() {
    clearTimeout(timer); timer = 0;
    if (box && box.classList.contains('on')) { box.classList.remove('on'); lastHide = Date.now(); }
    owner = null;
  }
  function tipTarget(node) { return node && node.closest ? node.closest('[data-tip]') : null; }
  function inBox(n) { return !!(box && n && box.contains(n)); }
  document.addEventListener('pointerover', function (e) {
    if (inBox(e.target)) return;
    var t = tipTarget(e.target);
    if (t === owner) return;
    hide();
    if (!t) return;
    // Moving straight from one tooltip to the next skips the delay, like native tooltips.
    timer = setTimeout(function () { show(t); }, Date.now() - lastHide < 400 ? 0 : 450);
  });
  // The pointer can move onto the tooltip itself without closing it.
  document.addEventListener('pointerout', function (e) {
    if (inBox(e.relatedTarget)) return;
    if (inBox(e.target)) { if (tipTarget(e.relatedTarget) !== owner) hide(); return; }
    if (tipTarget(e.relatedTarget) !== tipTarget(e.target)) hide();
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('wheel', hide, true);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && owner) hide(); }, true);
  var described = null;
  function undescribe() {
    if (!described) return;
    var d = (described.getAttribute('aria-describedby') || '').split(' ').filter(function (x) { return x && x !== 'ss-tip'; });
    if (d.length) described.setAttribute('aria-describedby', d.join(' ')); else described.removeAttribute('aria-describedby');
    described = null;
  }
  document.addEventListener('focusin', function (e) {
    var t = tipTarget(e.target);
    if (!t) return;
    var tip = (t.getAttribute('data-tip') || '').trim(), name = (t.getAttribute('aria-label') || t.textContent || '').trim();
    if (tip && tip.toLowerCase() !== name.toLowerCase()) {
      undescribe(); el().textContent = tip; described = t;
      var d = (t.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
      t.setAttribute('aria-describedby', d.concat('ss-tip').join(' '));
    }
    if (e.target.matches(':focus-visible')) { hide(); show(t); }
  });
  document.addEventListener('focusout', function () { hide(); undescribe(); });
  // Re-renders can change or remove the element under a visible tooltip.
  new MutationObserver(function () {
    if (!owner) return;
    if (!document.contains(owner) || !owner.getAttribute('data-tip')) hide();
    else if (box.textContent !== owner.getAttribute('data-tip')) { box.textContent = owner.getAttribute('data-tip'); place(owner); }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-tip'] });
}());

// Follow After Effects' interface brightness: a light panel background switches the dock to its light theme.
(function () {
  'use strict';
  var host = window.__adobe_cep__;
  function apply() {
    try {
      var c = JSON.parse(host.getHostEnvironment()).appSkinInfo.panelBackgroundColor.color;
      document.documentElement.setAttribute('data-theme', c.red * 0.299 + c.green * 0.587 + c.blue * 0.114 > 128 ? 'light' : 'dark');
    } catch (e) { document.documentElement.setAttribute('data-theme', 'dark'); }
  }
  if (!host || typeof host.getHostEnvironment !== 'function') return;
  apply();
  if (typeof host.addEventListener === 'function') host.addEventListener('com.adobe.csxs.events.ThemeColorChanged', apply);
}());

// Bouncy click: a released button springs past its size and settles. Skipped under reduced motion and on layout-mode handles.
(function () {
  'use strict';
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.ch button');
    if (!b || b.disabled || calm.matches || typeof b.animate !== 'function' || b.closest('.lay-face')) return;
    // Wide buttons move less, so the bounce reads the same at every size.
    var d = b.offsetWidth > 120 ? 0.03 : 0.12;
    b.animate([{ transform: 'scale(' + (1 - d) + ')' }, { transform: 'scale(' + (1 + d * 0.5) + ')', offset: 0.45 }, { transform: 'scale(' + (1 - d * 0.15) + ')', offset: 0.75 }, { transform: 'scale(1)' }],
      { duration: 380, easing: 'cubic-bezier(.3,.7,.4,1)' });
  });
}());
