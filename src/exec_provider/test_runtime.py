import os
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

import uvicorn


class FileApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(patch.dict(os.environ, ONTOLOGY_TRUSTED_ORIGIN='http://127.0.0.1:12345',
                                         ONTOLOGY_RUNTIME_ROUTES='{"preview":"local"}'))
        from .command_runtime import app

        server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', port=0, log_level='error'))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join, 3)
        cls.addClassCleanup(setattr, server, 'should_exit', True)
        while not server.started and thread.is_alive():
            time.sleep(.01)
        cls.port = server.servers[0].sockets[0].getsockname()[1]

    def setUp(self):
        self.conn = HTTPConnection('127.0.0.1', self.port, timeout=3)
        self.addCleanup(self.conn.close)
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.url = '/fs/preview' + quote(str(self.root)) + '/'

    def request(self, method, name, status, headers=None, body=None):
        self.conn.request(method, self.url + name, body, headers or {})
        with self.conn.getresponse() as response:
            self.assertEqual(response.status, status)
            if method == 'PUT' or status >= 400:
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
            return response.headers, response.read()

    def test_revalidate_after_same_size_external_rewrite(self):
        file = self.root / 'data.txt'
        file.write_bytes(b'first')
        before = file.stat()
        headers, _ = self.request('GET', file.name, 200)
        self.assertEqual(headers['Cache-Control'], 'private, no-cache')
        cond = {'If-None-Match': '"old", ' + headers['ETag'], 'If-Modified-Since': headers['Last-Modified']}
        for method in ('GET', 'HEAD'):
            cached, body = self.request(method, file.name, 304, cond)
            self.assertEqual((cached['ETag'], cached['Cache-Control'], body),
                             (headers['ETag'], headers['Cache-Control'], b''))
        file.write_bytes(b'fresh')
        os.utime(file, ns=(before.st_atime_ns, before.st_mtime_ns))
        self.assertEqual(self.request('GET', file.name, 200, cond)[1], b'fresh')

    def test_media_validators_before_range(self):
        file = self.root / 'video.mp4'
        file.write_bytes(b'frame' * 20000)
        headers, _ = self.request('HEAD', file.name, 200)
        self.assertTrue(headers['ETag'].startswith('W/"'))
        self.request('HEAD', file.name, 304, {'If-Modified-Since': headers['Last-Modified']})
        cached, body = self.request('GET', file.name, 304, {'Range': 'bytes=2-4', 'If-None-Match': headers['ETag']})
        self.assertEqual((cached['Last-Modified'], body), (headers['Last-Modified'], b''))

    def test_seek_and_conditional_save_through_workspace_link(self):
        file = self.root / '.repos' / 'a b.txt'
        file.parent.mkdir()
        file.write_bytes(b'abcdef')
        (self.root / 'work').symlink_to(file.parent)
        name = 'work/a%20b.txt'
        self.request('GET', name, 403, {'Origin': 'https://untrusted.example'})
        headers, partial = self.request('GET', name, 206, {'Range': 'bytes=2-4'})
        self.assertEqual(headers['Content-Range'], 'bytes 2-4/6')
        self.assertEqual(partial, b'cde')
        self.request('GET', name, 200, {'Range': 'bytes=2-4', 'If-Range': headers['ETag']})
        self.request('GET', name, 416, {'Range': 'bytes=6-'})
        headers, original = self.request('GET', name + '?edit=true', 200)
        self.assertEqual(original, b'abcdef')
        self.request('GET', name + '?edit=true', 304, {'If-None-Match': 'W/' + headers['ETag']})
        self.request('GET', name + '?edit=true', 206, {'Range': 'bytes=2-4', 'If-Range': headers['ETag']})
        guard = {'If-Match': headers['ETag']}
        before = file.stat()
        self.request('PUT', name, 204, guard, b'edited')
        self.assertNotEqual(file.stat().st_ino, before.st_ino)
        os.utime(file, ns=(before.st_atime_ns, before.st_mtime_ns))
        self.request('PUT', name, 412, guard, b'stale')
        self.assertEqual(file.read_bytes(), b'edited')
        self.assertEqual(list(file.parent.iterdir()), [file])

    def test_denied_before_read_or_replace(self):
        target = self.root / '.env.test'
        target.write_bytes(b'private')
        (self.root / 'link').symlink_to(target)
        for name in ('%2eenv.test', 'link'):
            for method in ('GET', 'HEAD', 'PUT'):
                self.request(method, name, 403)
