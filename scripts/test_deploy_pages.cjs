'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const deploy = require('./deploy_pages.cjs');

const repo = { owner: 'example', repo: 'weather' };
const revision = 'a'.repeat(40);
const page_url = 'https://example.github.io/weather/';
const path = '/repos/{owner}/{repo}/pages/deployments';
const failure = status => Object.assign(new Error('private request body'), { status });

function fixture(...responses) {
  const calls = [], outputs = [], delays = [];
  const core = {
    getIDToken: async () => 'test-oidc',
    setOutput: (...args) => outputs.push(args),
    info() {}, warning() {}
  };
  const github = {
    async request(route, params) {
      calls.push({ route, params });
      const data = responses.shift();
      if (data instanceof Error) throw data;
      if (!data) throw failure(400);
      return { data };
    }
  };
  const run = (artifactId = '16785015170', allowRetry = false) => deploy({
    github, core, repo, revision, artifactId, allowRetry, wait: async ms => delays.push(ms)
  });
  return { run, calls, outputs, delays };
}

test('publish by upload ID even when no artifact list is available', async () => {
  const { run, calls, outputs } = fixture({ id: 'published', page_url }, { status: 'succeed' });
  await run();
  assert.deepEqual(calls.map(c => c.route), ['POST ' + path, 'GET ' + path + '/{id}']);
  const { request, ...body } = calls[0].params;
  assert.deepEqual(body, { ...repo, artifact_id: 16785015170, pages_build_version: revision, oidc_token: 'test-oidc' });
  assert.equal(calls[1].params.id, 'published');
  assert.deepEqual(outputs, [['page_url', page_url]]);
});

test('missing or imprecise upload IDs block deployment', async () => {
  const { run, calls } = fixture();
  for (const id of ['', '0', '-1', '123x', '9007199254740993']) await assert.rejects(run(id), /upload ID/);
  assert.equal(calls.length, 0);
});

test('a failed creation is never replayed and the error excludes the request body', async () => {
  const { run, calls } = fixture(failure(502));
  await assert.rejects(run(), { message: 'Pages deployment request failed: 502' });
  assert.equal(calls.length, 1);
});

test('retry only status reads and follow the deployment returned by Pages', async () => {
  const { run, calls, delays } = fixture({ status_url: 'https://example.com/status/42', page_url },
    failure(503), { status: 'deployment_in_progress' }, { status: 'succeed' });
  await run();
  assert.deepEqual(calls.slice(1).map(c => c.params.id), ['42', '42', '42']);
  assert.ok(delays[1] > delays[0]);
});

test('terminal states and repeated read errors do not report success', async () => {
  for (const status of ['deployment_failed', 'deployment_content_failed', 'deployment_cancelled', 'deployment_lost']) {
    const { run, outputs } = fixture({ page_url }, { status });
    await assert.rejects(run(), new RegExp(status));
    assert.deepEqual(outputs, []);
  }
  const { run, calls } = fixture({ page_url }, ...Array(5).fill(failure(503)));
  await assert.rejects(run(), /503/);
  assert.equal(calls.length, 6);
});

test('only an opted-in, explicit Pages deployment failure asks for a fresh attempt', async () => {
  const { run, calls, outputs } = fixture({ page_url }, { status: 'deployment_failed' });
  await run('16785015170', true);
  assert.deepEqual(calls.map(c => c.route), ['POST ' + path, 'GET ' + path + '/{id}']);
  assert.deepEqual(outputs, [['retryable', 'true']]);
  for (const status of ['deployment_content_failed', 'deployment_cancelled', 'deployment_lost']) {
    const next = fixture({ page_url }, { status });
    await assert.rejects(next.run('16785015171', true), new RegExp(status));
    assert.deepEqual(next.outputs, []);
  }
  const unknown = fixture(failure(502));
  await assert.rejects(unknown.run('16785015171', true), /502/);
  assert.deepEqual(unknown.outputs, []);
  assert.equal(unknown.calls.length, 1);
});
