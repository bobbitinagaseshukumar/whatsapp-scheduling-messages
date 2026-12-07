import { Router } from 'express';
import { handleGetHealth, handleGetReadiness } from '../controllers/health.controller';

export const healthRouter = Router();

healthRouter.get('/', handleGetHealth);
healthRouter.get('/ready', handleGetReadiness);
