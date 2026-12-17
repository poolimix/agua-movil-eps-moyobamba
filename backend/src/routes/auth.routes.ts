import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { verifyToken } from '../middleware/auth.middleware';

const router = Router();

router.post('/google', authController.googleAuth);
router.post('/apple', authController.appleAuth);
router.post('/oauth', authController.oAuthUnified);
router.get('/me', verifyToken, authController.getMe);

export default router;
