import WebSocket from 'ws';

const wsBaseUrl = process.env.WS_URL || 'ws://127.0.0.1:5000/ws';
const matchId = process.env.MATCH_ID || 'demo';
const clientCount = Number.parseInt(process.env.CLIENTS || '50', 10);
const durationMs = Number.parseInt(process.env.DURATION_MS || '8000', 10);
const since = Number.parseInt(process.env.SINCE || '0', 10);

const url = `${wsBaseUrl}?matchId=${encodeURIComponent(matchId)}&since=${since}`;

const stats = {
  connected: 0,
  failed: 0,
  totalBallMessages: 0,
  duplicates: 0,
  outOfOrder: 0,
};

const clients = [];

console.log(`[loadtest] Opening ${clientCount} WebSocket clients to ${url} for ${durationMs}ms...`);

const startTime = Date.now();

const openOne = (index) =>
  new Promise((resolve) => {
    const seen = new Set();
    let lastSeq = since;
    const ws = new WebSocket(url);

    ws.on('open', () => {
      stats.connected += 1;
      resolve();
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg?.type === 'ball') {
        const seq = Number(msg.seq ?? msg.ball?.seq);
        stats.totalBallMessages += 1;
        if (seen.has(seq)) {
          stats.duplicates += 1;
        }
        if (seq <= lastSeq) {
          stats.outOfOrder += 1;
        }
        seen.add(seq);
        if (seq > lastSeq) {
          lastSeq = seq;
        }
      }
    });

    ws.on('error', (error) => {
      if (index === 0) {
        console.error('[loadtest] Sample client error:', error.message);
      }
      stats.failed += 1;
      resolve();
    });

    clients.push(ws);
  });

await Promise.all(Array.from({ length: clientCount }, (_, idx) => openOne(idx)));
const connectElapsed = Date.now() - startTime;
console.log(
  `[loadtest] Connected ${stats.connected}/${clientCount} (failed: ${stats.failed}) in ${connectElapsed}ms`
);

await new Promise((resolve) => setTimeout(resolve, durationMs));

await Promise.all(
  clients.map(
    (ws) =>
      new Promise((resolve) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.once('close', resolve);
          ws.close();
        } else {
          resolve();
        }
      })
  )
);

console.log('[loadtest] Summary:', JSON.stringify(stats, null, 2));

if (stats.failed > 0 || stats.duplicates > 0 || stats.outOfOrder > 0) {
  process.exitCode = 1;
}
