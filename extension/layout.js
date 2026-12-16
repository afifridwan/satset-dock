// Renders the <template id="ui"> markup from component state: {{holes}}, <sc-for>, <sc-if> and on* handlers,
// then morphs the live DOM so focus and input caret survive re-renders.
(function () {
  'use strict';
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var EVENTS = { onclick: 'click', onchange: 'input', oncommit: 'change', onkeydown: 'keydown', ondoubleclick: 'dblclick',
    onpointerdown: 'pointerdown', onmousedown: 'mousedown', onpointermove: 'pointermove', onpointerup: 'pointerup', onpointercancel: 'pointercancel' };
  var BOOL = /^(disabled|checked|hidden)$/;

  function get(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, scope);
  }
  function fill(text, scope) {
    return text.replace(HOLE, function (m, p) { var v = get(scope, p); return v == null ? '' : v; });
  }
  function build(node, scope, out, tips) {
    if (node.nodeType === 3) { out.push(document.createTextNode(fill(node.nodeValue, scope))); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName, i;
    if (tag === 'sc-for') {
      var list = get(scope, node.getAttribute('list').replace(HOLE, '$1').trim()) || [], as = node.getAttribute('as');
      list.forEach(function (item) {
        var inner = Object.assign({}, scope); inner[as] = item;
        node.childNodes.forEach(function (c) { build(c, inner, out, tips); });
      });
      return;
    }
    if (tag === 'sc-if') {
      if (get(scope, node.getAttribute('value').replace(HOLE, '$1').trim())) node.childNodes.forEach(function (c) { build(c, scope, out, tips); });
      return;
    }
    var el = document.createElementNS(node.namespaceURI, tag);
    el.__h = {};
    for (i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i], whole = a.value.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
      if (EVENTS[a.name]) { var fn = whole && get(scope, whole[1]); if (typeof fn === 'function') el.__h[EVENTS[a.name]] = fn; continue; }
      if (a.name.indexOf('hint-') === 0) continue;
      // Tooltips are drawn by the panel (updates.js): CEP on macOS often never shows native title tooltips.
      if (a.name === 'title') { var tip = fill(a.value, scope); el.__tip = tip; if (tips && tip) el.setAttribute('data-tip', tip); continue; }
      if (whole) {
        var v = get(scope, whole[1]);
        if (v === false && BOOL.test(a.name)) continue;
        if ((v == null || v === '') && a.name.indexOf('aria-') === 0) continue;
        el.setAttribute(a.name, v == null ? '' : String(v));
        if (a.name === 'checked') el.checked = !!v;
        if (a.name === 'value') el.value = v == null ? '' : v;
      } else el.setAttribute(a.name, fill(a.value, scope));
    }
    // SVG paint attributes ignore var(), so theme colours go through the style property.
    ['fill', 'stroke'].forEach(function (k) { var p = el.getAttribute(k); if (p && p.indexOf('var(') === 0) el.style.setProperty(k, p); });
    var kids = [];
    node.childNodes.forEach(function (c) { build(c, scope, kids, tips); });
    kids.forEach(function (k) { el.appendChild(k); });
    // Without a title attribute, an icon-only control still needs its name, and a named one keeps the tip as its description.
    if (el.__tip && el.localName !== 'svg' && el.namespaceURI === 'http://www.w3.org/1999/xhtml') {
      var label = el.getAttribute('aria-label');
      if (!label && !el.textContent.trim()) el.setAttribute('aria-label', el.__tip);
      else if ((label || el.textContent.trim()) !== el.__tip) el.setAttribute('aria-description', el.__tip);
    }
    out.push(el);
  }
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    var i;
    for (i = a.attributes.length - 1; i >= 0; i--) if (!b.hasAttribute(a.attributes[i].name)) a.removeAttribute(a.attributes[i].name);
    for (i = 0; i < b.attributes.length; i++) if (a.getAttribute(b.attributes[i].name) !== b.attributes[i].value) a.setAttribute(b.attributes[i].name, b.attributes[i].value);
    if ('checked' in b && a.checked !== b.checked) a.checked = b.checked;
    if (a.localName === 'input' && document.activeElement !== a && a.value !== b.value) a.value = b.value;
    a.__h = b.__h;
    var ak = Array.prototype.slice.call(a.childNodes), bk = Array.prototype.slice.call(b.childNodes);
    for (i = 0; i < Math.max(ak.length, bk.length); i++) {
      if (!ak[i]) a.appendChild(bk[i]); else if (!bk[i]) ak[i].remove(); else morph(ak[i], bk[i]);
    }
  }

  function DCLogic(props) { this.props = props; this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch);
    if (this.__schedule) this.__schedule();
  };
  window.DCLogic = DCLogic;

  window.SatSetLayout = {
    mount: function (Component, props) {
      var tpl = document.getElementById('ui').content, root = document.getElementById('root');
      var comp = new Component(props || {}), queued = false;
      function render() {
        queued = false;
        var vals = comp.renderVals(), out = [], wrap = document.createElement('div');
        tpl.childNodes.forEach(function (c) { build(c, vals, out, comp.state.tips !== false); });
        out.forEach(function (n) { wrap.appendChild(n); });
        if (!root.firstChild) root.appendChild(wrap); else morph(root.firstChild, wrap);
        if (comp.componentDidUpdate) comp.componentDidUpdate();
      }
      comp.__schedule = function () { if (!queued) { queued = true; queueMicrotask(render); } };
      ['dblclick', 'click', 'input', 'change', 'keydown', 'pointerdown', 'mousedown', 'pointermove', 'pointerup', 'pointercancel'].forEach(function (type) {
        root.addEventListener(type, function (e) {
          for (var el = e.target; el && el !== root; el = el.parentNode) {
            if (el.__h && el.__h[type]) {
              el.__h[type]({ type: type, target: e.target, currentTarget: el, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, button: e.button,
                key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey,
                preventDefault: function () { e.preventDefault(); }, stopPropagation: function () { e.stopPropagation(); } });
              break;
            }
          }
        });
      });
      window.addEventListener('beforeunload', function () { if (comp.componentWillUnmount) comp.componentWillUnmount(); });
      render();
      if (comp.componentDidMount) comp.componentDidMount();
      return comp;
    }
  };
}());
