import json
import os
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import uvicorn

from . import elevation


class ElevationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.origin = 'http://127.0.0.1:12345'
        with patch.dict(os.environ, ONTOLOGY_TRUSTED_ORIGIN=cls.origin):
            from .command_runtime import app
        root = Path(cls.enterClassContext(tempfile.TemporaryDirectory()))
        cls.enterClassContext(patch.dict(os.environ, PATH=str(root), ONTOLOGY_RUNTIME_ROUTES='{"dev":"ssh:test"}'))
        for name in ('sh', 'cat'):
            (root / name).symlink_to('/bin/' + name)
        (root / 'ssh').write_text('''#!/bin/sh
[ "$*" = "-T -oBatchMode=yes -- test $5" ] || exit 1
exec sh -c "$5"
''')
        (root / 'sudo').write_text('''#!/bin/sh
[ "$1 $2 $3 $5 $6 $7" = "-k -S -p -- sh -c" ] && [ "$SSH_ASKPASS_REQUIRE" = never ] || exit 1
echo $$ > child
while printf 'sudo-rs: %s: ' "$4" >&2 && IFS= read -r reply; do
    if [ "$reply" = simulated ]; then shift 5; exec "$@"; fi
done
''')
        for name in ('ssh', 'sudo'):
            (root / name).chmod(0o700)
        cls.file = root / "target 'file'"
        server = uvicorn.Server(uvicorn.Config(app, port=0, log_level='error'))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join, 3)
        cls.addClassCleanup(setattr, server, 'should_exit', True)
        while not server.started and thread.is_alive():
            time.sleep(.01)
        cls.port = server.servers[0].sockets[0].getsockname()[1]

    def post(self, data, origin=None):
        conn = HTTPConnection('127.0.0.1', self.port, timeout=3)
        self.addCleanup(conn.close)
        path = '/exec/auth' if 'challengeId' in data else '/exec'
        conn.request('POST', path, json.dumps(data), {'Origin': origin or self.origin, 'Connection': 'close'})
        return self.enterContext(conn.getresponse())

    def event(self, response):
        for line in response:
            if line.startswith(b'data:'):
                return json.loads(line[5:])
        self.fail('missing event')

    def save(self):
        self.file.write_text('original')
        return self.post({'elevate': True, 'writeFile': str(self.file), 'stdin': 'saved 🙂', 'cwd': str(self.file.parent)})

    def test_in_place(self):
        self.file.touch()
        self.file.chmod(0o640)
        before = self.file.stat()
        stream = self.save()
        event = self.event(stream)
        self.assertEqual(stream.headers['Access-Control-Allow-Origin'], self.origin)
        self.assertEqual(event['type'], 'auth_required')
        self.assertIn(str(self.file), event['summary'])
        reply = {'challengeId': event['challengeId'], 'secret': 'simulated'}
        self.assertEqual(self.post(reply, 'https://untrusted.example').status, 403)
        self.assertEqual(self.post(reply).status, 204)
        self.assertEqual(self.event(stream), {'type': 'exit', 'exit_code': 0})
        self.assertEqual(self.file.read_text(), 'saved 🙂')
        after = self.file.stat()
        self.assertEqual((before.st_ino, before.st_uid, before.st_mode), (after.st_ino, after.st_uid, after.st_mode))

    def test_ssh_retry(self):
        data = {'elevate': True, 'runtime': 'dev', 'cwd': str(self.file.parent), 'argv': ['cat'], 'stdin': 'payload'}
        self.assertEqual(self.post(data, 'https://untrusted.example').status, 403)
        stream = self.post(data)
        first = self.event(stream)
        self.assertEqual(first['target'], 'ssh:test')
        reply = {'challengeId': first['challengeId'], 'secret': 'wrong'}
        self.assertEqual(self.post(reply).status, 204)
        retry = self.event(stream)
        self.assertTrue(retry['retry'])
        self.assertEqual(self.post(reply).status, 410)
        self.assertEqual(self.post({'challengeId': retry['challengeId'], 'secret': 'simulated'}).status, 204)
        self.assertEqual(self.event(stream), {'type': 'stdout', 'text': 'payload'})
        self.assertEqual(self.event(stream), {'type': 'exit', 'exit_code': 0})

    def test_abort(self):
        for reason in ('cancel', 'disconnect', 'timeout'):
            with self.subTest(reason=reason), patch.object(elevation, 'AUTH_TIMEOUT', .5 if reason == 'timeout' else 60):
                stream = self.save()
                reply = {'challengeId': self.event(stream)['challengeId'], 'cancel': True}
                pid = int((self.file.parent / 'child').read_text())
                if reason == 'cancel':
                    self.assertEqual(self.post(reply).status, 204)
                if reason == 'disconnect':
                    stream.close()
                else:
                    self.assertEqual(self.event(stream)['type'], 'error')
                for _ in range(100):
                    try:
                        os.kill(pid, 0)
                    except ProcessLookupError:
                        break
                    time.sleep(.02)
                else:
                    self.fail('child survived')
                self.assertEqual(self.post(reply).status, 410)
                self.assertEqual(self.file.read_text(), 'original')
