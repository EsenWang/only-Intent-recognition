import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../apps/server/intent-recognition/dist/store.js';
import { Business } from '../apps/server/intent-recognition/dist/business.js';

// 本地假适配器：按路径返回不同形态，记录收到的请求，避免任何外部依赖。
function startAdapter() {
  const seen = { requests: [] };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.requests.push({ url: req.url, headers: req.headers, body });
    if (req.url === '/sessions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: { id: 'sess-1' } }));
    }
    if (req.url === '/sessions-fail') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'boom' }));
    }
    if (req.url.startsWith('/chat/')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const events = [
        { response_type: 'references', knowledge_references: [{ knowledge_title: 'doc.md', content: '片段', score: 0.9 }] },
        { response_type: 'answer', content: '答' },
        { response_type: 'answer', content: '案' },
        { response_type: 'complete', done: true },
      ];
      for (const event of events) res.write(`event:message\ndata:${JSON.stringify(event)}\n\n`);
      return res.end();
    }
    if (req.url === '/chat-json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '模型回答' } }] }));
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}` })));
}

async function harness(t) {
  const directory = mkdtempSync(join(tmpdir(), 'adapter-custom-'));
  const store = new Store(join(directory, 'test.sqlite'));
  const business = new Business(store);
  const adapter = await startAdapter();
  t.after(() => { adapter.server.close(); store.close(); rmSync(directory, { recursive: true, force: true }); });
  return { business, store, ...adapter };
}

let counter = 0;
const run = (business, extra = {}) => business.execute({
  request_id: `test-${++counter}`,
  handler_id: 'txt-2-api',
  input: { query: '我的快递到哪了？' },
  ...extra,
});

test('自定义请求体模板与响应取值路径', async t => {
  const { business, seen, base } = await harness(t);
  business.configure('txt-2-api', {
    enabled: true, protocol: 'standard', url: `${base}/chat-json`, timeout_ms: 10000,
    body_template: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: '{{query}}' }] }),
    answer_path: 'choices.0.message.content',
  });
  const task = await run(business);
  assert.equal(task.status, 'succeeded');
  assert.equal(task.answer, '模型回答');
  assert.equal(task.data.choices[0].message.content, '模型回答');
  const sent = JSON.parse(seen.requests.at(-1).body);
  assert.equal(sent.model, 'deepseek-chat');
  assert.match(sent.messages[0].content, /我的快递到哪了/);
});

test('请求头里的环境变量缺失时记为凭据错误，配置后正常发送', async t => {
  const { business, seen, base } = await harness(t);
  business.configure('txt-2-api', {
    enabled: true, protocol: 'standard', url: `${base}/chat-json`, timeout_ms: 10000,
    headers: { 'X-Adapter-Key': '{{env:ADAPTER_TEST_KEY}}' },
    body_template: JSON.stringify({ query: '{{query}}' }),
    answer_path: 'choices.0.message.content',
  });
  delete process.env.ADAPTER_TEST_KEY;
  const failed = await run(business);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error.code, 'credential_missing');

  process.env.ADAPTER_TEST_KEY = 'super-secret';
  try {
    const ok = await run(business);
    assert.equal(ok.status, 'succeeded');
    assert.equal(seen.requests.at(-1).headers['x-adapter-key'], 'super-secret');
  } finally {
    delete process.env.ADAPTER_TEST_KEY;
  }
});

test('模板渲染后不是合法 JSON 会在发送前失败', async t => {
  const { business, seen, base } = await harness(t);
  business.configure('txt-2-api', {
    enabled: true, protocol: 'standard', url: `${base}/chat-json`, timeout_ms: 10000,
    body_template: '{"query":"{{query}}"',
  });
  const before = seen.requests.length;
  const task = await run(business);
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'invalid_request_template');
  assert.equal(seen.requests.length, before, '非法模板不应发出请求');
});

test('SSE 事件流拼接 answer 并收集 references', async t => {
  const { business, base } = await harness(t);
  business.configure('rag', {
    enabled: true, protocol: 'sse', url: `${base}/chat/fixed`, timeout_ms: 10000,
    body_template: JSON.stringify({ query: '{{query}}' }),
  });
  const task = await business.execute({ request_id: `test-${++counter}`, handler_id: 'rag', input: { query: '部署方式' } });
  assert.equal(task.status, 'succeeded');
  assert.equal(task.answer, '答案');
  assert.equal(task.references.length, 1);
  assert.equal(task.references[0].title, 'doc.md');
});

test('会话创建成功时把 data.id 替换进地址', async t => {
  const { business, seen, base } = await harness(t);
  business.configure('rag', {
    enabled: true, protocol: 'sse', url: `${base}/chat/{{session_id}}`, session_url: `${base}/sessions`, timeout_ms: 10000,
    body_template: JSON.stringify({ query: '{{query}}' }),
  });
  const task = await business.execute({ request_id: `test-${++counter}`, handler_id: 'rag', input: { query: '继续' } });
  assert.equal(task.status, 'succeeded');
  assert.equal(seen.requests[0].url, '/sessions');
  assert.equal(seen.requests[1].url, '/chat/sess-1');
});

test('会话创建失败记为 adapter_session_failed 并降级', async t => {
  const { business, base } = await harness(t);
  business.configure('rag', {
    enabled: true, protocol: 'sse', url: `${base}/chat/{{session_id}}`, session_url: `${base}/sessions-fail`, timeout_ms: 10000,
    body_template: JSON.stringify({ query: '{{query}}' }),
  });
  const task = await business.execute({ request_id: `test-${++counter}`, handler_id: 'rag', input: { query: '继续' } });
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'adapter_session_failed');
  assert.equal(task.fallback, true);
  assert.equal(task.answer, '3');
});

test('未配置 answer_path 时仍要求统一 JSON 合同', async t => {
  const { business, base } = await harness(t);
  business.configure('txt-2-api', {
    enabled: true, protocol: 'standard', url: `${base}/chat-json`, timeout_ms: 10000,
    body_template: JSON.stringify({ query: '{{query}}' }),
  });
  const task = await run(business);
  // 请求已发出，按现有语义记为 unknown；调用方必须看 error.code 与 fallback
  assert.equal(task.status, 'unknown');
  assert.equal(task.error.code, 'invalid_response');
  assert.equal(task.fallback, true);
});
