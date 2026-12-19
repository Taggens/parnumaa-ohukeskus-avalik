'use strict';

const { setTimeout: sleep } = require('node:timers/promises');
const deployments = '/repos/{owner}/{repo}/pages/deployments';
const failed = new Set([
  'deployment_failed', 'deployment_content_failed', 'deployment_cancelled', 'deployment_lost'
]);

// A run-scoped artifact listing can be empty even after a successful upload.
// Submit each exact upload ID once. An explicit terminal failure may request
// one fresh snapshot from the caller; never resubmit on an ambiguous API error.
module.exports = async function deploy({ github, core, repo, revision, artifactId, allowRetry = false, wait = sleep }) {
  if (!/^[1-9]\d*$/.test(artifactId) || !Number.isSafeInteger(Number(artifactId))) {
    throw new Error('Missing or invalid Pages upload ID');
  }
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Invalid snapshot revision');

  const oidc_token = await core.getIDToken();
  let created;
  try {
    const response = await github.request('POST ' + deployments, {
      ...repo, artifact_id: Number(artifactId), pages_build_version: revision, oidc_token,
      request: { signal: AbortSignal.timeout(30000) }
    });
    created = response.data;
  } catch (error) {
    // The Octokit error can include the request body with the OIDC token.
    throw new Error('Pages deployment request failed: ' + (error.status || 'network error'));
  }
  const id = created.id || created.status_url?.split('/').pop() || revision;
  core.info('Submitted Pages artifact ' + artifactId + ' for ' + revision + ', deployment ' + id);
  const deadline = Date.now() + 600000;
  let errors = 0;
  let delay = 5000;
  while (Date.now() + delay < deadline) {
    await wait(delay);
    let status;
    try {
      const { data } = await github.request('GET ' + deployments + '/{id}', {
        ...repo, id, request: { signal: AbortSignal.timeout(15000) }
      });
      status = data.status;
      errors = 0;
    } catch (error) {
      const code = error.status;
      if (++errors >= 5 || (code && code < 500 && ![404, 408, 429].includes(code))) {
        throw new Error('Pages status request failed: ' + (code || 'network error'));
      }
      const retryAfter = Number(error.response?.headers?.['retry-after']) || 0;
      delay = Math.max(1000 * retryAfter, Math.min(delay * 2, 30000));
      core.warning('Retrying Pages status check: ' + (code || 'network error'));
      continue;
    }
    core.info('Pages status: ' + status);
    if (status === 'succeed') {
      core.setOutput('page_url', created.page_url);
      return;
    }
    if (status === 'deployment_failed' && allowRetry) {
      core.warning('Pages deployment failed; retry once with a fresh snapshot.');
      core.setOutput('retryable', 'true');
      return;
    }
    if (failed.has(status)) throw new Error('Pages deployment ended: ' + status);
    delay = Math.min(delay * 1.5, 30000);
  }
  throw new Error('Pages deployment did not confirm success within 10 minutes');
};
