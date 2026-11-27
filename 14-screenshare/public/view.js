'use strict';

var ui = {
  remoteVideo: WSS.byId('remoteVideo'),
  placeholder: WSS.byId('placeholder'),
  placeholderText: WSS.byId('placeholderText'),
  status: WSS.byId('status'),
  roomCode: WSS.byId('roomCode'),
  joinForm: WSS.byId('joinForm'),
  roomInput: WSS.byId('roomInput'),
  reconnectBtn: WSS.byId('reconnectBtn'),
  fullscreenBtn: WSS.byId('fullscreenBtn'),
  videoWrap: WSS.byId('videoWrap'),
  transferList: WSS.byId('transferList'),
  fileInput: WSS.byId('fileInput'),
  sendToSharerBtn: WSS.byId('sendToSharerBtn')
};

var roomId = WSS.roomFromQuery();
var ws = null;
var reconnectTimer = null;
var fatal = false;
var myId = '';
var sharerId = '';
var iceServers = [];
var pc = null;
var pending = [];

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

try {
  ui.remoteVideo.playoutDelayHint = 0;
} catch (err) {}

function setStatus(text, kind) {
  WSS.status(ui.status, text, kind);
}

function send(message) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function showJoinForm(message) {
  ui.joinForm.classList.remove('hidden');
  ui.placeholder.classList.add('hidden');
  if (message) setStatus(message, 'error');
}

function connect() {
  clearTimeout(reconnectTimer);
  if (!roomId) {
    showJoinForm('请输入房间号。');
    return;
  }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  fatal = false;
  ws = new WebSocket(WSS.wsUrl('/ws?room=' + roomId));
  ui.roomCode.textContent = roomId;
  setStatus('正在连接信令服务（' + WSS.modeLabel() + '）…');

  ws.onopen = function () {
    send({ type: 'join', roomId: roomId });
  };

  ws.onmessage = function (event) {
    var msg;
    try { msg = JSON.parse(event.data); } catch (err) { return; }
    handleMessage(msg);
  };

  ws.onclose = function () {
    ws = null;
    if (fatal) return;
    setStatus('连接断开，正在重试…', 'warn');
    reconnectTimer = setTimeout(connect, 1500);
  };

  ws.onerror = function () {};
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'joined':
      myId = msg.id;
      sharerId = msg.sharerId;
      iceServers = msg.iceServers || [];
      ui.roomCode.textContent = msg.roomId;
      setStatus((msg.sharing ? '共享进行中，正在建立连接…' : '已加入房间，等待共享端开始…') + '（' + WSS.modeLabel() + '）', 'info');
      if (!msg.sharing) {
        ui.placeholder.classList.remove('hidden');
        ui.placeholderText.textContent = '等待共享端开始共享…';
      }
      break;

    case 'signal':
      handleSignal(msg.data);
      break;

    case 'share-state':
      if (!msg.sharing) {
        resetRemote('共享端已停止共享。', 'warn');
      } else {
        setStatus('共享端已恢复共享，正在建立连接…', 'info');
      }
      break;

    case 'room-closed':
      fatal = true;
      resetRemote(msg.reason || '房间已关闭。', 'warn');
      if (ws) ws.close();
      break;

    case 'error':
      fatal = true;
      setStatus(msg.message || '服务器返回错误', 'error');
      if (ws) ws.close();
      break;

    default:
      break;
  }
}

function resetRemote(text, kind) {
  try {
    if (pc) pc.close();
  } catch (err) {}
  pc = null;
  pending = [];
  ui.remoteVideo.srcObject = null;
  ui.placeholder.classList.remove('hidden');
  ui.placeholderText.textContent = text || '等待共享端开始共享…';
  setStatus(text || '等待共享端开始…', kind || 'info');
}

function ensurePc() {
  if (pc) return pc;

  pc = new RTCPeerConnection({ iceServers: iceServers });
  transfer.attach(pc, false, sharerId);

  pc.onicecandidate = function (event) {
    if (event.candidate && sharerId) {
      send({ type: 'signal', to: sharerId, data: { candidate: event.candidate } });
    }
  };

  pc.ontrack = function (event) {
    ui.remoteVideo.srcObject = event.streams[0] || new MediaStream([event.track]);
    ui.placeholder.classList.add('hidden');
    setStatus('正在观看共享屏幕。', 'ok');
    var playPromise = ui.remoteVideo.play();
    if (playPromise && playPromise.catch) playPromise.catch(function () {});
  };

  pc.onconnectionstatechange = function () {
    if (pc.connectionState === 'failed') {
      setStatus('连接失败，可能需要配置 TURN 服务。', 'warn');
    }
    if (pc.connectionState === 'disconnected') {
      setStatus('连接暂时中断，等待恢复…', 'warn');
    }
  };

  return pc;
}

async function handleSignal(data) {
  if (!data) return;
  var connection = ensurePc();

  try {
    if (data.description) {
      await connection.setRemoteDescription(data.description);
      for (var i = 0; i < pending.length; i += 1) {
        try { await connection.addIceCandidate(pending[i]); } catch (err) {}
      }
      pending = [];

      if (data.description.type === 'offer') {
        var answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        send({ type: 'signal', to: sharerId, data: { description: connection.localDescription } });
      }
    } else if (data.candidate) {
      if (connection.remoteDescription) {
        try { await connection.addIceCandidate(data.candidate); } catch (err) {}
      } else {
        pending.push(data.candidate);
      }
    }
  } catch (err) {
    setStatus('连接协商失败：' + WSS.describeError(err), 'error');
  }
}

ui.joinForm.addEventListener('submit', function (event) {
  event.preventDefault();
  var code = ui.roomInput.value.trim().toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) {
    setStatus('请输入 6 位房间号（字母 A-Z，数字 2-9）。', 'error');
    return;
  }
  roomId = code;
  history.replaceState(null, '', '/view.html?room=' + encodeURIComponent(code));
  ui.joinForm.classList.add('hidden');
  ui.placeholder.classList.remove('hidden');
  ui.placeholderText.textContent = '正在加入房间…';
  connect();
});

ui.reconnectBtn.addEventListener('click', function () {
  resetRemote('正在重新连接…', 'info');
  connect();
});

ui.sendToSharerBtn.addEventListener('click', function () {
  var files = ui.fileInput.files;
  if (!files || files.length === 0) {
    setStatus('请先选择要发送的文件。', 'warn');
    return;
  }
  if (!sharerId) {
    setStatus('还没连上共享端，暂时不能发送。', 'warn');
    return;
  }

  Array.prototype.forEach.call(files, function (file) {
    transfer.sendFile(file, [sharerId]);
  });
  setStatus('正在发送 ' + files.length + ' 个文件给共享端…', 'ok');
});

function toggleFullscreen() {
  var el = ui.videoWrap;
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    }
  } catch (err) {}
}

function syncFullscreenLabel() {
  var active = document.fullscreenElement || document.webkitFullscreenElement;
  ui.fullscreenBtn.textContent = active ? '退出全屏' : '全屏观看';
}

ui.fullscreenBtn.addEventListener('click', toggleFullscreen);
ui.videoWrap.addEventListener('dblclick', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenLabel);
document.addEventListener('webkitfullscreenchange', syncFullscreenLabel);
document.addEventListener('keydown', function (event) {
  if (event.key === 'f' || event.key === 'F') toggleFullscreen();
});

if (roomId) {
  ui.joinForm.classList.add('hidden');
  ui.placeholder.classList.remove('hidden');
  ui.placeholderText.textContent = '正在加入房间…';
  connect();
} else {
  showJoinForm();
}
