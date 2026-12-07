import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hostPolicy, hostAllowed } from '../apps/server/intent-recognition/dist/server.js';

test('Host policy defaults to the loopback origin only', () => {
  const policy = hostPolicy('http://127.0.0.1:10231');
  assert.ok(policy.hosts.has('127.0.0.1:10231'));
  assert.equal(policy.hosts.has('localhost:10231'), false);
  assert.ok(policy.origins.has('http://127.0.0.1:10231'));
});

test('Host policy adds explicitly allowed hosts and their http/https origins', () => {
  const policy = hostPolicy('http://127.0.0.1:10231', ' localhost:10231 , studio.example.com ');
  assert.ok(policy.hosts.has('localhost:10231'));
  assert.ok(policy.hosts.has('studio.example.com'));
  assert.ok(policy.origins.has('http://localhost:10231'));
  assert.ok(policy.origins.has('https://studio.example.com'));
});

test('Host policy rejects malformed entries', () => {
  assert.throws(() => hostPolicy('http://127.0.0.1:10231', 'http://evil.com/x'), /ALLOWED_HOSTS/);
  assert.throws(() => hostPolicy('http://127.0.0.1:10231', 'a b'), /ALLOWED_HOSTS/);
});

test('Host matching tolerates a missing port on either side', () => {
  const byName = hostPolicy('http://127.0.0.1:10231', 'intent.example.invalid');
  assert.equal(hostAllowed(byName, 'intent.example.invalid:10231'), true);
  assert.equal(hostAllowed(byName, 'intent.example.invalid'), true);
  assert.equal(hostAllowed(byName, 'evil.qunl.com:10231'), false);
  assert.equal(hostAllowed(byName, '127.0.0.1:10231'), true);
  assert.equal(hostAllowed(byName, '127.0.0.1:9999'), false);

  const byPort = hostPolicy('http://127.0.0.1:10231', 'intent.example.invalid:10231');
  assert.equal(hostAllowed(byPort, 'intent.example.invalid'), true);
  assert.equal(hostAllowed(byPort, 'intent.example.invalid:10231'), true);
  assert.equal(hostAllowed(byPort, 'intent.example.invalid:8080'), false);
});
