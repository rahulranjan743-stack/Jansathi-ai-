import test from 'node:test';
import assert from 'node:assert/strict';
import { redactChatMessageForStorage, redactSensitiveInfo } from './piiRedaction.ts';
import type { ChatMessage } from '../types/index.ts';

test('redactSensitiveInfo masks Aadhaar, PAN, IFSC, phone, bank/card numbers, email, UPI, and credentials', () => {
  const input = [
    'Aadhaar 1234 5678 9012 and 998877665544',
    'PAN ABCDE1234F',
    'IFSC SBIN0001234',
    'Bank account 98765432101234 and a/c no: AC99887766',
    'Mobile +91 9876543210 and 09876543210',
    'Email citizen.help@example.in',
    'UPI rahul.test@okicici',
    'password: mySecret99, otp=445566, Bearer eyJhbGciOiJIUzI1NiJ9.payload',
  ].join(' | ');

  const res = redactSensitiveInfo(input);
  assert.equal(res.hadRedactions, true);

  for (const sensitive of [
    '1234 5678 9012',
    '998877665544',
    'ABCDE1234F',
    'SBIN0001234',
    '98765432101234',
    'AC99887766',
    '9876543210',
    '09876543210',
    'citizen.help@example.in',
    'rahul.test@okicici',
    'mySecret99',
    '445566',
    'eyJhbGciOiJIUzI1NiJ9.payload',
  ]) {
    assert.ok(!res.redactedText.includes(sensitive), `Expected "${sensitive}" to be masked`);
  }

  assert.ok(res.redactedText.includes('[REDACTED_AADHAAR]'));
  assert.ok(res.redactedText.includes('[REDACTED_PAN]'));
  assert.ok(res.redactedText.includes('[REDACTED_IFSC]'));
  assert.ok(res.redactedText.includes('[REDACTED_NUMBER]'));
  assert.ok(res.redactedText.includes('[REDACTED_PHONE]'));
  assert.ok(res.redactedText.includes('[REDACTED_EMAIL]'));
  assert.ok(res.redactedText.includes('[REDACTED_UPI]'));
  assert.ok(res.redactedText.includes('[REDACTED_SECRET]'));
});

test('redactSensitiveInfo preserves normal scheme amounts, dates, and educational terms', () => {
  const safeInput =
    'Am I eligible for PM-USP CSSS if family income is 450000, bank account for PMJDY, 12th marks 88%, deadline 2026-11-30?';
  const res = redactSensitiveInfo(safeInput);

  assert.equal(res.hadRedactions, false);
  assert.equal(res.redactedText, safeInput);
  assert.ok(res.redactedText.includes('450000'));
  assert.ok(res.redactedText.includes('2026-11-30'));
  assert.ok(res.redactedText.includes('bank account for PMJDY'));
});

test('redactChatMessageForStorage redacts both user and assistant messages and failedQuery before localStorage', () => {
  const userMsg: ChatMessage = {
    id: 'msg-u-1',
    role: 'user',
    content: 'My Aadhaar is 4321 8765 1234 and email is user@test.in',
    timestamp: '2026-11-24T10:00:00Z',
    failedQuery: 'Check phone +91 9811122233',
  };

  const assistantMsg: ChatMessage = {
    id: 'msg-a-1',
    role: 'assistant',
    content: 'I masked PAN ABCDE1234F and IFSC HDFC0001234 before answering.',
    timestamp: '2026-11-24T10:00:02Z',
  };

  const userRes = redactChatMessageForStorage(userMsg);
  assert.equal(userRes.hadRedactions, true);
  assert.equal(userRes.sanitized.privacyRedacted, true);
  assert.ok(!userRes.sanitized.content.includes('4321 8765 1234'));
  assert.ok(!userRes.sanitized.content.includes('user@test.in'));
  assert.ok(!userRes.sanitized.failedQuery?.includes('9811122233'));

  const assistantRes = redactChatMessageForStorage(assistantMsg);
  assert.equal(assistantRes.hadRedactions, true);
  assert.equal(assistantRes.sanitized.privacyRedacted, true);
  assert.ok(!assistantRes.sanitized.content.includes('ABCDE1234F'));
  assert.ok(!assistantRes.sanitized.content.includes('HDFC0001234'));
});
