import {
  CheckCircle2,
  Edit2,
  Eye,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Skeleton,
  Table,
} from '../../components/common';
import {
  AddContactDialog,
  ConsentStatusBadge,
  ContactDetailsDialog,
  ContactPagination,
  ContactSearch,
  ContactTagManager,
  DeleteContactDialog,
  EditContactDialog,
  ImportContactsDialog,
} from '../../components/contacts';
import { useContactsList, useContactTags } from '../../hooks/useContacts';
import type {
  ContactConsentStatus,
  ContactItem,
  ContactValidationStatus,
} from '../../types/contacts';

export function ContactsPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [tagId, setTagId] = useState('');
  const [consentStatus, setConsentStatus] = useState<'ALL' | ContactConsentStatus>('ALL');
  const [validationStatus, setValidationStatus] = useState<'ALL' | ContactValidationStatus>('ALL');

  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactItem | null>(null);
  const [deletingContact, setDeletingContact] = useState<ContactItem | null>(null);
  const [detailContactId, setDetailContactId] = useState<string | null>(null);

  const { data: tagsData } = useContactTags();
  const { data, isLoading, isError, refetch } = useContactsList({
    page,
    pageSize,
    search,
    tagId: tagId || undefined,
    consentStatus,
    validationStatus,
  });

  const tags = tagsData?.tags ?? [];
  const stats = data?.stats;

  return (
    <div className="space-y-6">
      {/* Real Summary KPI Cards */}
      <section
        aria-label="Contact directory summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Total Contacts</p>
              <p className="mt-2 text-2xl font-bold text-navy-900">{stats?.totalContacts ?? 0}</p>
            </div>
            <span className="rounded-lg bg-slate-100 p-2 text-slate-600">
              <Users className="h-5 w-5" />
            </span>
          </div>
        </Card>

        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Valid E.164 Contacts</p>
              <p className="mt-2 text-2xl font-bold text-brand-700">{stats?.validContacts ?? 0}</p>
            </div>
            <span className="rounded-lg bg-brand-50 p-2 text-brand-600">
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </div>
        </Card>

        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Invalid Phone Numbers</p>
              <p className="mt-2 text-2xl font-bold text-rose-700">{stats?.invalidContacts ?? 0}</p>
            </div>
            <span className="rounded-lg bg-rose-50 p-2 text-rose-600">
              <ShieldAlert className="h-5 w-5" />
            </span>
          </div>
        </Card>

        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Messaging Consent (Opted In)</p>
              <p className="mt-2 text-2xl font-bold text-navy-900">{stats?.optedInContacts ?? 0}</p>
            </div>
            <span className="rounded-lg bg-sky-50 p-2 text-sky-600">
              <ShieldCheck className="h-5 w-5" />
            </span>
          </div>
        </Card>
      </section>

      <Card>
        <CardHeader
          title="Recipient Directory & Consent Management"
          description="Add international contacts, organize tags, verify WhatsApp opt-in consent, and import CSV lists securely."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Tag className="h-4 w-4" />}
                onClick={() => setTagsOpen(true)}
              >
                Manage Tags
              </Button>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={() => setImportOpen(true)}
              >
                Import CSV
              </Button>
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setAddOpen(true)}
              >
                Add Contact
              </Button>
            </div>
          }
        />

        <div className="mb-5">
          <ContactSearch
            search={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            tagId={tagId}
            onTagChange={(val) => {
              setTagId(val);
              setPage(1);
            }}
            tags={tags}
            consentStatus={consentStatus}
            onConsentStatusChange={(val) => {
              setConsentStatus(val);
              setPage(1);
            }}
            validationStatus={validationStatus}
            onValidationStatusChange={(val) => {
              setValidationStatus(val);
              setPage(1);
            }}
          />
        </div>

        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : isError || !data ? (
          <EmptyState
            title="Could not load contacts"
            description="We could not load your contact directory right now."
            action={<Button onClick={() => void refetch()}>Retry</Button>}
          />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title={
              search || tagId || consentStatus !== 'ALL'
                ? 'No matching contacts'
                : 'No contacts saved yet'
            }
            description={
              search || tagId || consentStatus !== 'ALL'
                ? 'Adjust your search query or filters to view matching contacts.'
                : 'Add your first international WhatsApp contact manually or upload a verified CSV file.'
            }
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setAddOpen(true)}
                >
                  Add Contact
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Upload className="h-4 w-4" />}
                  onClick={() => setImportOpen(true)}
                >
                  Import CSV
                </Button>
              </div>
            }
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block">
              <Table
                columns={[
                  {
                    key: 'name',
                    header: 'Contact',
                    render: (row) => (
                      <div>
                        <p className="font-semibold text-navy-900">{row.fullName}</p>
                        {(row.company || row.email) && (
                          <p className="text-xs text-slate-500">
                            {[row.company, row.email].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'phone',
                    header: 'Phone (E.164)',
                    render: (row) => (
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-medium text-navy-900">
                          {row.phoneE164}
                        </span>
                        <Badge tone={row.validationStatus === 'VALID' ? 'success' : 'danger'}>
                          {row.validationStatus}
                        </Badge>
                      </div>
                    ),
                  },
                  {
                    key: 'tags',
                    header: 'Tags',
                    render: (row) =>
                      row.tags.length === 0 ? (
                        <span className="text-xs text-slate-400">No tags</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.tags.map((t) => (
                            <Badge key={t.id} tone="neutral">
                              {t.name}
                            </Badge>
                          ))}
                        </div>
                      ),
                  },
                  {
                    key: 'consent',
                    header: 'Consent',
                    render: (row) => <ConsentStatusBadge status={row.consentStatus} />,
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    className: 'text-right',
                    render: (row) => (
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`View details for ${row.fullName}`}
                          onClick={() => setDetailContactId(row.id)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Edit ${row.fullName}`}
                          onClick={() => setEditingContact(row)}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${row.fullName}`}
                          onClick={() => setDeletingContact(row)}
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>
                    ),
                  },
                ]}
                data={data.items}
                rowKey={(row) => row.id}
              />
            </div>

            {/* Mobile Card List */}
            <div className="space-y-3 md:hidden">
              {data.items.map((row) => (
                <div
                  key={row.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-navy-900">{row.fullName}</p>
                      <p className="font-mono text-xs text-slate-600">{row.phoneE164}</p>
                    </div>
                    <ConsentStatusBadge status={row.consentStatus} />
                  </div>
                  {row.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {row.tags.map((t) => (
                        <Badge key={t.id} tone="neutral">
                          {t.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <div className="flex justify-end gap-2 border-t border-slate-200 pt-2">
                    <Button size="sm" variant="outline" onClick={() => setDetailContactId(row.id)}>
                      Consent &amp; Details
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditingContact(row)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setDeletingContact(row)}>
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {data && data.totalCount > 0 && (
        <ContactPagination
          page={data.page}
          pageSize={data.pageSize}
          totalCount={data.totalCount}
          totalPages={data.totalPages}
          onPageChange={setPage}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      )}

      <AddContactDialog isOpen={addOpen} onClose={() => setAddOpen(false)} availableTags={tags} />
      <EditContactDialog
        contact={editingContact}
        onClose={() => setEditingContact(null)}
        availableTags={tags}
      />
      <DeleteContactDialog contact={deletingContact} onClose={() => setDeletingContact(null)} />
      <ImportContactsDialog isOpen={importOpen} onClose={() => setImportOpen(false)} />
      <ContactTagManager isOpen={tagsOpen} onClose={() => setTagsOpen(false)} tags={tags} />
      <ContactDetailsDialog
        contactId={detailContactId}
        onClose={() => setDetailContactId(null)}
        availableTags={tags}
      />
    </div>
  );
}
