import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import { authService } from '../src/services/authService';
import { contactsService } from '../src/services/contactsService';
import { messagesService } from '../src/services/messagesService';
import type { SafeScheduledMessageItem } from '../src/types/messages';

vi.mock('../src/services/authService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/authService')>();
  return {
    ...actual,
    authService: {
      register: vi.fn(),
      verifyEmail: vi.fn(),
      resendVerification: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      getMe: vi.fn(),
      getAccountStatus: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
    },
  };
});

vi.mock('../src/services/contactsService', () => ({
  contactsService: {
    listContacts: vi.fn(),
    listArchivedContacts: vi.fn(),
    listTags: vi.fn(),
    getContactDetails: vi.fn(),
    createContact: vi.fn(),
    updateContact: vi.fn(),
    archiveContact: vi.fn(),
    restoreContact: vi.fn(),
    importCsv: vi.fn(),
    getImportJob: vi.fn(),
    downloadImportErrorsCsv: vi.fn(),
    createTag: vi.fn(),
    renameTag: vi.fn(),
    deleteTag: vi.fn(),
    assignTags: vi.fn(),
    removeTag: vi.fn(),
    recordOptIn: vi.fn(),
    recordOptOut: vi.fn(),
    getConsentHistory: vi.fn(),
  },
}));

vi.mock('../src/services/messagesService', () => ({
  messagesService: {
    listTemplates: vi.fn(),
    syncTemplates: vi.fn(),
    checkEligibility: vi.fn(),
    saveDraft: vi.fn(),
    scheduleMessage: vi.fn(),
    listMessages: vi.fn(),
    listArchived: vi.fn(),
    restoreArchived: vi.fn(),
    getMessageDetails: vi.fn(),
    editMessage: vi.fn(),
    archiveDraft: vi.fn(),
    cancelMessage: vi.fn(),
    retryMessage: vi.fn(),
  },
}));

const mockedAuth = vi.mocked(authService);
const mockedContacts = vi.mocked(contactsService);
const mockedMessages = vi.mocked(messagesService);

function mockApprovedSession() {
  mockedAuth.getMe.mockResolvedValue({
    authenticated: true,
    user: {
      id: 'user-msg-1',
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      role: 'USER',
      accountStatus: 'APPROVED',
      emailVerified: true,
    },
    csrfToken: 'csrf-msg-token',
  });
}

const SAMPLE_SCHEDULED_ITEM: SafeScheduledMessageItem = {
  kind: 'MESSAGE',
  id: 'sched-msg-1',
  campaignId: 'camp-1',
  campaignTitle: 'Order Reminders',
  contactId: 'contact-optin',
  recipientName: 'Priya Sharma',
  recipientPhoneE164: '+919876543210',
  messageType: 'TEMPLATE',
  renderedBody: 'Hi Priya, your order #102 is confirmed 👋',
  templateId: 'tpl-1',
  templateName: 'order_confirmed',
  templateLanguage: 'en_US',
  templateVariables: ['Priya', '#102'],
  status: 'SCHEDULED',
  scheduledForUtc: '2026-12-20T09:00:00.000Z',
  timezone: 'Asia/Kolkata',
  retryCount: 0,
  maxRetries: 3,
  canRetry: false,
  canEdit: true,
  canCancel: true,
  metaMessageId: null,
  failureCode: null,
  failureReason: null,
  sentAt: null,
  deliveredAt: null,
  readAt: null,
  failedAt: null,
  cancelledAt: null,
  createdAt: '2026-12-07T08:00:00.000Z',
  updatedAt: '2026-12-07T08:00:00.000Z',
};

describe('WhatsApp Message Composer & Scheduling UI (Prompt 08/10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApprovedSession();

    mockedContacts.listTags.mockResolvedValue({
      tags: [{ id: 'tag-vip', name: 'VIP Clients', contactCount: 1 }],
    });
    mockedContacts.listContacts.mockResolvedValue({
      items: [
        {
          id: 'contact-optin',
          fullName: 'Priya Sharma',
          countryCode: '+91',
          phoneNumber: '9876543210',
          phoneE164: '+919876543210',
          email: null,
          company: 'Priya Exports',
          notes: null,
          validationStatus: 'VALID',
          validationError: null,
          consentStatus: 'OPTED_IN',
          consentSource: 'Web Form',
          consentNote: null,
          consentRecordedAt: '2026-12-01T10:00:00.000Z',
          optOutAt: null,
          optOutReason: null,
          isActive: true,
          tags: [{ id: 'tag-vip', name: 'VIP Clients' }],
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
        {
          id: 'contact-optout',
          fullName: 'Rohan OptOut',
          countryCode: '+91',
          phoneNumber: '9876543219',
          phoneE164: '+919876543219',
          email: null,
          company: null,
          notes: null,
          validationStatus: 'VALID',
          validationError: null,
          consentStatus: 'OPTED_OUT',
          consentSource: 'STOP',
          consentNote: null,
          consentRecordedAt: null,
          optOutAt: '2026-12-02T10:00:00.000Z',
          optOutReason: 'STOP reply',
          isActive: true,
          tags: [],
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      totalCount: 2,
      page: 1,
      pageSize: 100,
      totalPages: 1,
      stats: {
        totalContacts: 2,
        validContacts: 2,
        invalidContacts: 0,
        optedInContacts: 1,
        optedOutContacts: 1,
        unknownConsentContacts: 0,
      },
    });

    mockedMessages.listTemplates.mockResolvedValue({
      connectionReady: true,
      connectionIssue: null,
      templates: [
        {
          id: 'tpl-1',
          metaTemplateId: 'meta-tpl-1',
          name: 'order_confirmed',
          language: 'en_US',
          category: 'UTILITY',
          status: 'APPROVED',
          bodyText: 'Hi {{1}}, your order {{2}} is confirmed',
          variableCount: 2,
          lastSyncedAt: '2026-12-07T08:00:00.000Z',
        },
      ],
    });

    mockedMessages.checkEligibility.mockImplementation(async (params) => {
      const hasOptIn = params.contactIds.includes('contact-optin');
      const hasOptOut = params.contactIds.includes('contact-optout');
      return {
        connectionReady: true,
        connectionSummary: {
          status: 'CONNECTED',
          displayPhoneNumber: '+91 98765 00001',
          businessDisplayName: 'Acme Store',
        },
        connectionIssue: null,
        templateReady: true,
        templateIssue: null,
        messageType: params.messageType,
        eligibleRecipients: hasOptIn
          ? [
              {
                contactId: 'contact-optin',
                fullName: 'Priya Sharma',
                phoneE164: '+919876543210',
                tags: [{ id: 'tag-vip', name: 'VIP Clients' }],
                consentStatus: 'OPTED_IN',
                within24hWindow: true,
              },
            ]
          : [],
        ineligibleRecipients: hasOptOut
          ? [
              {
                contactId: 'contact-optout',
                fullName: 'Rohan OptOut',
                phoneE164: '+919876543219',
                code: 'OPTED_OUT',
                reason: 'Contact explicitly opted out of WhatsApp messaging.',
              },
            ]
          : [],
        summary: {
          requestedCount: (hasOptIn ? 1 : 0) + (hasOptOut ? 1 : 0),
          eligibleCount: hasOptIn ? 1 : 0,
          ineligibleCount: hasOptOut ? 1 : 0,
        },
      };
    });

    mockedMessages.listMessages.mockImplementation(async ({ view }) => {
      if (view === 'SCHEDULED') {
        return {
          items: [SAMPLE_SCHEDULED_ITEM],
          totalCount: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
          counts: { draftsCount: 1, scheduledCount: 1, sentCount: 1, failedCount: 1 },
        };
      }
      if (view === 'FAILED') {
        return {
          items: [
            {
              ...SAMPLE_SCHEDULED_ITEM,
              id: 'fail-msg-1',
              status: 'FAILED',
              canEdit: false,
              canCancel: false,
              canRetry: true,
              retryCount: 1,
              maxRetries: 3,
              failureCode: 'META_RATE_LIMITED',
              failureReason: 'Meta Cloud API temporary rate limit exceeded.',
            },
          ],
          totalCount: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
          counts: { draftsCount: 1, scheduledCount: 1, sentCount: 1, failedCount: 1 },
        };
      }
      if (view === 'SENT') {
        return {
          items: [
            {
              ...SAMPLE_SCHEDULED_ITEM,
              id: 'sent-msg-1',
              status: 'DELIVERED',
              canEdit: false,
              canCancel: false,
              canRetry: false,
              sentAt: '2026-12-07T08:05:00.000Z',
              deliveredAt: '2026-12-07T08:05:12.000Z',
            },
          ],
          totalCount: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
          counts: { draftsCount: 1, scheduledCount: 1, sentCount: 1, failedCount: 1 },
        };
      }
      return {
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        counts: { draftsCount: 1, scheduledCount: 1, sentCount: 1, failedCount: 1 },
      };
    });

    mockedMessages.getMessageDetails.mockResolvedValue({
      item: {
        ...SAMPLE_SCHEDULED_ITEM,
        id: 'sent-msg-1',
        status: 'DELIVERED',
        metaMessageId: 'wamid.sent.1',
        canEdit: false,
        canCancel: false,
        canRetry: false,
        sentAt: '2026-12-07T08:05:00.000Z',
        deliveredAt: '2026-12-07T08:05:12.000Z',
        deliveryAttempts: [
          {
            id: 'att-1',
            attemptNumber: 1,
            workerId: 'worker-cloud-1',
            outcome: 'ACCEPTED_BY_META',
            httpStatus: 200,
            metaMessageId: 'wamid.sent.1',
            errorCode: null,
            errorMessage: null,
            attemptedAt: '2026-12-07T08:05:00.000Z',
          },
        ],
        statusHistory: [
          {
            id: 'hist-1',
            previousStatus: null,
            newStatus: 'SCHEDULED',
            changeSource: 'SCHEDULED',
            metaMessageId: null,
            failureCode: null,
            failureReason: null,
            previousBody: null,
            newBody: SAMPLE_SCHEDULED_ITEM.renderedBody,
            previousScheduledForUtc: null,
            newScheduledForUtc: '2026-12-20T09:00:00.000Z',
            createdAt: '2026-12-07T08:00:00.000Z',
          },
          {
            id: 'hist-2',
            previousStatus: 'PROCESSING',
            newStatus: 'SENT',
            changeSource: 'WORKER_SEND',
            metaMessageId: 'wamid.sent.1',
            failureCode: null,
            failureReason: null,
            previousBody: null,
            newBody: null,
            previousScheduledForUtc: null,
            newScheduledForUtc: null,
            createdAt: '2026-12-07T08:05:00.000Z',
          },
        ],
      },
    });
  });

  it('supports recipient selection, tag filtering, explicit ineligible warning, live WhatsApp preview, and scheduling with Asia/Kolkata default', async () => {
    const user = userEvent.setup();
    mockedMessages.scheduleMessage.mockResolvedValue({
      campaign: {
        kind: 'DRAFT',
        id: 'camp-new',
        title: 'VIP Order',
        messageType: 'TEMPLATE',
        messageBody: 'Hi Priya, your order #505 is confirmed',
        templateId: 'tpl-1',
        templateName: 'order_confirmed',
        templateLanguage: 'en_US',
        templateVariables: ['Priya', '#505'],
        selectedTagIds: ['tag-vip'],
        targetContactIds: ['contact-optin'],
        scheduleMode: 'LATER',
        scheduledForUtc: '2026-12-20T09:00:00.000Z',
        timezone: 'Asia/Kolkata',
        totalRecipients: 1,
        status: 'SCHEDULED',
        createdAt: '2026-12-07T08:00:00.000Z',
        updatedAt: '2026-12-07T08:00:00.000Z',
      },
      scheduledMessages: [SAMPLE_SCHEDULED_ITEM],
      excludedIneligibleRecipients: [],
    });

    window.history.pushState({}, '', '/dashboard/messages');
    render(<App />);

    expect(
      await screen.findByText('1. Recipient Selection', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Timezone')).toHaveValue('Asia/Kolkata');

    // Select ineligible opted-out contact -> explicitly warns
    await user.click(await screen.findByLabelText('Select Rohan OptOut'));
    expect(await screen.findByText(/Ineligible Recipients Excluded \(1\)/i)).toBeInTheDocument();
    expect(
      screen.getByText('Contact explicitly opted out of WhatsApp messaging.'),
    ).toBeInTheDocument();

    // Select via VIP Clients tag + select template + fill variables
    await user.click(screen.getByRole('button', { name: /VIP Clients/i }));
    expect(await screen.findByText('1 Eligible')).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText('Approved Meta Template'), 'tpl-1');
    await user.type(screen.getByLabelText('Variable {{1}}'), 'Priya');
    await user.type(screen.getByLabelText('Variable {{2}}'), '#505');

    // Live WhatsApp preview renders substituted body
    expect(await screen.findByText('Hi Priya, your order #505 is confirmed')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Schedule Message' }));
    await waitFor(() => {
      expect(mockedMessages.scheduleMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          messageType: 'TEMPLATE',
          templateId: 'tpl-1',
          templateVariables: ['Priya', '#505'],
          contactIds: ['contact-optin'],
          timezone: 'Asia/Kolkata',
        }),
        'csrf-msg-token',
      );
    });
  });

  it('displays scheduled edit/cancel, sent delivery status, and failed message retry workflows', async () => {
    const user = userEvent.setup();
    mockedMessages.editMessage.mockResolvedValue({ item: SAMPLE_SCHEDULED_ITEM });
    mockedMessages.cancelMessage.mockResolvedValue({
      message: { ...SAMPLE_SCHEDULED_ITEM, status: 'CANCELLED', canCancel: false, canEdit: false },
    });
    mockedMessages.retryMessage.mockResolvedValue({
      message: { ...SAMPLE_SCHEDULED_ITEM, id: 'fail-msg-1', status: 'SCHEDULED' },
    });

    window.history.pushState({}, '', '/dashboard/messages/scheduled');
    render(<App />);

    expect(await screen.findByText('Priya Sharma')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(mockedMessages.editMessage).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const cancelDialog = await screen.findByRole('dialog');
    await user.click(within(cancelDialog).getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() => {
      expect(mockedMessages.cancelMessage).toHaveBeenCalledWith('sched-msg-1', 'csrf-msg-token');
    });

    // Switch to Failed Messages tab and trigger safe retry
    await user.click(screen.getByRole('tab', { name: /Failed Messages/i }));
    expect(
      await screen.findByText('Meta Cloud API temporary rate limit exceeded.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry Safely' }));
    await waitFor(() => {
      expect(mockedMessages.retryMessage).toHaveBeenCalledWith('fail-msg-1', 'csrf-msg-token');
    });

    // Switch to Sent Messages tab, verify Delivered status, and open permanent History modal
    await user.click(screen.getByRole('tab', { name: /Sent Messages/i }));
    const sentTable = await screen.findByRole('table');
    expect(await within(sentTable).findByText('Delivered')).toBeInTheDocument();

    await user.click(within(sentTable).getByRole('button', { name: 'History' }));
    const historyDialog = await screen.findByRole('dialog');
    expect(
      within(historyDialog).getByText('Message Delivery & Permanent History'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mockedMessages.getMessageDetails).toHaveBeenCalledWith('sent-msg-1');
    });
    expect(await within(historyDialog).findByText(/WORKER_SEND/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText('wamid.sent.1')).toBeInTheDocument();
    expect(within(historyDialog).getByText('+919876543210')).toBeInTheDocument();
    expect(
      within(historyDialog).getByText('Original Message Content Snapshot'),
    ).toBeInTheDocument();
    expect(within(historyDialog).getByText('Delivery Attempts (1)')).toBeInTheDocument();
    expect(within(historyDialog).getByText('Attempt #1')).toBeInTheDocument();
    expect(within(historyDialog).getByText('Worker: worker-cloud-1')).toBeInTheDocument();
    expect(
      within(historyDialog).getByText('Locked (Meta ID assigned — duplicate send prevented)'),
    ).toBeInTheDocument();
    await user.click(within(historyDialog).getByRole('button', { name: 'Close' }));
  });

  it('displays explicit error feedback if failed message retry fails without fake success', async () => {
    const user = userEvent.setup();
    mockedMessages.retryMessage.mockRejectedValueOnce(
      new ApiClientError({
        status: 400,
        code: 'CONSENT_REVOKED',
        message: 'Cannot retry message after recipient opted out.',
      }),
    );

    window.history.pushState({}, '', '/dashboard/messages/failed');
    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Retry Safely' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot retry message after recipient opted out.',
    );
  });

  it('lists archived messages, drafts, and contacts on /dashboard/archived and restores records', async () => {
    const user = userEvent.setup();
    mockedMessages.listArchived.mockResolvedValue({
      messages: [
        {
          ...SAMPLE_SCHEDULED_ITEM,
          id: 'arch-msg-1',
          status: 'SENT',
          recipientName: 'Archived Recipient',
          recipientPhoneE164: '+919900011122',
          renderedBody: 'Preserved snapshot content',
          canEdit: false,
          canCancel: false,
          canRetry: false,
        },
      ],
      drafts: [
        {
          kind: 'DRAFT',
          id: 'arch-draft-1',
          title: 'Archived VIP Draft',
          messageType: 'SESSION_TEXT',
          messageBody: 'Saved archived draft copy',
          templateId: null,
          templateName: null,
          templateLanguage: null,
          templateVariables: [],
          selectedTagIds: [],
          targetContactIds: [],
          scheduleMode: 'NOW',
          scheduledForUtc: null,
          timezone: 'Asia/Kolkata',
          totalRecipients: 1,
          status: 'DRAFT',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      totalMessagesCount: 1,
      totalDraftsCount: 1,
    });
    mockedContacts.listArchivedContacts.mockResolvedValue({
      items: [
        {
          id: 'arch-contact-1',
          fullName: 'Archived Contact',
          countryCode: '+91',
          phoneNumber: '9876512345',
          phoneE164: '+919876512345',
          email: null,
          company: null,
          notes: null,
          validationStatus: 'VALID',
          validationError: null,
          consentStatus: 'OPTED_IN',
          consentSource: 'Web',
          consentNote: null,
          consentRecordedAt: '2026-12-01T10:00:00.000Z',
          optOutAt: null,
          optOutReason: null,
          isActive: false,
          tags: [],
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedMessages.restoreArchived.mockResolvedValue({
      restored: true,
      id: 'arch-msg-1',
    });
    mockedContacts.restoreContact.mockResolvedValue({
      restored: true,
      contactId: 'arch-contact-1',
      contact: {
        id: 'arch-contact-1',
        fullName: 'Archived Contact',
        countryCode: '+91',
        phoneNumber: '9876512345',
        phoneE164: '+919876512345',
        email: null,
        company: null,
        notes: null,
        validationStatus: 'VALID',
        validationError: null,
        consentStatus: 'OPTED_IN',
        consentSource: 'Web',
        consentNote: null,
        consentRecordedAt: '2026-12-01T10:00:00.000Z',
        optOutAt: null,
        optOutReason: null,
        isActive: true,
        tags: [],
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-08T10:00:00.000Z',
      },
    });

    window.history.pushState({}, '', '/dashboard/archived');
    render(<App />);

    expect(await screen.findByText('Archived Records & Reversible Restore')).toBeInTheDocument();
    expect(await screen.findByText('Archived Recipient')).toBeInTheDocument();
    expect(screen.getByText('+919900011122')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(mockedMessages.restoreArchived).toHaveBeenCalledWith('arch-msg-1', 'csrf-msg-token');
    });

    await user.click(screen.getByRole('button', { name: /Archived Drafts/i }));
    expect(await screen.findByText('Archived VIP Draft')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Archived Contacts/i }));
    expect(await screen.findByText('Archived Contact')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore Contact' }));
    await waitFor(() => {
      expect(mockedContacts.restoreContact).toHaveBeenCalledWith(
        'arch-contact-1',
        'csrf-msg-token',
      );
    });
  });
});
