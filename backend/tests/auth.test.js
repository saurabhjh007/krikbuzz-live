import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { authenticate } from '../src/middleware/authMiddleware.js';
import { requireRole } from '../src/middleware/roleMiddleware.js';
import { User } from '../src/models/User.js';

const testPrefix = `auth-test-${Date.now()}`;
const createdEmails = [];

let server;
let baseUrl;
let regularToken;
let adminToken;
let regularUserEmail;
let adminUserEmail;

const request = async (path, { method = 'GET', body, token } = {}) => {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env to run auth tests');
  assert.ok(env.jwtSecret, 'JWT_SECRET must be configured in backend/.env to run auth tests');

  await connectDB(env.mongodbUri);

  // Build app with an extra admin-only probe route solely for testing requireRole
  const app = createApp();
  app.get('/__test/admin-only', authenticate, requireRole('ADMIN'), (req, res) => {
    res.status(200).json({ ok: true, role: req.user.role });
  });
  // Move test route ahead of 404 handler by inspecting stack or mounting a lightweight router app
  server = http.createServer((req, res) => {
    if (req.url === '/__test/admin-only' && req.method === 'GET') {
      const nextErr = (err) => {
        res.statusCode = err?.statusCode || 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err?.message || 'Internal server error' }));
      };
      return authenticate(req, res, (authErr) => {
        if (authErr) return nextErr(authErr);
        return requireRole('ADMIN')(req, res, (roleErr) => {
          if (roleErr) return nextErr(roleErr);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, role: req.user.role }));
        });
      });
    }
    return app(req, res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (createdEmails.length > 0) {
    await User.deleteMany({ email: { $in: createdEmails } });
  }
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

describe('Phase 3: Authentication & Authorization', () => {
  it('GET /api/health returns exact { status: "ok" }', async () => {
    const res = await request('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { status: 'ok' });
  });

  it('POST /api/auth/signup creates USER, hashes password, ignores client role', async () => {
    regularUserEmail = `${testPrefix}-fan@example.com`;
    createdEmails.push(regularUserEmail);

    const res = await request('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Cricket Fan',
        email: `  ${regularUserEmail.toUpperCase()}  `,
        password: 'password123',
        role: 'ADMIN',
      },
    });

    assert.equal(res.status, 201);
    assert.equal(typeof res.data.token, 'string');
    assert.ok(res.data.token.length > 20);
    assert.equal(res.data.user.name, 'Cricket Fan');
    assert.equal(res.data.user.email, regularUserEmail);
    assert.equal(res.data.user.role, 'USER');
    assert.ok(res.data.user.id);
    assert.equal('passwordHash' in res.data.user, false);
    assert.equal('password' in res.data.user, false);

    regularToken = res.data.token;

    const stored = await User.findById(res.data.user.id).select('+passwordHash');
    assert.ok(stored);
    assert.notEqual(stored.passwordHash, 'password123');
    assert.match(stored.passwordHash, /^\$2[aby]\$/);
    assert.equal(stored.role, 'USER');
  });

  it('POST /api/auth/signup rejects duplicate email with 409', async () => {
    const res = await request('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Duplicate Fan',
        email: regularUserEmail,
        password: 'password123',
      },
    });
    assert.equal(res.status, 409);
  });

  it('POST /api/auth/signup validates name, email, and password', async () => {
    const badEmail = await request('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Fan', email: 'not-an-email', password: 'password123' },
    });
    assert.equal(badEmail.status, 400);

    const shortPassword = await request('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Fan', email: `${testPrefix}-short@example.com`, password: '123' },
    });
    assert.equal(shortPassword.status, 400);

    const badName = await request('/api/auth/signup', {
      method: 'POST',
      body: { name: 'A', email: `${testPrefix}-name@example.com`, password: 'password123' },
    });
    assert.equal(badName.status, 400);
  });

  it('POST /api/auth/login succeeds with valid credentials', async () => {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: regularUserEmail,
        password: 'password123',
      },
    });

    assert.equal(res.status, 200);
    assert.equal(typeof res.data.token, 'string');
    assert.equal(res.data.user.email, regularUserEmail);
    assert.equal(res.data.user.role, 'USER');
  });

  it('POST /api/auth/login rejects wrong password and unknown email identically', async () => {
    const wrongPass = await request('/api/auth/login', {
      method: 'POST',
      body: { email: regularUserEmail, password: 'wrong-password' },
    });
    const unknownEmail = await request('/api/auth/login', {
      method: 'POST',
      body: { email: `${testPrefix}-missing@example.com`, password: 'password123' },
    });

    assert.equal(wrongPass.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPass.data.error, unknownEmail.data.error);
  });

  it('GET /api/auth/me validates JWT presence, signature, and expiry', async () => {
    const valid = await request('/api/auth/me', { token: regularToken });
    assert.equal(valid.status, 200);
    assert.equal(valid.data.user.email, regularUserEmail);
    assert.equal(valid.data.user.role, 'USER');

    const missing = await request('/api/auth/me');
    assert.equal(missing.status, 401);

    const garbage = await request('/api/auth/me', { token: 'not.a.valid.jwt' });
    assert.equal(garbage.status, 401);

    const wrongSecret = jwt.sign({ sub: valid.data.user.id, role: 'ADMIN' }, 'wrong-secret-key', {
      expiresIn: '1h',
    });
    const forged = await request('/api/auth/me', { token: wrongSecret });
    assert.equal(forged.status, 401);

    const expired = jwt.sign({ sub: valid.data.user.id, role: 'USER' }, env.jwtSecret, {
      expiresIn: '-10s',
    });
    const expiredRes = await request('/api/auth/me', { token: expired });
    assert.equal(expiredRes.status, 401);
  });

  it('requireRole("ADMIN") blocks unauthenticated (401) and USER (403), allows ADMIN (200)', async () => {
    const unauth = await request('/__test/admin-only');
    assert.equal(unauth.status, 401);

    const asUser = await request('/__test/admin-only', { token: regularToken });
    assert.equal(asUser.status, 403);

    adminUserEmail = `${testPrefix}-admin@example.com`;
    createdEmails.push(adminUserEmail);

    const signupAdmin = await request('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Match Admin', email: adminUserEmail, password: 'adminpassword123' },
    });
    assert.equal(signupAdmin.status, 201);
    assert.equal(signupAdmin.data.user.role, 'USER');

    // Promote server-side in DB to verify DB-backed role enforcement (even using existing token!)
    await User.findByIdAndUpdate(signupAdmin.data.user.id, { role: 'ADMIN' });
    adminToken = signupAdmin.data.token;

    const asAdmin = await request('/__test/admin-only', { token: adminToken });
    assert.equal(asAdmin.status, 200);
    assert.deepEqual(asAdmin.data, { ok: true, role: 'ADMIN' });
  });
});
