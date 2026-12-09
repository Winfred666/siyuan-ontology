import json
import unittest
from unittest.mock import patch

from mcp.server.mcpserver.exceptions import ToolError
from typer.testing import CliRunner

from .__main__ import app
from .mcp import server
from .test_canvas_native import BOOK, A, B, C, backend
from .test_notes import NEW, ORIGIN, URI


class CanvasAdapterTests(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_requires_near_and_rejects_raw_document_create(self):
        with backend() as (calls, _, _):
            with self.assertRaisesRegex(ToolError, 'near'):
                await server.call_tool('create_node', {'agent_uri': URI, 'url': ORIGIN, 'notebook': BOOK, 'path': '/parent/new', 'markdown': 'body'})
            result = await server.call_tool('note_write', {'agent_uri': URI, 'url': ORIGIN, 'tool': 'document', 'arguments': {'action': 'create'}})
        self.assertTrue(result.is_error)
        self.assertEqual(calls, [])

    async def test_cli_and_stdio_create_share_native_implementation_and_stdin(self):
        with backend():
            result = CliRunner().invoke(app, ['create-node', '--agent-uri', URI, ORIGIN, BOOK, '/parent/new', '-', '--near', A], input='body')
        self.assertEqual(result.exit_code, 0, result.stdout)
        expected = json.loads(result.stdout)
        with backend():
            result = await server.call_tool('create_node', {'agent_uri': URI, 'url': ORIGIN, 'notebook': BOOK, 'path': '/parent/new', 'markdown': 'body', 'near': A})
        self.assertFalse(result.is_error)
        self.assertEqual(json.loads(result.content[0].text), expected)
        self.assertEqual(expected['id'], NEW)

    async def test_all_layout_commands_and_stdio_tools_have_parity(self):
        for name, options in [('pack', {'near': A}), ('stack', {'near': A, 'axis': 'col'}),
                              ('align', {'edge': 'right'}), ('distribute', {'axis': 'horizontal'}),
                              ('move-group', {'dx': 30, 'dy': -20})]:
            args = [name, ORIGIN, B, C]
            for key, value in options.items():
                args.extend(['--' + key, str(value)])
            with backend():
                result = CliRunner().invoke(app, args)
            self.assertEqual(result.exit_code, 0, result.stdout)
            expected = json.loads(result.stdout)
            with backend():
                result = await server.call_tool(name.replace('-', '_'), {'url': ORIGIN, 'node_ids': [B, C], **options})
            self.assertFalse(result.is_error)
            self.assertEqual(json.loads(result.content[0].text), expected)

    def test_each_new_command_help_and_http_failure_are_structured(self):
        for name in ['create-node', 'pack', 'stack', 'align', 'distribute', 'move-group']:
            result = CliRunner().invoke(app, [name, '--help'])
            self.assertEqual(result.exit_code, 0, result.stdout)
        with patch('cli.canvas.connect', side_effect=ValueError('unavailable')):
            result = CliRunner().invoke(app, ['pack', ORIGIN, B, C])
        self.assertEqual(result.exit_code, 1)
        self.assertEqual(json.loads(result.stdout)['error'], 'unavailable')
