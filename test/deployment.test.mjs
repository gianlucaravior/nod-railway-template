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
const numericVersion = version.replace(/^nod-v/, '');

test('Nod release pin is a valid tag and matches the example image tag', () => {
  assert.match(version, /^nod-v\d+\.\d+\.\d+$/);
  assert.match(read('example.env'), new RegExp(`^NOD_IMAGE_TAG=${numericVersion.replaceAll('.', '\\.')}$`, 'm'));
  assert.match(workflow, /ref: \$\{\{ steps\.version\.outputs\.ref \}\}/);
});

test('all Nod images are versioned GHCR packages built by the workflow', () => {
  for (const image of ['server', 'workspace', 'browser', 'runtime']) {
    assert.match(compose, new RegExp(`ghcr\\.io/\\$\\{NOD_IMAGE_OWNER:[^}]+\\}/nod-vps-${image}:\\$\\{NOD_IMAGE_TAG:`));
    assert.ok(workflow.includes(`nod-vps-${image}`));
  }
  assert.match(workflow, /aquasecurity\/trivy-action/);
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

test('memory ceilings fit the documented 6 GiB VPS budget', () => {
  const env = read('example.env');
  const memory = (name) => {
    const value = env.match(new RegExp(`^${name}=(\\d+)(m|g)$`, 'm'));
    assert.ok(value, `${name} must have an explicit memory ceiling`);
    return Number(value[1]) * (value[2] === 'g' ? 1024 : 1);
  };
  const totalMiB = ['NOD_SERVER_MEMORY', 'NOD_WORKSPACE_MEMORY', 'NOD_BROWSER_MEMORY', 'NOD_POSTGRES_MEMORY']
    .reduce((sum, name) => sum + memory(name), 0) + 128 + 64;
  assert.ok(totalMiB < 6 * 1024, `container ceilings total ${totalMiB} MiB`);
  for (const name of ['NOD_SERVER_MEMORY', 'NOD_WORKSPACE_MEMORY', 'NOD_BROWSER_MEMORY', 'NOD_POSTGRES_MEMORY']) {
    assert.ok(compose.includes(`\${${name}:-`), `${name} must configure a Compose memory limit`);
  }
});

test('required secrets fail closed and the public origin is configured', () => {
  for (const name of ['NOD_AUTH_TOKEN', 'NOD_VAULT_KEY', 'NOD_POSTGRES_PASSWORD']) {
    assert.match(compose, new RegExp(`\\$\\{${name}:\\?`));
    assert.match(read('example.env'), new RegExp(`^${name}=$`, 'm'));
  }
  assert.match(compose, /NOD_PUBLIC_URL: \$\{NOD_PUBLIC_URL:-https:\/\/nod\.rav-cloud\.de\}/);
  assert.match(compose, /PORT: \$\{PORT:-4310\}/);
  assert.match(read('example.env'), /^NOD_PUBLIC_URL=https:\/\/nod\.rav-cloud\.de$/m);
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
