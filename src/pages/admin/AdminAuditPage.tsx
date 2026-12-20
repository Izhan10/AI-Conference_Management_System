import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import { exportToCsv } from '../../services/mockFiles';
import { Download, Search, Info, Lock } from 'lucide-react';

export const AdminAuditPage: React.FC = () => {
  const { auditLogs, addToast } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');

  const uniqueActions = Array.from(new Set(auditLogs.map((l) => l.action)));

  const filtered = auditLogs.filter((log) => {
    if (actionFilter !== 'ALL' && log.action !== actionFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${log.action} ${log.userEmail} ${log.targetId || ''} ${log.details}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleExportCsv = () => {
    const headers = ['ID', 'Timestamp', 'Operator', 'Role', 'Action', 'Target', 'Details'];
    const rows = filtered.map((l) => [
      l.id,
      l.timestamp,
      l.userEmail,
      l.userRole,
      l.action,
      l.targetId || 'SYSTEM',
      l.details,
    ]);
    exportToCsv('aicms_audit_logs_immutable.csv', headers, rows);
    addToast('Audit CSV Exported', `Exported ${filtered.length} immutable audit log rows.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Audit logs</h1>
          <p className="text-sm text-slate-500 mt-1">
            Immutable, read-only administrative trail for governance, compliance, and dispute resolution.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold shadow-xs cursor-pointer"
        >
          <Download className="w-4 h-4 text-blue-600" />
          <span>Export Audit CSV</span>
        </button>
      </div>

      <div className="bg-[#fefce8] border border-[#fef08a] rounded-xl px-4 py-3 flex items-start gap-3 text-slate-800 text-xs sm:text-sm">
        <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Audit records are strictly read-only. Every approval decision, password change, and governance update is permanently logged without edit or delete capability.
        </p>
      </div>

      {/* 3 Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#2563eb] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                TOTAL LOGS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {auditLogs.length}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">audit events</span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#059669] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                FILTERED ROWS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {filtered.length}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">visible entries</span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#d97706] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                INTEGRITY STATUS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  100%
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">
                  append-only read-only
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="bg-white border border-slate-200/90 rounded-xl px-3 py-1.5 text-xs sm:text-sm text-slate-700 font-medium shadow-xs cursor-pointer"
          >
            <option value="ALL">All Actions ({auditLogs.length})</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs font-medium">
            <Lock className="w-3 h-3" /> Read-Only Ledger
          </span>
        </div>

        <div className="relative sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search actor, action, target, details..."
            className="w-full bg-white border border-slate-200/90 rounded-xl pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-800 shadow-xs"
          />
        </div>
      </div>

      {/* Read-Only Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-6">Timestamp</th>
                <th className="py-3.5 px-4">Operator</th>
                <th className="py-3.5 px-4">Action</th>
                <th className="py-3.5 px-4">Target Entity</th>
                <th className="py-3.5 px-6">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/60">
                  <td className="py-3.5 px-6 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString()}
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-slate-800">{log.userEmail}</td>
                  <td className="py-3.5 px-4">
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold text-[11px]">
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs text-slate-700">{log.targetId || 'SYSTEM'}</td>
                  <td className="py-3.5 px-6 text-slate-600">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
