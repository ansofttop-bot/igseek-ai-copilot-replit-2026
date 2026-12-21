import json
from pathlib import Path
import sys
import pexpect

exe, origin = sys.argv[1:]
assert origin.startswith('http://127.0.0.1:')
token = json.loads(sys.stdin.readline())['token']
child = pexpect.spawn(str(Path(exe).absolute()), ['--origin', origin], encoding='utf-8', timeout=30)
try:
    child.expect_exact('Terminal receiving token (hidden):'); child.sendline(token)
    child.expect_exact('Type run to execute this once'); assert token not in child.before
    child.sendline('run'); child.expect_exact('Type send to share this exact output')
    assert 'Filesystem' in child.before
    print('local-df-ready', flush=True)
    assert sys.stdin.readline().strip() == 'send'
    child.sendline('send'); child.expect_exact('Status sent to IGseek.')
    child.sendcontrol('c'); child.expect(pexpect.EOF)
finally:
    child.close(force=True)
