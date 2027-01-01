#!/usr/bin/env python3
"""What the public address serves: only the files named here. GitHub Pages publishes everything on the gh-pages branch,
so a source file, a backup or a settings file that lands there can be downloaded by anyone who guesses its address.

  python3 site-src/public_files.py check [REF]   fails if REF (default: origin/gh-pages) holds anything else
  python3 site-src/public_files.py make [REF]    makes the next gh-pages commit from REF (default: HEAD) and prints its id

Publish it, with Mostafa's word:  git push origin <id>:refs/heads/gh-pages   (never push main to gh-pages)
"""
import re, subprocess, sys

PAGES = 'about age-groups app athletes book delete-account faq locations organisations parents prices privacy professionals sample-report terms tests'.split()
APP = r'(index\.html|manifest\.webmanifest|sw\.js|badge\.png|icon-(maskable-)?\d+\.png)'
ALLOWED = re.compile(r'(\.nojekyll|robots\.txt|index\.html|thumb\.png|apple-touch-icon\.png'
                     r'|(ar/)?(%s)/index\.html|ar/index\.html|app/[a-z0-9-]+\.(png|webmanifest|js)|fonts/[\w.-]+\.(woff2|css|txt)|platform/(live/)?%s)' % ('|'.join(PAGES), APP))
# Nothing secret may stand in a page, whatever its name. The publishable key and the address of the database are public by design.
SECRET = re.compile(rb'sb_secret_[\w-]{8}|-----BEGIN [A-Z ]*PRIVATE KEY|\bsk-ant-[\w-]{10}|\bgh[pousr]_\w{30}|\bAKIA[0-9A-Z]{16}|postgres(ql)?://[^\s:"\']+:[^\s@"\']+@|sbp_[a-f0-9]{30}')


def git(*a, **k):
    return subprocess.run(['git', *a], check=True, capture_output=True, **k).stdout


def tree(ref):
    for line in git('ls-tree', '-r', '-z', ref).decode().split('\0')[:-1]:
        info, path = line.split('\t', 1)
        yield info, path


def problems(files):
    for info, path in files:
        if not ALLOWED.fullmatch(path) or info.split()[0] != '100644' and info.split()[0] != '100755':
            yield f'not a public file: {path}'
        elif SECRET.search(git('cat-file', 'blob', info.split()[2])):
            yield f'holds a secret: {path}'


def main():
    what, ref = (sys.argv + ['check'])[1], sys.argv[2] if len(sys.argv) > 2 else None
    if what == 'check':
        bad = list(problems(tree(ref or 'origin/gh-pages')))
        print('\n'.join(bad[:200]) or 'PASS only public files')
        sys.exit(1 if bad else 0)
    if what != 'make':
        sys.exit(__doc__)
    ref = ref or 'HEAD'
    files = [(i, p) for i, p in tree(ref) if ALLOWED.fullmatch(p)]
    bad = list(problems(files))
    if bad or not any(p == 'index.html' for _, p in files):
        sys.exit('\n'.join(bad) or 'no index.html')
    import os, tempfile
    with tempfile.TemporaryDirectory() as d:
        env = {**os.environ, 'GIT_INDEX_FILE': d + '/index'}
        git('update-index', '-z', '--index-info', input=''.join(f'{i}\t{p}\0' for i, p in files).encode(), env=env)
        made = git('write-tree', env=env).decode().strip()
    source = git('rev-parse', '--short', ref).decode().strip()
    print(git('commit-tree', made, '-p', 'origin/gh-pages', '-m', f'Public files of {source}').decode().strip())


main()
