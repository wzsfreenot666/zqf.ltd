'use strict';

window.WSS = (function () {
  var MODE_KEY = 'ss_mode';
  var ORIGIN_KEY = 'ss_server_origin';
  var CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function byId(id) {
    return document.getElementById(id);
  }

  function status(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.dataset.kind = kind || 'info';
  }

  function roomFromQuery() {
    var value = new URLSearchParams(location.search).get('room');
    return value ? value.trim().toUpperCase() : '';
  }

  function isPrivateHost(host) {
    if (!host) return false;
    host = host.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (/^10\./.test(host)) return true;
    if (/^192\.168\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    return false;
  }

  function detectMode() {
    return isPrivateHost(location.hostname) ? 'lan' : 'wan';
  }

  function getMode() {
    var saved = localStorage.getItem(MODE_KEY);
    if (saved === 'lan' || saved === 'wan') return saved;
    return detectMode();
  }

  function setMode(mode) {
    if (mode === 'auto') localStorage.removeItem(MODE_KEY);
    else localStorage.setItem(MODE_KEY, mode);
  }

  function modeLabel() {
    return getMode() === 'lan' ? '局域网' : '外网';
  }

  function getServerOrigin() {
    var saved = localStorage.getItem(ORIGIN_KEY);
    return (saved || location.origin).replace(/\/$/, '');
  }

  function setServerOrigin(origin) {
    if (!origin) localStorage.removeItem(ORIGIN_KEY);
    else localStorage.setItem(ORIGIN_KEY, origin.replace(/\/$/, ''));
  }

  function wsUrl(pathname) {
    var origin = getServerOrigin();
    var proto = origin.indexOf('https:') === 0 ? 'wss:' : 'ws:';
    return proto + '//' + origin.replace(/^https?:\/\//, '') + (pathname || '/ws');
  }

  function inviteUrl(roomId, origin) {
    return (origin || getServerOrigin()) + '/view.html?room=' + encodeURIComponent(roomId);
  }

  function randomCode(length) {
    length = length || 6;
    var bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    var out = '';
    for (var i = 0; i < length; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return out;
  }

  function refreshModeHint() {
    var hint = byId('modeHint');
    if (hint) hint.textContent = '当前：' + modeLabel();
    document.body.dataset.mode = getMode();
  }

  function initModeSwitcher() {
    var select = byId('modeSelect');
    if (select) {
      select.value = localStorage.getItem(MODE_KEY) || 'auto';
      select.addEventListener('change', function () {
        setMode(select.value);
        location.reload();
      });
    }

    var originInput = byId('serverOriginInput');
    if (originInput) {
      originInput.value = getServerOrigin();
      originInput.addEventListener('change', function () {
        setServerOrigin(originInput.value.trim());
        refreshModeHint();
      });
    }

    refreshModeHint();
  }

  function renderTransfer(listEl, info) {
    if (!listEl) return;
    var key = info.direction + '-' + info.id;
    var row = null;
    for (var i = 0; i < listEl.children.length; i += 1) {
      if (listEl.children[i].dataset.key === key) row = listEl.children[i];
    }
    if (!row) {
      row = document.createElement('li');
      row.className = 'transfer-item';
      row.dataset.key = key;
      row.innerHTML = '<div class="transfer-meta"><span class="transfer-name"></span><span class="transfer-pct"></span></div><div class="transfer-bar"><i></i></div>';
      listEl.insertBefore(row, listEl.firstChild);
    }
    var pct = info.size ? Math.min(100, Math.round((info.loaded / info.size) * 100)) : 100;
    row.querySelector('.transfer-name').textContent = (info.direction === 'in' ? '↓ ' : '↑ ') + info.name;
    row.querySelector('.transfer-pct').textContent = pct + '%';
    row.querySelector('.transfer-bar i').style.width = pct + '%';
  }

  function describeError(err) {
    if (!err) return '未知错误';
    var name = err.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return '你取消了共享授权，或浏览器拒绝了屏幕捕获。';
    }
    if (name === 'NotReadableError') {
      return '系统无法读取该屏幕内容，换个窗口或标签页试试。';
    }
    if (name === 'NotFoundError') {
      return '没有可共享的屏幕或窗口。';
    }
    if (name === 'OverconstrainedError') {
      return '当前设备不支持所选的采集参数。';
    }
    return name + ': ' + (err.message || '发生错误');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initModeSwitcher);
  } else {
    initModeSwitcher();
  }

  return {
    byId: byId,
    status: status,
    roomFromQuery: roomFromQuery,
    inviteUrl: inviteUrl,
    describeError: describeError,
    getMode: getMode,
    setMode: setMode,
    modeLabel: modeLabel,
    isPrivateHost: isPrivateHost,
    getServerOrigin: getServerOrigin,
    setServerOrigin: setServerOrigin,
    wsUrl: wsUrl,
    randomCode: randomCode,
    refreshModeHint: refreshModeHint,
    renderTransfer: renderTransfer
  };
})();
