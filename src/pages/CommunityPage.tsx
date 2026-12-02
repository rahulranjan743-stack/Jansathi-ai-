import React, { useState } from 'react';
import { MapPin, Calendar, Clock, Users, Share2, Flag, Check, HelpCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { INDIAN_STATES } from '../data/constants';

export const CommunityPage: React.FC = () => {
  const {
    communityEvents,
    registerForEvent,
    volunteerRegistrations,
    registerVolunteer,
    submitReport,
    user,
  } = useApp();

  const [stateFilter, setStateFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [registeredIds, setRegisteredIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [volName, setVolName] = useState(user?.fullName || '');
  const [volEmail, setVolEmail] = useState(user?.email || '');
  const [volState, setVolState] = useState(user?.state || 'Karnataka');
  const [volDistrict, setVolDistrict] = useState(user?.district || '');
  const [volArea, setVolArea] = useState('Scholarship Documentation Help');
  const [volDone, setVolDone] = useState(false);

  const [repTarget, setRepTarget] = useState('');
  const [repReason, setRepReason] = useState('Outdated Camp Date / Venue');
  const [repDetails, setRepDetails] = useState('');
  const [repDone, setRepDone] = useState(false);

  const filteredEvents = communityEvents.filter((ev) => {
    if (stateFilter !== 'All' && ev.state !== stateFilter) return false;
    if (typeFilter !== 'All' && ev.type !== typeFilter) return false;
    return true;
  });

  const handleShare = (evId: string, title: string) => {
    const shareText = `${title} — Check citizen details on JanSathi AI`;
    navigator.clipboard?.writeText(shareText).catch(() => {});
    setCopiedId(evId);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
          Community Awareness & Local Camps
        </h1>
        <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
          State-wise announcements, district health & registration camps, volunteer outreach, and community help desk.
        </p>
      </div>

      {/* Filters */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter community events by state"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-sm text-[#243449] dark:text-[#F1F5F9]"
        >
          <option value="All">All States</option>
          {INDIAN_STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter community events by category"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-sm text-[#243449] dark:text-[#F1F5F9]"
        >
          <option value="All">All Campaign Types</option>
          <option value="Health Camp">Health Camp</option>
          <option value="Scholarship Awareness">Scholarship Awareness</option>
          <option value="Registration Camp">Registration Camp</option>
          <option value="State Announcement">State Announcement</option>
          <option value="District Opportunity">District Opportunity</option>
        </select>
      </div>

      {/* Events Grid */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredEvents.map((ev) => {
          const isJoined = registeredIds.includes(ev.id);
          return (
            <article key={ev.id} className="js-card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                  <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">{ev.type}</span>
                  <span aria-hidden="true">·</span>
                  <span>{ev.state}</span>
                </div>

                <h2 className="mt-2 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9] leading-snug">
                  {ev.title}
                </h2>
                <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">{ev.organizer}</p>

                <p className="mt-3 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">{ev.description}</p>

                <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-1.5 text-xs text-[#243449] dark:text-[#CBD5E1]">
                  <p className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7] mt-0.5 shrink-0" />
                    <span>{ev.location} ({ev.district})</span>
                  </p>
                  <p className="flex items-center gap-2 tabular-nums">
                    <Calendar className="w-3.5 h-3.5 text-[#D99527] shrink-0" />
                    <span>{ev.date}</span>
                    <Clock className="w-3.5 h-3.5 text-[#94A3B8] ml-2 shrink-0" />
                    <span>{ev.time}</span>
                  </p>
                  <p className="text-[#66758A] dark:text-[#AAB8C8]">Registration: {ev.registrationInfo}</p>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex items-center justify-between gap-2">
                <span className="text-xs text-[#66758A] dark:text-[#AAB8C8] inline-flex items-center gap-1 tabular-nums">
                  <Users className="w-3.5 h-3.5" /> {ev.registeredCount} interested
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleShare(ev.id, ev.title)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-medium text-[#243449] dark:text-[#AAB8C8] cursor-pointer"
                  >
                    {copiedId === ev.id ? <Check className="w-3.5 h-3.5 text-[#21865B]" /> : <Share2 className="w-3.5 h-3.5" />}
                    {copiedId === ev.id ? 'Copied' : 'Share'}
                  </button>

                  <button
                    type="button"
                    disabled={isJoined}
                    onClick={() => {
                      registerForEvent(ev.id);
                      setRegisteredIds((prev) => [...prev, ev.id]);
                    }}
                    className={`px-3.5 py-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
                      isJoined
                        ? 'bg-[#21865B] text-white'
                        : 'bg-[#168C83] hover:bg-[#12776f] text-white'
                    }`}
                  >
                    {isJoined ? 'Registered' : 'Register Interest'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Volunteer + Help Desk + Report Outdated Information */}
      <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 js-card p-6">
          <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Volunteer Registration
          </h2>
          <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Help rural and senior citizens in your district verify scheme documents and avoid fraud.
          </p>

          {volDone && (
            <div className="mt-4 p-3 rounded-[10px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#21865B]/30 text-xs text-[#21865B] dark:text-[#34D399]">
              Volunteer registration recorded ({volunteerRegistrations.length} local volunteers active).
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!volName.trim() || !volEmail.trim() || !volDistrict.trim()) return;
              registerVolunteer({
                name: volName.trim(),
                email: volEmail.trim(),
                state: volState,
                district: volDistrict.trim(),
                areaOfHelp: volArea,
              });
              setVolDone(true);
            }}
            className="mt-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={volName}
                onChange={(e) => setVolName(e.target.value)}
                placeholder="Full Name"
                aria-label="Volunteer Full Name"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="email"
                required
                value={volEmail}
                onChange={(e) => setVolEmail(e.target.value)}
                placeholder="Email Address"
                aria-label="Volunteer Email"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <select
                aria-label="Volunteer State"
                value={volState}
                onChange={(e) => setVolState(e.target.value)}
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={volDistrict}
                onChange={(e) => setVolDistrict(e.target.value)}
                placeholder="District"
                aria-label="Volunteer District"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>

            <select
              aria-label="Area of help"
              value={volArea}
              onChange={(e) => setVolArea(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="Scholarship Documentation Help">Scholarship Documentation Help</option>
              <option value="Health Camp & PM-JAY Desk">Health Camp & PM-JAY Desk</option>
              <option value="Regional Translation (Hindi / Kannada)">Regional Translation (Hindi / Kannada)</option>
              <option value="Farmer e-KYC Guidance">Farmer e-KYC Guidance</option>
            </select>

            <button type="submit" className="px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold cursor-pointer">
              Register as Volunteer
            </button>
          </form>
        </section>

        <section className="lg:col-span-6 space-y-6">
          <div className="js-card p-6">
            <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-[#168C83] dark:text-[#2CB6A7]" /> Community Help Desk
            </h2>
            <p className="mt-2 text-sm text-[#66758A] dark:text-[#CBD5E1] leading-relaxed">
              Need help understanding income certificate formats, bonafide attestations, or portal errors? Reach citizen desk coordinators at{' '}
              <span className="font-semibold text-[#15345B] dark:text-white">citizen-help@jansathi.demo</span> or visit your district CSC / Grama One center.
            </p>
          </div>

          <div className="js-card p-6">
            <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <Flag className="w-5 h-5 text-[#D99527]" /> Report Outdated Information
            </h2>
            <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Spotted a closed camp, wrong portal link, or revised eligibility date? Flag it for moderator verification.
            </p>

            {repDone && (
              <p className="mt-3 text-xs font-semibold text-[#21865B] dark:text-[#34D399]">
                Report submitted to the Admin review queue. Thank you!
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!repTarget.trim() || !repDetails.trim()) return;
                submitReport({
                  targetId: 'community-general',
                  targetTitle: repTarget.trim(),
                  targetType: 'community',
                  reason: repReason,
                  details: repDetails.trim(),
                  reporterEmail: user?.email || 'citizen@jansathi.demo',
                });
                setRepTarget('');
                setRepDetails('');
                setRepDone(true);
              }}
              className="mt-4 space-y-3"
            >
              <input
                type="text"
                required
                value={repTarget}
                onChange={(e) => setRepTarget(e.target.value)}
                placeholder="Scheme, job, or camp title"
                aria-label="Listing title to report"
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <select
                aria-label="Report category"
                value={repReason}
                onChange={(e) => setRepReason(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                <option value="Outdated Camp Date / Venue">Outdated Camp Date / Venue</option>
                <option value="Broken Official Portal Link">Broken Official Portal Link</option>
                <option value="Revised Deadline or Criteria">Revised Deadline or Criteria</option>
              </select>
              <textarea
                rows={2}
                required
                value={repDetails}
                onChange={(e) => setRepDetails(e.target.value)}
                placeholder="Describe the update needed..."
                aria-label="Report details"
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <button type="submit" className="px-4 py-2 rounded-[11px] bg-[#15345B] hover:bg-[#204A78] text-white text-xs font-semibold cursor-pointer">
                Submit Accuracy Report
              </button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
};
