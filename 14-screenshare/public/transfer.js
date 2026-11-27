'use strict';

(function () {
  var CHUNK_SIZE = 16 * 1024;
  var MAX_FILE_SIZE = 100 * 1024 * 1024;

  function randomId() {
    var arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0];
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name || 'download';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1500);
  }

  function FileTransfer(options) {
    this.options = options || {};
    this.channels = new Map();
    this.incoming = new Map();
  }

  FileTransfer.prototype.attach = function (pc, initiate, targetId) {
    var self = this;
    if (initiate) {
      var channel = pc.createDataChannel('files', { ordered: true });
      self.bind(channel, targetId);
    } else {
      pc.addEventListener('datachannel', function (event) {
        if (event.channel.label === 'files') self.bind(event.channel, targetId);
      });
    }
  };

  FileTransfer.prototype.bind = function (channel, targetId) {
    var self = this;
    this.channels.set(targetId, channel);

    channel.onopen = function () {
      if (self.options.onChannelOpen) self.options.onChannelOpen(targetId);
    };
    channel.onclose = function () {
      self.channels.delete(targetId);
      if (self.options.onChannelClose) self.options.onChannelClose(targetId);
    };
    channel.onmessage = function (event) {
      try {
        if (typeof event.data === 'string') self._control(JSON.parse(event.data), targetId);
        else self._chunk(event.data, targetId);
      } catch (err) {
        if (self.options.onError) self.options.onError(err);
      }
    };
  };

  FileTransfer.prototype._control = function (msg, from) {
    var self = this;
    if (msg.type === 'file-meta') {
      this.incoming.set(msg.id, {
        meta: msg,
        from: from,
        chunks: [],
        received: 0
      });
      if (this.options.onProgress) {
        this.options.onProgress({
          id: msg.id,
          name: msg.name,
          size: msg.size,
          loaded: 0,
          direction: 'in',
          from: from
        });
      }
    } else if (msg.type === 'file-end') {
      var transfer = this.incoming.get(msg.id);
      if (!transfer) return;
      var blob = new Blob(transfer.chunks, { type: transfer.meta.mime || 'application/octet-stream' });
      downloadBlob(blob, transfer.meta.name);
      this.incoming.delete(msg.id);
      if (this.options.onDone) {
        this.options.onDone({ id: msg.id, name: transfer.meta.name, direction: 'in', from: from });
      }
    }
  };

  FileTransfer.prototype._chunk = function (buffer, from) {
    var transfer = this.incoming.get(new DataView(buffer).getUint32(0, true));
    if (!transfer) return;
    var payload = buffer.slice(4);
    transfer.chunks.push(payload);
    transfer.received += payload.byteLength;
    if (this.options.onProgress) {
      this.options.onProgress({
        id: transfer.meta.id,
        name: transfer.meta.name,
        size: transfer.meta.size,
        loaded: transfer.received,
        direction: 'in',
        from: from
      });
    }
  };

  FileTransfer.prototype.sendFile = function (file, targetIds) {
    var self = this;
    if (file.size > MAX_FILE_SIZE) {
      if (self.options.onError) self.options.onError(new Error('文件超过 100MB 上限：' + file.name));
      return;
    }

    var id = randomId();
    targetIds.forEach(function (targetId) {
      var channel = self.channels.get(targetId);
      if (!channel || channel.readyState !== 'open') {
        if (self.options.onError) self.options.onError(new Error('与 ' + targetId + ' 的数据通道还没连上'));
        return;
      }

      channel.send(JSON.stringify({
        type: 'file-meta',
        id: id,
        name: file.name,
        size: file.size,
        mime: file.type
      }));

      var offset = 0;
      function pump() {
        if (offset >= file.size) {
          channel.send(JSON.stringify({ type: 'file-end', id: id }));
          if (self.options.onDone) {
            self.options.onDone({ id: id, name: file.name, direction: 'out', to: targetId });
          }
          return;
        }

        var slice = file.slice(offset, offset + CHUNK_SIZE);
        var reader = new FileReader();
        reader.onload = function () {
          var chunk = reader.result;
          var out = new Uint8Array(4 + chunk.byteLength);
          new DataView(out.buffer).setUint32(0, id, true);
          out.set(new Uint8Array(chunk), 4);
          channel.send(out.buffer);
          offset += chunk.byteLength;
          if (self.options.onProgress) {
            self.options.onProgress({
              id: id,
              name: file.name,
              size: file.size,
              loaded: offset,
              direction: 'out',
              to: targetId
            });
          }
          pump();
        };
        reader.onerror = function () {
          if (self.options.onError) self.options.onError(reader.error);
        };
        reader.readAsArrayBuffer(slice);
      }

      pump();
    });
  };

  window.FileTransfer = FileTransfer;
})();
