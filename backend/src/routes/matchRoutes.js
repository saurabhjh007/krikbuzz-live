import { Router } from 'express';
import {
  getMatchBalls,
  listMatches,
  triggerSimulation,
} from '../controllers/matchController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/roleMiddleware.js';

const router = Router();

router.get('/', listMatches);
router.get('/:id/balls', getMatchBalls);
router.post('/:id/simulate', authenticate, requireRole('ADMIN'), triggerSimulation);

export default router;
