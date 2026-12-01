// TikTok Live <-> WebSocket <-> game page (index.html Settings Connect button compatible)
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION:', err?.message || err);
});
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION:', err?.message || err);
});

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const connectorPkg = require('tiktok-live-connector');

const TikTokLiveConnection =
  connectorPkg.TikTokLiveConnection ||
  connectorPkg.WebcastPushConnection ||
  connectorPkg.default;
const WebcastEvent = connectorPkg.WebcastEvent || {
  CHAT: 'chat',
  LIKE: 'like',
  MEMBER: 'member',
  FOLLOW: 'follow',
  SHARE: 'share',
  GIFT: 'gift'
};

const DEFAULT_USERNAME = (process.argv[2] || process.env.TIKTOK_USERNAME || '').trim();
const PORT = process.env.PORT || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.js': 'text/javascript; charset=utf-8'
};

const server = http.createServer((req, res) => {
  try {
    let f = (req.url || '/').split('?')[0];
    if (f === '/') f = '/index.html';
    const file = path.join(__dirname, path.normalize(f));
    if (!file.startsWith(__dirname) || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error('HTTP error:', err?.message || err);
    if (!res.headersSent) res.writeHead(500);
    res.end('server error');
  }
});

const wss = new WebSocketServer({ server });

function safeSend(ws, payload) {
  try {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  } catch (err) {
    console.error('WS send error:', err?.message || err);
  }
}

function broadcast(payload) {
  wss.clients.forEach((c) => safeSend(c, payload));
}

const who = (d) => ({
  id: d?.user?.userId || d?.userId || d?.uniqueId || d?.nickname || 'viewer',
  name: d?.user?.nickname || d?.nickname || d?.user?.uniqueId || d?.uniqueId || 'viewer',
  pic: d?.user?.profilePicture?.url || (d?.user?.profilePicture?.urls || [])[0] || d?.profilePictureUrl || ''
});

let activeConn = null;
let activeUsername = '';
let reconnectTimer = null;
let currentStatus = { type: 'status', status: 'offline', ok: false, message: 'Offline', text: 'TikTok မချိတ်ရသေး' };

function updateStatus(st, ok, message) {
  currentStatus = { type: 'status', status: st, ok: !!ok, message, text: message };
  broadcast(currentStatus);
  console.log(`[${st}] ${message}`);
}

function stopConnection() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (activeConn) {
    try {
      activeConn.removeAllListeners?.();
      activeConn.disconnect?.();
    } catch (err) {}
    activeConn = null;
  }
}

function startTikTok(rawUsername, isRetry = false) {
  const cleanUser = String(rawUsername || '').trim();
  if (!cleanUser) {
    updateStatus('offline', false, 'Username မထည့်ရသေးပါ');
    return;
  }

  // Keep leading @ if provided, or pass clean handle safely
  const targetUser = cleanUser.startsWith('@') ? cleanUser : cleanUser;
  activeUsername = targetUser;
  stopConnection();

  if (!isRetry) {
    updateStatus('connecting', false, `Connecting ${targetUser}...`);
  }

  try {
    if (typeof TikTokLiveConnection !== 'function') {
      throw new Error('TikTokLiveConnection constructor not found');
    }

    const conn = new TikTokLiveConnection(targetUser, {
      enableExtendedGiftInfo: true
    });
    activeConn = conn;

    conn.on(WebcastEvent.CHAT, (d) => {
      broadcast({ type: 'chat', user: who(d), nickname: who(d).name, uniqueId: who(d).id, comment: d?.comment || '' });
    });

    conn.on(WebcastEvent.LIKE, (d) => {
      broadcast({ type: 'like', user: who(d), count: d?.likeCount || 1 });
    });

    conn.on(WebcastEvent.MEMBER, (d) => {
      const u = who(d);
      broadcast({ type: 'join', user: u, nickname: u.name, uniqueId: u.id });
    });

    conn.on(WebcastEvent.FOLLOW, (d) => {
      broadcast({ type: 'follow', user: who(d) });
    });

    conn.on(WebcastEvent.SHARE, (d) => {
      broadcast({ type: 'share', user: who(d) });
    });

    conn.on(WebcastEvent.GIFT, (d) => {
      if (d?.giftType === 1 && !d?.repeatEnd) return;
      const u = who(d);
      const repeatCount = d?.repeatCount || 1;
      const diamondCount = d?.diamondCount || 1;
      broadcast({
        type: 'gift',
        user: u,
        nickname: u.name,
        uniqueId: u.id,
        name: d?.giftName || 'Gift',
        giftName: d?.giftName || 'Gift',
        count: repeatCount,
        repeatCount,
        diamonds: diamondCount * repeatCount,
        giftPictureUrl: d?.giftPictureUrl || ''
      });
    });

    conn.on('disconnected', () => {
      if (activeConn !== conn) return;
      updateStatus('error', false, 'ပြတ်သွားသည်၊ ပြန်ချိတ်နေသည်');
      reconnectTimer = setTimeout(() => startTikTok(activeUsername, true), 15000);
    });

    conn.on('error', (err) => {
      console.error('TikTok stream error:', err?.message || err);
    });

    conn.connect()
      .then(() => {
        if (activeConn !== conn) return;
        updateStatus('connected', true, 'Connected');
      })
      .catch((err) => {
        if (activeConn !== conn) return;
        const msg = err?.message || String(err);
        console.error('TikTok connect error:', msg);
        updateStatus('error', false, 'ချိတ်ဆက်မှု error');
        reconnectTimer = setTimeout(() => startTikTok(activeUsername, true), 20000);
      });
  } catch (err) {
    const msg = err?.message || String(err);
    console.error('Start try-catch error:', msg);
    updateStatus('error', false, 'ချိတ်ဆက်မှု error');
    reconnectTimer = setTimeout(() => startTikTok(activeUsername, true), 20000);
  }
}

wss.on('connection', (ws, req) => {
  safeSend(ws, currentStatus);

  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const queryUser = (reqUrl.searchParams.get('user') || '').trim();
    if (queryUser && queryUser !== activeUsername) {
      startTikTok(queryUser, false);
    }
  } catch (err) {}

  ws.on('message', (raw) => {
    try {
      const data = JSON.parse(String(raw));
      if (data?.action === 'connect') {
        startTikTok(data.username, false);
      } else if (data?.action === 'disconnect') {
        stopConnection();
        activeUsername = '';
        updateStatus('offline', false, 'Offline');
      }
    } catch (err) {
      console.error('WS message error:', err?.message || err);
    }
  });
});

if (DEFAULT_USERNAME) {
  startTikTok(DEFAULT_USERNAME, false);
}

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
