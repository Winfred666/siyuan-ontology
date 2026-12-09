import unittest
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, patch

from mcp.types import CallToolResult, TextContent

from .native import attribute, events, geometry
from .notes import note_write
from .prose import Blocks, warnings

DOC, OLD, NEW, CODE, UI = [f'20261209051934-{suffix}' for suffix in ('doc0000', 'old0000', 'new0000', 'code000', 'open000')]


def reply(text, error=False):
    return CallToolResult(content=[TextContent(type='text', text=text)], is_error=error)


def dom(id, text='text', kind='NodeParagraph', extra=''):
    return f'<div data-node-id="{id}" data-type="{kind}" {extra}><div contenteditable="true">{text}</div></div>'


@asynccontextmanager
async def connected(session):
    yield session


class NoteTests(unittest.IsolatedAsyncioTestCase):
    def session(self, before='', after='', bookmarks=None, rejection=False, tag_failure=False):
        states = iter([before, after])
        bookmarks = bookmarks or {}

        async def call(tool, args):
            action = args['action']
            if action == 'breadcrumb':
                return reply(f'NodeDocument/OKF/probe ({DOC})\n')
            if action == 'dom':
                return reply(next(states))
            if tool == 'attr':
                if action == 'get':
                    return reply(f'Attributes for {args["id"]}:\n\n- bookmark: {bookmarks.get(args["id"], "")}\n- custom-keep: yes\n')
                if tag_failure:
                    return reply('attribute denied', True)
                return reply('attributes set')
            return reply('native write rejected' if rejection else 'block updated', rejection)

        return AsyncMock(call_tool=AsyncMock(side_effect=call))

    async def test_append_tags_all_new_blocks_including_code_ui_not_untouched_siblings(self):
        old = dom(OLD, 'unchanged')
        after = old + dom(NEW, ' '.join(['word'] * 101))
        after += dom(CODE, 'code ' * 200, 'NodeCodeBlock') + dom(UI, 'ui ' * 200, 'NodeCustomBlock', 'data-info="ontology/openui"')
        session = self.session(old, after)
        args = {'action': 'append', 'parentID': DOC, 'dataType': 'markdown', 'data': 'unchanged native payload', 'notebook': 'owning-book'}
        with patch('cli.notes.connect', return_value=connected(session)) as connect:
            output, failed = await note_write('http://native.test/mcp', 'block', args, 1, {'Authorization': 'Token test'})
        connect.assert_called_once_with('http://native.test/mcp', {'Authorization': 'Token test'})
        self.assertFalse(failed)
        self.assertEqual(set(output['tagged']), {NEW, CODE, UI})
        self.assertEqual([w['count'] for w in output['warnings']], [102, 2])
        calls = session.call_tool.call_args_list
        self.assertIn(unittest.mock.call('block', args), calls)
        sets = [c.args[1] for c in calls if c.args[0] == 'attr' and c.args[1]['action'] == 'set']
        self.assertTrue(all(s['attrs'] == {'bookmark': 'agent-proposed'} for s in sets))

    async def test_update_preserves_nonempty_bookmarks_including_spaces_and_multiline(self):
        for bookmark in ['user choice', ' ', '\nuser choice', '用户\ncontinued']:
            session = self.session(dom(OLD, 'old'), dom(OLD, 'new'), {OLD: bookmark})
            with patch('cli.notes.connect', return_value=connected(session)):
                output, failed = await note_write('url', 'block', {'action': 'update', 'id': OLD, 'data': 'new'})
            self.assertFalse(failed)
            self.assertEqual(output['tagged'], [])
            self.assertFalse(any(c.args[0] == 'attr' and c.args[1]['action'] == 'set' for c in session.call_tool.call_args_list))

    async def test_native_rejection_returns_native_result_without_tagging_or_retry(self):
        session = self.session(dom(OLD), rejection=True)
        with patch('cli.notes.connect', return_value=connected(session)):
            output, failed = await note_write('url', 'block', {'action': 'update', 'id': OLD, 'data': 'bad'})
        self.assertTrue(failed)
        self.assertEqual(output['native']['content'][0]['text'], 'native write rejected')
        self.assertNotIn('write_applied', output)
        self.assertEqual(sum(c.args[1]['action'] == 'update' for c in session.call_tool.call_args_list), 1)
        self.assertFalse(any(c.args[0] == 'attr' and c.args[1]['action'] == 'set' for c in session.call_tool.call_args_list))

    async def test_post_write_tag_failure_reports_applied_state(self):
        session = self.session(dom(OLD), dom(OLD, 'new'), tag_failure=True)
        with patch('cli.notes.connect', return_value=connected(session)):
            output, failed = await note_write('url', 'block', {'action': 'update', 'id': OLD, 'data': 'new'})
        self.assertTrue(failed)
        self.assertTrue(output['write_applied'])
        self.assertEqual(output['warnings'][0]['kind'], 'bookmark')

    async def test_geometry_uses_only_native_attr_patch_and_readback(self):
        session = AsyncMock(call_tool=AsyncMock(side_effect=[reply('- custom-canvas: 1,2,60,60\n- bookmark: user'),
                            reply('set'), reply('- bookmark: user'), reply('- custom-canvas: 3,4,60,60\n- bookmark: user')]))
        with patch('cli.native.connect', return_value=connected(session)):
            output, failed = await geometry('url', DOC, '3,4,60,60')
        self.assertFalse(failed)
        self.assertEqual(output['custom-canvas'], '3,4,60,60')
        session.call_tool.assert_any_call('attr', {'action': 'set', 'id': DOC, 'attrs': {'custom-canvas': '3,4,60,60'}})
        self.assertEqual(sum(c.args[1]['action'] == 'set' for c in session.call_tool.call_args_list), 1)

    async def test_transport_failure_does_not_retry(self):
        operation = AsyncMock(side_effect=RuntimeError('transport unavailable'))
        output = await events(operation)
        self.assertTrue(output[0][1])
        operation.assert_awaited_once()


class ProseTests(unittest.TestCase):
    def test_cjk_latin_thresholds_and_code_openui_exclusion(self):
        excluded = dom(CODE, 'code ' * 300, 'NodeCodeBlock') + dom(UI, 'ui ' * 300, 'NodeCustomBlock', 'data-info="ontology/openui"')
        for text in ['word ' * 100, '汉' * 100, 'word ' * 50 + '字' * 50]:
            self.assertEqual(warnings(DOC, Blocks(dom(OLD, text) + excluded).blocks, 1), [])
            notices = warnings(DOC, Blocks(dom(OLD, text + ' 汉') + excluded).blocks, 0)
            self.assertEqual(notices, [{'kind': 'prose-length', 'document': DOC, 'count': 101, 'limit': 100}])

    def test_attribute_reader_retains_multiline_value_and_leaves_other_attrs_alone(self):
        self.assertEqual(attribute(reply('- bookmark: \nkeep\n- icon: 1f600\n'), 'bookmark'), '\nkeep')
        self.assertEqual(attribute(reply('- icon: 1f600\n'), 'bookmark'), '')
