import json
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import typer
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from typer.testing import CliRunner

from .__main__ import emit, parse_headers, write_note
from .canvas_commands import register as commands
from .canvas_tools import register as tools
from .mcp import note_write, result
from .native import PROPOSED
from .provenance import provenance
from .test_canvas_native import BOOK, A, backend
from .test_notes import NEW, ORIGIN, dom
from .test_notes import backend as note_backend

URI = 'ADE://outer/session/unchanged%2Fpart?run=1#comment'


def surfaces(source=None):
    app, server = typer.Typer(), MCPServer('provenance-test')
    env = {'MULTICA_ISSUE_ID': 'do-not-compose', 'CODEX_THREAD_ID': 'do-not-compose', 'AGENT_SESSION_ID': 'do-not-compose'}
    if source is not None:
        env['AGENT_SOURCE_URI'] = source
    with patch.dict('os.environ', env, clear=True):
        app.command('note-write')(provenance(option=True)(write_note.__wrapped__))
        commands(app, emit, parse_headers)
        server.tool()(provenance()(note_write.__wrapped__))
        tools(server, result)
    return app, server


@contextmanager
def writing(name):
    if name == 'create-node':
        with backend() as (_, _, attrs):
            yield attrs
    else:
        with note_backend('', dom(NEW)) as (_, state):
            yield state['attrs']


class SurfaceTests(unittest.IsolatedAsyncioTestCase):
    async def test_env_omits_both_surfaces_and_injects_unchanged_uri_on_all_writes(self):
        app, server = surfaces(URI)
        for name in ['create-node', 'note-write']:
            help = CliRunner().invoke(app, [name, '--help'])
            self.assertEqual(help.exit_code, 0, help.stdout)
            self.assertNotIn('--agent-uri', help.stdout)
            self.assertNotIn('agent_uri', help.stdout)
        schemas = {tool.name: tool.input_schema for tool in await server.list_tools()}
        for name in ['create_node', 'note_write']:
            self.assertNotIn('agent_uri', schemas[name]['properties'])
            self.assertNotIn('agent_uri', schemas[name]['required'])
        for name, positional, arguments in [
            ('create-node', [ORIGIN, BOOK, '/parent/new', 'body', '--near', A],
             {'url': ORIGIN, 'notebook': BOOK, 'path': '/parent/new', 'markdown': 'body', 'near': A}),
            ('note-write', [ORIGIN, 'block', json.dumps({'action': 'append', 'parentID': A, 'data': 'body'})],
             {'url': ORIGIN, 'tool': 'block', 'arguments': {'action': 'append', 'parentID': A, 'data': 'body'}}),
        ]:
            with writing(name) as attrs:
                written = CliRunner().invoke(app, [name, *positional])
                self.assertEqual(written.exit_code, 0, written.stdout)
                self.assertEqual(attrs[NEW]['custom-agent-uri'], URI)
                self.assertEqual(attrs[NEW][PROPOSED], '1')
            with backend() as (calls, _, _):
                rejected = CliRunner().invoke(app, [name, *positional, '--agent-uri', 'host://override/run'])
                self.assertEqual(rejected.exit_code, 2)
                self.assertEqual(calls, [])
            with writing(name) as attrs:
                written = await server.call_tool(name.replace('-', '_'), {**arguments, 'agent_uri': 'host://override/run'})
                self.assertFalse(written.is_error, written)
                self.assertEqual(attrs[NEW]['custom-agent-uri'], URI)
                self.assertEqual(attrs[NEW][PROPOSED], '1')

    async def test_absent_or_empty_env_requires_uri_despite_other_host_env(self):
        for source in [None, '']:
            app, server = surfaces(source)
            schemas = {tool.name: tool.input_schema for tool in await server.list_tools()}
            for name, positional, arguments in [
                ('create-node', [ORIGIN, BOOK, '/parent/new', 'body', '--near', A],
                 {'url': ORIGIN, 'notebook': BOOK, 'path': '/parent/new', 'markdown': 'body', 'near': A}),
                ('note-write', [ORIGIN, 'block', '{"action":"append"}'],
                 {'url': ORIGIN, 'tool': 'block', 'arguments': {'action': 'append'}}),
            ]:
                self.assertIn('agent_uri', schemas[name.replace('-', '_')]['required'])
                help = CliRunner().invoke(app, [name, '--help'])
                self.assertIn('--agent-uri', help.stdout)
                self.assertIn('outermost ADE/agent', help.stdout)
                with backend() as (calls, _, _):
                    written = CliRunner().invoke(app, [name, *positional])
                    self.assertEqual(written.exit_code, 2)
                    with self.assertRaisesRegex(ToolError, 'agent_uri'):
                        await server.call_tool(name.replace('-', '_'), arguments)
                    for invalid in ['', ' ', 'relative/path']:
                        written = CliRunner().invoke(app, [name, *positional, '--agent-uri', invalid])
                        self.assertEqual(written.exit_code, 1, written.stdout)
                        written = await server.call_tool(name.replace('-', '_'), {**arguments, 'agent_uri': invalid})
                        self.assertTrue(written.is_error)
                self.assertEqual(calls, [])

    async def test_invalid_env_is_not_replaced_or_inferred(self):
        app, server = surfaces('not a URI')
        with backend() as (calls, _, _):
            written = CliRunner().invoke(app, ['note-write', ORIGIN, 'block', '{"action":"append"}'])
            self.assertEqual(written.exit_code, 1)
            written = await server.call_tool('note_write', {'url': ORIGIN, 'tool': 'block', 'arguments': {'action': 'append'}})
            self.assertTrue(written.is_error)
        self.assertEqual(calls, [])

    def test_detection_reads_exactly_one_env_key_at_registration(self):
        with patch('cli.provenance.os.environ') as env:
            env.get.return_value = URI
            bound = provenance()(lambda agent_uri: agent_uri)
            env.get.assert_called_once_with('AGENT_SOURCE_URI')
        with patch('cli.provenance.os.environ') as env:
            self.assertEqual(bound(), URI)
            env.get.assert_not_called()
