import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from './errorMiddleware.js';

const getJwtSecret = () => {
  if (!env.jwtSecret) {
    throw new AppError('Authentication is not configured on the server.', 500);
  }
  return env.jwtSecret;
};

export const signToken = (user) =>
  jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: env.jwtExpiresIn,
    }
  );

export const verifyToken = (token) =>
  jwt.verify(token, getJwtSecret(), {
    algorithms: ['HS256'],
  });

const extractBearerToken = (authHeader) => {
  if (typeof authHeader !== 'string') {
    return null;
  }
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
};

export const authenticate = asyncHandler(async (req, res, next) => {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    throw new AppError('Authentication required. Provide a valid Bearer token.', 401);
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch (error) {
    const message =
      error.name === 'TokenExpiredError' ? 'Token has expired.' : 'Invalid authentication token.';
    throw new AppError(message, 401);
  }

  if (!payload?.sub || typeof payload.sub !== 'string') {
    throw new AppError('Invalid authentication token.', 401);
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw new AppError('User associated with this token no longer exists.', 401);
  }

  // Always hydrate role and identity from the database, never from the client or stale claims
  req.user = user.toSafeJSON();
  next();
});
