import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { handlingDecision, requestBoundSolutionAnswers } = await vite.ssrLoadModule('/src/solutionExecution.ts');
const { MatchSolutionPicker } = await vite.ssrLoadModule('/src/MatchSolutionPicker.tsx');
const { DemoProvider } = await vite.ssrLoadModule('/src/DemoContext.tsx');
await vite.close();
const solution = { id: 'sql-one', name: '固定查询接口', config: { method: 'txt-2-sql', testCount: 1 } };
function result(first, second) {
  return { query: 'routing test', matches: [{ id: 'a', name: '缺陷明细', score: first, solutionIds: [solution.id] }, { id: 'b', name: '检验结果', score: second, solutionIds: ['other-sql'] }], solutionStates: [{ ...solution, enabled: true }] };
}

test('normalized top-two threshold includes 60:40 and uses unrounded scores', () => {
  for (const [first, second, expected] of [[.53, .20, false], [.6, .4, true], [.5, .5, true], [.4, .6, true], [.6001, .3999, false], [.3, .1, false]]) {
    const value = result(first, second);
    assert.equal(handlingDecision(value).needsConfirmation, expected);
    const before = structuredClone(value);
    handlingDecision(value);
    assert.deepEqual(value, before);
  }
  const jev = { ...result(.53, .2), recognition: { probabilities: { a: .51, b: .49 } } };
  assert.equal(handlingDecision(jev).needsConfirmation, true);
  jev.matches = jev.matches.slice(0, 1);
  assert.equal(handlingDecision(jev).needsConfirmation, true, 'top-K presentation must not hide the runner-up');
});

test('automatic routing calls only the winning binding and never substitutes another method', async () => {
  const previous = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (_url, options) => { sent.push(JSON.parse(options.body)); return new Response(JSON.stringify({ status: 'succeeded', answer: 'actual result', id: 'task' })); };
  try {
    const value = result(.53, .2);
    const answers = await requestBoundSolutionAnswers(value, [solution], new AbortController().signal, 'company');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].input.intent_id, 'a');
    assert.equal(sent[0].solution_id, solution.id);
    assert.equal(answers[0].automatic, true);
    for (const blocked of [result(.6, .4), { ...value, solutionStates: [] }, { ...value, matches: [{ ...value.matches[0], solutionIds: [] }, value.matches[1]] }, { ...value, matches: [{ ...value.matches[0], isFallback: true }, value.matches[1]] }, result(0, 0)]) {
      assert.deepEqual(await requestBoundSolutionAnswers(blocked, [solution], new AbortController().signal, 'company'), []);
    }
    assert.equal(sent.length, 1);
  } finally { globalThis.fetch = previous; }
});

test('confirmation selects an intent and exposes no solution dropdown', () => {
  const render = value => renderToStaticMarkup(createElement(DemoProvider, { companyId: 'routing-test' }, createElement(MatchSolutionPicker, { result: value, solutions: [solution], onAnswer() {} })));
  const ambiguous = render(result(.6, .4));
  assert.equal((ambiguous.match(/type="radio"/g) ?? []).length, 2);
  assert.match(ambiguous, /确认意图并执行/);
  assert.doesNotMatch(ambiguous, /<select/);
  const automatic = render(result(.53, .2));
  assert.doesNotMatch(automatic, /<select|<button|type="radio"/);
  assert.match(automatic, /固定查询接口/);
});
