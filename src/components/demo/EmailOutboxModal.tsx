import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { Modal } from '../ui/Modal';
import { Mail, ExternalLink, Search, Clock, RefreshCw } from 'lucide-react';
import { Button } from '../ui/Button';
import { getMailOutbox, type MailOutboxMessage } from '../../services/api';

interface EmailOutboxModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface OutboxEntry {
  id: string;
  to: string;
  subject: string;
  body: string;
  sentAt: string;
  actionUrl?: string;
  actionText?: string;
  /** Server messages come from the backend file transport (MAIL_OUTBOX_DIR). */
  source: 'server' | 'browser';
}

const URL_PATTERN = /(https?:\/\/[^\s<>"']+)/g;

/** Renders plain text with clickable links (verification/invitation URLs). */
const linkifyText = (text: string): React.ReactNode[] =>
  text.split(URL_PATTERN).map((part, index) =>
    index % 2 === 1 ? (
      <a
        key={index}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="text-indigo-600 underline hover:text-indigo-800 break-all"
      >
        {part}
      </a>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  );

const formatDate = (value: string): string => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

export const EmailOutboxModal: React.FC<EmailOutboxModalProps> = ({ isOpen, onClose }) => {
  const { emails } = useApp();
  const [search, setSearch] = useState('');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [serverEmails, setServerEmails] = useState<MailOutboxMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadServerEmails = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      setServerEmails(await getMailOutbox());
    } catch {
      setLoadError('Could not load e-mails from the server outbox.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Reload the server outbox every time the modal opens.
  useEffect(() => {
    if (isOpen) void loadServerEmails();
  }, [isOpen, loadServerEmails]);

  const entries = useMemo<OutboxEntry[]>(
    () =>
      [
        ...serverEmails.map((mail) => ({
          id: `server-${mail.id}`,
          to: mail.to,
          subject: mail.subject,
          body: mail.body,
          sentAt: mail.date,
          source: 'server' as const,
        })),
        ...emails.map((mail) => ({
          id: mail.id,
          to: mail.to,
          subject: mail.subject,
          body: mail.body,
          sentAt: mail.sentAt,
          actionUrl: mail.actionUrl,
          actionText: mail.actionText,
          source: 'browser' as const,
        })),
      ].sort((left, right) => new Date(right.sentAt).getTime() - new Date(left.sentAt).getTime()),
    [serverEmails, emails]
  );

  const filtered = entries.filter(
    (entry) =>
      entry.to.toLowerCase().includes(search.toLowerCase()) ||
      entry.subject.toLowerCase().includes(search.toLowerCase()) ||
      entry.body.toLowerCase().includes(search.toLowerCase())
  );

  const selectedEmail = filtered.find((entry) => entry.id === selectedEmailId) || filtered[0];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mock Email Outbox"
      subtitle="Simulated email server holding all dispatched notifications, verification codes, reset links, and invitation tokens."
      maxWidth="3xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-xs text-slate-500 tabular-nums">
            Total {entries.length} emails dispatched
            {serverEmails.length > 0 ? ` (${serverEmails.length} from server)` : ''}
          </span>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close Outbox
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 min-h-[420px]">
        {/* Left Column: Email List */}
        <div className="md:col-span-2 border-r border-slate-100 pr-3 flex flex-col space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search outbox..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadServerEmails()}
              disabled={isLoading}
              title="Reload server outbox"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {loadError && <p className="text-[11px] text-amber-700 m-0">{loadError}</p>}

          <div className="flex-1 overflow-y-auto space-y-1 max-h-[360px] pr-1">
            {filtered.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">No emails found.</p>
            ) : (
              filtered.map((mail) => (
                <button
                  key={mail.id}
                  onClick={() => setSelectedEmailId(mail.id)}
                  className={`w-full text-left p-2.5 rounded-lg text-xs transition-colors border ${
                    selectedEmail?.id === mail.id
                      ? 'bg-indigo-50/80 border-indigo-200 text-slate-900 font-semibold'
                      : 'border-transparent hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-indigo-700 truncate max-w-[130px]">
                      {mail.to}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {new Date(mail.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-800 truncate mt-0.5">{mail.subject}</p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Column: Email Detail */}
        <div className="md:col-span-3 flex flex-col justify-between pl-1">
          {selectedEmail ? (
            <div className="space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                  <Mail className="w-4 h-4 text-slate-400" />
                  <span>To:</span>
                  <span className="font-semibold text-slate-900">{selectedEmail.to}</span>
                  <span className="ml-auto text-[10px] uppercase tracking-wide text-slate-400">
                    {selectedEmail.source === 'server' ? 'Server outbox' : 'Browser mock'}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 leading-snug">{selectedEmail.subject}</h4>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1">
                  <Clock className="w-3 h-3" />
                  <span>{formatDate(selectedEmail.sentAt)}</span>
                </div>
              </div>

              {/* Message Body */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 font-mono whitespace-pre-wrap leading-relaxed max-h-[220px] overflow-y-auto">
                {linkifyText(selectedEmail.body)}
              </div>

              {/* Clickable Action Link if present */}
              {selectedEmail.actionUrl && (
                <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-indigo-900">Embedded Action Link:</p>
                    <p className="text-[11px] text-indigo-700 truncate">{selectedEmail.actionUrl}</p>
                  </div>
                  <a
                    href={selectedEmail.actionUrl}
                    onClick={() => onClose()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors shrink-0 shadow-xs"
                  >
                    <span>{selectedEmail.actionText || 'Open Link'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-xs text-slate-400">
              Select an email on the left to preview.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
