import React, { useState } from 'react';
import { Plus, Trash2, CheckCircle2, Clock, FileText, Lock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApplicationStatus } from '../types';
import { canUserModifyApplication } from '../utils/applicationHelpers';

const STATUSES: ApplicationStatus[] = [
  'Interested',
  'Preparing Documents',
  'Applied',
  'Under Verification',
  'Approved',
  'Rejected',
];

export const ApplicationsPage: React.FC = () => {
  const { user, applications, addApplication, updateApplication, deleteApplication, schemes, jobs } = useApp();

  const [showAdd, setShowAdd] = useState(false);
  const [selectedType, setSelectedType] = useState<'scheme' | 'job'>('scheme');
  const [selectedOpportunityId, setSelectedOpportunityId] = useState(schemes[0]?.id || '');
  const [status, setStatus] = useState<ApplicationStatus>('Interested');
  const [applicationDate, setApplicationDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [notes, setNotes] = useState('');

  const handleTypeChange = (type: 'scheme' | 'job') => {
    setSelectedType(type);
    setSelectedOpportunityId(type === 'scheme' ? schemes[0]?.id || '' : jobs[0]?.id || '');
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const match =
      selectedType === 'scheme'
        ? schemes.find((s) => s.id === selectedOpportunityId)
        : jobs.find((j) => j.id === selectedOpportunityId);

    if (!match) return;

    addApplication({
      opportunityId: match.id,
      opportunityType: selectedType,
      title: match.title,
      departmentOrOrg: 'department' in match ? match.department : match.organization,
      status,
      applicationDate,
      referenceNumber: referenceNumber.trim(),
      notes: notes.trim(),
      followUpDate,
    });

    setReferenceNumber('');
    setNotes('');
    setFollowUpDate('');
    setShowAdd(false);
  };

  const getProgressPercent = (st: ApplicationStatus): number => {
    const idx = STATUSES.indexOf(st);
    if (st === 'Rejected') return 100;
    return Math.round(((idx + 1) / 5) * 100);
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">My Applications Tracker</h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Track submitted government scheme forms and job applications with reference numbers, status timelines, and follow-up dates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add Application
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="mt-6 js-card p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Track New Opportunity</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="app-type" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Opportunity Type
              </label>
              <select
                id="app-type"
                value={selectedType}
                onChange={(e) => handleTypeChange(e.target.value as 'scheme' | 'job')}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                <option value="scheme">Government Scheme</option>
                <option value="job">Government Job</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="app-opp" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Select Scheme or Recruitment
              </label>
              <select
                id="app-opp"
                value={selectedOpportunityId}
                onChange={(e) => setSelectedOpportunityId(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                {(selectedType === 'scheme' ? schemes : jobs).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="app-status" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Current Status
              </label>
              <select
                id="app-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="app-date" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Application / Start Date
              </label>
              <input
                id="app-date"
                type="date"
                value={applicationDate}
                onChange={(e) => setApplicationDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <label htmlFor="app-ref" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Reference / Acknowledgement No.
              </label>
              <input
                id="app-ref"
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="e.g., KA-SSP-2026-0941"
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <label htmlFor="app-followup" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Follow-Up Reminder Date
              </label>
              <input
                id="app-followup"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="app-notes" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Personal Notes
              </label>
              <input
                id="app-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Documents pending, CSC center visited, etc."
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button type="submit" className="px-5 py-2.5 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold cursor-pointer">
              Save Application
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-medium text-[#243449] dark:text-[#F1F5F9] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Applications List */}
      <div className="mt-6 space-y-5">
        {applications.length === 0 ? (
          <div className="js-card p-10 text-center">
            <FileText className="w-10 h-10 text-[#94A3B8] mx-auto mb-3" />
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">No tracked applications yet</h2>
            <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
              Click “Add Application” above or use “Track Application” on any scheme or job page.
            </p>
          </div>
        ) : (
          applications.map((app) => {
            const pct = getProgressPercent(app.status);
            const isLocked = !canUserModifyApplication(app.status, user?.role);
            return (
              <article key={app.id} className="js-card p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                      <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">
                        {app.opportunityType === 'scheme' ? 'Government Scheme' : 'Government Job'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{app.departmentOrOrg}</span>
                    </div>
                    <h2 className="mt-1 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">{app.title}</h2>
                  </div>

                  <div className="flex items-center gap-2">
                    {isLocked && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#E7EEF7] dark:bg-[#1A293D] text-[11px] font-semibold text-[#15345B] dark:text-[#CBD5E1]">
                        <Lock className="w-3 h-3" /> Finalized
                      </span>
                    )}
                    <select
                      aria-label={`Update status for ${app.title}`}
                      value={app.status}
                      disabled={isLocked}
                      onChange={(e) => updateApplication(app.id, { status: e.target.value as ApplicationStatus })}
                      className="px-3 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-xs font-semibold text-[#243449] dark:text-[#F1F5F9] disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => deleteApplication(app.id)}
                      aria-label={`Delete tracked application ${app.title}`}
                      className="p-2 rounded-lg text-[#94A3B8] hover:text-[#D94B4B] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Progress Indicator */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Stage: {app.status}</span>
                    <span className="font-mono text-[#66758A] dark:text-[#AAB8C8] tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#E7EEF7] dark:bg-[#101B2B] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        app.status === 'Rejected'
                          ? 'bg-[#D94B4B]'
                          : app.status === 'Approved'
                            ? 'bg-[#21865B]'
                            : 'bg-[#168C83]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Editable Metadata */}
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] text-xs">
                  <div>
                    <label className="block text-[#66758A] dark:text-[#AAB8C8] mb-1">Reference Number</label>
                    <input
                      type="text"
                      value={app.referenceNumber}
                      disabled={isLocked}
                      onChange={(e) => updateApplication(app.id, { referenceNumber: e.target.value })}
                      placeholder="Add ref no."
                      className="w-full px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] font-mono text-[#243449] dark:text-[#F1F5F9] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[#66758A] dark:text-[#AAB8C8] mb-1">Follow-Up Reminder</label>
                    <input
                      type="date"
                      value={app.followUpDate}
                      disabled={isLocked}
                      onChange={(e) => updateApplication(app.id, { followUpDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] font-mono text-[#243449] dark:text-[#F1F5F9] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[#66758A] dark:text-[#AAB8C8] mb-1">Personal Notes</label>
                    <input
                      type="text"
                      value={app.notes}
                      disabled={isLocked}
                      onChange={(e) => updateApplication(app.id, { notes: e.target.value })}
                      placeholder="Add notes..."
                      className="w-full px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                {/* Timeline */}
                <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F]">
                  <p className="text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] mb-2">Application Timeline</p>
                  <ol className="space-y-2">
                    {app.timeline.map((step, i) => (
                      <li key={`${step.status}-${i}`} className="flex items-start gap-2.5 text-xs">
                        {i === app.timeline.length - 1 ? (
                          <Clock className="w-3.5 h-3.5 text-[#F29D38] mt-0.5 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#21865B] dark:text-[#34D399] mt-0.5 shrink-0" />
                        )}
                        <span className="font-mono text-[#94A3B8] tabular-nums shrink-0">{step.date}</span>
                        <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{step.status}</span>
                        <span className="text-[#66758A] dark:text-[#AAB8C8]">— {step.note}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </article>
            );
          })
        )}
      </div>
    </main>
  );
};
