import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from '../js/teacher.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('key is stored trimmed and can be removed', () => {
  const s = mem();
  t.setKey('  abc  ', s);
  assert.equal(t.getKey(s), 'abc');
  t.setKey('', s);
  assert.equal(t.getKey(s), '');
});

test('prompt includes code, compile error and failing tests, truncated', () => {
  const m = t.buildUserMessage({
    exercise: { title: 'Sum', prompt: 'Add two numbers' },
    code: 'x'.repeat(9000),
    result: { compiled: false, compileError: 'line 3: oops' },
    question: '',
  });
  assert.match(m, /Exercise: Sum/);
  assert.match(m, /line 3: oops/);
  assert.match(m, /Please give me a hint/);
  assert.ok(m.length < 6000);
  const m2 = t.buildUserMessage({ code: 'c', result: { compiled: true, tests: [{ name: 'a', passed: false, detail: 'got 1' }, { name: 'b', passed: true }] }, question: 'why?' });
  assert.match(m2, /- a: got 1/);
  assert.ok(!m2.includes('- b:'));
});

test('ask sends the key header and system prompt, returns the reply', async () => {
  let seen;
  const fetchImpl = async (url, o) => { seen = { url, o }; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Look at line 2.' }] } }] }) }; };
  const reply = await t.ask('KEY', [{ role: 'user', text: 'help' }], { fetchImpl });
  assert.equal(reply, 'Look at line 2.');
  assert.equal(seen.o.headers['x-goog-api-key'], 'KEY');
  assert.ok(!seen.url.includes('KEY'));
  const body = JSON.parse(seen.o.body);
  assert.match(body.systemInstruction.parts[0].text, /NEVER write the full solution/);
  assert.equal(body.contents[0].role, 'user');
});

test('ask turns API failures into friendly messages', async () => {
  const fail = (status) => async () => ({ ok: false, status });
  await assert.rejects(t.ask('k', [], { fetchImpl: fail(403) }), /does not work/);
  await assert.rejects(t.ask('k', [], { fetchImpl: fail(429) }), /limit/);
  await assert.rejects(t.ask('k', [], { fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }), /nothing to say/);
});
