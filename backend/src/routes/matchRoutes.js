import { Router } from 'express';
import {
  getMatchBalls,
  getMatchWinProbability,
  listMatches,
  triggerSimulation,
} from '../controllers/matchController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/roleMiddleware.js';

const router = Router();

router.get('/', listMatches);
router.get('/:id/balls', getMatchBalls);
router.get('/:id/win-probability', getMatchWinProbability);
router.post('/:id/simulate', authenticate, requireRole('ADMIN'), triggerSimulation);

export default router;
