// TikTok Live -> WebSocket -> game page
// username: Render > Environment > TIKTOK_USERNAME  (သို့) game page ရဲ့ Settings မှာ ထည့်လို့ရ
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

process.on('uncaughtException', (e) => console.error('uncaught:', e));
process.on('unhandledRejection', (e) => console.error('unhandled:', e));
let lib = null;   // tiktok-live-connector ကို import() နဲ့ ခေါ် (CJS/ESM နှစ်မျိုးလုံး ရ)

const PORT = process.env.PORT || 3000;
let current = (process.argv[2] || process.env.TIKTOK_USERNAME || '').replace('@', '');
const TYPES = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.js': 'text/javascript' };

const server = http.createServer((req, res) => {
  let f = req.url.split('?')[0];
  if (f === '/') f = '/index.html';
  const file = path.join(__dirname, path.normalize(f));
  if (!file.startsWith(__dirname) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ server });
const send = (msg) => wss.clients.forEach((c) => c.readyState === 1 && c.send(JSON.stringify(msg)));
let status = { type: 'status', ok: false, text: 'TikTok မချိတ်ရသေး' };
const setStatus = (ok, text) => { status = { type: 'status', ok, text }; send(status); console.log(text); };

wss.on('connection', (ws) => {
  ws.send(JSON.stringify(status));
  ws.on('message', (raw) => {
    try {
      const m = JSON.parse(raw);
      const u = String(m.username || '').replace('@', '').trim();
      if (m.action === 'connect' && u && u !== current) { current = u; start(); }
    } catch (e) {}
  });
});

const who = (d) => ({
  id: d.user?.userId || d.userId || d.uniqueId,
  name: d.user?.nickname || d.nickname || d.user?.uniqueId || d.uniqueId || 'viewer',
  pic: d.user?.profilePicture?.url || (d.user?.profilePicture?.urls || [])[0] || d.profilePictureUrl || ''
});

let conn = null, gen = 0;
function start() {
  if (!current) return setStatus(false, 'Username မထည့်ရသေးပါ');
  if (!lib) return;
  const { TikTokLiveConnection, WebcastEvent } = lib;
  const my = ++gen;
  try { conn && conn.disconnect(); } catch (e) {}
  try {
    conn = new TikTokLiveConnection(current, { processInitialData: false, signApiKey: process.env.EULER_API_KEY || undefined });
  } catch (e) {
    console.error('ချိတ်ဆက်စတင်မရ:', e);
    setStatus(false, 'စတင်မရ: ' + String(e.message || e).slice(0, 90));
    return;
  }
  conn.on(WebcastEvent.CHAT, (d) => send({ type: 'chat', user: who(d), text: d.comment }));
  conn.on(WebcastEvent.LIKE, (d) => send({ type: 'like', user: who(d), count: d.likeCount || 1 }));
  conn.on(WebcastEvent.MEMBER, (d) => send({ type: 'join', user: who(d) }));
  conn.on(WebcastEvent.FOLLOW, (d) => send({ type: 'follow', user: who(d) }));
  conn.on(WebcastEvent.SHARE, (d) => send({ type: 'share', user: who(d) }));
  conn.on(WebcastEvent.GIFT, (d) => {
    if (d.giftType === 1 && !d.repeatEnd) return; // streak ပြီးမှ ရေတွက်
    send({ type: 'gift', user: who(d), name: d.giftName, count: d.repeatCount || 1,
           diamonds: (d.diamondCount || 1) * (d.repeatCount || 1) });
  });
  conn.on('disconnected', () => { if (my !== gen) return; setStatus(false, 'ပြတ်သွားသည်၊ ပြန်ချိတ်နေသည်'); setTimeout(() => my === gen && start(), 15000); });
  conn.connect()
    .then(() => my === gen && setStatus(true, 'TikTok Live ချိတ်ပြီး ✓'))
    .catch((e) => { if (my !== gen) return; console.error('ချိတ်မရ:', e); setStatus(false, 'ချိတ်မရ: ' + String(e.message || e).slice(0, 80)); setTimeout(() => my === gen && start(), 20000); });
}

import('tiktok-live-connector')
  .then((m) => { lib = m.TikTokLiveConnection ? m : (m.default || m); start(); })
  .catch((e) => { console.error('Library load မရ:', e); setStatus(false, 'Library load မရ: ' + String(e.message || e).slice(0, 100)); });
server.listen(PORT, () => console.log(`Game page: http://localhost:${PORT}`));
