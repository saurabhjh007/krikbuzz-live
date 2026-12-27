import mongoose from 'mongoose';

export const EXTRA_TYPES = Object.freeze([null, 'wide', 'no-ball', 'bye', 'leg-bye', 'penalty']);
export const DISMISSAL_TYPES = Object.freeze([
  null,
  'bowled',
  'caught',
  'lbw',
  'run-out',
  'stumped',
  'hit-wicket',
  'caught-and-bowled',
]);

const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: [true, 'matchId is required'],
      lowercase: true,
      trim: true,
      maxlength: 64,
    },
    cycle: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    seq: {
      type: Number,
      required: [true, 'Sequence number is required'],
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'seq must be an integer',
      },
    },
    innings: {
      type: Number,
      required: true,
      enum: [1, 2],
    },
    over: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'over must be an integer',
      },
    },
    ball: {
      type: Number,
      required: true,
      min: 1,
      max: 6,
      validate: {
        validator: Number.isInteger,
        message: 'ball must be an integer between 1 and 6',
      },
    },
    batter: {
      type: String,
      required: true,
      trim: true,
    },
    bowler: {
      type: String,
      required: true,
      trim: true,
    },
    batRuns: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 6,
      validate: {
        validator: Number.isInteger,
        message: 'batRuns must be an integer',
      },
    },
    extras: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'extras must be an integer',
      },
    },
    extraType: {
      type: String,
      enum: EXTRA_TYPES,
      default: null,
    },
    runs: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'runs must be an integer',
      },
    },
    isWicket: {
      type: Boolean,
      required: true,
      default: false,
    },
    dismissalType: {
      type: String,
      enum: DISMISSAL_TYPES,
      default: null,
    },
    playerOut: {
      type: String,
      default: null,
      trim: true,
    },
    isLegalDelivery: {
      type: Boolean,
      required: true,
    },
    result: {
      type: String,
      required: true,
      trim: true,
    },
    commentary: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

// Guarantees unique, strictly ordered sequence numbers per match at the database level
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

// Supports fast innings/over queries for scoreboard reconstruction, predictions, and AI Q&A
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 });

export const Ball = mongoose.model('Ball', ballSchema);
