import type { NextFunction, Request, Response } from 'express';
import { defaultWhatsAppService, type WhatsAppService } from '../services/whatsapp.service';
import { getRequestMeta } from '../utils/cookies';
import type { CompleteWhatsAppConnectionBody } from '../validators/whatsapp.validator';

export function createWhatsAppController(
  whatsappService: WhatsAppService = defaultWhatsAppService,
) {
  return {
    getConnectionState: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const state = await whatsappService.getConnectionState(req.actor!.userId);
        res.status(200).json({ success: true, data: state });
      } catch (error) {
        next(error);
      }
    },

    initiateConnection: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await whatsappService.initiateConnection(
          req.actor!.userId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    completeConnection: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const connection = await whatsappService.completeConnection(
          req.actor!.userId,
          req.body as CompleteWhatsAppConnectionBody,
          getRequestMeta(req),
        );
        res.status(201).json({ success: true, data: { connection } });
      } catch (error) {
        next(error);
      }
    },

    refreshConnectionStatus: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const connection = await whatsappService.refreshConnectionStatus(
          req.actor!.userId,
          req.params.connectionId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { connection } });
      } catch (error) {
        next(error);
      }
    },

    disconnectConnection: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const result = await whatsappService.disconnectConnection(
          req.actor!.userId,
          req.params.connectionId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },
  };
}
