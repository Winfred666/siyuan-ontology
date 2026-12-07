import json
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import httpx
from typer.testing import CliRunner

from .__main__ import app
from .http import compact, execute
from .mcp import main as run_stdio
from .mcp import server


@contextmanager
def backend(response, status=200, content_type='application/json'):
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(status, content=response, headers={'Content-Type': content_type})

    with (httpx.Client(transport=httpx.MockTransport(respond)) as client,
          patch('cli.http.httpx.stream', side_effect=client.stream)):
        yield requests


class TransportTests(unittest.TestCase):
    def test_default_url_and_unvalidated_body(self):
        payload = '{"argv":[],"unknown":"汉字"}'
        with patch.dict('os.environ', {}, clear=True), backend('{"error":"backend rejection"}', 400) as requests:
            self.assertEqual(list(execute(payload)), [('{"error":"backend rejection"}', True)])
        self.assertEqual(str(requests[0].url), 'http://127.0.0.1:50572/exec')
        self.assertEqual(requests[0].method, 'POST')
        self.assertEqual(requests[0].content, payload.encode('utf-8'))
        self.assertEqual(requests[0].headers['Content-Type'], 'application/json')
        self.assertGreater(requests[0].extensions['timeout']['read'], 60)

    def test_cli_stdin_and_compact_response(self):
        with (patch.dict('os.environ', {'ONTOLOGY_BACKEND_URL': 'http://backend.test/prefix/'}),
              backend('{ "exit_code": 7, "stdout": "汉字\\n", "stderr": "" }') as requests):
            result = CliRunner().invoke(app, ['exec'], input='{"argv":["example"]}')
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual(result.stdout, '{"exit_code":7,"stdout":"汉字\\n","stderr":""}\n')
        self.assertEqual(str(requests[0].url), 'http://backend.test/prefix/exec')
        self.assertEqual(json.loads(requests[0].content), {'argv': ['example']})

    def test_cli_passes_malformed_json_to_backend(self):
        with backend('{"error":"invalid JSON"}', 400) as requests:
            result = CliRunner().invoke(app, ['exec', '{invalid'])
        self.assertEqual(requests[0].content, b'{invalid')
        self.assertEqual(result.exit_code, 1)
        self.assertEqual(result.stdout, '{"error":"invalid JSON"}\n')

    def test_stream_events_become_json_lines(self):
        stream = ': ready\n\ndata: { "type": "stdout", "text": "hi" }\n\n'
        stream += ': heartbeat\n\ndata: {"type":"exit","exit_code":0}\n\n'
        with backend(stream, content_type='text/event-stream; charset=utf-8') as requests:
            result = CliRunner().invoke(app, ['exec', '{"argv":["example"],"stream":true}'])
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual(result.stdout, '{"type":"stdout","text":"hi"}\n{"type":"exit","exit_code":0}\n')
        self.assertTrue(json.loads(requests[0].content)['stream'])

    def test_transport_failure_is_compact_json(self):
        with patch('cli.http.httpx.stream', side_effect=httpx.ConnectError('unavailable')):
            result = CliRunner().invoke(app, ['exec', '{}'])
        self.assertEqual(result.exit_code, 1)
        self.assertEqual(result.stdout, '{"error":"unavailable"}\n')

    def test_non_json_response_is_a_transport_failure(self):
        with backend('bad gateway', 502):
            result = CliRunner().invoke(app, ['exec', '{}'])
        self.assertEqual(result.exit_code, 1)
        self.assertIn('error', json.loads(result.stdout))

    def test_stdio_only_entrypoint(self):
        with patch.object(server, 'run') as run:
            run_stdio()
        run.assert_called_once_with(transport='stdio')


class MCPTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_published_tool_is_exposed(self):
        self.assertEqual([tool.name for tool in await server.list_tools()], ['exec'])

    async def test_mcp_forwards_payload_and_backend_errors(self):
        payload = {'argv': [], 'unknown': {'nested': '汉字'}}
        for status in [200, 400, 501]:
            with self.subTest(status=status), backend('{"error":"backend decision"}', status) as requests:
                result = await server.call_tool('exec', {'payload': payload})
            self.assertEqual(json.loads(requests[0].content), payload)
            self.assertEqual(result.is_error, status >= 400)
            self.assertEqual(result.content[0].text, '{"error":"backend decision"}')

    async def test_mcp_preserves_stream_events(self):
        event = {'type': 'exit', 'exit_code': 0}
        with backend('data: ' + compact(event) + '\n\n', content_type='text/event-stream'):
            result = await server.call_tool('exec', {'payload': {'stream': True}})
        self.assertFalse(result.is_error)
        self.assertEqual(result.content[0].text, compact(event))
