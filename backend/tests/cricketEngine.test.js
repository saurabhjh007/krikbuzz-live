import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { User } from '../src/models/User.js';
import {
  allocateNextSeq,
  ensureMatch,
  recordDelivery,
} from '../src/services/cricketEngine.js';
import { MatchSimulator, stopAllSimulators } from '../src/simulator/matchSimulator.js';

const suffix = Date.now();
const testMatchId = `test-match-${suffix}`;
const concurrentMatchId = `test-conc-${suffix}`;
const createdMatchIds = [testMatchId, concurrentMatchId];
const createdEmails = [];

let server;
let baseUrl;
let userToken;
let adminToken;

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

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env');
  assert.ok(env.jwtSecret, 'JWT_SECRET must be configured in backend/.env');

  await connectDB(env.mongodbUri);

  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  const fanEmail = `engine-fan-${suffix}@example.com`;
  const adminEmail = `engine-admin-${suffix}@example.com`;
  createdEmails.push(fanEmail, adminEmail);

  const fanSignup = await request('/api/auth/signup', {
    method: 'POST',
    body: { name: 'Engine Fan', email: fanEmail, password: 'password123' },
  });
  assert.equal(fanSignup.status, 201);
  userToken = fanSignup.data.token;

  const adminSignup = await request('/api/auth/signup', {
    method: 'POST',
    body: { name: 'Engine Admin', email: adminEmail, password: 'adminpassword123' },
  });
  assert.equal(adminSignup.status, 201);
  await User.findByIdAndUpdate(adminSignup.data.user.id, { role: 'ADMIN' });
  adminToken = adminSignup.data.token;
});

after(async () => {
  stopAllSimulators();
  await Ball.deleteMany({ matchId: { $in: createdMatchIds } });
  await Match.deleteMany({ matchId: { $in: createdMatchIds } });
  if (createdEmails.length > 0) {
    await User.deleteMany({ email: { $in: createdEmails } });
  }
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

describe('Phase 4: Cricket Engine, Persistence & Simulator', () => {
  it('creates a match idempotently and initializes persistent lastSeq = 0', async () => {
    const match1 = await ensureMatch({
      matchId: testMatchId,
      title: 'Test T20 Match',
      oversLimit: 1,
    });
    const match2 = await ensureMatch({ matchId: testMatchId });

    assert.equal(match1.matchId, testMatchId);
    assert.equal(match2._id.toString(), match1._id.toString());
    assert.equal(match1.lastSeq, 0);
    assert.equal(match1.overs, '0.0');
  });

  it('allocates unique, strictly increasing sequences under concurrency', async () => {
    await ensureMatch({ matchId: concurrentMatchId, title: 'Concurrency Test' });

    const seqs = await Promise.all(
      Array.from({ length: 12 }, () => allocateNextSeq(concurrentMatchId))
    );

    const unique = new Set(seqs);
    assert.equal(unique.size, 12);
    const sorted = [...seqs].sort((a, b) => a - b);
    assert.deepEqual(sorted, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('enforces unique compound index (matchId, seq) on Ball collection', async () => {
    await Ball.init();
    await recordDelivery(testMatchId, {
      batter: 'Aarav Sharma',
      bowler: 'Kunal Shetty',
      batRuns: 4,
      extras: 0,
      extraType: null,
      isWicket: false,
      commentary: 'Crisp cover drive for four!',
    });

    await assert.rejects(
      () =>
        Ball.create({
          matchId: testMatchId,
          cycle: 1,
          seq: 1,
          innings: 1,
          over: 0,
          ball: 1,
          batter: 'Aarav Sharma',
          bowler: 'Kunal Shetty',
          batRuns: 0,
          extras: 0,
          extraType: null,
          runs: 0,
          isWicket: false,
          isLegalDelivery: true,
          result: '0',
          commentary: 'Duplicate seq test',
        }),
      (err) => err.code === 11000
    );
  });

  it('persists extras and wickets accurately and keeps legal ball count correct', async () => {
    // Ball seq 2: wide (illegal)
    const wideRes = await recordDelivery(testMatchId, {
      batter: 'Aarav Sharma',
      bowler: 'Kunal Shetty',
      batRuns: 0,
      extras: 1,
      extraType: 'wide',
      isWicket: false,
      commentary: 'Wide down leg side.',
    });
    assert.equal(wideRes.ball.seq, 2);
    assert.equal(wideRes.ball.isLegalDelivery, false);
    assert.equal(wideRes.match.runs, 5);
    assert.equal(wideRes.match.legalBalls, 1);
    assert.equal(wideRes.match.overs, '0.1');

    // Ball seq 3: wicket (legal)
    const wktRes = await recordDelivery(testMatchId, {
      batter: 'Aarav Sharma',
      bowler: 'Kunal Shetty',
      batRuns: 0,
      extras: 0,
      extraType: null,
      isWicket: true,
      dismissalType: 'bowled',
      commentary: 'Clean bowled!',
    });
    assert.equal(wktRes.ball.seq, 3);
    assert.equal(wktRes.match.wickets, 1);
    assert.equal(wktRes.match.legalBalls, 2);
    assert.equal(wktRes.match.overs, '0.2');
    assert.equal(wktRes.match.runs, 5);
  });

  it('GET /api/matches returns stored matches with live score fields', async () => {
    const res = await request('/api/matches');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.data.matches));
    const match = res.data.matches.find((m) => m.matchId === testMatchId);
    assert.ok(match);
    assert.equal(match.runs, 5);
    assert.equal(match.wickets, 1);
    assert.equal(match.overs, '0.2');
    assert.equal(match.lastSeq, 3);
  });

  it('GET /api/matches/:id/balls?since=<seq> filters strictly and orders ascending', async () => {
    const allRes = await request(`/api/matches/${testMatchId}/balls?since=0`);
    assert.equal(allRes.status, 200);
    assert.deepEqual(
      allRes.data.balls.map((b) => b.seq),
      [1, 2, 3]
    );

    const sinceOne = await request(`/api/matches/${testMatchId}/balls?since=1`);
    assert.equal(sinceOne.status, 200);
    assert.deepEqual(
      sinceOne.data.balls.map((b) => b.seq),
      [2, 3]
    );

    const badSince = await request(`/api/matches/${testMatchId}/balls?since=-5`);
    assert.equal(badSince.status, 400);

    const nonNumericSince = await request(`/api/matches/${testMatchId}/balls?since=abc`);
    assert.equal(nonNumericSince.status, 400);

    const missingMatch = await request('/api/matches/does-not-exist-xyz/balls?since=0');
    assert.equal(missingMatch.status, 404);
  });

  it('POST /api/matches/:id/simulate enforces auth (401) and ADMIN role (403 -> 200)', async () => {
    const unauth = await request(`/api/matches/${testMatchId}/simulate`, {
      method: 'POST',
      body: { action: 'step' },
    });
    assert.equal(unauth.status, 401);

    const asUser = await request(`/api/matches/${testMatchId}/simulate`, {
      method: 'POST',
      body: { action: 'step' },
      token: userToken,
    });
    assert.equal(asUser.status, 403);

    const asAdmin = await request(`/api/matches/${testMatchId}/simulate`, {
      method: 'POST',
      body: { action: 'step' },
      token: adminToken,
    });
    assert.equal(asAdmin.status, 200);
    assert.equal(asAdmin.data.ball.seq, 4);
    assert.equal(asAdmin.data.match.lastSeq, 4);
  });

  it('simulator prevents duplicate loops and halts on persistence failure', async () => {
    let attempts = 0;
    const failingSim = new MatchSimulator({
      matchId: testMatchId,
      intervalMs: 500,
      recordDeliveryFn: async () => {
        attempts += 1;
        throw new Error('Simulated DB write failure');
      },
      onError: () => {},
    });

    assert.equal(failingSim.start(), true);
    // Second start() must be rejected so duplicate loops never occur
    assert.equal(failingSim.start(), false);

    await assert.rejects(() => failingSim.stepOnce(), /Simulated DB write failure/);
    assert.equal(failingSim.getStatus().hasPersistenceFailure, true);
    assert.equal(failingSim.getStatus().isRunning, false);
    assert.equal(attempts, 1);

    // Subsequent tick must NOT generate another delivery while halted
    const nextTick = await failingSim.tick();
    assert.equal(nextTick, null);
    assert.equal(attempts, 1);
  });
});
