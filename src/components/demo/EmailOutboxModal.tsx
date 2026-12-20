import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import { Modal } from '../ui/Modal';
import { Mail, ExternalLink, Search, Clock } from 'lucide-react';
import { Button } from '../ui/Button';

interface EmailOutboxModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const EmailOutboxModal: React.FC<EmailOutboxModalProps> = ({ isOpen, onClose }) => {
  const { emails } = useApp();
  const [search, setSearch] = useState('');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(emails[0]?.id || null);

  const filtered = emails.filter(
    (e) =>
      e.to.toLowerCase().includes(search.toLowerCase()) ||
      e.subject.toLowerCase().includes(search.toLowerCase()) ||
      e.body.toLowerCase().includes(search.toLowerCase())
  );

  const selectedEmail = emails.find((e) => e.id === selectedEmailId) || filtered[0];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mock Email Outbox"
      subtitle="Simulated email server holding all dispatched notifications, verification links, and invitation tokens."
      maxWidth="3xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-xs text-slate-500 tabular-nums">
            Total {emails.length} emails dispatched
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
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search outbox..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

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
                </div>
                <h4 className="text-sm font-bold text-slate-900 leading-snug">{selectedEmail.subject}</h4>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1">
                  <Clock className="w-3 h-3" />
                  <span>{new Date(selectedEmail.sentAt).toLocaleString()}</span>
                </div>
              </div>

              {/* Message Body */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 font-mono whitespace-pre-wrap leading-relaxed max-h-[220px] overflow-y-auto">
                {selectedEmail.body}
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
