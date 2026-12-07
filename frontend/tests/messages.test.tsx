import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    listTags: vi.fn(),
    getContactDetails: vi.fn(),
    createContact: vi.fn(),
    updateContact: vi.fn(),
    deleteContact: vi.fn(),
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
    editMessage: vi.fn(),
    deleteDraft: vi.fn(),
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

    expect(await screen.findByText('1. Recipient Selection')).toBeInTheDocument();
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

    // Switch to Sent Messages tab and verify Delivered status inside table row
    await user.click(screen.getByRole('tab', { name: /Sent Messages/i }));
    const sentTable = await screen.findByRole('table');
    expect(await within(sentTable).findByText('Delivered')).toBeInTheDocument();
  });
});
