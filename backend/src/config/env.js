import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const envPath = path.resolve(__dirname, '../../.env');

dotenv.config({ path: envPath });

const parsePositiveInt = (value, fallback, name) => {
  if (value === undefined || value === '') {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid positive integer for environment variable ${name}`);
  }
  return parsed;
};

const parseOrigins = (value) => {
  if (!value || !value.trim()) {
    return ['http://localhost:5173'];
  }
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const nodeEnv = process.env.NODE_ENV || 'development';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isDevelopment: nodeEnv === 'development',
  isTest: nodeEnv === 'test',
  port: parsePositiveInt(process.env.PORT, 5000, 'PORT'),
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  jwtSecret: (process.env.JWT_SECRET || '').trim(),
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN || '7d').trim(),
  corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
  rateLimitWindowMs: parsePositiveInt(
    process.env.RATE_LIMIT_WINDOW_MS,
    15 * 60 * 1000,
    'RATE_LIMIT_WINDOW_MS'
  ),
  rateLimitMax: parsePositiveInt(process.env.RATE_LIMIT_MAX, 200, 'RATE_LIMIT_MAX'),
  demoMatchId: (process.env.DEMO_MATCH_ID || 'demo').trim(),
  simulationIntervalMs: parsePositiveInt(
    process.env.SIMULATION_INTERVAL_MS,
    3000,
    'SIMULATION_INTERVAL_MS'
  ),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim(),
  geminiMaxRpm: parsePositiveInt(process.env.GEMINI_MAX_RPM, 8, 'GEMINI_MAX_RPM'),
  winProbSimulations: parsePositiveInt(
    process.env.WIN_PROB_SIMULATIONS,
    10000,
    'WIN_PROB_SIMULATIONS'
  ),
});

export function validateEnv({ requireDb = env.isProduction, requireJwt = env.isProduction } = {}) {
  const missing = [];
  const warnings = [];

  if (requireDb && !env.mongodbUri) {
    missing.push('MONGODB_URI');
  } else if (!env.mongodbUri) {
    warnings.push('MONGODB_URI is not set. Add it to backend/.env to connect to MongoDB Atlas.');
  }

  if (requireJwt && !env.jwtSecret) {
    missing.push('JWT_SECRET');
  } else if (!env.jwtSecret) {
    warnings.push('JWT_SECRET is not set. Required before enabling authentication in Phase 3.');
  }

  if (env.isProduction && env.jwtSecret && env.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long in production.');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return { warnings };
}
