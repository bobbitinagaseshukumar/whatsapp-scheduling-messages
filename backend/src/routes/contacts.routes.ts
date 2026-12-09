import { Router } from 'express';
import { createContactsController } from '../controllers/contacts.controller';
import { requireApprovedAccount, requireAuth } from '../middleware/authMiddleware';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import { defaultContactsService, type ContactsService } from '../services/contacts.service';
import {
  archiveContactBodySchema,
  assignContactTagsBodySchema,
  checkRecipientEligibilityBodySchema,
  contactAndTagParamSchema,
  contactIdParamSchema,
  createContactBodySchema,
  importContactsBodySchema,
  importJobIdParamSchema,
  listArchivedContactsQuerySchema,
  listConsentEventsQuerySchema,
  listContactsQuerySchema,
  optInConsentBodySchema,
  optOutConsentBodySchema,
  tagBodySchema,
  tagIdParamSchema,
  updateContactBodySchema,
} from '../validators/contacts.validator';

export function createContactsRouter(deps?: {
  contactsService?: ContactsService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const contactsService = deps?.contactsService ?? defaultContactsService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createContactsController(contactsService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const importLimiter = createApiRateLimiter(15);
  const mutationLimiter = createApiRateLimiter(60);

  router.use(requireAuth, requireApprovedAccount);

  // Static subpaths MUST precede /:contactId routes
  router.get('/tags', controller.listTags);
  router.post(
    '/tags',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ body: tagBodySchema }),
    controller.createTag,
  );
  router.patch(
    '/tags/:tagId',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: tagIdParamSchema, body: tagBodySchema }),
    controller.renameTag,
  );
  router.delete(
    '/tags/:tagId',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: tagIdParamSchema }),
    controller.deleteTag,
  );

  router.post(
    '/import',
    importLimiter,
    csrfMiddleware,
    validateRequest({ body: importContactsBodySchema }),
    controller.importCsv,
  );
  router.get(
    '/import-jobs/:jobId',
    validateRequest({ params: importJobIdParamSchema }),
    controller.getImportJob,
  );
  router.get(
    '/import-jobs/:jobId/errors.csv',
    validateRequest({ params: importJobIdParamSchema }),
    controller.downloadImportErrorsCsv,
  );

  router.post(
    '/eligibility-check',
    csrfMiddleware,
    validateRequest({ body: checkRecipientEligibilityBodySchema }),
    controller.checkEligibility,
  );

  router.get(
    '/consent-events',
    validateRequest({ query: listConsentEventsQuerySchema }),
    controller.listConsentEvents,
  );

  // Contacts CRUD, reversible archiving, tag assignment, and explicit WhatsApp consent workflows
  router.get(
    '/archived',
    validateRequest({ query: listArchivedContactsQuerySchema }),
    controller.listArchivedContacts,
  );
  router.get('/', validateRequest({ query: listContactsQuerySchema }), controller.listContacts);
  router.post(
    '/',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ body: createContactBodySchema }),
    controller.createContact,
  );

  router.get(
    '/:contactId',
    validateRequest({ params: contactIdParamSchema }),
    controller.getContactDetails,
  );
  router.patch(
    '/:contactId',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactIdParamSchema, body: updateContactBodySchema }),
    controller.updateContact,
  );
  router.post(
    '/:contactId/archive',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactIdParamSchema, body: archiveContactBodySchema }),
    controller.archiveContact,
  );
  router.post(
    '/:contactId/restore',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactIdParamSchema }),
    controller.restoreContact,
  );

  router.post(
    '/:contactId/tags',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactIdParamSchema, body: assignContactTagsBodySchema }),
    controller.assignTags,
  );
  router.delete(
    '/:contactId/tags/:tagId',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactAndTagParamSchema }),
    controller.removeTag,
  );

  router.post(
    '/:contactId/consent/opt-in',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactIdParamSchema, body: optInConsentBodySchema }),
    controller.recordOptIn,
  );
  router.post(
    '/:contactId/consent/opt-out',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: contactIdParamSchema, body: optOutConsentBodySchema }),
    controller.recordOptOut,
  );
  router.get(
    '/:contactId/consent-history',
    validateRequest({ params: contactIdParamSchema }),
    controller.getConsentHistory,
  );

  return router;
}

export const contactsRouter = createContactsRouter();
