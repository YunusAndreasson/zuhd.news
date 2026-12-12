"""Reconstruct the two model inputs per trial from Git and check their recorded hashes."""
import hashlib
import json
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
protocol = json.loads((HERE / 'protocol.json').read_text())
base = protocol['base']
task = protocol['task']


def git(*args):
    return subprocess.check_output(['git', *args], cwd=HERE.parent).decode()


files = git('ls-tree', '-r', '--name-only', base).splitlines()
docs = {p for p in files if p.endswith('.md') and not p.startswith(('scripts/', 'content/'))}
snippets = {'public/islands/_map/sheet.ts': (518, 560),
            'scripts/lib/map-markets.test.js': (1002, 1032)}
sources = set(snippets) | {'mobile/lib/cards/record.ts', 'mobile/__tests__/record.test.ts'}


def check(trial):
    condition = trial['condition']
    visible = {'AGENTS.md'}
    if condition == 'A':
        visible = docs
    if condition == 'B':
        visible = visible | {p for p in docs if p.startswith('.claude/') or p == 'mobile/DESIGN.md'}

    def read(path):
        data = (protocol['root'] if path == 'AGENTS.md' and condition != 'A'
                else git('show', base + ':' + path))
        text = '\nFILE ' + path + '\n' + data
        if path in snippets:
            start, end = snippets[path]
            return path + '\n' + '\n'.join(text.splitlines()[start:end])
        return text

    auto = ['AGENTS.md', 'mobile/AGENTS.md', 'shared/chart/record.ts']
    auto = [p for p in auto if p in visible or not p.endswith('.md')]
    assert auto == trial['automatic']
    available = [p for p in files if p in visible or p in sources]
    assert set(trial['requested']) <= set(available)
    initial = (task + '\nOnly the relay runs tests and compilation after submission.\n'
               + ''.join(map(read, auto)))
    selection = (initial + '\nAvailable optional references below. Select only useful files to open '
                 'before implementation, one exact path per line or NONE. No explanation.\n'
                 + '\n'.join(available))
    implementation = (initial + '\nRequested references (record excerpts for large files):\n'
                      + '\n'.join(read(p) for p in available if p in trial['requested'])
                      + '\n' + task + '\nReturn only the full replacement TypeScript module. No fences or notes.')
    assert trial['inputSHA256'] == [hashlib.sha256(text.encode()).hexdigest()
                                    for text in [selection, implementation]], trial['run']


for row in json.loads((HERE / 'trials.json').read_text()):
    check(row)
    print(row['run'], row['condition'], 'verified')
