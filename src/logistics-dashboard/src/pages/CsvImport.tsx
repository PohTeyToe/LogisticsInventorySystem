import { useState, useRef } from 'react';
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
import { NEEDS_SERVER, SAMPLE } from '../lib/demo';
import styles from './CrudPage.module.css';
import drop from './CsvImport.module.css';

const MAX_BYTES = 1_000_000; // The API refuses more.

/** An open carton that waits for the file, and a closed one that has it. */
function CartonArt({ full }: { full: boolean }) {
  return (
    <svg className={drop.carton} viewBox="0 0 150 120" aria-hidden="true">
      {full ? <path className={drop.flap} d="M15 42H135V54H15Z" /> : <path className={drop.flap} d="M15 48L2 22L52 26L62 48ZM135 48L148 22L98 26L88 48Z" />}
      <path className={drop.side} d="M15 48H135V114H15Z" />
      <path className={drop.sheet} d="M34 68H78V98H34ZM41 76H71M41 83H71M41 90H58" />
    </svg>
  );
}

export default function CsvImport() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { toasts, addToast, dismiss } = useToast();
  const queryClient = useQueryClient();

  const handleFile = (f: File | undefined) => {
    if (f && !f.name.toLowerCase().endsWith('.csv')) {
      setProblem(`${f.name} is not a CSV file.`);
    } else if (f) {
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
        {SAMPLE && <div className={`${styles.notice} ${styles.info}`} role="note">{NEEDS_SERVER} This page answers from saved sample data in this browser.</div>}
        <Card title="Import Inventory Data">
          <div
            className={`${drop.area} ${over ? drop.over : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); handleFile(e.dataTransfer.files[0]); }}
          >
            <input ref={inputRef} type="file" accept=".csv" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
            <CartonArt full={file !== null} />
            <div className={drop.words}>
              <b>{file ? file.name : 'Drop a CSV file into the carton'}</b>
              <p>{file ? `${(file.size / 1024).toFixed(1)} KB` : 'A .csv file with inventory data, up to 1 MB and 2,000 rows'}</p>
              <div className={drop.buttons}>
                <Button size="md" disabled={SAMPLE} onClick={() => inputRef.current?.click()}>{file ? 'Choose another file' : 'Choose a file'}</Button>
                {file && (
                  <>
                    <Button size="md" onClick={() => handleImport(true)} disabled={loading}>Validate Only</Button>
                    <Button variant="primary" size="md" onClick={() => handleImport(false)} disabled={loading}>{loading ? 'Processing...' : 'Import'}</Button>
                  </>
                )}
              </div>
            </div>
          </div>

          <dl className={drop.columns}>
            <dt>Required columns</dt>
            <dd><code>SKU</code> <code>Name</code> <code>Quantity</code> <code>UnitPrice</code></dd>
            <dt>Optional columns</dt>
            <dd><code>Description</code> <code>Category</code> <code>Warehouse</code> <code>Location</code></dd>
          </dl>
          <p className={drop.help}>
            A row with a known SKU updates that item, and any other row adds one. A category or warehouse has to exist already.
            The CSV export on the Items page has these columns.
          </p>
        </Card>

        {problem && <div className={`${styles.notice} ${styles.noticeBelow}`} role="alert">{problem}</div>}

        {result && (
          <>
            <dl className={drop.result}>
              <div><dt>Total Rows</dt><dd>{result.totalRows}</dd></div>
              <div><dt>Successful</dt><dd>{result.successCount}</dd></div>
              <div className={result.errorCount ? drop.bad : ''}><dt>Errors</dt><dd>{result.errorCount}</dd></div>
            </dl>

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
