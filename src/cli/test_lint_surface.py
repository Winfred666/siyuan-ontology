import json
import unittest

from typer.testing import CliRunner

from .__main__ import app
from .mcp import server
from .test_canvas_native import BOOK, A
from .test_canvas_native import backend as canvas_backend
from .test_notes import DOC, NEW, OLD, URI, backend, dom


class LintSurfaceTests(unittest.TestCase):
    def test_cli_warning_is_single_json_envelope_and_successful_for_both_writes(self):
        sibling = dom(OLD, 'word ' * 101)
        with backend(sibling, sibling + dom(NEW, 'first<br>second')):
            result = CliRunner().invoke(app, ['note-write', '--agent-uri', URI, 'block',
                json.dumps({'action': 'append', 'parentID': DOC, 'dataType': 'markdown', 'data': 'first<br>second'})])
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual(len(result.stdout.splitlines()), 1)
        notice = json.loads(result.stdout)['warnings'][0]
        self.assertEqual(notice['kind'], 'multiline-paragraph')
        self.assertNotIn('\n', notice['message'])
        with canvas_backend(dom(NEW, 'first\nsecond')):
            result = CliRunner().invoke(app, ['create-node', '--agent-uri', URI, BOOK, '/parent/new',
                                             'first\nsecond', '--near', A])
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual(len(result.stdout.splitlines()), 1)
        self.assertEqual(json.loads(result.stdout)['warnings'][0], {**notice, 'document': NEW})


class StdioLintTests(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_warnings_remain_json_text_not_tool_errors_for_both_writes(self):
        with backend(dom(OLD, 'word ' * 101), dom(OLD, 'word ' * 101) + dom(NEW, 'first\nsecond')):
            result = await server.call_tool('note_write', {'agent_uri': URI, 'tool': 'block',
                'arguments': {'action': 'append', 'parentID': DOC, 'dataType': 'markdown', 'data': 'first\nsecond'}})
        self.assertFalse(result.is_error)
        self.assertEqual(len(result.content), 1)
        notice = json.loads(result.content[0].text)['warnings'][0]
        self.assertEqual(notice['kind'], 'multiline-paragraph')
        self.assertNotIn('\n', notice['message'])
        with canvas_backend(dom(NEW, 'first<br>second')):
            result = await server.call_tool('create_node', {'agent_uri': URI, 'notebook': BOOK,
                'path': '/parent/new', 'markdown': 'first<br>second', 'near': A})
        self.assertFalse(result.is_error)
        self.assertEqual(len(result.content), 1)
        self.assertEqual(json.loads(result.content[0].text)['warnings'][0], {**notice, 'document': NEW})
