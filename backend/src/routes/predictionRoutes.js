import { Router } from 'express';
import {
  createPrediction,
  getMatchLeaderboard,
  listMyPredictions,
} from '../controllers/predictionController.js';
import { authenticate } from '../middleware/authMiddleware.js';

const router = Router();

router.post('/:id/predictions', authenticate, createPrediction);
router.get('/:id/predictions/me', authenticate, listMyPredictions);
router.get('/:id/leaderboard', getMatchLeaderboard);

export default router;
