import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SCHEMES } from '../data/schemes';
import { INITIAL_JOBS } from '../data/jobs';
import { filterAndSortJobs, filterSchemes, getDaysRemaining } from './filterUtils';

test('filterSchemes filters by query, state, and category', () => {
  const healthcare = filterSchemes(INITIAL_SCHEMES, { query: 'Ayushman', category: 'Healthcare' });
  assert.equal(healthcare.length, 1);
  assert.equal(healthcare[0].id, 'ayushman-bharat-pmjay');

  const karnatakaSchemes = filterSchemes(INITIAL_SCHEMES, { state: 'Karnataka' });
  assert.ok(karnatakaSchemes.some((s) => s.id === 'karnataka-ssp-vidyasiri-scholarship'));
  assert.ok(!karnatakaSchemes.some((s) => s.id === 'maharashtra-ladki-bahin-demo'));
});

test('filterAndSortJobs filters 12th pass jobs and sorts closing soon first', () => {
  const jobs12th = filterAndSortJobs(INITIAL_JOBS, { qualification: '12th', sortBy: 'closingSoon' });
  assert.ok(jobs12th.length >= 2);
  assert.ok(jobs12th.every((j) => j.minQualificationLevel === '12th'));

  for (let i = 1; i < jobs12th.length; i++) {
    const prev = new Date(jobs12th[i - 1].closingDate).getTime();
    const curr = new Date(jobs12th[i].closingDate).getTime();
    assert.ok(prev <= curr);
  }
});

test('getDaysRemaining calculates days or returns null for Ongoing', () => {
  assert.equal(getDaysRemaining('Ongoing'), null);
  assert.equal(getDaysRemaining('2026-11-30', new Date('2026-11-20')), 10);
});
