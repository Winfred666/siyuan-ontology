import json
import unittest
from unittest.mock import Mock, patch

import httpx
from typer.testing import CliRunner

from .__main__ import app
from .audit import BEFORE
from .mcp import server
from .native import events, geometry
from .notes import note_write
from .test_notes import CODE, DOC, NEW, OLD, URI, backend, dom


class PreservationTests(unittest.TestCase):
    def test_native_update_attribute_loss_restores_human_fields_not_old_timestamp(self):
        for bookmark in ['human', ' ', '\n\nuser choice', '用户\ncontinued']:
            original = {'id': OLD, 'updated': 'old', 'bookmark': bookmark, 'custom-keep': 'retained', 'memo': 'line1\n\n- bookmark: not a field\nline2'}
            with backend(dom(OLD, 'old'), dom(OLD, 'new'), {OLD: original}) as (calls, state):
                output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'new'}, agent_uri=URI)
            self.assertFalse(failed)
            self.assertEqual(set(output['tagged']), {OLD})
            self.assertNotIn(DOC, state['attrs'])
            self.assertEqual(state['attrs'][OLD], {**original, 'updated': 'new', 'custom-agent-uri': URI, BEFORE: state['attrs'][OLD][BEFORE]})
            self.assertEqual(state['attrs'][OLD][BEFORE], 'old')
            patch_attrs = next(a['attrs'] for p, a, _ in calls if p == '/api/attr/setBlockAttrs' and a['id'] == OLD)
            self.assertNotIn('updated', patch_attrs)
            self.assertNotIn('id', patch_attrs)

    def test_compound_update_restores_saved_nested_attrs_even_when_getter_is_stale(self):
        before = f'<div data-node-id="{OLD}" data-type="NodeList">{dom(NEW, "before one")}{dom(CODE, "before two")}</div>'
        after = f'<div data-node-id="{OLD}" data-type="NodeList">{dom(NEW, "after one")}{dom(CODE, "before two")}</div>'
        human = {'memo': 'reviewer-preserve-nested\n', 'bookmark': 'reviewer-human', 'custom-keep': 'reviewer-keep & literal'}
        attrs = {id: {**human, 'id': id, 'updated': 'old', 'custom-agent-uri': URI,
                      BEFORE: f'original {id}'} for id in [NEW, CODE]}
        with backend(before, after, attrs, stale_nested=True) as (calls, state):
            output, failed = note_write('block', {'action': 'update', 'id': OLD, 'dataType': 'markdown', 'data': '- after one\n- before two'}, agent_uri=URI)
        self.assertFalse(failed, output)
        for id in [NEW, CODE]:
            self.assertIn(id, output['touched'])
            for key, value in human.items():
                self.assertEqual(state['attrs'][id][key], value)
            self.assertEqual(state['attrs'][id][BEFORE], f'original {id}')
            self.assertEqual(state['attrs'][id]['custom-agent-uri'], URI)
            self.assertEqual(state['attrs'][id]['updated'], 'new')
            written = next(args['attrs'] for route, args, _ in calls if route == '/api/attr/setBlockAttrs' and args['id'] == id)
            self.assertEqual(written['memo'], 'reviewer-preserve-nested_esc_newline_')
            self.assertNotIn('id', written)
            self.assertNotIn('updated', written)

    def test_failed_preservation_preread_prevents_destructive_update(self):
        with backend(dom(OLD), read_error=True) as (calls, _):
            output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'new'}, agent_uri=URI)
        self.assertTrue(failed)
        self.assertFalse(output['write_applied'])
        self.assertFalse(any(p == '/api/block/updateBlock' for p, _, _ in calls))

    def test_geometry_does_not_add_audit_attrs_or_change_user_attrs(self):
        with backend(attrs={DOC: {'icon': '1f600', 'tags': 'type/context'}}) as (_, state):
            _, failed = geometry(DOC, '3,4,60,60')
        self.assertFalse(failed)
        self.assertEqual(state['attrs'][DOC], {'icon': '1f600', 'tags': 'type/context', 'custom-canvas': '3,4,60,60'})

    def test_transport_failure_is_structured_without_retry(self):
        operation = Mock(side_effect=httpx.ConnectError('unavailable'))
        output = events(operation)
        self.assertTrue(output[0][1])
        operation.assert_called_once()

    def test_cli_stdin_arguments_and_warning_remain_successful(self):
        with patch('cli.__main__.note_write', return_value=({'warnings': ['long prose']}, False)) as write:
            result = CliRunner().invoke(app, ['note-write', '--agent-uri', URI, 'block', '-', '--block-limit', '2'],
                                        input='{"action":"append","data":"汉字"}')
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout), {'warnings': ['long prose']})
        write.assert_called_once_with('block', {'action': 'append', 'data': '汉字'}, 2, agent_uri=URI)

    def test_cli_rejected_operation_makes_no_http_requests(self):
        with backend() as (calls, _):
            result = CliRunner().invoke(app, ['note-write', '--agent-uri', URI, 'document', '{"action":"update","id":"any"}'])
        self.assertEqual(result.exit_code, 1)
        self.assertEqual(json.loads(result.stdout)['error'], 'unsupported-operation')
        self.assertEqual(calls, [])


class StdioTests(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_tools_share_synchronous_httpx_functions(self):
        payload = {'native': {'code': 0}, 'warnings': [{'kind': 'prose-length'}], 'write_applied': True}
        with patch('cli.mcp.write_native_note', return_value=(payload, False)) as write:
            result = await server.call_tool('note_write', {'agent_uri': URI, 'tool': 'block', 'arguments': {'action': 'append'}, 'block_limit': 2})
        self.assertFalse(result.is_error)
        self.assertEqual(json.loads(result.content[0].text), payload)
        write.assert_called_once_with('block', {'action': 'append'}, 2, agent_uri=URI)
        with backend() as (calls, _):
            result = await server.call_tool('note_write', {'agent_uri': URI, 'tool': 'block', 'arguments': {'action': 'create'}})
        self.assertTrue(result.is_error)
        self.assertEqual(json.loads(result.content[0].text)['error'], 'unsupported-operation')
        self.assertEqual(calls, [])
