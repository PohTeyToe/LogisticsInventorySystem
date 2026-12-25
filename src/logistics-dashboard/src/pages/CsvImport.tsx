import { useState, useRef } from 'react';
import { Upload, FileText } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import ToastContainer from '../components/shared/ToastContainer';
import { importInventoryCsv } from '../api/imports';
import { invalidateStock } from '../hooks/queries/stockWrites';
import { describeWriteError } from '../utils/writeError';
import { useToast } from '../hooks/useToastSimple';
import type { ImportResult } from '../types';
import styles from './CrudPage.module.css';

const MAX_BYTES = 1_000_000; // The API refuses more.

export default function CsvImport() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { toasts, addToast, dismiss } = useToast();
  const queryClient = useQueryClient();

  const handleFile = (f: File | undefined) => {
    if (f && f.name.endsWith('.csv')) {
      const tooLarge = f.size > MAX_BYTES;
      setFile(tooLarge ? null : f);
      setResult(null);
      setProblem(tooLarge ? `${f.name} is larger than 1 MB. Split it into smaller files.` : '');
    }
  };

  const handleImport = async (validateOnly: boolean) => {
    if (!file) return;
    setLoading(true);
    setResult(null); // An earlier check says nothing about this attempt.
    setProblem('');
    try {
      const res = await importInventoryCsv(file, validateOnly);
      setResult(res);
      if (!validateOnly && res.successCount > 0) {
        addToast(`Successfully imported ${res.successCount} items`, 'success');
      }
      if (res.errorCount > 0) {
        addToast(`${res.errorCount} rows had errors`, 'danger');
      }
    } catch (err) {
      console.error(err);
      // Stays on the page: a message that disappears could lead to a second import.
      setProblem(describeWriteError(
        err,
        validateOnly ? 'Failed to check the CSV' : 'Failed to import CSV',
        validateOnly
          ? 'Failed to check the CSV'
          : 'Could not confirm the import. Check the item list before importing again.',
      ));
    } finally {
      if (!validateOnly) invalidateStock(queryClient);
      setLoading(false);
    }
  };

  return (
    <>
      <Header title="CSV Import" />
      <main className={styles.content}>
        <Card title="Import Inventory Data">
          <div
            className={styles.uploadArea}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); handleFile(e.dataTransfer.files[0]); }}
          >
            <input ref={inputRef} type="file" accept=".csv" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
            {file ? (
              <>
                <FileText size={32} className={styles.uploadIcon} />
                <div className={styles.uploadText}>{file.name}</div>
                <div className={styles.uploadHint}>{(file.size / 1024).toFixed(1)} KB</div>
              </>
            ) : (
              <>
                <Upload size={32} className={styles.uploadIcon} />
                <div className={styles.uploadText}>Drop a CSV file here or click to browse</div>
                <div className={styles.uploadHint}>A .csv file with inventory data, up to 1 MB and 2,000 rows</div>
              </>
            )}
          </div>

          <dl className={styles.columnHelp}>
            <dt>Required columns</dt>
            <dd><code>SKU</code> <code>Name</code> <code>Quantity</code> <code>UnitPrice</code></dd>
            <dt>Optional columns</dt>
            <dd><code>Description</code> <code>Category</code> <code>Warehouse</code> <code>Location</code></dd>
          </dl>
          <p className={styles.uploadHint}>
            A row with a known SKU updates that item, and any other row adds one. A category or warehouse has to exist already.
            The CSV export on the Items page has these columns.
          </p>

          {file && (
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <Button variant="ghost" size="md" onClick={() => handleImport(true)} disabled={loading}>
                Validate Only
              </Button>
              <Button variant="primary" size="md" onClick={() => handleImport(false)} disabled={loading}>
                {loading ? 'Processing...' : 'Import'}
              </Button>
            </div>
          )}
        </Card>

        {problem && <div className={`${styles.notice} ${styles.noticeBelow}`} role="alert">{problem}</div>}

        {result && (
          <>
            <div className={styles.resultCards} style={{ marginTop: 16 }}>
              <div className={styles.resultCard} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                <div className={styles.resultValue} style={{ color: 'var(--text-primary)' }}>{result.totalRows}</div>
                <div className={styles.resultLabel}>Total Rows</div>
              </div>
              <div className={styles.resultCard} style={{ background: 'rgba(63, 185, 80, 0.08)', border: '1px solid rgba(63, 185, 80, 0.2)', borderRadius: 'var(--radius-md)' }}>
                <div className={styles.resultValue} style={{ color: 'var(--status-success)' }}>{result.successCount}</div>
                <div className={styles.resultLabel}>Successful</div>
              </div>
              <div className={styles.resultCard} style={{ background: 'rgba(248, 81, 73, 0.08)', border: '1px solid rgba(248, 81, 73, 0.2)', borderRadius: 'var(--radius-md)' }}>
                <div className={styles.resultValue} style={{ color: 'var(--status-danger)' }}>{result.errorCount}</div>
                <div className={styles.resultLabel}>Errors</div>
              </div>
            </div>

            {result.errors.length > 0 && (
              <Card title="Import Errors" count={result.errors.length} noPadding>
                <table className={styles.table}>
                  <thead>
                    <tr><th>Row</th><th>Field</th><th>Message</th></tr>
                  </thead>
                  <tbody>
                    {result.errors.map((e, i) => (
                      <tr key={i}>
                        <td className={styles.mono}>{e.row}</td>
                        <td className={styles.primary}>{e.field}</td>
                        <td>{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </>
        )}
        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
