import unittest

from .audit import BEFORE
from .audit import NEW as NEW_MARKER
from .create import create_node
from .native import events
from .notes import note_write
from .provenance import validate
from .test_canvas_native import BOOK, A
from .test_canvas_native import backend as canvas_backend
from .test_notes import CODE, DOC, NEW, OLD, UI, URI, backend, dom


class ProvenanceWriteTests(unittest.TestCase):
    def test_each_block_write_stamps_every_new_block_and_preserves_untouched_sibling(self):
        for action, placement in [('insert', {'previousID': OLD}), ('append', {'parentID': DOC}), ('prepend', {'parentID': DOC})]:
            original = {OLD: {'bookmark': 'human', 'custom-agent-uri': 'host://old/run', 'memo': 'untouched'}}
            after = dom(OLD) + dom(NEW) + dom(CODE, 'source', 'NodeCodeBlock') + dom(UI, 'ui', 'NodeCustomBlock')
            with backend(dom(OLD), after, original) as (calls, state):
                output, failed = note_write('block', {'action': action, 'dataType': 'markdown', 'data': 'body', **placement}, agent_uri=URI)
            self.assertFalse(failed)
            self.assertEqual(set(output['touched']), {NEW, CODE, UI})
            self.assertNotIn(DOC, state['attrs'])
            self.assertEqual(state['attrs'][OLD], original[OLD])
            for id in [NEW, CODE, UI]:
                self.assertEqual(state['attrs'][id]['custom-agent-uri'], URI)
                self.assertEqual(state['attrs'][id][BEFORE], NEW_MARKER)
            for route, args, _ in calls:
                if route == '/api/attr/setBlockAttrs':
                    self.assertNotIn('memo', args['attrs'])

    def test_update_replaces_old_provenance_even_with_human_bookmark_on_nested_blocks(self):
        after = (f'<div data-node-id="{OLD}" data-type="NodeList">'
                 f'<div data-node-id="{NEW}" data-type="NodeListItem">{dom(CODE)}</div></div>' + dom(UI))
        original = {id: {'bookmark': 'human', 'custom-agent-uri': 'host://old/run', 'custom-keep': 'yes', 'memo': 'same'} for id in [DOC, OLD, NEW, CODE, UI]}
        with backend(after, after, original) as (_, state):
            output, failed = note_write('block', {'action': 'update', 'id': OLD, 'dataType': 'markdown', 'data': 'body'}, agent_uri=URI)
        self.assertFalse(failed)
        self.assertEqual(set(output['touched']), {OLD, NEW, CODE})
        for id in [OLD, NEW, CODE]:
            self.assertEqual(state['attrs'][id]['custom-agent-uri'], URI)
            self.assertFalse(state['attrs'][id][BEFORE])
            self.assertEqual(state['attrs'][id]['bookmark'], 'human')
            self.assertEqual(state['attrs'][id]['custom-keep'], 'yes')
            self.assertEqual(state['attrs'][id]['memo'], 'same')
        self.assertEqual(state['attrs'][DOC]['custom-agent-uri'], 'host://old/run')
        self.assertEqual(state['attrs'][UI]['custom-agent-uri'], 'host://old/run')

    def test_create_stamps_document_and_every_content_block_not_anchor(self):
        with canvas_backend(dom(OLD) + dom(NEW) + dom(CODE) + dom(UI)) as (_, _, attrs):
            _, failed = create_node(BOOK, '/parent/new', 'body', A, agent_uri=URI)
        self.assertFalse(failed)
        for id in [OLD, NEW, CODE, UI]:
            self.assertEqual(attrs[id]['custom-agent-uri'], URI)
            self.assertEqual(attrs[id][BEFORE], NEW_MARKER)
        self.assertNotIn('custom-agent-uri', attrs[A])

    def test_direct_operations_fail_closed_without_valid_uri_before_any_http(self):
        for invalid in [None, '', ' ', 'relative', 'https:', 'https://[bad']:
            with backend() as (calls, _):
                for operation, args in [(note_write, ('block', {'action': 'append'})),
                                        (create_node, (BOOK, '/parent/new', 'body', A))]:
                    output = events(operation, *args, agent_uri=invalid)
                    self.assertTrue(output[0][1])
            self.assertEqual(calls, [])
        for uri in [URI, 'mention://issue/id', 'urn:session:unchanged', 'ADE://Host/session%2F1?run=2#comment']:
            self.assertEqual(validate(uri), uri)
