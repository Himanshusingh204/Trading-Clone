import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeBackup, readBackup } from '../shared/backup.ts';

test('a backup keeps the journal and leaves the access key out', () => {
  const file = makeBackup([['journal', '[{"id":"a"}]'], ['accessKey', 'secret'], ['capital:IN', '5000']]);
  assert.ok(!file.includes('secret'));
  assert.deepEqual(readBackup(file), [['journal', '[{"id":"a"}]'], ['capital:IN', '5000']]);
});

test('damaged or foreign files are refused', () => {
  for (const text of ['x', '{}', '{"app":"sangam","data":{"journal":"{}"}}', '{"app":"sangam","data":{"journal":5}}']) {
    assert.throws(() => readBackup(text), /not a Sangam backup/);
  }
});
