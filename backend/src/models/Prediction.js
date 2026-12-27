import mongoose from 'mongoose';

export const ALLOWED_BUCKETS = Object.freeze(['0-5', '6-10', '11+']);
export const PREDICTION_STATUSES = Object.freeze(['OPEN', 'LOCKED', 'SCORED']);

const predictionSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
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
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    userName: {
      type: String,
      required: true,
      trim: true,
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
    bucket: {
      type: String,
      required: true,
      enum: ALLOWED_BUCKETS,
    },
    status: {
      type: String,
      required: true,
      enum: PREDICTION_STATUSES,
      default: 'OPEN',
    },
    actualRuns: {
      type: Number,
      default: null,
      min: 0,
    },
    points: {
      type: Number,
      default: null,
      min: 0,
    },
    isExact: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Enforces strictly one prediction per user per over per match cycle
predictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

// Supports fast locking and scoring queries when an over starts/completes
predictionSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, status: 1 });

// Supports fast leaderboard aggregation
predictionSchema.index({ matchId: 1, status: 1, userId: 1 });

export const Prediction = mongoose.model('Prediction', predictionSchema);
