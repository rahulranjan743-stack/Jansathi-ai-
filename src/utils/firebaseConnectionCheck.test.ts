import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreRestProbeUrl,
  classifyRestProbeStatus,
  hasValidFirebaseConfig,
  isFirestoreOfflineError,
} from './firebaseConnectionCheck';

test('hasValidFirebaseConfig validates real configs and rejects empty/placeholder configs', () => {
  assert.equal(
    hasValidFirebaseConfig({
      projectId: 'avid-pixel-pxctm',
      apiKey: 'AIzaSyTestKey123',
      appId: '1:269702654614:web:abc',
      firestoreDatabaseId: 'ai-studio-jansathiai-123',
    }),
    true,
  );
  assert.equal(
    hasValidFirebaseConfig({
      projectId: 'remixed-project-id',
      apiKey: 'AIzaSyTestKey123',
      appId: '1:269702654614:web:abc',
      firestoreDatabaseId: '(default)',
    }),
    false,
  );
  assert.equal(
    hasValidFirebaseConfig({
      projectId: 'avid-pixel-pxctm',
      apiKey: '',
      appId: '1:269702654614:web:abc',
      firestoreDatabaseId: '(default)',
    }),
    false,
  );
  assert.equal(hasValidFirebaseConfig(null), false);
});

test('isFirestoreOfflineError detects offline error messages and unavailable code', () => {
  assert.equal(isFirestoreOfflineError(new Error('Failed to get document because the client is offline.')), true);
  assert.equal(isFirestoreOfflineError({ message: "Backend didn't respond within 10 seconds." }), true);
  assert.equal(isFirestoreOfflineError({ code: 'unavailable', message: 'Network unavailable' }), true);
  assert.equal(isFirestoreOfflineError(new Error('Missing or insufficient permissions.')), false);
  assert.equal(isFirestoreOfflineError(null), false);
});

test('classifyRestProbeStatus distinguishes valid reachable config from invalid config', () => {
  assert.equal(classifyRestProbeStatus(200), 'reachable');
  assert.equal(classifyRestProbeStatus(403), 'reachable');
  assert.equal(classifyRestProbeStatus(400), 'invalid-config');
  assert.equal(classifyRestProbeStatus(404), 'invalid-config');
  assert.equal(classifyRestProbeStatus(503), 'unreachable');
});

test('buildFirestoreRestProbeUrl constructs encoded Firestore REST endpoint', () => {
  const url = buildFirestoreRestProbeUrl({
    projectId: 'avid-pixel-pxctm',
    firestoreDatabaseId: 'ai-studio-db',
    apiKey: 'AIzaTest',
  });
  assert.equal(
    url,
    'https://firestore.googleapis.com/v1/projects/avid-pixel-pxctm/databases/ai-studio-db/documents/test/connection?key=AIzaTest',
  );
});
