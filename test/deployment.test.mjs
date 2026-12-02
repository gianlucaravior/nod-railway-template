import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const compose = read('compose.yaml');
const workflow = read('.github/workflows/images.yml');
const version = read('NOD_VERSION').trim();

test('Nod release pin is valid and workflow publishes latest images', () => {
  assert.match(version, /^nod-v\d+\.\d+\.\d+$/);
  assert.equal((workflow.match(/branches: \[main, vps\]/g) || []).length, 2);
  assert.ok(workflow.includes('echo "tag=${ref#nod-v}"'));
  assert.ok(workflow.includes('IMAGE_LATEST: ghcr.io/${{ steps.version.outputs.owner }}/${{ matrix.image }}:latest'));
  assert.ok(workflow.includes('docker push "ghcr.io/${{ steps.version.outputs.owner }}/${{ matrix.image }}:${{ steps.version.outputs.tag }}"'));
  assert.ok(workflow.includes('docker push "ghcr.io/${{ steps.version.outputs.owner }}/${{ matrix.image }}:latest"'));
});

test('all Nod images use the fixed GHCR owner and latest tag', () => {
  for (const image of ['server', 'workspace', 'browser', 'runtime']) {
    const reference = `ghcr.io/gianlucaravior/nod-vps-${image}:latest`;
    assert.ok(compose.includes(reference), `missing pinned image reference ${reference}`);
    assert.ok(workflow.includes(`nod-vps-${image}`));
  }
  assert.match(workflow, /aquasecurity\/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25 # v0\.36\.0/);
});

test('only the Nod server joins the pre-existing cloudflared network', () => {
  assert.match(compose, /server:[\s\S]*?networks: \[backend, control, outbound, cloudflared-net\]/);
  assert.match(compose, /cloudflared-net:\n\s+external: true\n\s+name: cloudflared-net/);
  assert.equal((compose.match(/cloudflared-net/g) || []).length, 3);
  assert.doesNotMatch(compose, /^\s*ports:/m);
});

test('proxy and workspace names satisfy upstream restrictions and stay private', () => {
  assert.match(compose, /container_name: nod-server/);
  assert.match(compose, /container_name: nod-workspace-nod/);
  assert.match(compose, /container_name: nod-browser-nod/);
  assert.match(compose, /WORKSPACE_CONTAINER: nod-workspace-nod/);
  assert.match(compose, /BROWSER_CONTAINER: nod-browser-nod/);
  assert.match(compose, /DOCKER_HOST: tcp:\/\/runtime:2375/);
  assert.match(compose, /\/var\/run\/docker\.sock:\/var\/run\/docker\.sock:ro/);
  assert.match(compose, /workspace-network:[\s\S]*?cap_add: \[NET_ADMIN\]/);
  assert.match(compose, /network_mode: service:workspace-network/);
});

test('literal memory ceilings fit the documented 6 GiB VPS budget', () => {
  const limits = [...compose.matchAll(/^\s+mem_limit:\s+(\d+)m$/gm)].map((match) => Number(match[1]));
  assert.deepEqual(limits.sort((a, b) => a - b), [64, 128, 512, 1024, 1536, 2048]);
  assert.ok(limits.reduce((sum, value) => sum + value, 0) < 6 * 1024);
  assert.doesNotMatch(compose, /\$\{[^}]+:-[^}]+\}/);
});

test('secret environment variables are key-only and the public origin is configured', () => {
  for (const name of ['NOD_AUTH_TOKEN', 'NOD_VAULT_KEY', 'DATABASE_URL', 'POSTGRES_PASSWORD']) {
    assert.match(compose, new RegExp(`^\\s+${name}:\\s*$`, 'm'));
  }
  assert.match(read('example.env'), /^NOD_AUTH_TOKEN=$/m);
  assert.match(read('example.env'), /^NOD_VAULT_KEY=$/m);
  assert.match(read('example.env'), /^POSTGRES_PASSWORD=$/m);
  assert.match(compose, /NOD_PUBLIC_URL: https:\/\/nod\.rav-cloud\.de/);
  assert.match(compose, /PORT: 4310/);
  assert.match(compose, /NOD_ANALYTICS_ENABLED: false/);
});

test('the deployment has no obsolete platform artifacts', () => {
  for (const path of [
    'template.json',
    'TEMPLATE_OVERVIEW.md',
    'build_source.py',
    'upsert.py',
    'publish.py',
    'status.py',
    'deploy_as_stranger.py',
    'template-id',
    'template-id.n8n-labs',
    'images/Dockerfile.server',
    'images/Dockerfile.workspace',
    'images/Dockerfile.browser',
    'images/server-entry.sh',
    'images/workspace-entry.sh',
    'images/browser-entry.sh',
    'test/relay.test.mjs',
    'test/pin.test.mjs',
    'e2e.py',
    'test/compose.yaml',
  ]) assert.equal(existsSync(join(root, path)), false, `${path} should be removed`);
  assert.match(read('deployment/Dockerfile.runtime'), /COPY deployment\/self-host\/docker-proxy\.mjs/);
  assert.match(workflow, /cp deployment\/Dockerfile\.runtime upstream\/deployment\/self-host\/Dockerfile\.runtime/);
});
