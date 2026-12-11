// @ts-check
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { publicArtifactView } from '../src/routes/content/publicArtifacts.js';

const row = {
  id: 'artifact-1',
  userId: 'user-1',
  type: 'html',
  title: 'Orbit demo',
  source: '<canvas></canvas>',
  language: 'html',
  sessionId: 'session-1',
  messageId: 'message-1',
  projectId: 'project-1',
  agentRunId: null,
  visibility: 'unlisted',
  shareToken: 'token-1',
  version: 3,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-02T00:00:00.000Z'),
};

describe('publicArtifactView', () => {
  test('returns the public projection for an unlisted artifact', () => {
    const view = publicArtifactView(row);
    assert.equal(view?.kind, 'artifact');
    assert.equal(view?.source, '<canvas></canvas>');
    assert.equal(view?.version, 3);
    assert.equal(view?.visibility, 'unlisted');
  });

  test('never exposes owner, session, message or project identifiers', () => {
    const view = publicArtifactView(row);
    assert.equal(view && 'userId' in view, false);
    assert.equal(view && 'sessionId' in view, false);
    assert.equal(view && 'messageId' in view, false);
    assert.equal(view && 'projectId' in view, false);
    assert.equal(view && 'shareToken' in view, false);
  });

  test('treats a private artifact like a missing one', () => {
    assert.equal(publicArtifactView({ ...row, visibility: 'private' }), null);
    assert.equal(publicArtifactView(null), null);
  });
});
