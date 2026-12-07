import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Must be a valid UUID'),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
