import bcrypt from 'bcryptjs';
import { signToken } from '../middleware/authMiddleware.js';
import { AppError } from '../middleware/errorMiddleware.js';
import { User } from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SALT_ROUNDS = 10;

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

export const signup = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body ?? {};

  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = normalizeEmail(email);

  if (cleanName.length < 2 || cleanName.length > 80) {
    throw new AppError('Name must be between 2 and 80 characters.', 400);
  }

  if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 254) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AppError('Password must be between 8 and 128 characters.', 400);
  }

  const existing = await User.findOne({ email: cleanEmail }).select('_id').lean();
  if (existing) {
    throw new AppError('An account with this email already exists.', 409);
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  // Never trust a role supplied by the client; new accounts always start as USER
  let user;
  try {
    user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: 'USER',
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError('An account with this email already exists.', 409);
    }
    throw error;
  }

  const safeUser = user.toSafeJSON();
  const token = signToken(safeUser);

  res.status(201).json({
    token,
    user: safeUser,
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body ?? {};

  const cleanEmail = normalizeEmail(email);

  if (!cleanEmail || typeof password !== 'string' || password.length === 0) {
    throw new AppError('Email and password are required.', 400);
  }

  const user = await User.findOne({ email: cleanEmail }).select('+passwordHash');
  const isPasswordValid = user ? await user.comparePassword(password) : false;

  if (!user || !isPasswordValid) {
    throw new AppError('Invalid email or password.', 401);
  }

  const safeUser = user.toSafeJSON();
  const token = signToken(safeUser);

  res.status(200).json({
    token,
    user: safeUser,
  });
});

export const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    user: req.user,
  });
});
