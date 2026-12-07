import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { Badge, Button, Modal, Select } from '../common';
import { useImportCsvContacts } from '../../hooks/useContacts';
import { COUNTRY_CODE_OPTIONS } from '../../schemas/contactSchemas';
import type { ContactImportJob } from '../../types/contacts';
import {
  buildErrorReportCsvContent,
  CLIENT_MAX_CSV_BYTES,
  guessColumnMapping,
  parseCsvForPreview,
  type CsvPreviewData,
} from '../../utils/csvPreview';

async function readFileAsUtf8Text(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Unable to read the selected CSV file.'));
    reader.readAsText(file, 'utf-8');
  });
}

export function ImportContactsDialog({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const importCsv = useImportCsvContacts();

  const [selectedFile, setSelectedFile] = useState<{
    fileName: string;
    fileSizeBytes: number;
    csvContent: string;
  } | null>(null);
  const [preview, setPreview] = useState<CsvPreviewData | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ContactImportJob | null>(null);

  const [fullNameColumn, setFullNameColumn] = useState('');
  const [phoneColumn, setPhoneColumn] = useState('');
  const [defaultCountryCode, setDefaultCountryCode] = useState('');
  const [emailColumn, setEmailColumn] = useState('');
  const [companyColumn, setCompanyColumn] = useState('');
  const [notesColumn, setNotesColumn] = useState('');
  const [tagsColumn, setTagsColumn] = useState('');

  const resetState = () => {
    setSelectedFile(null);
    setPreview(null);
    setParseError(null);
    setImportResult(null);
    setFullNameColumn('');
    setPhoneColumn('');
    setDefaultCountryCode('');
    setEmailColumn('');
    setCompanyColumn('');
    setNotesColumn('');
    setTagsColumn('');
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setParseError(null);
    setImportResult(null);

    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setParseError('Only .csv files are accepted.');
      return;
    }
    if (file.size > CLIENT_MAX_CSV_BYTES) {
      setParseError('CSV file exceeds maximum size limit of 2 MB.');
      return;
    }

    try {
      const content = await readFileAsUtf8Text(file);
      const parsed = parseCsvForPreview(content);
      const guessed = guessColumnMapping(parsed.headers);

      setSelectedFile({
        fileName: file.name,
        fileSizeBytes: file.size || content.length,
        csvContent: content,
      });
      setPreview(parsed);
      setFullNameColumn(guessed.fullNameColumn);
      setPhoneColumn(guessed.phoneColumn);
      setEmailColumn(guessed.emailColumn);
      setCompanyColumn(guessed.companyColumn);
      setNotesColumn(guessed.notesColumn);
      setTagsColumn(guessed.tagsColumn);
    } catch (error) {
      setSelectedFile(null);
      setPreview(null);
      setParseError(error instanceof Error ? error.message : 'Unable to parse CSV file.');
    }
  };

  const handleSubmitImport = async () => {
    if (!selectedFile || !fullNameColumn || !phoneColumn) return;

    const response = await importCsv.mutateAsync({
      fileName: selectedFile.fileName,
      fileSizeBytes: selectedFile.fileSizeBytes,
      csvContent: selectedFile.csvContent,
      columnMapping: {
        fullNameColumn,
        phoneColumn,
        ...(defaultCountryCode ? { defaultCountryCode } : {}),
        ...(emailColumn ? { emailColumn } : {}),
        ...(companyColumn ? { companyColumn } : {}),
        ...(notesColumn ? { notesColumn } : {}),
        ...(tagsColumn ? { tagsColumn } : {}),
      },
    });
    setImportResult(response.importJob);
  };

  const handleDownloadErrors = () => {
    if (!importResult || importResult.errorRows.length === 0) return;
    const csvText = buildErrorReportCsvContent(importResult.errorRows);
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${importResult.fileName.replace(/\.csv$/i, '')}-errors.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const columnOptions = preview
    ? [
        { value: '', label: '— Not mapped —' },
        ...preview.headers.map((h) => ({ value: h, label: h })),
      ]
    : [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Import Contacts from CSV"
      description="Upload a UTF-8 CSV (max 2 MB / 1,000 rows), map columns, preview rows, and validate international phone numbers."
      size="lg"
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={handleClose} disabled={importCsv.isPending}>
            {importResult ? 'Close' : 'Cancel'}
          </Button>
          {!importResult && (
            <Button
              type="button"
              isLoading={importCsv.isPending}
              disabled={!selectedFile || !preview || !fullNameColumn || !phoneColumn}
              leftIcon={<Upload className="h-4 w-4" />}
              onClick={() => void handleSubmitImport()}
            >
              Start Import
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {!importResult && (
          <>
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
              <label
                htmlFor="csv-file-input"
                className="flex cursor-pointer flex-col items-center gap-2 text-center"
              >
                <FileSpreadsheet className="h-7 w-7 text-brand-600" />
                <span className="text-sm font-semibold text-navy-900">
                  {selectedFile ? selectedFile.fileName : 'Select a .csv file to preview'}
                </span>
                <span className="text-xs text-slate-500">
                  Max 2 MB, up to 1,000 rows. Imported contacts default strictly to UNKNOWN consent.
                </span>
                <input
                  id="csv-file-input"
                  aria-label="Select CSV file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void handleFileChange(e)}
                  className="mt-1 text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-700"
                />
              </label>
            </div>

            {parseError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            {preview && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Select
                    label="Full Name Column *"
                    aria-label="Full Name Column"
                    value={fullNameColumn}
                    onChange={(e) => setFullNameColumn(e.target.value)}
                    options={preview.headers.map((h) => ({ value: h, label: h }))}
                  />
                  <Select
                    label="Phone Number Column *"
                    aria-label="Phone Number Column"
                    value={phoneColumn}
                    onChange={(e) => setPhoneColumn(e.target.value)}
                    options={preview.headers.map((h) => ({ value: h, label: h }))}
                  />
                  <Select
                    label="Default Country Code"
                    aria-label="Default Country Code"
                    value={defaultCountryCode}
                    onChange={(e) => setDefaultCountryCode(e.target.value)}
                    options={COUNTRY_CODE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                  />
                  <Select
                    label="Email Column"
                    value={emailColumn}
                    onChange={(e) => setEmailColumn(e.target.value)}
                    options={columnOptions}
                  />
                  <Select
                    label="Company Column"
                    value={companyColumn}
                    onChange={(e) => setCompanyColumn(e.target.value)}
                    options={columnOptions}
                  />
                  <Select
                    label="Tags Column"
                    value={tagsColumn}
                    onChange={(e) => setTagsColumn(e.target.value)}
                    options={columnOptions}
                  />
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold text-navy-900">
                      CSV Preview (showing {preview.previewRows.length} of {preview.totalDataRows}{' '}
                      rows)
                    </p>
                    <Badge tone="warning">Consent defaults to UNKNOWN</Badge>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50">
                        <tr>
                          {preview.headers.map((h) => (
                            <th key={h} className="px-3 py-2 font-semibold text-slate-600">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {preview.previewRows.map((cells, idx) => (
                          <tr key={idx}>
                            {preview.headers.map((h, cIdx) => (
                              <td key={h} className="px-3 py-1.5 text-slate-700">
                                {cells[cIdx] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {importResult && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
              <div>
                <h4 className="text-sm font-semibold text-navy-900">
                  Import Summary: {importResult.fileName}
                </h4>
                <p className="mt-1 text-xs text-slate-600">
                  Processed {importResult.totalRows} data rows with strict E.164 normalization and
                  formula sanitization.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl border border-brand-200 bg-brand-50 p-3">
                <p className="text-xs text-brand-700">Created</p>
                <p className="mt-1 text-xl font-bold text-brand-800">{importResult.createdCount}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-600">Skipped Duplicates</p>
                <p className="mt-1 text-xl font-bold text-navy-900">
                  {importResult.skippedDuplicateCount}
                </p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <p className="text-xs text-rose-700">Failed Rows</p>
                <p className="mt-1 text-xl font-bold text-rose-800">{importResult.failedCount}</p>
              </div>
            </div>

            {importResult.errorRows.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-rose-800">
                    Failed Rows ({importResult.errorRows.length})
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={handleDownloadErrors}
                  >
                    Download Error Report
                  </Button>
                </div>
                <ul className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50/50 p-3 text-xs text-rose-900">
                  {importResult.errorRows.slice(0, 20).map((err) => (
                    <li key={`${err.rowNumber}-${err.rawPhone}`}>
                      <strong>Row {err.rowNumber}:</strong> {err.reason}{' '}
                      <span className="text-rose-700">
                        ({err.rawPhone || err.rawName || 'blank'})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
