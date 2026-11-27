'use strict';

var ui = {
  localVideo: WSS.byId('localVideo'),
  previewPlaceholder: WSS.byId('previewPlaceholder'),
  startBtn: WSS.byId('startBtn'),
  stopBtn: WSS.byId('stopBtn'),
  copyBtn: WSS.byId('copyBtn'),
  roomCode: WSS.byId('roomCode'),
  viewLink: WSS.byId('viewLink'),
  contentHint: WSS.byId('contentHint'),
  frameRate: WSS.byId('frameRate'),
  withAudio: WSS.byId('withAudio'),
  lowLatency: WSS.byId('lowLatency'),
  viewerCount: WSS.byId('viewerCount'),
  viewerList: WSS.byId('viewerList'),
  transferList: WSS.byId('transferList'),
  fileInput: WSS.byId('fileInput'),
  sendFileBtn: WSS.byId('sendFileBtn'),
  status: WSS.byId('status')
};

var ws = null;
var reconnectTimer = null;
var roomId = '';
var pendingRoomCode = '';
var myId = '';
var iceServers = [];
var maxViewers = 12;
var localStream = null;
var sharing = false;
var viewerIds = new Set();
var peers = new Map();

var transfer = new FileTransfer({
  onProgress: function (info) {
    WSS.renderTransfer(ui.transferList, info);
  },
  onDone: function (info) {
    WSS.renderTransfer(ui.transferList, {
      id: info.id,
      name: info.name,
      size: info.size || 1,
      loaded: info.size || 1,
      direction: info.direction
    });
    setStatus('文件「' + info.name + '」' + (info.direction === 'out' ? '已发送' : '已收到'), 'ok');
  },
  onError: function (err) {
    setStatus('文件传输失败：' + (err.message || err), 'error');
  }
});

function send(message) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function setStatus(text, kind) {
  WSS.status(ui.status, text, kind);
}

function connect() {
  clearTimeout(reconnectTimer);
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  if (!roomId) pendingRoomCode = WSS.randomCode();
  ws = new WebSocket(WSS.wsUrl('/ws?room=' + pendingRoomCode));
  setStatus('正在连接信令服务（' + WSS.modeLabel() + '）…');

  ws.onopen = function () {
    send({ type: 'create' });
  };

  ws.onmessage = function (event) {
    var msg;
    try { msg = JSON.parse(event.data); } catch (err) { return; }
    handleMessage(msg);
  };

  ws.onclose = function () {
    ws = null;
    if (sharing) stopShare('信令连接断开，共享已停止。');
    viewerIds.clear();
    peers.forEach(function (entry) {
      try { entry.pc.close(); } catch (err) {}
    });
    peers.clear();
    updateViewerList();
    roomId = '';
    ui.roomCode.textContent = '------';
    ui.viewLink.textContent = '等待分配房间…';
    setStatus('信令连接断开，正在重新创建房间…', 'warn');
    reconnectTimer = setTimeout(connect, 1500);
  };

  ws.onerror = function () {};
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'created':
      roomId = msg.roomId || pendingRoomCode;
      myId = msg.id;
      iceServers = msg.iceServers || [];
      maxViewers = msg.maxViewers || 12;
      ui.roomCode.textContent = roomId;
      var url = WSS.inviteUrl(roomId);
      ui.viewLink.href = url;
      ui.viewLink.textContent = url;
      setStatus('房间已创建（' + WSS.modeLabel() + '），点击「开始共享」采集屏幕。', 'ok');
      break;

    case 'viewer-joined':
      viewerIds.add(msg.viewerId);
      updateViewerList();
      if (sharing) {
        ensurePeer(msg.viewerId, true);
        setStatus('新观看端已加入，正在发送画面。', 'ok');
      } else {
        setStatus('有观看端已加入房间，等待你开始共享。', 'info');
      }
      break;

    case 'viewer-left':
      viewerIds.delete(msg.viewerId);
      closePeer(msg.viewerId);
      updateViewerList();
      setStatus('一个观看端已离开。', 'info');
      break;

    case 'signal':
      handleSignal(msg.from, msg.data);
      break;

    case 'error':
      setStatus(msg.message || '服务器返回错误', 'error');
      break;

    default:
      break;
  }
}

function updateViewerList() {
  ui.viewerCount.textContent = viewerIds.size + ' / ' + maxViewers;
  ui.viewerList.innerHTML = '';
  if (viewerIds.size === 0) {
    var empty = document.createElement('li');
    empty.className = 'muted';
    empty.textContent = '暂无观看端';
    ui.viewerList.appendChild(empty);
    return;
  }
  viewerIds.forEach(function (id) {
    var li = document.createElement('li');
    li.textContent = '观看端 ' + id.slice(0, 8);
    ui.viewerList.appendChild(li);
  });
}

async function tuneSender(sender) {
  if (!ui.lowLatency.checked) return;
  try {
    var params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
    params.degradationPreference = 'maintain-framerate';
    params.encodings[0].maxBitrate = 3000000;
    params.encodings[0].maxFramerate = Number(ui.frameRate.value) || 30;
    await sender.setParameters(params);
  } catch (err) {
    // 部分浏览器不支持这些参数，忽略即可
  }
}

function addTracks(entry) {
  if (entry.hasTracks || !localStream) return;
  localStream.getTracks().forEach(function (track) {
    var sender = entry.pc.addTrack(track, localStream);
    if (track.kind === 'video') tuneSender(sender);
  });
  entry.hasTracks = true;
}

function ensurePeer(viewerId, initiate) {
  if (peers.has(viewerId)) return peers.get(viewerId);

  var pc = new RTCPeerConnection({ iceServers: iceServers });
  var entry = { pc: pc, pending: [], hasTracks: false };
  peers.set(viewerId, entry);
  transfer.attach(pc, true, viewerId);

  pc.onicecandidate = function (event) {
    if (event.candidate) {
      send({ type: 'signal', to: viewerId, data: { candidate: event.candidate } });
    }
  };

  pc.onconnectionstatechange = function () {
    if (pc.connectionState === 'failed') {
      setStatus('与观看端 ' + viewerId.slice(0, 6) + ' 的连接失败，可能需要配置 TURN。', 'warn');
    }
  };

  if (sharing && localStream) {
    addTracks(entry);
    if (initiate) createOffer(entry, viewerId);
  }
  return entry;
}

function closePeer(viewerId) {
  var entry = peers.get(viewerId);
  if (!entry) return;
  try { entry.pc.close(); } catch (err) {}
  peers.delete(viewerId);
}

async function createOffer(entry, viewerId) {
  try {
    addTracks(entry);
    var offer = await entry.pc.createOffer();
    await entry.pc.setLocalDescription(offer);
    send({ type: 'signal', to: viewerId, data: { description: entry.pc.localDescription } });
  } catch (err) {
    setStatus('建立连接失败：' + WSS.describeError(err), 'error');
  }
}

async function handleSignal(from, data) {
  if (!data) return;
  var entry = ensurePeer(from, false);
  var pc = entry.pc;

  try {
    if (data.description) {
      await pc.setRemoteDescription(data.description);
      for (var i = 0; i < entry.pending.length; i += 1) {
        try { await pc.addIceCandidate(entry.pending[i]); } catch (err) {}
      }
      entry.pending = [];

      if (data.description.type === 'offer') {
        var answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        send({ type: 'signal', to: from, data: { description: pc.localDescription } });
      }
    } else if (data.candidate) {
      if (pc.remoteDescription) {
        try { await pc.addIceCandidate(data.candidate); } catch (err) {}
      } else {
        entry.pending.push(data.candidate);
      }
    }
  } catch (err) {
    setStatus('连接协商失败：' + WSS.describeError(err), 'error');
  }
}

async function startShare() {
  if (!roomId) {
    setStatus('房间尚未分配，请稍候再试。', 'warn');
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    setStatus('当前浏览器不支持屏幕捕获，请使用桌面版 Chrome / Edge / Firefox。', 'error');
    return;
  }

  try {
    var fps = Number(ui.frameRate.value) || 30;
    var videoConstraint = ui.lowLatency.checked
      ? { frameRate: { ideal: fps, max: fps } }
      : { frameRate: fps };
    localStream = await navigator.mediaDevices.getDisplayMedia({
      video: videoConstraint,
      audio: ui.withAudio.checked
    });
  } catch (err) {
    setStatus(WSS.describeError(err), 'error');
    return;
  }

  var videoTrack = localStream.getVideoTracks()[0];
  if (videoTrack) {
    videoTrack.contentHint = ui.lowLatency.checked ? 'motion' : ui.contentHint.value;
    videoTrack.onended = function () {
      stopShare('你已通过浏览器停止共享。');
    };
  }

  ui.localVideo.srcObject = localStream;
  var playPromise = ui.localVideo.play();
  if (playPromise && playPromise.catch) playPromise.catch(function () {});

  ui.previewPlaceholder.classList.add('hidden');
  sharing = true;
  ui.startBtn.disabled = true;
  ui.stopBtn.disabled = false;
  setStatus('正在共享，把邀请链接发给对方即可观看。', 'ok');
  send({ type: 'share-state', sharing: true });

  viewerIds.forEach(function (viewerId) {
    var entry = ensurePeer(viewerId, false);
    createOffer(entry, viewerId);
  });
}

function stopShare(reason) {
  if (localStream) {
    localStream.getTracks().forEach(function (track) {
      try { track.stop(); } catch (err) {}
    });
    localStream = null;
  }

  peers.forEach(function (entry) {
    try { entry.pc.close(); } catch (err) {}
  });
  peers.clear();
  sharing = false;

  ui.localVideo.srcObject = null;
  ui.previewPlaceholder.classList.remove('hidden');
  ui.startBtn.disabled = false;
  ui.stopBtn.disabled = true;
  send({ type: 'share-state', sharing: false });
  setStatus(reason || '共享已停止，可再次点击开始共享。', reason ? 'warn' : 'info');
}

async function copyInvite() {
  if (!roomId) {
    setStatus('房间尚未分配，请稍候。', 'warn');
    return;
  }
  var url = WSS.inviteUrl(roomId);
  try {
    await navigator.clipboard.writeText(url);
    setStatus('邀请链接已复制。', 'ok');
  } catch (err) {
    setStatus('邀请链接：' + url, 'info');
  }
}

ui.startBtn.addEventListener('click', startShare);
ui.stopBtn.addEventListener('click', function () {
  stopShare('共享已手动停止。');
});
ui.copyBtn.addEventListener('click', copyInvite);

ui.sendFileBtn.addEventListener('click', function () {
  var files = ui.fileInput.files;
  if (!files || files.length === 0) {
    setStatus('请先选择要发送的文件。', 'warn');
    return;
  }
  if (viewerIds.size === 0) {
    setStatus('当前没有观看端，文件发不出去。', 'warn');
    return;
  }

  var targets = Array.from(viewerIds);
  Array.prototype.forEach.call(files, function (file) {
    transfer.sendFile(file, targets);
  });
  setStatus('正在发送 ' + files.length + ' 个文件…', 'ok');
});

if (!window.isSecureContext && location.hostname !== 'localhost') {
  setStatus('当前不是安全上下文，getDisplayMedia 可能不可用，请使用 HTTPS 或 localhost。', 'error');
  ui.startBtn.disabled = true;
}

updateViewerList();
connect();
