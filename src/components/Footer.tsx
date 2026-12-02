import React from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { JanSathiLogo } from './JanSathiLogo';

export const Footer: React.FC = () => {
  const { t, setChatbotOpen } = useApp();

  return (
    <footer className="bg-[#15345B] text-[#E7EEF7] border-t border-[#204A78] mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-10 border-b border-[#204A78]">
          <div className="md:col-span-1">
            <JanSathiLogo variant="monochrome" theme="dark" size="md" />
            <p className="mt-3 text-sm text-[#AAB8C8] leading-relaxed">{t.tagline}</p>
            <p className="mt-4 text-xs text-[#94A3B8] leading-relaxed">
              Independent citizen-awareness demonstration platform. Always verify final deadlines and forms on official{' '}
              <span className="font-mono text-white/90">.gov.in</span> / <span className="font-mono text-white/90">.nic.in</span> portals.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">Discovery</h3>
            <ul className="mt-3 space-y-2 text-sm text-[#AAB8C8]">
              <li><Link to="/schemes" className="hover:text-[#F29D38] transition-colors">Find Government Schemes</Link></li>
              <li><Link to="/jobs" className="hover:text-[#F29D38] transition-colors">Government Job Finder</Link></li>
              <li><Link to="/eligibility" className="hover:text-[#F29D38] transition-colors">AI Eligibility Checker</Link></li>
              <li><Link to="/community" className="hover:text-[#F29D38] transition-colors">Community Camps & Alerts</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">Citizen Tools</h3>
            <ul className="mt-3 space-y-2 text-sm text-[#AAB8C8]">
              <li><Link to="/dashboard" className="hover:text-[#F29D38] transition-colors">Citizen Dashboard</Link></li>
              <li><Link to="/applications" className="hover:text-[#F29D38] transition-colors">Application Tracker</Link></li>
              <li><Link to="/notifications" className="hover:text-[#F29D38] transition-colors">Deadline Calendar</Link></li>
              <li>
                <button type="button" onClick={() => setChatbotOpen(true)} className="hover:text-[#2CB6A7] transition-colors cursor-pointer">
                  Ask JanSathi AI Assistant
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">Support & Governance</h3>
            <ul className="mt-3 space-y-2 text-sm text-[#AAB8C8]">
              <li>Citizen Helpdesk: citizen-help@jansathi.demo</li>
              <li>Cyber Fraud Helpline: 1930 (National)</li>
              <li>Accessibility: WCAG AA · EN / HI / KN</li>
              <li>
                <Link to="/admin" className="text-[#2CB6A7] hover:text-[#F29D38] font-medium transition-colors">
                  Moderator / Admin Console
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#94A3B8]">
          <p>© {new Date().getFullYear()} JanSathi AI. Built for Indian citizen awareness and opportunity discovery.</p>
          <p>Demonstration records marked clearly; official portals remain authoritative.</p>
        </div>
      </div>
    </footer>
  );
};
