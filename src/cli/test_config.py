import json
import unittest
from unittest.mock import patch

import httpx
from typer.testing import CliRunner

from .__main__ import app
from .mcp import server
from .test_notes import DOC

CLIENT = httpx.Client


class ConfigTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_or_invalid_env_fails_before_http(self):
        valid = {'SIYUAN_URL': 'https://notes.example', 'SIYUAN_TOKEN': 'secret'}
        for env in [{}, {'SIYUAN_URL': valid['SIYUAN_URL']}, {'SIYUAN_TOKEN': 'secret'},
                    {**valid, 'SIYUAN_URL': 'ftp://host'}, {**valid, 'SIYUAN_URL': 'https://host:invalid'},
                    {**valid, 'SIYUAN_TOKEN': ''}, {**valid, 'SIYUAN_TOKEN': 'bad\ntoken'}]:
            with (patch.dict('os.environ', env, clear=True), patch('cli.native.httpx.Client') as client,
                  patch('cli.http.httpx.stream') as stream):
                for args in [['geometry-read', DOC], ['list']]:
                    result = CliRunner().invoke(app, args)
                    self.assertEqual(result.exit_code, 1, result.output)
                    self.assertIn('SIYUAN_URL', json.loads(result.stdout)['error'])
                    self.assertIn('SIYUAN_TOKEN', json.loads(result.stdout)['error'])
                result = await server.call_tool('geometry_read', {'id': DOC})
                self.assertTrue(result.is_error)
                client.assert_not_called()
                stream.assert_not_called()

    async def test_help_and_tool_listing_need_no_env(self):
        with patch.dict('os.environ', {}, clear=True):
            for name in [None, 'geometry-read', 'create-node', 'list', 'search', 'mcp']:
                result = CliRunner().invoke(app, [name, '--help'] if name else ['--help'])
                self.assertEqual(result.exit_code, 0, result.output)
            tools = {tool.name: tool.input_schema for tool in await server.list_tools()}
        for name in ['list', 'search', 'geometry_read', 'geometry_update', 'note_write', 'create_node',
                     'pack', 'stack', 'align', 'distribute', 'move_group']:
            self.assertNotIn('url', tools[name]['properties'])
            self.assertNotIn('headers', tools[name]['properties'])

    async def test_http_https_cli_stdio_parity_and_origin_scoped_auth(self):
        for url in ['http://127.0.0.1:6806', 'http://remote.example', 'https://remote.example/base']:
            calls = []

            def respond(request, calls=calls):
                calls.append(request)
                return httpx.Response(200, json={'code': 0, 'msg': '', 'data': {'custom-canvas': '1,2,60,60'}})

            def client(*args, **kwargs):
                return CLIENT(*args, transport=httpx.MockTransport(respond), **kwargs)

            with (patch.dict('os.environ', {'SIYUAN_URL': url, 'SIYUAN_TOKEN': 'secret'}, clear=True),
                  CLIENT(transport=httpx.MockTransport(respond)) as generic,
                  patch('cli.native.httpx.Client', side_effect=client),
                  patch('cli.http.httpx.stream', side_effect=generic.stream)):
                cli = CliRunner().invoke(app, ['geometry-read', DOC])
                stdio = await server.call_tool('geometry_read', {'id': DOC})
                self.assertEqual(cli.exit_code, 0, cli.output)
                self.assertFalse(stdio.is_error)
                self.assertEqual(json.loads(cli.stdout), json.loads(stdio.content[0].text))
                self.assertEqual(CliRunner().invoke(app, ['list']).exit_code, 0)
                self.assertEqual(CliRunner().invoke(app, ['run', 'POST', 'http://exec.example/exec']).exit_code, 0)
            self.assertEqual(len(calls), 4)
            for request in calls[:2]:
                self.assertEqual(str(request.url), url + '/api/attr/getBlockAttrs')
                self.assertEqual(request.method, 'POST')
                self.assertEqual(json.loads(request.content), {'id': DOC})
            self.assertTrue(all(request.headers['Authorization'] == 'Token secret' for request in calls[:3]))
            self.assertNotIn('Authorization', calls[3].headers)
