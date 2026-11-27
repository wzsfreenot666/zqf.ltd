import { DurableObject } from 'cloudflare:workers';

const MAX_VIEWERS_DEFAULT = 12;

function send(ws, message) {
  if (!ws) return;
  try {
    ws.send(JSON.stringify(message));
  } catch (err) {
    // 连接已关闭时忽略
  }
}

async function iceServers(env) {
  const list = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (!env.TURN_URL) return list;

  const urls = env.TURN_URL.split(',').map((s) => s.trim()).filter(Boolean);

  if (env.TURN_SECRET) {
    const ttl = Number(env.TURN_TTL || 3600);
    const username = String(Math.floor(Date.now() / 1000) + ttl);
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(env.TURN_SECRET),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(username));
    const credential = btoa(String.fromCharCode.apply(null, new Uint8Array(signature)));
    list.push({ urls, username, credential });
  } else {
    list.push({
      urls,
      username: env.TURN_USERNAME || '',
      credential: env.TURN_CREDENTIAL || ''
    });
  }

  return list;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const room = (url.searchParams.get('room') || 'DEFAULT').toUpperCase();
      const id = env.ROOM.idFromName(room);
      return env.ROOM.get(id).fetch(request);
    }

    return env.ASSETS.fetch(request);
  }
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.roomId = '';
    this.sessions = new Map();
    this.viewers = new Map();
    this.sharerWs = null;
    this.sharerId = '';
    this.sharing = false;
  }

  async fetch(request) {
    this.roomId = (new URL(request.url).searchParams.get('room') || 'DEFAULT').toUpperCase();

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    server.accept();
    const id = crypto.randomUUID();
    this.sessions.set(server, { id, role: null });

    server.addEventListener('message', (event) => {
      this.onMessage(server, event.data).catch((err) => {
        send(server, { type: 'error', message: err.message || '服务器内部错误' });
      });
    });
    server.addEventListener('close', () => this.leave(server));
    server.addEventListener('error', () => this.leave(server));

    return new Response(null, { status: 101, webSocket: client });
  }

  async onMessage(ws, raw) {
    let msg;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(new TextDecoder().decode(raw));
    } catch {
      send(ws, { type: 'error', message: '消息格式错误' });
      return;
    }

    const meta = this.sessions.get(ws);
    if (!meta) return;

    switch (msg.type) {
      case 'create': {
        if (this.sharerWs && this.sharerWs !== ws) {
          try { this.sharerWs.close(); } catch (err) {}
        }
        meta.role = 'sharer';
        this.sharerWs = ws;
        this.sharerId = meta.id;
        this.sharing = false;

        send(ws, {
          type: 'created',
          roomId: this.roomId,
          id: meta.id,
          iceServers: await iceServers(this.env),
          maxViewers: Number(this.env.MAX_VIEWERS || MAX_VIEWERS_DEFAULT)
        });
        break;
      }

      case 'join': {
        if (!this.sharerWs) {
          send(ws, { type: 'error', message: '房间不存在或共享端已离开' });
          return;
        }
        const maxViewers = Number(this.env.MAX_VIEWERS || MAX_VIEWERS_DEFAULT);
        if (this.viewers.size >= maxViewers) {
          send(ws, { type: 'error', message: `当前观看人数已满（上限 ${maxViewers}）` });
          return;
        }

        meta.role = 'viewer';
        this.viewers.set(meta.id, ws);

        send(ws, {
          type: 'joined',
          roomId: this.roomId,
          id: meta.id,
          sharerId: this.sharerId,
          sharerPresent: true,
          sharing: this.sharing,
          iceServers: await iceServers(this.env)
        });
        send(this.sharerWs, { type: 'viewer-joined', viewerId: meta.id });
        break;
      }

      case 'signal': {
        const to = String(msg.to || '');
        const packet = { type: 'signal', from: meta.id, data: msg.data };
        if (to === this.sharerId) send(this.sharerWs, packet);
        else if (this.viewers.has(to)) send(this.viewers.get(to), packet);
        else send(ws, { type: 'error', message: '目标用户已离开' });
        break;
      }

      case 'share-state': {
        if (meta.role !== 'sharer') {
          send(ws, { type: 'error', message: '只有共享端可以发送共享状态' });
          return;
        }
        this.sharing = Boolean(msg.sharing);
        for (const viewer of this.viewers.values()) {
          send(viewer, { type: 'share-state', sharing: this.sharing });
        }
        break;
      }

      case 'leave':
        this.leave(ws);
        break;

      default:
        send(ws, { type: 'error', message: `未知消息类型：${msg.type}` });
    }
  }

  leave(ws) {
    const meta = this.sessions.get(ws);
    if (!meta) return;
    this.sessions.delete(ws);

    if (meta.role === 'sharer' && this.sharerWs === ws) {
      for (const viewer of this.viewers.values()) {
        send(viewer, { type: 'room-closed', reason: '共享端已离开' });
      }
      this.viewers.clear();
      this.sharerWs = null;
      this.sharerId = '';
      this.sharing = false;
      return;
    }

    if (meta.role === 'viewer') {
      this.viewers.delete(meta.id);
      send(this.sharerWs, { type: 'viewer-left', viewerId: meta.id });
    }
  }
}
