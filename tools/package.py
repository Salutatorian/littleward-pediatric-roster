"""Build portable releases from official, checksum-pinned Node runtimes."""
from pathlib import Path
import hashlib
import io
import json
import sys
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
VERSION = '24.23.0'
TARGETS = {
    'windows-x64': ('win-x64.zip', '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772'),
    'macos-arm64': ('darwin-arm64.tar.gz', 'fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6'),
    'macos-x64': ('darwin-x64.tar.gz', 'fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666'),
}

def build(target):
    suffix, expected = TARGETS[target]
    name = f'node-v{VERSION}-{suffix}'
    url = f'https://nodejs.org/dist/v{VERSION}/{name}'
    with urllib.request.urlopen(url, timeout=120) as response:
        payload = response.read()
    actual = hashlib.sha256(payload).hexdigest()
    if actual != expected:
        raise ValueError(f'Runtime checksum mismatch for {name}')
    base = name.removesuffix('.zip').removesuffix('.tar.gz')
    windows = target.startswith('windows')
    if windows:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            runtime = archive.read(f'{base}/node.exe')
            license_text = archive.read(f'{base}/LICENSE')
    else:
        with tarfile.open(fileobj=io.BytesIO(payload), mode='r:gz') as archive:
            runtime = archive.extractfile(f'{base}/bin/node').read()
            license_text = archive.extractfile(f'{base}/LICENSE').read()
    output = ROOT / 'dist'
    output.mkdir(exist_ok=True)
    destination = output / f'Scheduler-{target}.zip'
    files = ['server.mjs', 'request-policy.mjs', 'launch.mjs', 'package.json', 'README.md', 'ReleaseNotes.md']
    files += ['Start-Scheduler.cmd', 'Start-Scheduler.ps1'] if windows else ['Start-Scheduler.command']
    files += [p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'public').rglob('*')) if p.is_file()]
    with zipfile.ZipFile(destination, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        def add(name, content, executable=False):
            info = zipfile.ZipInfo(f'Scheduler/{name}')
            info.create_system = 3
            info.external_attr = (0o100755 if executable else 0o100644) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, content)
        for item in files:
            add(item, (ROOT / item).read_bytes(), item.endswith('.command'))
        add('runtime/node.exe' if windows else 'runtime/node', runtime, True)
        add('runtime/Node-LICENSE.txt', license_text)
        add('runtime/SOURCE.json', json.dumps({'version': VERSION, 'url': url, 'sha256': expected}, indent=2).encode())
    digest = hashlib.sha256(destination.read_bytes()).hexdigest()
    destination.with_suffix('.zip.sha256').write_text(f'{digest}  {destination.name}\n', encoding='utf-8')
    print(f'Created {destination.name} ({destination.stat().st_size} bytes)')

if __name__ == '__main__':
    build(sys.argv[1])
