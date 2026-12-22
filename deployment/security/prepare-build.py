"""Apply security updates to the pinned Nod checkout before building its images."""

import re
import shutil
import sys
from pathlib import Path


upstream = Path(sys.argv[1])
security = Path(__file__).parent
node_base = (
    'node:24.21.0-trixie-slim@sha256:'
    '173f125896c3b47ddf056734c7ea789d04595a6a08769a8f78e0df642781fb66'
)
upgrade = (
    'RUN apt-get update -o Acquire::Retries=3 '
    '&& apt-get upgrade -y -o Acquire::Retries=3 '
    '&& rm -rf /var/lib/apt/lists/*'
)

shutil.copyfile(security.parent / 'Dockerfile.runtime', upstream / 'deployment/self-host/Dockerfile.runtime')
for dockerfile in ('deployment/self-host/Dockerfile', 'Dockerfile.workspace',
                   'Dockerfile.browser', 'deployment/self-host/Dockerfile.runtime'):
    path = upstream / dockerfile
    updated, count = re.subn(
        r'^FROM node:\S+(.*)$', rf'FROM {node_base}\1\n{upgrade}', path.read_text(), flags=re.M,
    )
    if not count:
        raise ValueError(f'No Node base found in {dockerfile}')
    path.write_text(updated)

# Keep the frozen pnpm lock and override in sync. The new release has the
# same three runtime dependencies, so the existing resolved links still apply.
lockfile = upstream / 'pnpm-lock.yaml'
lock = lockfile.read_text()
old_integrity = 'sha512-uV2QOWP2nWzsy2aMp8aRibhi9dlzF5Hgh5SHaB9OiTGEyDTiJJyx0uy51QXdyWbtAHNua4XJzUKca3OzKUd3vA=='
new_integrity = 'sha512-/PHUIV1x/hZLpJN8KmyV2aYkT8pll4RjQ59TmhwkL/9B4HdOtlBQ2pos6iB2cfVRzpGHk3HXlRa8sdVYrPjIYw=='
if f'cross-spawn@7.0.6:\n    resolution: {{integrity: {old_integrity}}}' not in lock:
    raise ValueError('Recheck the cross-spawn override for this Nod release')
override = '  cross-spawn@7.0.6: 7.1.0\n'
lock = lock.replace('cross-spawn@7.0.6:', 'cross-spawn@7.1.0:').replace('cross-spawn: 7.0.6', 'cross-spawn: 7.1.0')
lockfile.write_text(lock.replace(old_integrity, new_integrity).replace('overrides:\n', 'overrides:\n' + override, 1))
workspace = upstream / 'pnpm-workspace.yaml'
workspace.write_text(workspace.read_text().replace('overrides:\n', 'overrides:\n' + override, 1))

for package, old_version, lock_name in (
    ('pillow', '12.3.0', 'workspace-artifacts.txt'),
    ('brotli', '1.2.0', 'workspace-video.txt'),
    ('certifi', '2026.7.22', 'workspace-video.txt'),  # GHSA-6q48-6c7w-9gw2
):
    path = upstream / 'src/providers/docker' / lock_name
    pin = (security / f'{package}.txt').read_text()
    updated, count = re.subn(
        rf'^{package}=={re.escape(old_version)} [^\n]*\n(?:    --hash=sha256:[^\n]*\n)+',
        lambda _: pin, path.read_text(), flags=re.M,
    )
    if count != 1:
        raise ValueError(f'Recheck the {package} pin for this Nod release')
    path.write_text(updated)

# Strip the bundled third-party credentials before the pip layer is committed.
# No bytecode is generated during installation, so it cannot retain the keys.
path = upstream / 'Dockerfile.workspace'
dockerfile = path.read_text()
install = '/opt/yt-dlp/bin/pip install --no-cache-dir --require-hashes -r /tmp/workspace-video.txt'
if dockerfile.count(install) != 1:
    raise ValueError('Recheck yt-dlp installation for this Nod release')
script = 'src/providers/docker/disable-shahid.py'
shutil.copyfile(security / 'disable-shahid.py', upstream / script)
dockerfile = dockerfile.replace(
    'RUN python3 -m venv /opt/yt-dlp',
    f'COPY {script} /tmp/disable-shahid.py\nRUN python3 -m venv /opt/yt-dlp',
)
install_without_credentials = (
    install.replace('install ', 'install --no-compile ', 1)
    + ' && /opt/yt-dlp/bin/python /tmp/disable-shahid.py'
)
path.write_text(dockerfile.replace(install, install_without_credentials))
