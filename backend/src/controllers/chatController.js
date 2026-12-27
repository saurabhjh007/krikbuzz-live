import { AppError } from '../middleware/errorMiddleware.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { Match } from '../models/Match.js';
import { moderateChatMessage } from '../services/chatModerationService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { connectionManager } from '../websocket/connectionManager.js';

const MATCH_ID_REGEX = /^[a-z0-9][a-z0-9-_]{0,63}$/;
const CHAT_RATE_LIMIT_MAX = 5;
const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

// Sliding-window rate limiter per authenticated user (max 5 messages / 10 seconds)
const userMessageTimestamps = new Map();

const checkChatRateLimit = (userId) => {
  const now = Date.now();
  const windowStart = now - CHAT_RATE_LIMIT_WINDOW_MS;
  const timestamps = (userMessageTimestamps.get(userId) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= CHAT_RATE_LIMIT_MAX) {
    userMessageTimestamps.set(userId, timestamps);
    return false;
  }

  timestamps.push(now);
  userMessageTimestamps.set(userId, timestamps);
  return true;
};

const validateMatchId = (rawId) => {
  const matchId = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
  if (!MATCH_ID_REGEX.test(matchId)) {
    throw new AppError('Invalid match ID.', 400);
  }
  return matchId;
};

export const postChatMessage = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const rawText = req.body?.text;
  const text = typeof rawText === 'string' ? rawText.trim() : '';

  if (!text) {
    throw new AppError('Message text is required.', 400);
  }
  if (text.length > 500) {
    throw new AppError('Message must not exceed 500 characters.', 400);
  }

  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  // Enforce 5 messages per 10 seconds per user regardless of environment
  if (!checkChatRateLimit(req.user.id)) {
    throw new AppError('Rate limit exceeded: maximum 5 messages per 10 seconds.', 429);
  }

  const moderation = await moderateChatMessage(text);
  if (!moderation.allowed) {
    throw new AppError(moderation.reason || 'Message rejected by moderation.', 422);
  }

  const saved = await ChatMessage.create({
    matchId,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    text,
    moderationProvider: moderation.provider,
  });

  const message = {
    id: saved._id.toString(),
    matchId: saved.matchId,
    userId: saved.userId.toString(),
    userName: saved.userName,
    userRole: saved.userRole,
    text: saved.text,
    createdAt: saved.createdAt,
  };

  connectionManager.broadcastEvent(matchId, {
    type: 'chat',
    message,
  });

  res.status(201).json({ message });
});

export const getChatMessages = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const docs = await ChatMessage.find({ matchId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const messages = docs.reverse().map((doc) => ({
    id: doc._id.toString(),
    matchId: doc.matchId,
    userId: doc.userId.toString(),
    userName: doc.userName,
    userRole: doc.userRole,
    text: doc.text,
    createdAt: doc.createdAt,
  }));

  res.status(200).json({ messages });
});
