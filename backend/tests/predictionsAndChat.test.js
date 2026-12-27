import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { ChatMessage } from '../src/models/ChatMessage.js';
import { Match } from '../src/models/Match.js';
import { Prediction } from '../src/models/Prediction.js';
import { User } from '../src/models/User.js';
import { ensureMatch, recordDelivery } from '../src/services/cricketEngine.js';
import {
  getBucketForRuns,
  handleBallForPredictions,
  scorePredictionBucket,
} from '../src/services/predictionService.js';
import { attachWebSocketServer } from '../src/websocket/websocketServer.js';

const suffix = Date.now();
const matchId = `p6-match-${suffix}`;
const createdEmails = [];

let server;
let baseUrl;
let wsUrl;
let wsController;
let user1Token;
let user2Token;
let user3Token;

const request = async (path, { method = 'GET', body, token } = {}) => {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

const signupUser = async (tag, name) => {
  const email = `p6-${tag}-${suffix}@example.com`;
  createdEmails.push(email);
  const res = await request('/api/auth/signup', {
    method: 'POST',
    body: { name, email, password: 'password123' },
  });
  assert.equal(res.status, 201);
  return res.data.token;
};

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env');
  assert.ok(env.jwtSecret, 'JWT_SECRET must be configured in backend/.env');
  await connectDB(env.mongodbUri);

  await ensureMatch({ matchId, title: 'Predictions & Chat Test', oversLimit: 5 });
  await Prediction.init();

  const app = createApp();
  server = http.createServer(app);
  wsController = attachWebSocketServer(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/ws`;

  user1Token = await signupUser('u1', 'Exact Fan');
  user2Token = await signupUser('u2', 'Adjacent Fan');
  user3Token = await signupUser('u3', 'Miss Fan');
});

after(async () => {
  if (wsController) await wsController.close();
  await Promise.all([
    Prediction.deleteMany({ matchId }),
    ChatMessage.deleteMany({ matchId }),
    Ball.deleteMany({ matchId }),
    Match.deleteMany({ matchId }),
    User.deleteMany({ email: { $in: createdEmails } }),
  ]);
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

describe('Phase 6: Predictions, Leaderboard & Fan Chat', () => {
  it('scores buckets accurately: 10 exact, 3 adjacent, 0 miss', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');

    assert.equal(scorePredictionBucket('6-10', 8).points, 10);
    assert.equal(scorePredictionBucket('0-5', 8).points, 3);
    assert.equal(scorePredictionBucket('11+', 8).points, 3);
    assert.equal(scorePredictionBucket('0-5', 14).points, 0);
    assert.equal(scorePredictionBucket('11+', 3).points, 0);
  });

  it('requires auth and prevents duplicate predictions for the same over', async () => {
    const unauth = await request(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: { innings: 1, over: 0, bucket: '6-10' },
    });
    assert.equal(unauth.status, 401);

    const p1 = await request(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: { innings: 1, over: 0, bucket: '6-10' },
      token: user1Token,
    });
    assert.equal(p1.status, 201);
    assert.equal(p1.data.prediction.status, 'OPEN');

    const dup = await request(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: { innings: 1, over: 0, bucket: '11+' },
      token: user1Token,
    });
    assert.equal(dup.status, 409);

    const p2 = await request(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: { innings: 1, over: 0, bucket: '0-5' },
      token: user2Token,
    });
    assert.equal(p2.status, 201);

    const p3 = await request(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: { innings: 1, over: 0, bucket: '11+' },
      token: user3Token,
    });
    assert.equal(p3.status, 201);

    // Late submission for over 0 after ball 1 starts must be rejected with 409
    const first = await recordDelivery(matchId, {
      batter: 'Aarav Sharma',
      bowler: 'Kunal Shetty',
      batRuns: 1,
      extras: 0,
      extraType: null,
      isWicket: false,
      commentary: 'First ball single',
    });
    await handleBallForPredictions(first.ball);

    const late = await request(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: { innings: 1, over: 0, bucket: '6-10' },
      token: user3Token,
    });
    assert.equal(late.status, 409);
  });

  it('locks predictions on over start, scores on over end, and ranks leaderboard correctly', async () => {
    // Score over 0 total = 1 (above) + 4 + 2 + 0 + 0 + 0 = 7 runs -> bucket "6-10"
    const runsPlan = [4, 2, 0, 0, 0];
    for (const r of runsPlan) {
      const { ball } = await recordDelivery(matchId, {
        batter: 'Aarav Sharma',
        bowler: 'Kunal Shetty',
        batRuns: r,
        extras: 0,
        extraType: null,
        isWicket: false,
        commentary: `Scored ${r}`,
      });
      await handleBallForPredictions(ball);
    }

    const lbRes = await request(`/api/matches/${matchId}/leaderboard`);
    assert.equal(lbRes.status, 200);
    assert.equal(lbRes.data.leaderboard.length, 3);

    const [first, second, third] = lbRes.data.leaderboard;
    assert.equal(first.name, 'Exact Fan');
    assert.equal(first.rank, 1);
    assert.equal(first.totalPoints, 10);
    assert.equal(first.correctPredictions, 1);
    assert.equal(first.accuracy, 100);

    assert.equal(second.name, 'Adjacent Fan');
    assert.equal(second.rank, 2);
    assert.equal(second.totalPoints, 3);
    assert.equal(second.accuracy, 0);

    assert.equal(third.name, 'Miss Fan');
    assert.equal(third.rank, 3);
    assert.equal(third.totalPoints, 3);
    // Both 0-5 (Adjacent Fan) and 11+ (Miss Fan) are adjacent to 6-10!
  });

  it('chat requires auth, rejects abusive messages with 422, broadcasts accepted msgs over WS', async () => {
    const unauth = await request(`/api/matches/${matchId}/chat`, {
      method: 'POST',
      body: { text: 'Hello!' },
    });
    assert.equal(unauth.status, 401);

    const ws = new WebSocket(`${wsUrl}?matchId=${matchId}&since=999`);
    const wsMessages = [];
    ws.on('message', (raw) => wsMessages.push(JSON.parse(raw.toString())));
    await new Promise((resolve) => ws.once('open', resolve));
    // Give replay query a moment to settle into LIVE mode
    await new Promise((resolve) => setTimeout(resolve, 150));

    const abusive = await request(`/api/matches/${matchId}/chat`, {
      method: 'POST',
      body: { text: 'You are a fucking idiot' },
      token: user1Token,
    });
    assert.equal(abusive.status, 422);

    const clean = await request(`/api/matches/${matchId}/chat`, {
      method: 'POST',
      body: { text: 'What a brilliant shot!' },
      token: user1Token,
    });
    assert.equal(clean.status, 201);
    assert.equal(clean.data.message.text, 'What a brilliant shot!');

    await new Promise((resolve) => setTimeout(resolve, 150));
    const chatEvent = wsMessages.find((m) => m.type === 'chat');
    assert.ok(chatEvent, 'Expected real-time chat broadcast over WebSocket');
    assert.equal(chatEvent.message.text, 'What a brilliant shot!');

    const history = await request(`/api/matches/${matchId}/chat`);
    assert.equal(history.status, 200);
    assert.equal(history.data.messages.length, 1);

    ws.close();
  });

  it('enforces chat rate limit of maximum 5 messages per 10 seconds per user', async () => {
    const rlToken = await signupUser('ratelimit', 'Chatty Fan');
    const statuses = [];
    for (let i = 1; i <= 6; i += 1) {
      const res = await request(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        body: { text: `Go team message ${i}!` },
        token: rlToken,
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  });
});
