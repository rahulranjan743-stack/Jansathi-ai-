import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Calendar, Sliders } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { NotificationCategory } from '../types';

const CATEGORIES: Array<'All' | NotificationCategory> = [
  'All',
  'New Schemes',
  'New Jobs',
  'Deadlines',
  'Scholarships',
  'Important Updates',
  'Saved Updates',
];

export const NotificationsPage: React.FC = () => {
  const {
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    reminderPrefs,
    updateReminderPrefs,
    schemes,
    jobs,
    savedSchemeIds,
    savedJobIds,
  } = useApp();

  const [category, setCategory] = useState<'All' | NotificationCategory>('All');

  const filtered = notifications.filter((n) => {
    if (category === 'All') return true;
    if (category === 'Saved Updates') {
      return (
        n.category === 'Saved Updates' ||
        (n.relatedId && (savedSchemeIds.includes(n.relatedId) || savedJobIds.includes(n.relatedId)))
      );
    }
    return n.category === category;
  });

  const calendarDeadlines = [
    ...schemes
      .filter((s) => s.deadline !== 'Ongoing')
      .map((s) => ({
        id: s.id,
        title: s.shortTitle || s.title,
        date: s.deadline,
        type: 'Scheme' as const,
        to: `/schemes/${s.id}`,
        saved: savedSchemeIds.includes(s.id),
      })),
    ...jobs.map((j) => ({
      id: j.id,
      title: j.title,
      date: j.closingDate,
      type: 'Gov Job' as const,
      to: `/jobs/${j.id}`,
      saved: savedJobIds.includes(j.id),
    })),
  ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Notifications & Deadline Tracker
          </h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Stay ahead of upcoming closing dates and review demonstration opportunity alerts.
          </p>
        </div>

        <button
          type="button"
          onClick={markAllNotificationsRead}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:border-[#168C83] cursor-pointer shrink-0"
        >
          <CheckCheck className="w-4 h-4 text-[#21865B] dark:text-[#34D399]" /> Mark all as read
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Notifications Feed */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label="Notification categories">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-[#168C83] text-white'
                    : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filtered.length === 0 ? (
              <div className="js-card p-8 text-center text-sm text-[#66758A] dark:text-[#AAB8C8]">
                No notifications in this category.
              </div>
            ) : (
              filtered.map((n) => (
                <article
                  key={n.id}
                  className={`rounded-[15px] border p-5 transition-colors ${
                    n.read
                      ? 'border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B]'
                      : 'border-[#356AC3]/40 bg-[#E7EEF7]/70 dark:bg-[#1E324B]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-[#66758A] dark:text-[#AAB8C8] flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">{n.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{n.date}</span>
                      {n.isDemoSample && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Demo Alert</span>
                        </>
                      )}
                    </div>

                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => markNotificationRead(n.id)}
                        className="text-xs font-semibold text-[#356AC3] dark:text-[#60A5FA] hover:underline shrink-0 cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                  </div>

                  <h2 className="mt-1.5 font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">{n.title}</h2>
                  <p className="mt-1 text-sm text-[#243449] dark:text-[#CBD5E1]">{n.message}</p>

                  {n.relatedId && n.relatedType && (
                    <Link
                      to={n.relatedType === 'scheme' ? `/schemes/${n.relatedId}` : `/jobs/${n.relatedId}`}
                      className="mt-3 inline-block text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline"
                    >
                      Inspect opportunity details
                    </Link>
                  )}
                </article>
              ))
            )}
          </div>
        </div>

        {/* Deadline Calendar + Preferences */}
        <div className="lg:col-span-5 space-y-6">
          <section className="js-card p-6">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[#168C83] dark:text-[#2CB6A7]" /> Upcoming Deadline Calendar
            </h2>
            <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Chronological schedule of scheme and recruitment closing dates.
            </p>

            <div className="mt-4 divide-y divide-[#E2E8F0] dark:divide-[#26384F] max-h-[380px] overflow-y-auto">
              {calendarDeadlines.map((item) => (
                <div key={`${item.type}-${item.id}`} className="py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-[#66758A] dark:text-[#AAB8C8]">
                      {item.type} {item.saved ? '· Saved' : ''}
                    </span>
                    <Link to={item.to} className="block font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:text-[#168C83] truncate mt-0.5">
                      {item.title}
                    </Link>
                  </div>
                  <span className="font-mono font-semibold text-[#D99527] dark:text-[#F29D38] tabular-nums shrink-0">
                    {item.date}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="js-card p-6">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <Sliders className="w-5 h-5 text-[#168C83] dark:text-[#2CB6A7]" /> Reminder Preferences
            </h2>
            <div className="mt-4 space-y-3 text-sm">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[#243449] dark:text-[#CBD5E1]">Email Deadline Digests</span>
                <input
                  type="checkbox"
                  checked={reminderPrefs.emailAlerts}
                  onChange={(e) => updateReminderPrefs({ emailAlerts: e.target.checked })}
                  className="rounded border-[#E2E8F0] accent-[#168C83]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[#243449] dark:text-[#CBD5E1]">Scholarship Window Alerts</span>
                <input
                  type="checkbox"
                  checked={reminderPrefs.scholarshipUpdates}
                  onChange={(e) => updateReminderPrefs({ scholarshipUpdates: e.target.checked })}
                  className="rounded border-[#E2E8F0] accent-[#168C83]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[#243449] dark:text-[#CBD5E1]">New Government Job Alerts</span>
                <input
                  type="checkbox"
                  checked={reminderPrefs.jobNotifications}
                  onChange={(e) => updateReminderPrefs({ jobNotifications: e.target.checked })}
                  className="rounded border-[#E2E8F0] accent-[#168C83]"
                />
              </label>

              <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#26384F] flex items-center justify-between gap-3">
                <label htmlFor="remind-days" className="text-[#243449] dark:text-[#CBD5E1] flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-[#94A3B8]" /> Remind me before
                </label>
                <select
                  id="remind-days"
                  value={reminderPrefs.deadlineDaysBefore}
                  onChange={(e) => updateReminderPrefs({ deadlineDaysBefore: Number(e.target.value) })}
                  className="px-3 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-xs font-semibold text-[#243449] dark:text-[#F1F5F9]"
                >
                  <option value={3}>3 days</option>
                  <option value={7}>7 days</option>
                  <option value={14}>14 days</option>
                </select>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
};
