import assert from 'node:assert/strict';
import test from 'node:test';
import { env } from '../src/config/env';
import { askBackupAi, hasBackupAi } from '../src/services/backupAi';

const reply = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
const validate = (value: unknown) => {
  if (!(value as { ok?: boolean }).ok) throw new Error('wrong shape');
  return value as { ok: boolean };
};

async function run(replies: Response[]) {
  const hosts: string[] = [];
  const fake = (async (url: string) => {
    hosts.push(new URL(url).host);
    return replies.shift()!;
  }) as unknown as typeof fetch;
  return { answer: await askBackupAi('hi', validate, fake), hosts };
}

test('backups are tried in order and skipped without a key', async () => {
  Object.assign(env, { groqApiKey: 'g', mistralApiKey: 'm' });
  assert.deepEqual(await run([reply('{"ok":true}')]), { answer: { ok: true }, hosts: ['api.groq.com'] });
  const both = ['api.groq.com', 'api.mistral.ai'];
  assert.deepEqual(await run([reply('', 429), reply('{"ok":true}')]), { answer: { ok: true }, hosts: both });
  assert.deepEqual(await run([reply('not json'), reply('{}')]), { answer: null, hosts: both });

  env.groqApiKey = '';
  assert.deepEqual((await run([reply('{"ok":true}')])).hosts, ['api.mistral.ai']);
  env.mistralApiKey = '';
  assert.equal(hasBackupAi(), false);
  assert.deepEqual(await run([]), { answer: null, hosts: [] });
});
