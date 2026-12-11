import unittest

from .audit import BEFORE
from .audit import NEW as NEW_MARKER
from .notes import note_write
from .test_notes import DOC, NEW, OLD, URI, backend, dom


class AuditTests(unittest.TestCase):
    def test_captures_visible_text_not_markup_or_attribute_labels(self):
        before = dom(OLD, '<strong>Bold</strong> &amp; <code>\u200b\u2060code\u200b</code><br>next')
        before += '<div class="protyle-attr" contenteditable="false">human bookmark</div>'
        with backend(before, dom(OLD, 'changed')) as (calls, state):
            output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'changed'}, agent_uri=URI)
        self.assertFalse(failed, output)
        self.assertEqual(state['attrs'][OLD][BEFORE], 'Bold & code\nnext')
        written = next(args['attrs'] for route, args, _ in calls if route == '/api/attr/setBlockAttrs')
        self.assertEqual(written[BEFORE], 'Bold & code_esc_newline_next')
        self.assertNotIn(DOC, state['attrs'])

    def test_any_source_preserves_original_baseline_and_new_marker_on_repeat_edit(self):
        for baseline in ['original visible\ntext', NEW_MARKER]:
            attrs = {OLD: {BEFORE: baseline, 'custom-agent-uri': 'agent://other/session'}}
            with backend(dom(OLD, 'intermediate human edit'), dom(OLD, 'next edit'), attrs) as (_, state):
                output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'next edit'}, agent_uri=URI)
            self.assertFalse(failed, output)
            self.assertEqual(state['attrs'][OLD][BEFORE], baseline)
            self.assertEqual(state['attrs'][OLD]['custom-agent-uri'], URI)

    def test_document_update_captures_plain_text_and_marks_only_surviving_and_new_blocks(self):
        with backend(dom(OLD, 'before'), dom(NEW, 'after')) as (_, state):
            output, failed = note_write('block', {'action': 'update', 'id': DOC, 'data': 'after'}, agent_uri=URI)
        self.assertFalse(failed, output)
        self.assertEqual(set(output['touched']), {DOC, NEW})
        self.assertEqual(state['attrs'][DOC][BEFORE], 'before')
        self.assertEqual(state['attrs'][NEW][BEFORE], NEW_MARKER)
        self.assertNotIn(OLD, state['attrs'])

    def test_repeated_updates_read_native_state_preserve_v0_and_refresh_source(self):
        v0 = 'original visible text'
        with backend(dom(OLD, v0), attrs={OLD: {'memo': 'human'}}) as (calls, state):
            for index in (1, 2):
                state.update(before=dom(OLD, v0 if index == 1 else 'V1'), after=dom(OLD, f'V{index}'), written=False)
                # Model an indexed getter lagging behind a native attr transaction.
                state['stale'][OLD] = {BEFORE: 'stale intermediate'}
                source = f'{URI}/{index}'
                start = len(calls)
                output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': f'V{index}'}, agent_uri=source)
                self.assertFalse(failed, output)
                self.assertEqual(state['attrs'][OLD][BEFORE], v0)
                self.assertEqual(state['attrs'][OLD]['custom-agent-uri'], source)
                self.assertEqual(state['attrs'][OLD]['memo'], 'human')
                routes = [route for route, _, _ in calls[start:]]
                self.assertEqual(routes[0], '/api/sqlite/flushTransaction')
                self.assertLess(routes.index('/api/block/getBlockDOM'), routes.index('/api/block/updateBlock'))
                self.assertLess(routes.index('/api/attr/getBlockAttrs'), routes.index('/api/block/updateBlock'))

    def test_self_revert_and_clean_noop_clear_pending_but_keep_new_marker(self):
        for baseline in ('original', '', NEW_MARKER):
            attrs = {OLD: {BEFORE: baseline, 'bookmark': 'human'}}
            with backend(dom(OLD, 'intermediate'), dom(OLD, 'original'), attrs) as (_, state):
                if not baseline:
                    state['before'] = dom(OLD, 'original')
                output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'original'}, agent_uri=URI)
                self.assertFalse(failed, output)
                self.assertEqual(state['attrs'][OLD][BEFORE], NEW_MARKER if baseline == NEW_MARKER else '')
                self.assertEqual(state['attrs'][OLD]['bookmark'], 'human')

    def test_new_review_cycle_captures_current_human_content_not_last_cycle(self):
        with backend(dom(OLD, 'human after accept'), dom(OLD, 'agent next'),
                     {OLD: {BEFORE: '', 'custom-agent-uri': f'{URI}/old', 'memo': 'human latest'}}) as (_, state):
            output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'agent next'}, agent_uri=URI)
            self.assertFalse(failed, output)
            self.assertEqual(state['attrs'][OLD][BEFORE], 'human after accept')
            self.assertEqual(state['attrs'][OLD]['memo'], 'human latest')

    def test_delete_stages_original_and_new_block_delete_removes_native_block(self):
        for baseline in ('original words', NEW_MARKER):
            with backend(dom(OLD, 'intermediate'), dom(OLD, ''),
                         {OLD: {BEFORE: baseline, 'memo': 'human'}}) as (_, state):
                output, failed = note_write('block', {'action': 'delete', 'id': OLD}, agent_uri=URI)
                self.assertFalse(failed, output)
                if baseline == NEW_MARKER:
                    self.assertEqual(output['deleted'], [OLD])
                    self.assertNotIn(OLD, state['attrs'])
                else:
                    self.assertEqual(state['attrs'][OLD][BEFORE], baseline)
                    self.assertEqual(state['attrs'][OLD]['memo'], 'human')

    def test_empty_new_paragraph_disappears_but_new_image_is_not_text_deletion(self):
        for markup, deleted in [('', True), ('<img src="asset.png">', False)]:
            with backend(dom(OLD, 'new text'), dom(OLD, markup),
                         {OLD: {BEFORE: NEW_MARKER}}) as (_, state):
                output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': markup}, agent_uri=URI)
                self.assertFalse(failed, output)
                self.assertEqual(output.get('deleted', []), [OLD] if deleted else [])
                if not deleted:
                    self.assertEqual(state['attrs'][OLD][BEFORE], NEW_MARKER)

    def test_document_deletion_fails_before_any_content_write(self):
        with backend(dom(OLD, 'preserve')) as (calls, _):
            output, failed = note_write('block', {'action': 'delete', 'id': DOC}, agent_uri=URI)
            self.assertTrue(failed, output)
            self.assertFalse(output['write_applied'])
            self.assertFalse(any(route in {'/api/block/updateBlock', '/api/block/deleteBlock'} for route, _, _ in calls))

    def test_original_without_visible_baseline_is_never_deleted_without_review(self):
        for text in ['', '<img src="keep.png">']:
            with backend(dom(OLD, text)) as (calls, _):
                output, failed = note_write('block', {'action': 'delete', 'id': OLD}, agent_uri=URI)
                self.assertTrue(failed, output)
                self.assertFalse(output['write_applied'])
                self.assertFalse(any(route in {'/api/block/updateBlock', '/api/block/deleteBlock'} for route, _, _ in calls))
