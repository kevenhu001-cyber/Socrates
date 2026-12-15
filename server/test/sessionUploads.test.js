import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initDb, getDb, closeDb } from '../src/db/index.js';
import { users, sessions, messages, files } from '../src/db/schema/index.js';
import {
  stageSessionUploads,
  safeUploadName,
} from '../src/services/codeInterpreter/sessionUploads.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe('stageSessionUploads', { skip: !databaseUrl }, () => {
  before(() => {
    initDb(databaseUrl);
  });
  after(async () => {
    await closeDb();
  });

  async function makeSource(content) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'upload-src-'));
    const filePath = path.join(dir, randomUUID());
    await fs.writeFile(filePath, content);
    return filePath;
  }

  async function insertFile(db, overrides) {
    const id = randomUUID();
    const storagePath = await makeSource(`body-of-${id}`);
    await db.insert(files).values({
      id,
      name: 'doc.txt',
      mimeType: 'text/plain',
      kind: 'text',
      size: 10,
      sha256: id.replace(/-/g, '').slice(0, 32),
      storagePath,
      ...overrides,
    });
    return { id, storagePath };
  }

  test('stages sessionId-linked and message-referenced files; refuses other users', async () => {
    const db = getDb();
    const userId = randomUUID();
    const otherUserId = randomUUID();
    const sessionId = randomUUID();
    await db.insert(users).values([
      { id: userId, email: `up-${userId}@test.local`, passwordHash: 'test' },
      { id: otherUserId, email: `up-${otherUserId}@test.local`, passwordHash: 'test' },
    ]);
    await db.insert(sessions).values({ id: sessionId, userId, title: 'uploads' });

    // Leg 1: file whose files.sessionId was set at upload time.
    const linked = await insertFile(db, {
      userId,
      sessionId,
      name: 'linked.csv',
      mimeType: 'text/csv',
      kind: 'csv',
    });
    // Leg 2: file uploaded before the session existed — only reachable
    // through the message attachments pointer.
    const referenced = await insertFile(db, {
      userId,
      name: 'ref.pdf',
      mimeType: 'application/pdf',
      kind: 'pdf',
    });
    // Trap: same id referenced in a message but owned by another user.
    const foreign = await insertFile(db, { userId: otherUserId, name: 'foreign.txt' });
    // Same-name collision under a different fileId.
    const dupe = await insertFile(db, {
      userId,
      sessionId,
      name: 'linked.csv',
      mimeType: 'text/csv',
      kind: 'csv',
    });

    await db.insert(messages).values({
      sessionId,
      role: 'user',
      content: 'see attachments',
      attachments: [
        { fileId: referenced.id, name: 'ref.pdf', mime: 'application/pdf', size: 10 },
        { fileId: foreign.id, name: 'foreign.txt', mime: 'text/plain', size: 10 },
        { fileId: 'not-a-uuid', name: 'junk', mime: 'text/plain', size: 1 },
      ],
    });

    const scratchDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scratch-'));
    const uploadsDir = path.join(scratchDir, 'uploads');
    await stageSessionUploads(userId, sessionId, scratchDir);

    const staged = (await fs.readdir(uploadsDir)).sort();
    assert.deepEqual(staged, ['.manifest.json', 'linked-2.csv', 'linked.csv', 'ref.pdf'].sort());
    // Content really was copied, and name collision got a -2 suffix.
    const firstBody = await fs.readFile(path.join(uploadsDir, 'linked.csv'), 'utf8');
    const secondBody = await fs.readFile(path.join(uploadsDir, 'linked-2.csv'), 'utf8');
    assert.equal(firstBody, `body-of-${linked.id}`);
    assert.equal(secondBody, `body-of-${dupe.id}`);
    assert.equal(
      await fs.readFile(path.join(uploadsDir, 'ref.pdf'), 'utf8'),
      `body-of-${referenced.id}`,
    );

    const manifest = JSON.parse(await fs.readFile(path.join(uploadsDir, '.manifest.json'), 'utf8'));
    assert.equal(manifest['linked.csv'].fileId, linked.id);
    assert.equal(manifest['linked-2.csv'].fileId, dupe.id);
    assert.equal(manifest['ref.pdf'].fileId, referenced.id);
    assert.ok(!manifest['foreign.txt'], 'other user file must never be staged');

    // Second run is a no-op sync — same listing, same manifest.
    await stageSessionUploads(userId, sessionId, scratchDir);
    assert.deepEqual((await fs.readdir(uploadsDir)).sort(), staged);

    // Removing the message reference unstages only that copy.
    await db.delete(messages);
    await stageSessionUploads(userId, sessionId, scratchDir);
    const afterPrune = (await fs.readdir(uploadsDir)).sort();
    assert.deepEqual(afterPrune, ['.manifest.json', 'linked-2.csv', 'linked.csv'].sort());
  });
});

describe('safeUploadName', () => {
  test('strips separators, control chars and caps length', () => {
    assert.equal(safeUploadName('report final.pdf'), 'report final.pdf');
    assert.equal(safeUploadName('../../etc/passwd'), 'passwd');
    assert.equal(safeUploadName('a/b\\c:d*e?.txt'), 'b_c_d_e_.txt');
    assert.equal(safeUploadName('   '), 'file');
    assert.ok(safeUploadName('x'.repeat(500) + '.csv').length <= 120);
    assert.equal(safeUploadName('nul\u0000byte.txt'), 'nul_byte.txt');
  });
});
