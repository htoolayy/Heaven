// TikTok Live -> WebSocket -> game page
// သုံးနည်း:  node server.js  သင့်_tiktok_username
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
const { TikTokLiveConnection, WebcastEvent } = require('tiktok-live-connector');

const USERNAME = (process.argv[2] || process.env.TIKTOK_USERNAME || '').replace('@', '');
const PORT = process.env.PORT || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.js': 'text/javascript' };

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
const send = (msg) => {
  try {
    const raw = JSON.stringify(msg);
    wss.clients.forEach((c) => {
      if (c.readyState === 1) c.send(raw);
    });
  } catch (err) {
    console.error('WS send error:', err?.message || err);
  }
};

const who = (d) => ({
  id: d?.user?.userId || d?.userId || d?.uniqueId,
  name: d?.user?.nickname || d?.nickname || d?.user?.uniqueId || d?.uniqueId || 'viewer',
  pic: d?.user?.profilePicture?.url || (d?.user?.profilePicture?.urls || [])[0] || d?.profilePictureUrl || ''
});

let status = { type: 'status', ok: false, text: 'TikTok မချိတ်ရသေး' };
const setStatus = (ok, text) => {
  status = { type: 'status', ok, text };
  send(status);
  console.log(text);
};

wss.on('connection', (ws) => {
  try {
    ws.send(JSON.stringify(status));
  } catch (err) {
    console.error('WS connect send error:', err?.message || err);
  }
});

let reconnectTimer = null;
function scheduleStart(delayMs) {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(start, delayMs);
}

function start() {
  try {
    const conn = new TikTokLiveConnection(USERNAME);
    conn.on(WebcastEvent.CHAT, (d) => send({ type: 'chat', user: who(d), text: d?.comment }));
    conn.on(WebcastEvent.LIKE, (d) => send({ type: 'like', user: who(d), count: d?.likeCount || 1 }));
    conn.on(WebcastEvent.MEMBER, (d) => send({ type: 'join', user: who(d) }));
    conn.on(WebcastEvent.FOLLOW, (d) => send({ type: 'follow', user: who(d) }));
    conn.on(WebcastEvent.SHARE, (d) => send({ type: 'share', user: who(d) }));
    conn.on(WebcastEvent.GIFT, (d) => {
      if (d?.giftType === 1 && !d?.repeatEnd) return; // streak ပြီးမှ ရေတွက်
      send({
        type: 'gift',
        user: who(d),
        name: d?.giftName,
        count: d?.repeatCount || 1,
        diamonds: (d?.diamondCount || 1) * (d?.repeatCount || 1)
      });
    });
    conn.on('disconnected', () => {
      setStatus(false, 'ပြတ်သွားသည်၊ ပြန်ချိတ်နေသည်');
      scheduleStart(15000);
    });
    conn.on('error', (e) => {
      console.error('TikTok conn error:', e?.message || e);
    });
    conn.connect()
      .then(() => setStatus(true, 'TikTok Live ချိတ်ပြီး ✓'))
      .catch((e) => {
        setStatus(false, 'Live မတွေ့သေး၊ ပြန်စမ်းနေသည်');
        console.error('Connect catch:', e?.message || e);
        scheduleStart(20000);
      });
  } catch (err) {
    setStatus(false, 'ချိတ်ဆက်မှု error၊ ပြန်စမ်းနေသည်');
    console.error('Start try-catch error:', err?.message || err);
    scheduleStart(20000);
  }
}

if (!USERNAME) console.log('TIKTOK_USERNAME မထည့်ရသေးပါ (Render > Environment မှာ ထည့်ပါ)');
else start();

server.listen(PORT, () => console.log(`Game page: http://localhost:${PORT}`));
