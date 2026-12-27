import mongoose from 'mongoose';

const winProbabilitySnapshotSchema = new mongoose.Schema(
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
      min: 1,
    },
    seq: {
      type: Number,
      required: true,
      min: 0,
    },
    innings: {
      type: Number,
      required: true,
      enum: [1, 2],
    },
    overs: {
      type: String,
      required: true,
    },
    score: {
      type: String,
      required: true,
    },
    battingTeam: {
      type: String,
      required: true,
    },
    bowlingTeam: {
      type: String,
      required: true,
    },
    available: {
      type: Boolean,
      required: true,
    },
    status: {
      type: String,
      required: true,
    },
    unavailableReason: {
      type: String,
      default: null,
    },
    battingTeamProbability: {
      type: Number,
      default: null,
      min: 0,
      max: 100,
    },
    bowlingTeamProbability: {
      type: Number,
      default: null,
      min: 0,
      max: 100,
    },
    tieProbability: {
      type: Number,
      default: null,
      min: 0,
      max: 100,
    },
    outcomes: {
      type: {
        battingWin: Number,
        bowlingWin: Number,
        tie: Number,
      },
      default: null,
    },
    probabilityMode: {
      type: String,
      default: null,
    },
    target: {
      type: Number,
      default: null,
    },
    projectedScore: {
      type: Number,
      default: null,
    },
    explanation: {
      type: String,
      default: null,
    },
    explanationSource: {
      type: String,
      enum: ['fallback', 'gemini'],
      default: 'fallback',
    },
    explanationFactors: {
      type: [
        {
          label: String,
          value: String,
          impact: String,
        },
      ],
      default: [],
    },
    calculatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    versionKey: false,
  }
);

winProbabilitySnapshotSchema.index({ matchId: 1, cycle: 1, seq: 1 }, { unique: true });

export const WinProbabilitySnapshot = mongoose.model(
  'WinProbabilitySnapshot',
  winProbabilitySnapshotSchema
);
