import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_APPLICATION_TIMELINE_ENTRIES,
  canUserModifyApplication,
  isTerminalApplicationStatus,
  sliceApplicationTimeline,
} from './applicationHelpers';

test('sliceApplicationTimeline caps timeline entries to 15 keeping the newest entries', () => {
  const entries = Array.from({ length: 20 }, (_, i) => ({
    status: 'Under Verification' as const,
    date: `2026-01-${String(i + 1).padStart(2, '0')}`,
    note: `Step ${i + 1}`,
  }));

  const sliced = sliceApplicationTimeline(entries);
  assert.equal(sliced.length, MAX_APPLICATION_TIMELINE_ENTRIES);
  assert.equal(sliced[0]?.note, 'Step 6');
  assert.equal(sliced[sliced.length - 1]?.note, 'Step 20');
});

test('isTerminalApplicationStatus identifies Approved and Rejected as terminal', () => {
  assert.equal(isTerminalApplicationStatus('Approved'), true);
  assert.equal(isTerminalApplicationStatus('Rejected'), true);
  assert.equal(isTerminalApplicationStatus('Applied'), false);
  assert.equal(isTerminalApplicationStatus('Under Verification'), false);
});

test('canUserModifyApplication locks terminal applications for citizens but allows admins', () => {
  assert.equal(canUserModifyApplication('Approved', 'citizen'), false);
  assert.equal(canUserModifyApplication('Rejected', undefined), false);
  assert.equal(canUserModifyApplication('Approved', 'admin'), true);
  assert.equal(canUserModifyApplication('Applied', 'citizen'), true);
});
