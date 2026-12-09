import unittest

from .prose import Blocks, warnings
from .test_notes import CODE, DOC, NEW, OLD, UI, dom


class ProseTests(unittest.TestCase):
    def test_threshold_is_per_block_not_document_total(self):
        blocks = Blocks(dom(OLD, 'word ' * 60) + dom(NEW, 'word ' * 60)).blocks
        self.assertEqual(warnings(DOC, blocks, 20), [])
        blocks = Blocks(dom(OLD, 'word ' * 101) + dom(NEW, '字' * 101)).blocks
        self.assertEqual(warnings(DOC, blocks, 1), [
            {'kind': 'prose-length', 'document': DOC, 'block': OLD, 'count': 101, 'limit': 100},
            {'kind': 'prose-length', 'document': DOC, 'block': NEW, 'count': 101, 'limit': 100},
            {'kind': 'document-block-count', 'document': DOC, 'count': 2, 'limit': 1},
        ])

    def test_cjk_latin_thresholds_and_native_fenced_code_openui_exclusion(self):
        excluded = dom(CODE, 'code ' * 300, 'NodeCodeBlock')
        for info in ['openui', 'ontology/openui']:
            blocks = excluded + dom(UI, 'ui ' * 300, 'NodeCustomBlock', f'data-info="{info}"')
            for text in ['word ' * 100, '汉' * 100, 'word ' * 50 + '字' * 50]:
                self.assertEqual(warnings(DOC, Blocks(dom(OLD, text) + blocks).blocks, 1), [])
                notices = warnings(DOC, Blocks(dom(OLD, text + ' 汉') + blocks).blocks, 0)
                self.assertEqual(notices, [{'kind': 'prose-length', 'document': DOC, 'block': OLD, 'count': 101, 'limit': 100}])
