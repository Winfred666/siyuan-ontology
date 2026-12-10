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
