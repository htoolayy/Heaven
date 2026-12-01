// TikTok Live -> WebSocket -> game page
// သုံးနည်း:  node server.js  သင့်_tiktok_username
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { TikTokLiveConnection, WebcastEvent } = require('tiktok-live-connector');

const USERNAME = (process.argv[2] || process.env.TIKTOK_USERNAME || '').replace('@', '');
const PORT = process.env.PORT || 3000;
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

const who = (d) => ({
  id: d.user?.userId || d.userId || d.uniqueId,
  name: d.user?.nickname || d.nickname || d.user?.uniqueId || d.uniqueId || 'viewer',
  pic: d.user?.profilePicture?.url || (d.user?.profilePicture?.urls || [])[0] || d.profilePictureUrl || ''
});

let status = { type: 'status', ok: false, text: 'TikTok မချိတ်ရသေး' };
const setStatus = (ok, text) => { status = { type: 'status', ok, text }; send(status); console.log(text); };
wss.on('connection', (ws) => ws.send(JSON.stringify(status)));

function start() {
  const conn = new TikTokLiveConnection(USERNAME);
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
  conn.on('disconnected', () => { setStatus(false, 'ပြတ်သွားသည်၊ ပြန်ချိတ်နေသည်'); setTimeout(start, 15000); });
  conn.connect()
    .then((s) => setStatus(true, 'TikTok Live ချိတ်ပြီး ✓'))
    .catch((e) => { const m = String(e.message || e).slice(0, 80); console.error('ချိတ်မရ:', e); setStatus(false, 'ချိတ်မရ: ' + m); setTimeout(start, 20000); });
}

if (!USERNAME) console.log('TIKTOK_USERNAME မထည့်ရသေးပါ (Render > Environment မှာ ထည့်ပါ)');
else start();

server.listen(PORT, () => console.log(`Game page: http://localhost:${PORT}`));
