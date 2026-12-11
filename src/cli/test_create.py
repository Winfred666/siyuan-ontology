import json
import unittest

from typer.testing import CliRunner

from .__main__ import app
from .audit import BEFORE
from .audit import NEW as NEW_MARKER
from .create import create_node
from .layout import overlaps, rectangle
from .native import events
from .test_canvas_native import BOOK, A, B, C, backend
from .test_notes import NEW, UI, URI, dom


class CreateTests(unittest.TestCase):
    def test_occupied_anchor_creation_tags_all_blocks_and_keeps_advisory_exemptions(self):
        content = dom(NEW, 'word ' * 101) + dom('20261209051934-fence00', 'code ' * 200, 'NodeCodeBlock')
        content += dom(UI, 'ui ' * 200, 'NodeCustomBlock', 'data-info="ontology/openui"')
        with backend(content) as (calls, _, attrs):
            before = {id: a.copy() for id, a in attrs.items()}
            output, failed = create_node(BOOK, '/parent/new', 'body', 'siyuan://blocks/' + A, block_limit=0,
                                         agent_uri=URI)
        self.assertFalse(failed, output)
        self.assertEqual(calls[0][0], '/api/sqlite/flushTransaction')
        self.assertEqual(output['id'], NEW)
        self.assertTrue(output['write_applied'])
        self.assertEqual([w['kind'] for w in output['warnings']], ['prose-length'])
        self.assertEqual(attrs[NEW][BEFORE], NEW_MARKER)
        self.assertNotIn('bookmark', attrs[NEW])
        self.assertEqual(attrs[NEW]['custom-keep'], 'native')
        self.assertEqual(attrs[UI][BEFORE], NEW_MARKER)
        for id in [A, B, C]:
            self.assertEqual(attrs[id], before[id])
            self.assertFalse(overlaps(rectangle(attrs[NEW]['custom-canvas']), rectangle(attrs[id]['custom-canvas']), 24))
        writes = [a for p, a, _ in calls if p == '/api/filetree/createDocWithMd']
        self.assertEqual(writes, [{'notebook': BOOK, 'path': '/parent/new', 'markdown': 'body'}])
        self.assertTrue(all(r.headers['Authorization'] == 'Token test' for _, _, r in calls))

    def test_count_warning_does_not_reject_creation(self):
        with backend(dom(NEW) + dom(UI)):
            output, failed = create_node(BOOK, '/parent/new', 'body', A, block_limit=1, agent_uri=URI)
        self.assertFalse(failed)
        self.assertEqual([w['kind'] for w in output['warnings']], ['document-block-count'])

    def test_creation_lints_only_new_document_not_anchor_or_siblings(self):
        content = f'<div data-node-id="{NEW}" data-type="NodeDocument">{dom(UI, "first<br>second")}</div>'
        with backend(content) as (calls, _, _):
            output, failed = create_node(BOOK, '/parent/new', 'first\nsecond', A, block_limit=1, agent_uri=URI)
        self.assertFalse(failed, output)
        self.assertTrue(output['write_applied'])
        self.assertEqual([args['id'] for path, args, _ in calls if path == '/api/block/getBlockDOM'], [NEW])
        self.assertEqual([notice['block'] for notice in output['warnings']], [UI])
        self.assertEqual(output['warnings'][0]['kind'], 'multiline-paragraph')
        self.assertEqual(set(output['tagged']), {NEW, UI})

    def test_creation_guardrails_prevent_native_create(self):
        for override in [{'near': ''}, {'near': NEW}, {'side': 'diagonal'}, {'gap': -1}, {'gap': float('nan')},
                         {'notebook': 'other'}, {'path': '/other/new'}, {'path': '/parent/anchor'},
                         {'path': '/parent/../new'}, {'path': '/parent//new'}, {'path': 'new'}]:
            args = {'agent_uri': URI, 'notebook': BOOK, 'path': '/parent/new', 'markdown': 'body', 'near': A}
            args.update(override)
            with self.subTest(override=override), backend() as (calls, _, _):
                output = events(create_node, **args)
            self.assertTrue(output[0][1])
            self.assertFalse(any(p == '/api/filetree/createDocWithMd' for p, _, _ in calls))
        with backend() as (calls, _, attrs):
            attrs[B].pop('custom-canvas')
            output = events(create_node, BOOK, '/parent/new', 'body', A, agent_uri=URI)
        self.assertTrue(output[0][1])
        self.assertFalse(any(p == '/api/filetree/createDocWithMd' for p, _, _ in calls))

    def test_post_create_failure_reports_new_document_and_does_not_retry(self):
        with backend(fail_attr=NEW) as (calls, _, _):
            output, failed = create_node(BOOK, '/parent/new', 'body', A, agent_uri=URI)
        self.assertTrue(failed)
        self.assertTrue(output['write_applied'])
        self.assertEqual(output['id'], NEW)
        self.assertEqual(sum(p == '/api/filetree/createDocWithMd' for p, _, _ in calls), 1)

    def test_cli_requires_near_and_removes_raw_document_create(self):
        with backend() as (calls, _, _):
            result = CliRunner().invoke(app, ['create-node', '--agent-uri', URI, BOOK, '/parent/new', 'body'])
        self.assertEqual(result.exit_code, 2)
        self.assertEqual(calls, [])
        with backend() as (calls, _, _):
            result = CliRunner().invoke(app, ['note-write', '--agent-uri', URI, 'document', '{"action":"create"}'])
        self.assertEqual(result.exit_code, 1)
        self.assertEqual(json.loads(result.stdout)['error'], 'unsupported-operation')
        self.assertEqual(calls, [])
