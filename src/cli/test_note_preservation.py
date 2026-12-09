import json
import unittest
from unittest.mock import AsyncMock, patch

from typer.testing import CliRunner

from .__main__ import app
from .mcp import server
from .native import NativeError, geometry, propose
from .notes import note_write
from .test_notes import DOC, NEW, OLD, connected, dom, reply


class PreservationTests(unittest.IsolatedAsyncioTestCase):
    async def test_native_markdown_attribute_loss_restores_user_fields_not_old_timestamp(self):
        session = AsyncMock(call_tool=AsyncMock(side_effect=[
            reply(f'NodeDocument/OKF/probe ({DOC})'), reply(dom(OLD, 'old')),
            reply('- id: ' + OLD + '\n- updated: old\n- bookmark: human\n- custom-keep: retained\n- memo: line1\n\nline2\n'),
            reply('block updated'), reply(dom(OLD, 'new')), reply('- id: ' + OLD + '\n- updated: new\n'), reply('set'),
        ]))
        with patch('cli.notes.connect', return_value=connected(session)):
            output, failed = await note_write('url', 'block', {'action': 'update', 'id': OLD, 'data': 'new'})
        self.assertFalse(failed)
        self.assertEqual(output['tagged'], [])
        session.call_tool.assert_any_call('attr', {'action': 'set', 'id': OLD, 'attrs': {
            'bookmark': 'human', 'custom-keep': 'retained', 'memo': 'line1\n\nline2'}})

    async def test_preexisting_user_bookmark_wins_and_other_accepted_attrs_are_not_overwritten(self):
        session = AsyncMock(call_tool=AsyncMock(side_effect=[reply('- bookmark: replacement\n- custom-keep: new\n'), reply('set')]))
        tagged = await propose(session, OLD, {'bookmark': 'human', 'custom-keep': 'old'})
        self.assertFalse(tagged)
        session.call_tool.assert_any_call('attr', {'action': 'set', 'id': OLD, 'attrs': {'bookmark': 'human'}})

    async def test_failed_preservation_preread_does_not_execute_destructive_update(self):
        session = AsyncMock(call_tool=AsyncMock(side_effect=[reply(f'NodeDocument/OKF/probe ({DOC})'), reply(dom(OLD)), reply('denied', True)]))
        with patch('cli.notes.connect', return_value=connected(session)):
            output, failed = await note_write('url', 'block', {'action': 'update', 'id': OLD, 'data': 'new'})
        self.assertTrue(failed)
        self.assertFalse(output['write_applied'])
        self.assertFalse(any(c.args[1]['action'] == 'update' for c in session.call_tool.call_args_list))

    async def test_document_create_tags_root_and_all_children_without_caller_supplied_ids(self):
        session = AsyncMock(call_tool=AsyncMock(side_effect=[reply(f'document created: {DOC} (hPath: /new)'), reply(dom(NEW)),
            reply('- bookmark: \n'), reply('set'), reply('- bookmark: \n'), reply('set')]))
        with patch('cli.notes.connect', return_value=connected(session)):
            output, failed = await note_write('url', 'document', {'action': 'create', 'notebook': 'book', 'parentID': '', 'title': 'new'})
        self.assertFalse(failed)
        self.assertEqual(set(output['tagged']), {DOC, NEW})

    async def test_geometry_read_has_no_write_and_empty_bookmark_gets_proposed_on_update(self):
        read = AsyncMock(call_tool=AsyncMock(return_value=reply('- custom-canvas: 1,2,60,60\n')))
        with patch('cli.native.connect', return_value=connected(read)):
            output, failed = await geometry('url', DOC)
        self.assertFalse(failed)
        self.assertEqual(output['custom-canvas'], '1,2,60,60')
        self.assertEqual(read.call_tool.await_count, 1)
        update = AsyncMock(call_tool=AsyncMock(side_effect=[reply('attrs'), reply('set'), reply('attrs'), reply('set'), reply('- custom-canvas: 3,4,60,60\n')]))
        with patch('cli.native.connect', return_value=connected(update)):
            output, failed = await geometry('url', DOC, '3,4,60,60')
        self.assertFalse(failed)
        update.call_tool.assert_any_call('attr', {'action': 'set', 'id': DOC, 'attrs': {'bookmark': 'agent-proposed'}})

    async def test_stdio_surfaces_share_arguments_and_advisory_warnings(self):
        payload = {'native': {'isError': False}, 'warnings': [{'kind': 'prose-length'}], 'write_applied': True}
        with patch('cli.mcp.write_native_note', new=AsyncMock(return_value=(payload, False))) as write:
            result = await server.call_tool('note_write', {'url': 'url', 'tool': 'block', 'arguments': {'action': 'append'}, 'block_limit': 2})
        self.assertFalse(result.is_error)
        self.assertEqual(json.loads(result.content[0].text), payload)
        write.assert_awaited_once_with('url', 'block', {'action': 'append'}, 2, None)
        with patch('cli.mcp.geometry', new=AsyncMock(side_effect=NativeError('denied'))):
            result = await server.call_tool('geometry_update', {'url': 'url', 'id': DOC, 'value': '1,2,60,60'})
        self.assertTrue(result.is_error)

    async def test_native_reads_are_not_tagged_by_the_write_wrapper(self):
        session = AsyncMock(call_tool=AsyncMock(return_value=reply('block content')))
        with patch('cli.notes.connect', return_value=connected(session)):
            output, failed = await note_write('url', 'block', {'action': 'get', 'id': OLD})
        self.assertFalse(failed)
        self.assertNotIn('write_applied', output)
        session.call_tool.assert_awaited_once_with('block', {'action': 'get', 'id': OLD})


class CommandTests(unittest.TestCase):
    def test_cli_stdin_arguments_and_warning_dont_turn_write_into_failure(self):
        with patch('cli.__main__.note_write', new=AsyncMock(return_value=({'warnings': ['long prose']}, False))) as write:
            result = CliRunner().invoke(app, ['note-write', 'url', 'block', '-', '--block-limit', '2', '--headers', '{"Authorization":"Token test"}'],
                                        input='{"action":"append","data":"汉字"}')
        self.assertEqual(result.exit_code, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout), {'warnings': ['long prose']})
        write.assert_awaited_once_with('url', 'block', {'action': 'append', 'data': '汉字'}, 2, {'Authorization': 'Token test'})
