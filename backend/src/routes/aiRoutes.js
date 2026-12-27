import { Router } from 'express';
import {
  askMatchQuestion,
  getMatchDetails,
  getMatchSummary,
} from '../controllers/aiController.js';

const router = Router();

router.post('/:id/ask', askMatchQuestion);
router.get('/:id/details', getMatchDetails);
router.get('/:id/summary', getMatchSummary);

export default router;
