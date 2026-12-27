import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import {
  ensureMatch,
  getBallsSince,
  recordDelivery,
} from '../src/services/cricketEngine.js';
import { ConnectionManager } from '../src/websocket/connectionManager.js';
import { attachWebSocketServer } from '../src/websocket/websocketServer.js';

const suffix = Date.now();
const matchId = `ws-test-${suffix}`;

let server;
let wsUrl;
let wsController;

const openClient = (url) =>
  new Promise((resolve, reject) => {
    const messages = [];
    const ws = new WebSocket(url);
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()));
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });

const waitForCount = (messages, count, timeoutMs = 4000) =>
  new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (messages.length >= count) {
        clearInterval(timer);
        resolve(messages);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timed out waiting for ${count} messages (got ${messages.length})`));
      }
    }, 15);
  });

const closeClient = (ws) =>
  new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) return resolve();
    ws.once('close', resolve);
    ws.close();
  });

const waitFor = (predicate, timeoutMs = 2000) =>
  new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Condition wait timed out'));
      }
    }, 15);
  });

const sampleDelivery = (label) => ({
  batter: 'Aarav Sharma',
  bowler: 'Kunal Shetty',
  batRuns: 1,
  extras: 0,
  extraType: null,
  isWicket: false,
  commentary: `Delivery ${label}`,
});

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env');
  await connectDB(env.mongodbUri);
  await ensureMatch({ matchId, title: 'WebSocket Test Match', oversLimit: 20 });

  const app = createApp();
  server = http.createServer(app);
  wsController = attachWebSocketServer(server);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  wsUrl = `ws://127.0.0.1:${port}/ws`;
});

after(async () => {
  if (wsController) await wsController.close();
  await Ball.deleteMany({ matchId });
  await Match.deleteMany({ matchId });
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

describe('Phase 5: Real-Time WebSocket System', () => {
  it('delivers live persisted balls in <1s with exact { type: "ball", seq, ball } contract', async () => {
    const { ws, messages } = await openClient(`${wsUrl}?matchId=${matchId}&since=0`);

    await waitFor(() => wsController.connectionManager.getClientCount(matchId) === 1);
    const t0 = Date.now();
    const { ball } = await recordDelivery(matchId, sampleDelivery('live-1'));
    await waitForCount(messages, 1);
    const fanoutMs = Date.now() - t0;

    assert.equal(ball.seq, 1);
    assert.equal(messages[0].type, 'ball');
    assert.equal(messages[0].seq, 1);
    assert.equal(messages[0].ball.seq, 1);
    assert.equal(messages[0].ball.matchId, matchId);
    assert.ok(fanoutMs < 1000, `Expected fanout <1000ms, got ${fanoutMs}ms`);

    await closeClient(ws);
    await waitFor(() => wsController.connectionManager.getClientCount(matchId) === 0);
  });

  it('replays missed balls strictly after ?since=<seq> in ascending order with zero duplicates', async () => {
    await recordDelivery(matchId, sampleDelivery('ball-2'));
    await recordDelivery(matchId, sampleDelivery('ball-3'));
    await recordDelivery(matchId, sampleDelivery('ball-4'));

    const { ws, messages } = await openClient(`${wsUrl}?matchId=${matchId}&since=1`);
    await waitForCount(messages, 3);

    assert.deepEqual(
      messages.map((m) => m.seq),
      [2, 3, 4]
    );

    // Next live ball arrives immediately without duplicating 4
    await recordDelivery(matchId, sampleDelivery('ball-5'));
    await waitForCount(messages, 4);
    assert.deepEqual(
      messages.map((m) => m.seq),
      [2, 3, 4, 5]
    );

    await closeClient(ws);
    await waitFor(() => wsController.connectionManager.getClientCount(matchId) === 0);
  });

  it('buffers live events during replay DB query with zero missing and zero duplicate balls', async () => {
    // Dedicated server with a controlled delayed fetchBallsSince to deterministically hit the race window
    const raceManager = new ConnectionManager();
    let releaseReplayQuery;
    const replayGate = new Promise((resolve) => {
      releaseReplayQuery = resolve;
    });

    const raceServer = http.createServer();
    const raceWs = attachWebSocketServer(raceServer, {
      connectionManager: raceManager,
      checkMatchExists: async () => true,
      fetchBallsSince: async (id, since) => {
        const snapshot = await getBallsSince(id, since);
        await replayGate;
        // Return snapshot taken BEFORE ball 6 & 7 fired during replay wait
        return snapshot;
      },
    });

    await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
    const { port } = raceServer.address();
    const raceUrl = `ws://127.0.0.1:${port}/ws?matchId=${matchId}&since=2`;

    const { ws, messages } = await openClient(raceUrl);
    await waitFor(() => raceManager.getClientCount(matchId) === 1);

    // Fire live balls while DB replay is paused (seq 6 and 7) + duplicate of seq 5 in buffer
    const res6 = await recordDelivery(matchId, sampleDelivery('race-6'));
    const res7 = await recordDelivery(matchId, sampleDelivery('race-7'));
    raceManager.broadcastBall(matchId, { seq: 5, matchId, commentary: 'dup-5' });

    // Release delayed DB query (which returns [3, 4, 5])
    releaseReplayQuery();
    await waitForCount(messages, 5);

    assert.deepEqual(
      messages.map((m) => m.seq),
      [3, 4, 5, res6.ball.seq, res7.ball.seq]
    );
    // Verify strictly unique (no duplicates)
    assert.equal(new Set(messages.map((m) => m.seq)).size, 5);

    await closeClient(ws);
    await raceWs.close();
    await new Promise((resolve) => raceServer.close(resolve));
  });

  it('fans out live balls to 20 simultaneous clients in order and cleans up on disconnect', async () => {
    const clients = await Promise.all(
      Array.from({ length: 20 }, () => openClient(`${wsUrl}?matchId=${matchId}&since=7`))
    );
    await waitFor(() => wsController.connectionManager.getClientCount(matchId) === 20);

    const b8 = await recordDelivery(matchId, sampleDelivery('fanout-8'));
    const b9 = await recordDelivery(matchId, sampleDelivery('fanout-9'));

    await Promise.all(clients.map(({ messages }) => waitForCount(messages, 2)));
    for (const { messages } of clients) {
      assert.deepEqual(
        messages.map((m) => m.seq),
        [b8.ball.seq, b9.ball.seq]
      );
    }

    await Promise.all(clients.map(({ ws }) => closeClient(ws)));
    await waitFor(() => wsController.connectionManager.getClientCount(matchId) === 0);
  });

  it('rejects invalid query params and unknown matches cleanly', async () => {
    await assert.rejects(() => openClient(`${wsUrl}?matchId=${matchId}&since=abc`));
    await assert.rejects(() => openClient(`${wsUrl}?matchId=${matchId}&since=-1`));
    await assert.rejects(() => openClient(`${wsUrl}?since=0`));

    const unknownClose = await new Promise((resolve) => {
      const ws = new WebSocket(`${wsUrl}?matchId=nonexistent-match-xyz&since=0`);
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(unknownClose, 1008);
  });
});
