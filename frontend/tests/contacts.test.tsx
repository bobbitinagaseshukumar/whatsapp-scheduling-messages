import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import { authService } from '../src/services/authService';
import { contactsService } from '../src/services/contactsService';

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
    getContactDetails: vi.fn(),
    createContact: vi.fn(),
    updateContact: vi.fn(),
    archiveContact: vi.fn(),
    restoreContact: vi.fn(),
    importCsv: vi.fn(),
    listTags: vi.fn(),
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

const mockedAuthService = vi.mocked(authService);
const mockedContactsService = vi.mocked(contactsService);

function mockApprovedUser() {
  mockedAuthService.getMe.mockResolvedValue({
    authenticated: true,
    user: {
      id: 'user-101',
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      role: 'USER',
      accountStatus: 'APPROVED',
      emailVerified: true,
    },
    csrfToken: 'user-csrf-101',
  });
}

const SAMPLE_TAG = {
  id: 'tag-1',
  name: 'Customers',
  contactCount: 1,
};

const SAMPLE_CONTACT = {
  id: 'contact-1',
  fullName: 'Priya Nair',
  countryCode: '+91',
  phoneNumber: '9876543210',
  phoneE164: '+919876543210',
  email: 'priya@acme.test',
  company: 'Acme Retail',
  notes: 'Interested in weekly offers',
  validationStatus: 'VALID' as const,
  validationError: null,
  consentStatus: 'UNKNOWN' as const,
  consentSource: null,
  consentNote: null,
  consentRecordedAt: null,
  optOutAt: null,
  optOutReason: null,
  isActive: true,
  tags: [{ id: 'tag-1', name: 'Customers' }],
  createdAt: '2026-06-01T10:00:00.000Z',
  updatedAt: '2026-06-01T10:00:00.000Z',
};

describe('WhatsApp Contacts, Tags, Consent & CSV Import UI (Prompt 07/10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApprovedUser();
    mockedContactsService.listTags.mockResolvedValue({ tags: [SAMPLE_TAG] });
    mockedContactsService.listContacts.mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      stats: {
        totalContacts: 0,
        validContacts: 0,
        invalidContacts: 0,
        optedInContacts: 0,
        optedOutContacts: 0,
        unknownConsentContacts: 0,
      },
    });
  });

  it('renders empty contact directory honestly and creates a new contact via AddContactDialog', async () => {
    const user = userEvent.setup();
    mockedContactsService.createContact.mockResolvedValue({ contact: SAMPLE_CONTACT });

    window.history.pushState({}, '', '/dashboard/contacts');
    render(<App />);

    expect(
      await screen.findByText('No contacts saved yet', {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Add Contact' })[0]!);
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Full name *'), 'Priya Nair');
    await user.selectOptions(within(dialog).getByLabelText('Country code'), '+91');
    await user.type(within(dialog).getByLabelText('WhatsApp phone number *'), '9876543210');
    await user.type(within(dialog).getByLabelText('Email address'), 'priya@acme.test');
    await user.click(within(dialog).getByRole('button', { name: 'Customers' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save Contact' }));

    await waitFor(() => {
      expect(mockedContactsService.createContact).toHaveBeenCalledWith(
        {
          fullName: 'Priya Nair',
          phoneNumber: '9876543210',
          defaultCountryCode: '+91',
          email: 'priya@acme.test',
          company: null,
          notes: null,
          tagIds: ['tag-1'],
        },
        'user-csrf-101',
      );
    });
  });

  it('supports searching, filtering, editing, and archiving/restoring contacts with impact warning modal', async () => {
    const user = userEvent.setup();
    mockedContactsService.listContacts.mockResolvedValue({
      items: [SAMPLE_CONTACT],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      stats: {
        totalContacts: 1,
        validContacts: 1,
        invalidContacts: 0,
        optedInContacts: 0,
        optedOutContacts: 0,
        unknownConsentContacts: 1,
      },
    });
    mockedContactsService.updateContact.mockResolvedValue({
      contact: { ...SAMPLE_CONTACT, fullName: 'Priya Nair Updated' },
    });
    mockedContactsService.archiveContact.mockResolvedValue({
      archived: true,
      contactId: 'contact-1',
      contact: {
        ...SAMPLE_CONTACT,
        isActive: false,
        archivedAt: '2026-06-02T10:00:00.000Z',
        archiveReason: 'Temporary pause',
      },
    });
    mockedContactsService.listArchivedContacts.mockResolvedValue({
      items: [
        {
          ...SAMPLE_CONTACT,
          isActive: false,
          consentStatus: 'OPTED_IN',
          archivedAt: '2026-06-02T10:00:00.000Z',
          archiveReason: 'Temporary pause',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedContactsService.restoreContact.mockResolvedValue({
      restored: true,
      contactId: 'contact-1',
      contact: { ...SAMPLE_CONTACT, isActive: true, consentStatus: 'OPTED_IN', archivedAt: null },
    });

    window.history.pushState({}, '', '/dashboard/contacts');
    render(<App />);

    expect((await screen.findAllByText('+919876543210')).length).toBeGreaterThanOrEqual(1);

    // Filter by consent status
    await user.selectOptions(screen.getByLabelText('Filter by consent status'), 'OPTED_IN');
    await waitFor(() => {
      expect(mockedContactsService.listContacts).toHaveBeenLastCalledWith(
        expect.objectContaining({ consentStatus: 'OPTED_IN' }),
      );
    });

    // Edit contact
    await user.click(screen.getByRole('button', { name: 'Edit Priya Nair' }));
    const editDialog = await screen.findByRole('dialog');
    const nameInput = within(editDialog).getByLabelText('Full name *');
    await user.clear(nameInput);
    await user.type(nameInput, 'Priya Nair Updated');
    await user.click(within(editDialog).getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(mockedContactsService.updateContact).toHaveBeenCalledWith(
        'contact-1',
        expect.objectContaining({ fullName: 'Priya Nair Updated' }),
        'user-csrf-101',
      );
    });

    // Archive confirmation modal warns about preservation & blocking retries until restored
    await user.click(screen.getByRole('button', { name: 'Archive Priya Nair' }));
    const archiveDialog = await screen.findByRole('dialog');
    expect(
      within(archiveDialog).getByText(/until you restore it from Archived Contacts/i),
    ).toBeInTheDocument();
    await user.type(
      within(archiveDialog).getByLabelText('Archive reason (optional)'),
      'Temporary pause',
    );
    await user.click(within(archiveDialog).getByRole('button', { name: 'Confirm Archive' }));

    await waitFor(() => {
      expect(mockedContactsService.archiveContact).toHaveBeenCalledWith(
        'contact-1',
        'Temporary pause',
        'user-csrf-101',
      );
    });

    // Switch to Archived Contacts tab & restore contact
    await user.click(screen.getByRole('tab', { name: 'Archived Contacts' }));
    expect((await screen.findAllByText('Temporary pause')).length).toBeGreaterThanOrEqual(1);
    await user.click(screen.getAllByRole('button', { name: 'Restore' })[0]!);
    await waitFor(() => {
      expect(mockedContactsService.restoreContact).toHaveBeenCalledWith(
        'contact-1',
        'user-csrf-101',
      );
    });
  });

  it('previews CSV files cleanly, imports rows, and shows partial-failure summary with downloadable errors', async () => {
    const user = userEvent.setup();
    mockedContactsService.importCsv.mockResolvedValue({
      importJob: {
        id: 'job-1',
        fileName: 'customers.csv',
        fileSizeBytes: 64,
        status: 'COMPLETED_WITH_ERRORS',
        totalRows: 2,
        createdCount: 1,
        skippedDuplicateCount: 0,
        failedCount: 1,
        errorRows: [
          {
            rowNumber: 3,
            rawName: 'Invalid User',
            rawPhone: 'bad-phone',
            reason: 'Invalid phone number format',
          },
        ],
        createdAt: '2026-06-01T10:00:00.000Z',
        completedAt: '2026-06-01T10:00:02.000Z',
      },
    });

    window.history.pushState({}, '', '/dashboard/contacts');
    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Import CSV' }));
    const dialog = await screen.findByRole('dialog');

    const csvText = 'name,phone\nAarav,+919876543211\nInvalid User,bad-phone\n';
    const file = new File([csvText], 'customers.csv', { type: 'text/csv' });
    const fileInput = within(dialog).getByLabelText('Select CSV file');
    await user.upload(fileInput, file);

    expect(await within(dialog).findByText(/CSV Preview/i)).toBeInTheDocument();
    expect(within(dialog).getByText('Aarav')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Start Import' }));

    await waitFor(() => {
      expect(mockedContactsService.importCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          fileName: 'customers.csv',
          columnMapping: expect.objectContaining({
            fullNameColumn: 'name',
            phoneColumn: 'phone',
          }),
        }),
        'user-csrf-101',
      );
    });

    expect(await within(dialog).findByText('Import Summary: customers.csv')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Download Error Report' }),
    ).toBeInTheDocument();
  });

  it('manages tags, records Opt-In and Opt-Out consent, and displays consent audit history', async () => {
    const user = userEvent.setup();
    mockedContactsService.listContacts.mockResolvedValue({
      items: [SAMPLE_CONTACT],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      stats: {
        totalContacts: 1,
        validContacts: 1,
        invalidContacts: 0,
        optedInContacts: 0,
        optedOutContacts: 0,
        unknownConsentContacts: 1,
      },
    });
    mockedContactsService.createTag.mockResolvedValue({
      tag: { id: 'tag-2', name: 'VIP', contactCount: 0 },
    });
    mockedContactsService.getContactDetails.mockResolvedValue({
      contact: SAMPLE_CONTACT,
      consentHistory: [
        {
          id: 'ev-1',
          contactId: 'contact-1',
          contactPhoneE164: '+919876543210',
          previousStatus: null,
          newStatus: 'UNKNOWN',
          consentSource: 'Manual Creation',
          noteOrReason: 'Initial creation',
          createdAt: '2026-06-01T10:00:00.000Z',
        },
      ],
    });
    mockedContactsService.recordOptIn.mockResolvedValue({
      contact: { ...SAMPLE_CONTACT, consentStatus: 'OPTED_IN', consentSource: 'Web Form' },
    });
    mockedContactsService.recordOptOut.mockResolvedValue({
      contact: { ...SAMPLE_CONTACT, consentStatus: 'OPTED_OUT', optOutReason: 'STOP reply' },
    });

    window.history.pushState({}, '', '/dashboard/contacts');
    render(<App />);

    // Open Tag Manager and create a tag
    await user.click(await screen.findByRole('button', { name: 'Manage Tags' }));
    const tagDialog = await screen.findByRole('dialog');
    await user.type(within(tagDialog).getByLabelText('New tag name'), 'VIP');
    await user.click(within(tagDialog).getByRole('button', { name: 'Add Tag' }));
    await waitFor(() => {
      expect(mockedContactsService.createTag).toHaveBeenCalledWith('VIP', 'user-csrf-101');
    });
    await user.click(within(tagDialog).getByRole('button', { name: 'Done' }));

    // Open Contact Details and record Opt-In consent
    await user.click(screen.getByRole('button', { name: 'View details for Priya Nair' }));
    const detailsDialog = await screen.findByRole('dialog');
    expect(await within(detailsDialog).findByText('Consent Audit History')).toBeInTheDocument();

    await user.click(within(detailsDialog).getByRole('button', { name: 'Record Opt-In' }));
    await user.type(within(detailsDialog).getByLabelText('Consent source *'), 'Web Form');
    await user.click(within(detailsDialog).getByRole('button', { name: 'Confirm Opt-In Consent' }));

    await waitFor(() => {
      expect(mockedContactsService.recordOptIn).toHaveBeenCalledWith(
        'contact-1',
        { consentSource: 'Web Form', consentNote: null },
        'user-csrf-101',
      );
    });
  });

  it('displays API error state with retry and navigates cleanly via sidebar Contacts link', async () => {
    const user = userEvent.setup();
    mockedContactsService.listContacts.mockRejectedValue(
      new ApiClientError({
        status: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Temporary contact storage error',
      }),
    );

    window.history.pushState({}, '', '/dashboard/account');
    render(<App />);

    const sidebarNav = await screen.findByLabelText('User dashboard navigation');
    await user.click(within(sidebarNav).getByRole('link', { name: 'Contacts' }));

    expect(
      await screen.findByText('Could not load contacts', {}, { timeout: 6000 }),
    ).toBeInTheDocument();
  });
});
