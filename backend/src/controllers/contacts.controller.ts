import type { NextFunction, Request, Response } from 'express';
import { defaultContactsService, type ContactsService } from '../services/contacts.service';
import { getRequestMeta } from '../utils/cookies';
import type {
  ArchiveContactBody,
  AssignContactTagsBody,
  CheckRecipientEligibilityBody,
  CreateContactBody,
  ImportContactsBody,
  ListArchivedContactsQuery,
  ListConsentEventsQuery,
  ListContactsQuery,
  OptInConsentBody,
  OptOutConsentBody,
  TagBody,
  UpdateContactBody,
} from '../validators/contacts.validator';

export function createContactsController(
  contactsService: ContactsService = defaultContactsService,
) {
  return {
    listContacts: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListContactsQuery;
        const result = await contactsService.listContacts(req.actor!.userId, query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    listArchivedContacts: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = req.query as unknown as ListArchivedContactsQuery;
        const result = await contactsService.listArchivedContacts(req.actor!.userId, query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    getContactDetails: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await contactsService.getContactDetails(
          req.actor!.userId,
          req.params.contactId,
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    createContact: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contact = await contactsService.createContact(
          req.actor!.userId,
          req.body as CreateContactBody,
          getRequestMeta(req),
        );
        res.status(201).json({ success: true, data: { contact } });
      } catch (error) {
        next(error);
      }
    },

    updateContact: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contact = await contactsService.updateContact(
          req.actor!.userId,
          req.params.contactId,
          req.body as UpdateContactBody,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { contact } });
      } catch (error) {
        next(error);
      }
    },

    archiveContact: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = (req.body ?? {}) as ArchiveContactBody;
        const result = await contactsService.archiveContact(
          req.actor!.userId,
          req.params.contactId,
          body,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    restoreContact: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await contactsService.restoreContact(
          req.actor!.userId,
          req.params.contactId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    importCsv: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const job = await contactsService.importCsvContacts(
          req.actor!.userId,
          req.body as ImportContactsBody,
          getRequestMeta(req),
        );
        res.status(201).json({ success: true, data: { importJob: job } });
      } catch (error) {
        next(error);
      }
    },

    getImportJob: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const job = await contactsService.getImportJob(req.actor!.userId, req.params.jobId);
        res.status(200).json({ success: true, data: { importJob: job } });
      } catch (error) {
        next(error);
      }
    },

    downloadImportErrorsCsv: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const report = await contactsService.buildImportErrorCsvReport(
          req.actor!.userId,
          req.params.jobId,
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${report.fileName}"`);
        res.status(200).send(report.csvText);
      } catch (error) {
        next(error);
      }
    },

    listTags: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const tags = await contactsService.listTags(req.actor!.userId);
        res.status(200).json({ success: true, data: { tags } });
      } catch (error) {
        next(error);
      }
    },

    createTag: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const tag = await contactsService.createTag(
          req.actor!.userId,
          (req.body as TagBody).name,
          getRequestMeta(req),
        );
        res.status(201).json({ success: true, data: { tag } });
      } catch (error) {
        next(error);
      }
    },

    renameTag: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const tag = await contactsService.renameTag(
          req.actor!.userId,
          req.params.tagId,
          (req.body as TagBody).name,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { tag } });
      } catch (error) {
        next(error);
      }
    },

    deleteTag: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await contactsService.deleteTag(
          req.actor!.userId,
          req.params.tagId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    assignTags: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contact = await contactsService.assignTags(
          req.actor!.userId,
          req.params.contactId,
          req.body as AssignContactTagsBody,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { contact } });
      } catch (error) {
        next(error);
      }
    },

    removeTag: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contact = await contactsService.removeTag(
          req.actor!.userId,
          req.params.contactId,
          req.params.tagId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { contact } });
      } catch (error) {
        next(error);
      }
    },

    recordOptIn: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contact = await contactsService.recordOptInConsent(
          req.actor!.userId,
          req.params.contactId,
          req.body as OptInConsentBody,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { contact } });
      } catch (error) {
        next(error);
      }
    },

    recordOptOut: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contact = await contactsService.recordOptOutConsent(
          req.actor!.userId,
          req.params.contactId,
          req.body as OptOutConsentBody,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { contact } });
      } catch (error) {
        next(error);
      }
    },

    getConsentHistory: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const events = await contactsService.getConsentHistory(
          req.actor!.userId,
          req.params.contactId,
        );
        res.status(200).json({ success: true, data: { events } });
      } catch (error) {
        next(error);
      }
    },

    listConsentEvents: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListConsentEventsQuery;
        const events = await contactsService.listUserConsentEvents(req.actor!.userId, query);
        res.status(200).json({ success: true, data: { events } });
      } catch (error) {
        next(error);
      }
    },

    checkEligibility: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = req.body as CheckRecipientEligibilityBody;
        const outcome = await contactsService.validateRecipientsForScheduling(
          req.actor!.userId,
          body.contactIds,
          { requireExplicitOptIn: body.requireExplicitOptIn },
        );
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },
  };
}
