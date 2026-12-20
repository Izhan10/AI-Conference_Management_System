import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import {
  Info,
  Radio,
  Pause,
  Play,
  Clock,
  Shield,
  FileText,
  UserCheck,
  Activity,
  Search,
} from 'lucide-react';

export const AdminActivityPage: React.FC = () => {
  const { activityFeed, conferences, users } = useApp();

  const [isPaused, setIsPaused] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'submission' | 'review' | 'registration' | 'admin' | 'decision'>('ALL');
  const [dateFilter, setDateFilter] = useState('');

  const totalPending = conferences.filter((c) => c.status === 'Pending Approval').length;

  const hourlyData = [
    { hour: '00:00', events: 18, approvals: 4 },
    { hour: '03:00', events: 24, approvals: 6 },
    { hour: '06:00', events: 39, approvals: 12 },
    { hour: '09:00', events: 68, approvals: 22 },
    { hour: '12:00', events: 84, approvals: 31 },
    { hour: '15:00', events: 72, approvals: 25 },
    { hour: '18:00', events: 49, approvals: 14 },
    { hour: '21:00', events: 27, approvals: 9 },
  ];
  const maxEvents = 90;

  const filteredEvents = activityFeed.filter((evt) => {
    if (typeFilter !== 'ALL' && evt.type !== typeFilter) return false;
    if (userSearch.trim()) {
      const q = userSearch.toLowerCase();
      if (
        !evt.user.toLowerCase().includes(q) &&
        !evt.description.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    if (dateFilter && !evt.timestamp.startsWith(dateFilter)) {
      return false;
    }
    return true;
  });

  const getEventIcon = (type: string) => {
    if (type === 'admin' || type === 'decision') return <Shield className="w-4 h-4 text-emerald-600" />;
    if (type === 'registration') return <UserCheck className="w-4 h-4 text-blue-600" />;
    if (type === 'review' || type === 'submission') return <FileText className="w-4 h-4 text-amber-600" />;
    return <Activity className="w-4 h-4 text-slate-500" />;
  };

  const getBadgeClass = (type: string) => {
    if (type === 'admin' || type === 'decision') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (type === 'registration') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (type === 'review' || type === 'submission') return 'bg-amber-50 text-amber-700 border-amber-200';
    return 'bg-slate-50 text-slate-700 border-slate-200';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
          Activity monitor
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Real-time health telemetry and live event streams across AICMS.
        </p>
      </div>

      <div className="bg-[#fefce8] border border-[#fef08a] rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-slate-800 text-xs sm:text-sm">
        <div className="flex items-start gap-3">
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Live telemetry stream updates automatically when users submit papers, evaluate reviews, or request conference approvals.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold text-xs">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>{isPaused ? 'Paused' : 'Ingest Active'}</span>
        </div>
      </div>

      {/* 3 Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#2563eb] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                ACTIVE USERS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {users.length + 42}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">
                  authors, chairs &amp; reviewers
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#059669] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                RECORDED EVENTS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {activityFeed.length + 370}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">system actions</span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#d97706] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                PENDING ITEMS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {totalPending}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">
                  awaiting desk review
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 24-Hour Stacked Bar Chart */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              System Load &amp; Action Throughput (24-Hour Cycle)
            </h3>
            <p className="text-xs text-slate-500">
              Aggregated submissions, reviews, and administrator decisions per window.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium text-slate-500">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-blue-600 inline-block" />
              <span>Total Events</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
              <span>Approvals</span>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4">
          <div className="grid grid-cols-8 gap-3 sm:gap-6 items-end h-44">
            {hourlyData.map((slot) => {
              const heightPercent = Math.round((slot.events / maxEvents) * 100);
              return (
                <div key={slot.hour} className="flex flex-col items-center h-full justify-end group">
                  <div className="text-[10px] text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity mb-1 font-semibold">
                    {slot.events}
                  </div>
                  <div className="w-full max-w-[42px] bg-slate-100 rounded-t-lg relative flex flex-col justify-end overflow-hidden h-full">
                    <div
                      style={{ height: `${heightPercent}%` }}
                      className="w-full bg-blue-500 hover:bg-blue-600 transition-all rounded-t-sm flex flex-col justify-end"
                    >
                      <div
                        style={{ height: `${Math.round((slot.approvals / slot.events) * 100)}%` }}
                        className="w-full bg-emerald-500/90"
                      />
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500 mt-2">{slot.hour}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Stream + E11-US1 Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-red-500 animate-pulse" />
            <h3 className="text-sm font-bold text-slate-900">Live Telemetry Feed</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter by user or event..."
                className="bg-white border border-slate-200 rounded-lg pl-8 pr-2.5 py-1 text-xs text-slate-800"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-700"
            >
              <option value="ALL">All Types</option>
              <option value="submission">Submission</option>
              <option value="review">Review</option>
              <option value="registration">Registration</option>
              <option value="decision">Decision</option>
              <option value="admin">Admin</option>
            </select>

            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700"
            />

            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                isPaused
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume Feed</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause Feed</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
          {filteredEvents.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-sm">
              No activity events match the selected filters.
            </div>
          ) : (
            filteredEvents.map((evt) => (
              <div
                key={evt.id}
                className="p-4 sm:px-6 hover:bg-slate-50/70 transition-colors flex items-start gap-4"
              >
                <div className="p-2 rounded-xl bg-slate-100 border border-slate-200/70 shrink-0 mt-0.5">
                  {getEventIcon(evt.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span
                      className={`text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full border ${getBadgeClass(
                        evt.type
                      )}`}
                    >
                      {evt.type}
                    </span>
                    <span className="text-xs font-bold text-slate-800">{evt.user}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 leading-snug">{evt.description}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-medium text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(evt.timestamp).toLocaleString()}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
