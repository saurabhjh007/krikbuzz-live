import { env } from '../config/env.js';
import { Match } from '../models/Match.js';
import {
  ensureMatch,
  recordDelivery,
  startNewMatchCycle,
} from '../services/cricketEngine.js';
import { formatDeliveryResult } from '../utils/scoreCalculator.js';

const COMMENTARY_TEMPLATES = {
  0: [
    '{bowler} bowls a tight line, {batter} defends solidly to cover.',
    'Dot ball! Good length outside off, {batter} shoulders arms.',
    'Struck firmly toward mid-on, no run there.',
  ],
  1: [
    '{batter} nudges it into the gap for a quick single.',
    'Worked neatly to deep square leg for one.',
    'Driven down to long-off for a comfortable single.',
  ],
  2: [
    '{batter} places it nicely through extra cover for a couple.',
    'Good running between the wickets, they come back for two.',
  ],
  3: [
    'Superb timing into the deep pocket, they sprint back for three!',
  ],
  4: [
    'FOUR! {batter} leans into the drive and threads it past cover!',
    'FOUR! Short and wide, punished through point for a boundary!',
    'FOUR! Crisp flick off the pads races to the mid-wicket rope!',
  ],
  6: [
    'SIX! Launched cleanly over long-on by {batter}!',
    'SIX! Massive strike high into the stands off {bowler}!',
  ],
  wide: [
    'Wide ball! {bowler} drifts too far down the leg side.',
    'Called wide outside the tramline, extra run to the batting side.',
  ],
  'no-ball': [
    'No-ball! {bowler} oversteps the popping crease.',
  ],
  bye: [
    'Beats the batter and the keeper sneaks it through for {extras} bye(s).',
  ],
  'leg-bye': [
    'Deflects off the pad into the leg side for {extras} leg-bye(s).',
  ],
  wicket: [
    'WICKET! {batter} is {dismissal}! {bowler} strikes!',
    'OUT! Huge breakthrough as {batter} falls ({dismissal})!',
  ],
};

const pickRandom = (items, rng = Math.random) =>
  items[Math.floor(rng() * items.length)];

const buildCommentary = ({ batter, bowler, batRuns, extras, extraType, isWicket, dismissalType }, rng) => {
  if (isWicket) {
    const template = pickRandom(COMMENTARY_TEMPLATES.wicket, rng);
    return template
      .replaceAll('{batter}', batter)
      .replaceAll('{bowler}', bowler)
      .replaceAll('{dismissal}', dismissalType || 'out');
  }
  if (extraType && COMMENTARY_TEMPLATES[extraType]) {
    const template = pickRandom(COMMENTARY_TEMPLATES[extraType], rng);
    return template
      .replaceAll('{batter}', batter)
      .replaceAll('{bowler}', bowler)
      .replaceAll('{extras}', String(extras));
  }
  const key = batRuns >= 6 ? 6 : batRuns;
  const template = pickRandom(COMMENTARY_TEMPLATES[key] || COMMENTARY_TEMPLATES[0], rng);
  return template.replaceAll('{batter}', batter).replaceAll('{bowler}', bowler);
};

/**
 * Generates a coherent, realistic T20 delivery outcome based on weighted cricket probabilities.
 */
export function generateRealisticDelivery({ batter, bowler, rng = Math.random }) {
  const roll = rng();

  let batRuns = 0;
  let extras = 0;
  let extraType = null;
  let isWicket = false;
  let dismissalType = null;

  if (roll < 0.05) {
    // Wide delivery (illegal)
    extraType = 'wide';
    extras = rng() < 0.85 ? 1 : 2;
  } else if (roll < 0.07) {
    // No-ball (illegal), occasionally struck off the bat
    extraType = 'no-ball';
    extras = 1;
    const batRoll = rng();
    if (batRoll < 0.55) batRuns = 0;
    else if (batRoll < 0.8) batRuns = 1;
    else if (batRoll < 0.92) batRuns = 4;
    else batRuns = 6;
  } else if (roll < 0.09) {
    // Bye (legal)
    extraType = 'bye';
    extras = rng() < 0.8 ? 1 : 2;
  } else if (roll < 0.12) {
    // Leg-bye (legal)
    extraType = 'leg-bye';
    extras = rng() < 0.8 ? 1 : 2;
  } else if (roll < 0.17) {
    // Wicket (legal)
    isWicket = true;
    dismissalType = pickRandom(
      ['caught', 'bowled', 'lbw', 'caught-and-bowled', 'run-out', 'stumped'],
      rng
    );
  } else if (roll < 0.45) {
    batRuns = 0;
  } else if (roll < 0.76) {
    batRuns = 1;
  } else if (roll < 0.86) {
    batRuns = 2;
  } else if (roll < 0.88) {
    batRuns = 3;
  } else if (roll < 0.96) {
    batRuns = 4;
  } else {
    batRuns = 6;
  }

  const result = formatDeliveryResult({ batRuns, extras, extraType, isWicket });
  const commentary = buildCommentary(
    { batter, bowler, batRuns, extras, extraType, isWicket, dismissalType },
    rng
  );

  return {
    batter,
    bowler,
    batRuns,
    extras,
    extraType,
    isWicket,
    dismissalType,
    playerOut: isWicket ? batter : null,
    result,
    commentary,
  };
}

export class MatchSimulator {
  constructor({
    matchId = env.demoMatchId,
    intervalMs = Math.min(env.simulationIntervalMs, 3000),
    ensureMatchFn = ensureMatch,
    recordDeliveryFn = recordDelivery,
    startNewCycleFn = startNewMatchCycle,
    findMatchFn = (id) => Match.findOne({ matchId: id }),
    deliveryGenerator = generateRealisticDelivery,
    onError = (error) => console.error('[simulator] Persistence error:', error.message),
  } = {}) {
    this.matchId = matchId.trim().toLowerCase();
    this.intervalMs = Math.max(250, Math.min(intervalMs, 3000));
    this.ensureMatchFn = ensureMatchFn;
    this.recordDeliveryFn = recordDeliveryFn;
    this.startNewCycleFn = startNewCycleFn;
    this.findMatchFn = findMatchFn;
    this.deliveryGenerator = deliveryGenerator;
    this.onError = onError;

    this.timer = null;
    this.isRunning = false;
    this.inFlight = false;
    this.hasPersistenceFailure = false;
    this.lastError = null;
    this.lastTickAt = null;
  }

  getStatus() {
    return {
      matchId: this.matchId,
      isRunning: this.isRunning,
      inFlight: this.inFlight,
      intervalMs: this.intervalMs,
      hasPersistenceFailure: this.hasPersistenceFailure,
      lastError: this.lastError,
      lastTickAt: this.lastTickAt,
    };
  }

  /**
   * Starts the simulation loop. Prevents duplicate timers in the same process.
   */
  start() {
    if (this.isRunning || this.timer !== null) {
      return false;
    }

    this.isRunning = true;
    this.hasPersistenceFailure = false;
    this.lastError = null;

    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();

    return true;
  }

  stop() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;
  }

  async tick() {
    // Do not overlap ticks or continue automatically after a persistence failure
    if (this.inFlight || this.hasPersistenceFailure) {
      return null;
    }
    return this.stepOnce();
  }

  /**
   * Executes a single persisted delivery step (or starts a new match cycle if completed).
   * If persistence fails, halts the simulator loop immediately so no further deliveries are generated.
   */
  async stepOnce({ allowCycleReset = true } = {}) {
    if (this.inFlight) {
      return null;
    }

    this.inFlight = true;
    try {
      let match = await this.findMatchFn(this.matchId);
      if (!match) {
        match = await this.ensureMatchFn({ matchId: this.matchId });
      }

      if (match.status === 'COMPLETED') {
        if (!allowCycleReset) {
          return { match, ball: null, cycled: false };
        }
        match = await this.startNewCycleFn(this.matchId);
      }

      const simState = match.simulationState || {};
      const battingPlayers =
        match.currentInnings === 1 ? match.teams.teamA.players : match.teams.teamB.players;
      const bowlingPlayers =
        match.currentInnings === 1 ? match.teams.teamB.players : match.teams.teamA.players;

      const batter = simState.striker || battingPlayers[0];
      const bowler = simState.bowler || bowlingPlayers[bowlingPlayers.length - 1];

      const delivery = this.deliveryGenerator({ batter, bowler });
      const outcome = await this.recordDeliveryFn(this.matchId, delivery);

      this.hasPersistenceFailure = false;
      this.lastError = null;
      this.lastTickAt = new Date().toISOString();

      return outcome;
    } catch (error) {
      this.hasPersistenceFailure = true;
      this.lastError = error.message || 'Unknown persistence error';
      // Halt automatic delivery generation until the failure is resolved
      this.stop();
      this.onError(error);
      throw error;
    } finally {
      this.inFlight = false;
    }
  }
}

// Single process-wide simulator registry to prevent duplicate loops per matchId
const simulatorRegistry = new Map();

export function getOrCreateSimulator(matchId = env.demoMatchId, options = {}) {
  const normalizedId = matchId.trim().toLowerCase();
  if (!simulatorRegistry.has(normalizedId)) {
    simulatorRegistry.set(
      normalizedId,
      new MatchSimulator({ matchId: normalizedId, ...options })
    );
  }
  return simulatorRegistry.get(normalizedId);
}

export async function startDemoSimulator() {
  const match = await ensureMatch({ matchId: env.demoMatchId });
  const simulator = getOrCreateSimulator(match.matchId, {
    intervalMs: Math.min(env.simulationIntervalMs, 3000),
  });
  const started = simulator.start();
  if (started) {
    console.log(
      `[simulator] Started demo match "${match.matchId}" (${simulator.intervalMs}ms interval)`
    );
  }
  return simulator;
}

export function stopAllSimulators() {
  for (const simulator of simulatorRegistry.values()) {
    simulator.stop();
  }
}
