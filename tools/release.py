"""Cut a SatSet Dock release: python3 tools/release.py 1.0.1 "What changed, one line".

Sets the version everywhere, refreshes the installed-file inventory, builds dist/SatSet-Dock-<version>.zip
and writes latest.json, the signed feed the dock reads to learn about new versions.
The .zip holds the signed extension folder, since GitHub releases won't take a .zxp.
The signing key lives outside the repo, in ../signing/ by default; never commit it.
"""
import base64, hashlib, json, os, re, subprocess, sys, tempfile, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sign_zxp import sign

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, 'extension')
KEYDIR = os.environ.get('SATSET_SIGNING', os.path.join(ROOT, '..', 'signing'))
KEY, CERT = os.path.join(KEYDIR, 'satset-dock.key'), os.path.join(KEYDIR, 'satset-dock.crt')
REPO = json.load(open(os.path.join(ROOT, 'tools', 'repo.json')))


def edit(rel, pattern, repl):
    p = os.path.join(EXT, rel)
    text, n = re.subn(pattern, repl, open(p, encoding='utf-8').read())
    if not n:
        sys.exit('No version found in ' + rel)
    open(p, 'w', encoding='utf-8').write(text)


def main():
    if len(sys.argv) < 3 or not re.fullmatch(r'\d+\.\d+\.\d+', sys.argv[1]):
        sys.exit(__doc__)
    version, notes = sys.argv[1], sys.argv[2]
    if not REPO.get('owner') or not REPO.get('repo'):
        sys.exit('Fill in owner and repo in tools/repo.json first.')
    for f in (KEY, CERT):
        if not os.path.exists(f):
            sys.exit('Signing file missing: ' + f)

    edit('CSXS/manifest.xml', r'(ExtensionBundleVersion="|<Extension Id="com\.satset\.dock\.panel" Version=")\d+\.\d+\.\d+', r'\g<1>' + version)
    edit('index.html', r'(<meta name="satset-version" content=")\d+\.\d+\.\d+', r'\g<1>' + version)
    edit('jsx/host.jsx', r'(SatSetDockCEP = \{version:")\d+\.\d+\.\d+', r'\g<1>' + version)
    edit('updates.js', r"(var FEED_REPO = ')[^']*", r'\g<1>' + REPO['owner'] + '/' + REPO['repo'])

    # The dock checks these hashes before it offers to reload into a version installed on disk.
    inv_path = os.path.join(EXT, 'update.json')
    inv = json.load(open(inv_path))
    inv['version'] = version
    inv['files'] = {f: hashlib.sha256(open(os.path.join(EXT, f), 'rb').read()).hexdigest() for f in inv['files']}
    open(inv_path, 'w').write(json.dumps(inv, indent=2) + '\n')

    os.makedirs(os.path.join(ROOT, 'dist'), exist_ok=True)
    out = os.path.join(ROOT, 'dist', 'SatSet-Dock-%s.zip' % version)
    with tempfile.TemporaryDirectory() as tmp:
        zxp = os.path.join(tmp, 'dock.zxp')
        sign(EXT, KEY, CERT, zxp)
        # Same bytes as the .zxp, so the folder keeps its signature and AE loads it without debug mode.
        with zipfile.ZipFile(zxp) as src, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as dst:
            for item in src.infolist():
                if not item.filename.endswith('/'):
                    dst.writestr('com.satset.dock/' + item.filename, src.read(item.filename))
            dst.write(os.path.join(ROOT, 'tools', 'INSTALL.txt'), 'INSTALL.txt')

    # The payload is signed as exact bytes, so the dock verifies what it parses.
    page = 'https://github.com/%s/%s/releases/tag/v%s' % (REPO['owner'], REPO['repo'], version)
    payload = json.dumps({'version': version, 'url': page, 'notes': notes,
                          'sha256': hashlib.sha256(open(out, 'rb').read()).hexdigest()}, separators=(',', ':')).encode()
    sig = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', KEY], input=payload, capture_output=True, check=True).stdout
    feed = {'payload': base64.b64encode(payload).decode(), 'sig': base64.b64encode(sig).decode()}
    open(os.path.join(ROOT, 'latest.json'), 'w').write(json.dumps(feed, indent=2) + '\n')

    print('Built', os.path.relpath(out, ROOT), 'and latest.json for v' + version)
    print('Next: commit, tag v%s, publish a GitHub release with the .zip, then push latest.json.' % version)


if __name__ == '__main__':
    main()
