import { Fragment, useEffect, useState, useCallback } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import SkeletonTable from '../components/shared/SkeletonTable';
import Pagination from '../components/shared/Pagination';
import ToastContainer from '../components/shared/ToastContainer';
import { getAuditLogs } from '../api/auditLog';
import { useToast } from '../hooks/useToastSimple';
import { isMoment, markUtc } from '../utils/caseConverter';
import type { AuditLogEntry, AuditAction } from '../types';
import crud from './CrudPage.module.css';
import styles from './AuditLog.module.css';

const ENTITY_TYPES = ['All', 'InventoryItem', 'Category', 'Warehouse', 'Supplier', 'PurchaseOrder', 'StockMovement'];

const STAMP: Record<AuditAction, string> = { Create: styles.create, Update: styles.update, Delete: styles.delete };

interface ChangeDiff {
  Old: unknown;
  New: unknown;
}

function parseChanges(changes: string | null): Record<string, ChangeDiff | unknown> | null {
  if (!changes) return null;
  try {
    return JSON.parse(changes);
  } catch {
    return null;
  }
}

function formatValue(field: string, val: unknown): string {
  if (val === null || val === undefined) return '(null)';
  if (isMoment(field)) return new Date(String(markUtc(val))).toLocaleString();
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

/** InventoryItem as Inventory item. */
const spaced = (type: string) => type.replace(/(?!^)([A-Z])/g, (letter) => ` ${letter.toLowerCase()}`);

export default function AuditLog() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [entityType, setEntityType] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
  const { toasts, addToast, dismiss } = useToast();

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize };
      if (entityType !== 'All') params.entityType = entityType;
      if (dateFrom) params.from = new Date(dateFrom + 'T00:00:00').toISOString();
      if (dateTo) params.to = new Date(dateTo + 'T23:59:59').toISOString();
      const result = await getAuditLogs(params);
      setLogs(result.items);
      setTotalCount(result.totalCount);
    } catch {
      addToast('Failed to load audit logs', 'danger');
    } finally {
      setLoading(false);
    }
  }, [entityType, dateFrom, dateTo, page, pageSize, addToast]);

  useEffect(() => { load(); }, [load]);

  const toggleRow = (id: number) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleEntityTypeChange = (val: string) => {
    setEntityType(val);
    setPage(1);
  };

  const handlePageSizeChange = (size: number) => {
    setPageSize(size);
    setPage(1);
  };

  const startIndex = (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + logs.length, totalCount);

  return (
    <>
      <Header title="Audit Log" />
      <main className={crud.content}>
        <div className={crud.toolbar}>
          <div className={styles.filter}>
            <label htmlFor="audit-entity">Entity Type</label>
            <select id="audit-entity" value={entityType} onChange={(e) => handleEntityTypeChange(e.target.value)}>
              {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t === 'All' ? 'All' : spaced(t)}</option>)}
            </select>
          </div>
          <div className={styles.filter}>
            <label htmlFor="audit-from">From</label>
            <input id="audit-from" type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} />
          </div>
          <div className={styles.filter}>
            <label htmlFor="audit-to">To</label>
            <input id="audit-to" type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} />
          </div>
        </div>

        <Card title="Activity History" count={totalCount} noPadding>
          <div className={crud.tableWrap}>
            <table className={crud.table}>
              <thead>
                <tr>
                  <th className={styles.opener}></th>
                  <th>Timestamp</th>
                  <th>Entity Type</th>
                  <th className={crud.hideMobile}>Entity ID</th>
                  <th>Action</th>
                  <th className={crud.hideMobile}>User</th>
                </tr>
              </thead>
              {loading ? (
                <SkeletonTable rows={8} cols={6} />
              ) : (
                <tbody>
                  {logs.length === 0 && (
                    <tr><td colSpan={6} className={crud.empty}>No audit logs found</td></tr>
                  )}
                  {logs.map((log) => {
                    const expanded = expandedRows.has(log.id);
                    const parsed = parseChanges(log.changes);
                    const hasChanges = parsed !== null;
                    return (
                      <Fragment key={log.id}>
                        <tr>
                          <td>
                            {hasChanges && (
                              <button
                                className={styles.expandBtn}
                                onClick={() => toggleRow(log.id)}
                                aria-label={expanded ? 'Collapse changes' : 'Expand changes'}
                                aria-expanded={expanded}
                              >
                                {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                              </button>
                            )}
                          </td>
                          <td className={styles.when}>
                            {new Date(log.timestamp).toLocaleString()}
                            <div className={crud.onlyMobile}>{log.userId || '-'}</div>
                          </td>
                          <td className={crud.primary}>{spaced(log.entityType)}</td>
                          <td className={`${crud.mono} ${crud.hideMobile}`}>{log.entityId}</td>
                          <td>
                            <span className={`${styles.stamp} ${STAMP[log.action] || ''}`}>
                              {log.action}
                            </span>
                          </td>
                          <td className={crud.hideMobile}>{log.userId || '-'}</td>
                        </tr>
                        {expanded && hasChanges && (
                          <tr className={styles.changesRow}>
                            <td colSpan={6}>
                              <div className={styles.changesWrap}>
                                <table className={styles.changesTable}>
                                  <thead>
                                    <tr>
                                      <th>Field</th>
                                      {log.action === 'Update' ? (
                                        <>
                                          <th>Old Value</th>
                                          <th>New Value</th>
                                        </>
                                      ) : (
                                        <th>Value</th>
                                      )}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {Object.entries(parsed!).map(([field, value]) => {
                                      const diff = value as ChangeDiff;
                                      const isUpdateDiff = log.action === 'Update' && diff && typeof diff === 'object' && 'Old' in diff;
                                      return (
                                        <tr key={field}>
                                          <td>{field}</td>
                                          {isUpdateDiff ? (
                                            <>
                                              <td className={styles.oldValue}>{formatValue(field, diff.Old)}</td>
                                              <td className={styles.newValue}>{formatValue(field, diff.New)}</td>
                                            </>
                                          ) : (
                                            <td>{formatValue(field, value)}</td>
                                          )}
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              )}
            </table>
          </div>
          <Pagination
            page={page}
            totalPages={totalPages}
            pageSize={pageSize}
            totalItems={totalCount}
            startIndex={startIndex}
            endIndex={endIndex}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </Card>
        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
