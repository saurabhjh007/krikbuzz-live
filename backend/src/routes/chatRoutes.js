import { Router } from 'express';
import { getChatMessages, postChatMessage } from '../controllers/chatController.js';
import { authenticate } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/:id/chat', getChatMessages);
router.post('/:id/chat', authenticate, postChatMessage);

export default router;
