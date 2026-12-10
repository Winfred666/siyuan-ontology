"""Native REST fixture and geometry-only operation tests."""
import json
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import httpx

from .canvas import layout
from .layout import overlaps, rectangle
from .native import PROPOSED, events
from .test_notes import CODE, DOC, NEW, OLD, ORIGIN, UI, dom

CLIENT = httpx.Client
BOOK = '20261209051934-book000'
A, B, C = DOC, OLD, CODE


@contextmanager
def backend(dom_after=None, fail_attr=None):
    docs = {id: {'id': id, 'box': BOOK, 'path': f'/parent/{id}.sy', 'hpath': f'/parent/{name}'}
            for id, name in [(A, 'anchor'), (B, 'occupied'), (C, 'third')]}
    attrs = {A: {'custom-canvas': '0,0,60,60', 'bookmark': 'human', 'icon': 'icon'},
             B: {'custom-canvas': '84,0,60,60', 'bookmark': 'kept'},
             C: {'custom-canvas': '400,200,90,30', 'custom-keep': 'yes'}}
    calls = []

    def respond(request):
        route, args = request.url.path, json.loads(request.content)
        calls.append((route, args, request))
        code, msg, data = 0, '', None
        if route == '/api/sqlite/flushTransaction':
            pass
        elif route == '/api/query/sql':
            stmt = args['stmt']
            data = [d.copy() for d in docs.values() if (f"id='{d['id']}'" in stmt if 'AND id=' in stmt else True)]
        elif route == '/api/attr/getBlockAttrs':
            data = attrs.get(args['id'], {}).copy()
        elif route == '/api/attr/setBlockAttrs':
            if args['id'] == fail_attr:
                code, msg = -1, 'attribute denied'
            else:
                attrs.setdefault(args['id'], {}).update(args['attrs'])
        elif route == '/api/filetree/createDocWithMd':
            docs[NEW] = {'id': NEW, 'box': args['notebook'], 'path': f'/parent/{NEW}.sy', 'hpath': args['path']}
            attrs[NEW] = {'custom-keep': 'native'}
            data = NEW
        elif route == '/api/block/getBlockDOM':
            data = {'dom': dom_after or dom(UI, 'new text')}
        else:
            raise AssertionError(route)
        return httpx.Response(200, json={'code': code, 'msg': msg, 'data': data})

    def client(*args, **kwargs):
        return CLIENT(*args, transport=httpx.MockTransport(respond), **kwargs)

    with (patch('cli.native.httpx.Client', side_effect=client),
          patch.dict('os.environ', {'SIYUAN_URL': ORIGIN, 'SIYUAN_TOKEN': 'test'})):
        yield calls, docs, attrs


class CanvasNativeTests(unittest.TestCase):
    def test_layout_updates_only_geometry_and_proposal_attrs_not_bookmarks_or_hierarchy(self):
        for operation, options in [('pack', {'near': A}), ('stack', {'near': A, 'axis': 'col'}),
                                   ('align', {'edge': 'left'}), ('distribute', {'axis': 'vertical'}),
                                   ('move-group', {'dx': 10, 'dy': -20})]:
            with backend() as (calls, docs, attrs):
                before_docs = {id: d.copy() for id, d in docs.items()}
                before_attrs = {id: a.copy() for id, a in attrs.items()}
                output, failed = layout(operation, [B, C], **options)
            self.assertFalse(failed, output)
            self.assertEqual(calls[0][0], '/api/sqlite/flushTransaction')
            self.assertEqual(docs, before_docs)
            self.assertEqual(attrs[A], before_attrs[A])
            self.assertEqual(attrs[B]['bookmark'], 'kept')
            self.assertEqual(attrs[C]['custom-keep'], 'yes')
            self.assertEqual(attrs[B][PROPOSED], '1')
            self.assertEqual(attrs[C][PROPOSED], '1')
            self.assertNotIn('bookmark', attrs[C])
            for route, args, req in calls:
                self.assertEqual(req.headers['Authorization'], 'Token test')
                if route == '/api/attr/setBlockAttrs':
                    self.assertLessEqual(set(args['attrs']), {'custom-canvas', PROPOSED})
            if operation in {'pack', 'stack'}:
                rects = [rectangle(attrs[id]['custom-canvas']) for id in [A, B, C]]
                self.assertFalse(any(overlaps(a, b) for i, a in enumerate(rects) for b in rects[i + 1:]))

    def test_same_level_guard_and_unknown_geometry_prevent_all_writes(self):
        for failure in ['different-parent', 'different-book', 'missing-geometry', 'duplicate', 'anchor-in-selection', 'empty']:
            with backend() as (calls, docs, attrs):
                ids, options = [B, C], {}
                if failure == 'different-parent':
                    docs[C]['path'] = f'/other/{C}.sy'
                elif failure == 'different-book':
                    docs[C]['box'] = 'other'
                elif failure == 'missing-geometry':
                    attrs[A].pop('custom-canvas')
                elif failure == 'duplicate':
                    ids = [B, B]
                elif failure == 'anchor-in-selection':
                    options['near'] = B
                else:
                    ids = []
                output = events(layout, 'pack', ids, **options)
            self.assertTrue(output[0][1], failure)
            self.assertFalse(any(p == '/api/attr/setBlockAttrs' for p, _, _ in calls))

    def test_partial_geometry_write_reports_ids_for_native_read_before_retry(self):
        with backend(fail_attr=C):
            output, failed = layout('move-group', [B, C], dx=10, dy=20)
        self.assertTrue(failed)
        self.assertEqual(output['geometry_applied'], [B])
        self.assertIn('Read current native state', output['guidance'])
