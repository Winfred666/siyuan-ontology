import json
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import httpx
from typer.testing import CliRunner

from .__main__ import app
from .mcp import main as run_stdio
from .mcp import server
from .source import GUIDANCE


@contextmanager
def backend(response, status=200, content_type='application/json'):
    requests = []

    def respond(request):
        requests.append(request)
        return response(request) if callable(response) else httpx.Response(status, content=response, headers={'Content-Type': content_type})

    with (patch.dict('os.environ', {'SIYUAN_URL': 'http://native.test', 'SIYUAN_TOKEN': 'test'}),
          httpx.Client(transport=httpx.MockTransport(respond)) as client,
          patch('cli.http.httpx.stream', side_effect=client.stream)):
        yield requests


class AdapterTests(unittest.TestCase):
    def test_list_and_read_use_live_endpoints_and_forward_headers(self):
        for command, url, body, content_type, expected in [
            ('list', 'http://native.test/plugin/private/ontology/prefabs', '{"files":[{"source":"Exec.ts","compiled":"Exec.cjs"}]}',
             'application/json', {'files': [{'source': 'Exec.ts', 'compiled': 'Exec.cjs'}]}),
            ('read', 'http://native.test/plugin/private/ontology/prefabs/source/Exec.ts', 'export const source = "汉字";\n',
             'text/plain', 'export const source = "汉字";\n'),
        ]:
            with backend(body, content_type=content_type) as requests:
                result = CliRunner().invoke(app, ([command] if command == 'list' else [command, url]))
            self.assertEqual(result.exit_code, 0, result.stdout)
            self.assertEqual(json.loads(result.stdout)['body'], expected)
            self.assertEqual(str(requests[0].url), url)
            self.assertEqual(requests[0].method, 'GET')
            self.assertEqual(requests[0].headers['Authorization'], 'Token test')
        self.assertNotIn('private feature environment', GUIDANCE)
        self.assertNotIn('checkout', GUIDANCE)
        self.assertIn('custom-ontology-agent-proposed="1"', GUIDANCE)
        self.assertNotIn('bookmark=agent-proposed', GUIDANCE)

    def test_search_reads_live_inventory_and_ts_sources_without_an_index(self):
        def respond(request):
            if request.url.path == '/plugin/private/ontology/prefabs':
                return httpx.Response(200, json={'files': [{'source': name} for name in ['Exec.ts', 'Card.tsx', 'style.css']]})
            return httpx.Response(200, text='first line\nconst response = await fetch("/exec");\n')

        with backend(respond) as requests:
            result = CliRunner().invoke(app, ['search', 'FETCH'])
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual([str(request.url) for request in requests], ['http://native.test/plugin/private/ontology/prefabs',
                         'http://native.test/plugin/private/ontology/prefabs/source/Exec.ts', 'http://native.test/plugin/private/ontology/prefabs/source/Card.tsx'])
        self.assertTrue(all(request.headers['Authorization'] == 'Token test' for request in requests))
        self.assertEqual(json.loads(result.stdout)['matches'], [
            {'file': name, 'line': 2, 'text': 'const response = await fetch("/exec");'} for name in ['Exec.ts', 'Card.tsx']])

    def test_run_forwards_body_without_domain_validation(self):
        payload = '{invalid JSON 汉字'
        with backend('{"error":"backend rejection"}', 400) as requests:
            result = CliRunner().invoke(app, ['run', 'POST', 'http://runtime.test/exec', '--body', '-',
                                             '--headers', '{"Content-Type":"application/json"}'], input=payload)
        self.assertEqual(result.exit_code, 1)
        self.assertEqual(json.loads(result.stdout)['body'], {'error': 'backend rejection'})
        self.assertEqual(json.loads(result.stdout)['status'], 400)
        self.assertEqual(requests[0].content, payload.encode('utf-8'))
        self.assertEqual(requests[0].headers['Content-Type'], 'application/json')

    def test_develop_sends_stdin_or_literal_source_never_a_file(self):
        for args, stdin, expected in [([], 'export default {};', b'export default {};'),
                                      (['/local/source.tsx'], None, b'/local/source.tsx')]:
            with backend('{"source":"New.tsx","compiled":"New.cjs"}') as requests:
                result = CliRunner().invoke(app, ['develop', 'http://native.test/plugin/private/ontology/prefabs/source/New.tsx', *args], input=stdin)
            self.assertEqual(result.exit_code, 0, result.stdout)
            self.assertEqual(requests[0].method, 'PUT')
            self.assertEqual(requests[0].content, expected)
            self.assertEqual(requests[0].headers['Content-Type'], 'text/plain; charset=utf-8')
            self.assertEqual(json.loads(result.stdout)['body']['compiled'], 'New.cjs')

    def test_exec_sse_frames_remain_compact_json_lines(self):
        stream = ': ready\n\ndata: {"type":"stdout",\ndata: "text":"hi"}\n\n'
        stream += 'data: {"type":"exit","exit_code":0}\n\n'
        with backend(stream, content_type='text/event-stream; charset=utf-8'):
            result = CliRunner().invoke(app, ['run', 'POST', 'http://runtime.test/exec', '--body', '{"stream":true}'])
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual([json.loads(line)['body'] for line in result.stdout.splitlines()],
                         [{'type': 'stdout', 'text': 'hi'}, {'type': 'exit', 'exit_code': 0}])

    def test_transport_failures_for_source_operations_are_json_errors(self):
        with (patch('cli.http.httpx.stream', side_effect=httpx.ConnectError('unavailable')),
              patch.dict('os.environ', {'SIYUAN_URL': 'http://native.test', 'SIYUAN_TOKEN': 'test'})):
            for args in [['list'], ['read', 'http://native.test/plugin/private/ontology/prefabs/source/Exec.ts'],
                         ['search', 'fetch']]:
                result = CliRunner().invoke(app, args)
                self.assertEqual(result.exit_code, 1)
                self.assertEqual(json.loads(result.stdout), {'error': 'unavailable'})


class MCPTests(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_tools_share_http_only_adapters(self):
        tools = await server.list_tools()
        self.assertEqual({tool.name for tool in tools}, {'list', 'search', 'read', 'run', 'develop', 'note_write', 'geometry_read', 'geometry_update',
                                                        'create_node', 'pack', 'stack', 'align', 'distribute', 'move_group'})
        for tool in tools:
            self.assertNotIn('root', tool.input_schema['properties'])
        with patch.object(server, 'run') as run:
            run_stdio()
        run.assert_called_once_with(transport='stdio')
        for name, url, body, content_type in [
            ('list', 'http://native.test/plugin/private/ontology/prefabs', '{"files":[]}', 'application/json'),
            ('read', 'http://native.test/plugin/private/ontology/prefabs/source/Exec.ts', 'export default {};', 'text/plain'),
        ]:
            with backend(body, content_type=content_type) as requests:
                result = await server.call_tool(name, ({} if name == 'list' else {'url': url}))
            self.assertFalse(result.is_error)
            self.assertEqual(str(requests[0].url), url)
            self.assertEqual(requests[0].headers['Authorization'], 'Token test')
        with backend('{"exit_code":0,"stdout":"hi","stderr":""}') as requests:
            result = await server.call_tool('run', {'method': 'POST', 'url': 'http://runtime.test/exec',
                                                   'body': '{"argv":["example"]}', 'headers': {'Content-Type': 'application/json'}})
        self.assertFalse(result.is_error)
        self.assertEqual(requests[0].content, b'{"argv":["example"]}')
        self.assertEqual(json.loads(result.content[0].text)['body']['exit_code'], 0)
        with backend('{"error":"compiler rejection"}', 400) as requests:
            result = await server.call_tool('develop', {'url': 'http://native.test/plugin/private/ontology/prefabs/source/New.tsx', 'source': 'export default ;'})
        self.assertTrue(result.is_error)
        self.assertEqual(requests[0].content, b'export default ;')
        self.assertEqual(json.loads(result.content[0].text)['body'], {'error': 'compiler rejection'})
