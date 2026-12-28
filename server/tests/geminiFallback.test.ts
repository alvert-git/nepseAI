import assert from 'node:assert/strict';
import test from 'node:test';
import { runWithModelFallback } from '../src/services/geminiService';

const fail = (status: number) => Object.assign(new Error('raw provider error'), { status });

test('a busy Gemini is retried and then succeeds', async () => {
  let calls = 0;
  const res = await runWithModelFallback('gemini-3.8-flash', async () => {
    calls += 1;
    if (calls <= 3) throw fail(503);
    return 'ok';
  }, [0, 0]);
  assert.equal(res.data, 'ok');
  assert.equal(calls, 4);
});

test('retired models are never called and other models are not retried after a permanent error', async () => {
  const called: string[] = [];
  await assert.rejects(
    runWithModelFallback('gemini-2.5-flash', async (m) => {
      called.push(m);
      throw fail(403);
    }, [0, 0]),
    /Check your Gemini API key/,
  );
  assert.deepEqual(called, ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']);
});

test('users see a readable message instead of the raw provider error', async () => {
  await assert.rejects(runWithModelFallback('gemini-3.8-flash', async () => { throw fail(503); }, [0, 0]), /very busy/);
  await assert.rejects(runWithModelFallback('gemini-3.8-flash', async () => { throw fail(429); }, [0, 0]), /usage limit/);
});
