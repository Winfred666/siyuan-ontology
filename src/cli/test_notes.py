import json
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import httpx

from .audit import BEFORE
from .native import events, geometry
from .notes import WRITES, note_write

DOC, OLD, NEW, CODE, UI = [f'20261209051934-{s}' for s in ('doc0000', 'old0000', 'new0000', 'code000', 'open000')]
ORIGIN = 'http://localhost:6806'
URI = 'agent://sessions/test'
CLIENT = httpx.Client


def dom(id, text='text', kind='NodeParagraph', extra=''):
    return f'<div data-node-id="{id}" data-type="{kind}" {extra}><div contenteditable="true">{text}</div></div>'


@contextmanager
def backend(before='', after='', attrs=None, reject=False, tag_error=False, read_error=False, stale_nested=False):
    calls, state = [], {'written': False, 'attrs': attrs or {}, 'stale': {}, 'before': before, 'after': after}

    def respond(request):
        path, args = request.url.path, json.loads(request.content)
        calls.append((path, args, request))
        code, msg, data = 0, '', None
        id = args.get('id')
        if path == '/api/sqlite/flushTransaction':
            state['stale'].clear()
        elif path == '/api/block/getBlockInfo':
            data = {'rootID': DOC}
        elif path == '/api/block/getBlockDOM':
            data = {'id': id, 'dom': state['after'] if state['written'] else state['before']}
        elif path == '/api/attr/getBlockAttrs':
            data = state['stale'].get(id, state['attrs'].get(id, {})).copy()
            if read_error:
                code, msg = -1, 'read denied'
        elif path == '/api/attr/setBlockAttrs':
            if tag_error:
                code, msg = -1, 'attribute denied'
            else:
                state['attrs'].setdefault(id, {}).update({key: value.strip().replace('_esc_newline_', '\n') if key == BEFORE else value.replace('_esc_newline_', '\n') for key, value in args['attrs'].items()})
        elif path == '/api/block/deleteBlock':
            state['attrs'].pop(id, None)
            state['deleted'] = id
        elif path in WRITES.values():
            if reject:
                code, msg = -1, 'native write rejected'
            else:
                state['written'] = True
                if path == '/api/block/updateBlock':
                    if stale_nested:
                        state['stale'] = {block: attrs.copy() for block, attrs in state['attrs'].items()}
                        for block in state['stale']:
                            state['attrs'][block] = {'id': block, 'updated': 'new'}
                    state['attrs'][id] = {'id': id, 'updated': 'new'}
                data = [{'doOperations': [{'action': 'insert', 'id': NEW}]}]
        else:
            raise AssertionError(path)
        return httpx.Response(200, json={'code': code, 'msg': msg, 'data': data})

    def client(*args, **kwargs):
        return CLIENT(*args, transport=httpx.MockTransport(respond), **kwargs)

    with (patch('cli.native.httpx.Client', side_effect=client),
          patch.dict('os.environ', {'SIYUAN_URL': ORIGIN, 'SIYUAN_TOKEN': 'test'})):
        yield calls, state


class NoteTests(unittest.TestCase):
    def test_append_tags_all_new_blocks_not_untouched_siblings_and_forwards_native_payload(self):
        old = dom(OLD, 'unchanged')
        after = old + dom(NEW, 'word ' * 101) + dom(CODE, 'code ' * 200, 'NodeCodeBlock')
        after += dom(UI, 'ui ' * 200, 'NodeCustomBlock', 'data-info="ontology/openui"')
        args = {'action': 'append', 'parentID': DOC, 'dataType': 'markdown', 'data': 'unchanged 汉字'}
        with backend(old, after) as (calls, state):
            output, failed = note_write('block', args, 1, agent_uri=URI)
        self.assertFalse(failed)
        self.assertEqual(set(output['tagged']), {NEW, CODE, UI})
        self.assertNotIn(DOC, state['attrs'])
        self.assertEqual([w['count'] for w in output['warnings']], [101, 2])
        self.assertEqual(output['warnings'][0]['block'], NEW)
        writes = [body for route, body, _ in calls if route == '/api/block/appendBlock']
        self.assertEqual(writes, [{k: v for k, v in args.items() if k != 'action'}])
        self.assertTrue(all(req.method == 'POST' and req.headers['Authorization'] == 'Token test' for _, _, req in calls))
        self.assertNotIn(OLD, state['attrs'])

    def test_all_write_actions_lint_only_payload_not_long_multiline_untouched_sibling(self):
        sibling = dom(OLD, 'word ' * 101 + '\nuntouched')
        target = dom(NEW, 'short')
        for action, placement in [('append', 'parentID'), ('prepend', 'parentID'),
                                  ('insert', 'previousID'), ('update', 'id')]:
            args = {'action': action, placement: NEW if action == 'update' else DOC,
                    'dataType': 'markdown', 'data': 'short'}
            with self.subTest(action=action), backend(sibling + (target if action == 'update' else ''), sibling + target):
                output, failed = note_write('block', args, 1, agent_uri=URI)
            self.assertFalse(failed, output)
            self.assertTrue(output['write_applied'])
            self.assertEqual(output['warnings'], [])
            self.assertEqual(output['touched'], [NEW])
            self.assertEqual(output['tagged'], [NEW])

    def test_compound_update_lints_retained_descendants_but_not_document_siblings(self):
        sibling = dom(OLD, 'word ' * 101)
        before = f'<div data-node-id="{NEW}" data-type="NodeList">{dom(CODE, "old")}</div>'
        after = f'<div data-node-id="{NEW}" data-type="NodeList">{dom(CODE, "word " * 102)}</div>'
        with backend(sibling + before, sibling + after):
            output, failed = note_write('block', {'action': 'update', 'id': NEW, 'data': '- new'}, 1, agent_uri=URI)
        self.assertFalse(failed, output)
        self.assertEqual(output['warnings'], [
            {'kind': 'prose-length', 'document': DOC, 'block': CODE, 'count': 102, 'limit': 100}])
        self.assertEqual(set(output['touched']), {NEW, CODE})

    def test_explicit_allowlist_rejects_unknown_mismatched_and_read_operations_before_http(self):
        for tool, action in [('file', 'write'), ('block', 'create'), ('document', 'append'), ('block', 'get'),
                             ('document', 'create'), ('document', 'delete'), ('arbitrary', 'update'), ('block', None), ('block', ['update'])]:
            with self.subTest(tool=tool, action=action), backend() as (calls, _):
                output, failed = note_write(tool, {'action': action, 'id': OLD}, agent_uri=URI)
            self.assertTrue(failed)
            self.assertEqual(output['error'], 'unsupported-operation')
            self.assertFalse(output['write_applied'])
            self.assertEqual(calls, [])

    def test_native_rejection_preserves_json_code_and_does_not_retry_or_tag(self):
        with backend(dom(OLD), reject=True) as (calls, _):
            output = events(note_write, 'block', {'action': 'update', 'id': OLD, 'data': 'bad'}, agent_uri=URI)
        self.assertTrue(output[0][1])
        self.assertEqual(json.loads(output[0][0])['native']['code'], -1)
        self.assertEqual(sum(p == '/api/block/updateBlock' for p, _, _ in calls), 1)
        self.assertFalse(any(p == '/api/attr/setBlockAttrs' for p, _, _ in calls))

    def test_post_write_tag_failure_reports_applied_state(self):
        with backend(dom(OLD), dom(OLD, 'new'), tag_error=True):
            output, failed = note_write('block', {'action': 'update', 'id': OLD, 'data': 'new'}, agent_uri=URI)
        self.assertTrue(failed)
        self.assertTrue(output['write_applied'])
        self.assertEqual(output['warnings'][0]['kind'], 'audit')

    def test_geometry_preserves_attrs_and_read_is_read_only(self):
        attrs = {DOC: {'custom-canvas': '1,2,60,60', 'bookmark': 'human', 'custom-keep': 'yes'}}
        with backend(attrs=attrs) as (calls, state):
            output, failed = geometry(DOC)
            self.assertEqual(len(calls), 1)
            self.assertEqual(output['custom-canvas'], '1,2,60,60')
            output, failed = geometry(DOC, '3,4,60,60')
        self.assertFalse(failed)
        self.assertEqual(output['custom-canvas'], '3,4,60,60')
        self.assertEqual(state['attrs'][DOC], {**attrs[DOC], 'custom-canvas': '3,4,60,60'})
        self.assertEqual([a['attrs'] for p, a, _ in calls if p == '/api/attr/setBlockAttrs'], [{'custom-canvas': '3,4,60,60'}])
