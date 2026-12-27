import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, uppercase: true },
    players: {
      type: [String],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length === 11,
        message: 'Each team must have exactly 11 players',
      },
    },
  },
  { _id: false }
);

const extrasSchema = new mongoose.Schema(
  {
    wides: { type: Number, default: 0, min: 0 },
    noBalls: { type: Number, default: 0, min: 0 },
    byes: { type: Number, default: 0, min: 0 },
    legByes: { type: Number, default: 0, min: 0 },
    penalties: { type: Number, default: 0, min: 0 },
    total: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const inningsScoreSchema = new mongoose.Schema(
  {
    innings: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0, max: 10 },
    legalBalls: { type: Number, default: 0, min: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0, min: 0 },
    extras: { type: extrasSchema, default: () => ({}) },
    isComplete: { type: Boolean, default: false },
  },
  { _id: false }
);

const simulationStateSchema = new mongoose.Schema(
  {
    striker: { type: String, default: null },
    nonStriker: { type: String, default: null },
    bowler: { type: String, default: null },
    strikerIndex: { type: Number, default: 0, min: 0 },
    nonStrikerIndex: { type: Number, default: 1, min: 0 },
    nextBatterIndex: { type: Number, default: 2, min: 0 },
    bowlerIndex: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

export const MATCH_STATUSES = Object.freeze(['SCHEDULED', 'LIVE', 'INNINGS_BREAK', 'COMPLETED']);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: [true, 'matchId is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [64, 'matchId must not exceed 64 characters'],
      match: [/^[a-z0-9][a-z0-9-_]*$/, 'Invalid matchId format'],
    },
    title: {
      type: String,
      required: [true, 'Match title is required'],
      trim: true,
    },
    format: {
      type: String,
      enum: ['T20', 'ODI', 'TEST'],
      default: 'T20',
    },
    oversLimit: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
      default: 20,
    },
    teams: {
      teamA: { type: teamSchema, required: true },
      teamB: { type: teamSchema, required: true },
    },
    status: {
      type: String,
      enum: MATCH_STATUSES,
      default: 'LIVE',
      index: true,
    },
    cycle: {
      type: Number,
      default: 1,
      min: 1,
    },
    currentInnings: {
      type: Number,
      enum: [1, 2],
      default: 1,
    },
    battingTeam: {
      type: String,
      required: true,
      trim: true,
    },
    bowlingTeam: {
      type: String,
      required: true,
      trim: true,
    },
    runs: {
      type: Number,
      default: 0,
      min: 0,
    },
    wickets: {
      type: Number,
      default: 0,
      min: 0,
      max: 10,
    },
    legalBalls: {
      type: Number,
      default: 0,
      min: 0,
    },
    overs: {
      type: String,
      default: '0.0',
    },
    runRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    target: {
      type: Number,
      default: null,
      min: 1,
    },
    requiredRunRate: {
      type: Number,
      default: null,
      min: 0,
    },
    extras: {
      type: extrasSchema,
      default: () => ({}),
    },
    inningsScores: {
      type: [inningsScoreSchema],
      default: [],
    },
    // Persistent, atomically incremented sequence counter for deliveries (never in-memory)
    lastSeq: {
      type: Number,
      default: 0,
      min: 0,
    },
    result: {
      type: String,
      default: null,
    },
    simulationState: {
      type: simulationStateSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

matchSchema.index({ updatedAt: -1 });

export const Match = mongoose.model('Match', matchSchema);
