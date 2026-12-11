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
                self.assertEqual(warnings(DOC, Blocks(dom(OLD, text) + blocks).blocks, 2), [])
                notices = warnings(DOC, Blocks(dom(OLD, text + ' 汉') + blocks).blocks, 0)
                self.assertEqual(notices, [{'kind': 'prose-length', 'document': DOC, 'block': OLD, 'count': 101, 'limit': 100}])

    def test_ten_item_and_nested_lists_count_paragraph_leaves_not_wrappers(self):
        def wrap(id, kind, content):
            return f'<div data-node-id="{id}" data-type="{kind}">{content}</div>'
        items = ''.join(wrap(f'item{i}', 'NodeListItem', dom(f'p{i}', '')) for i in range(10))
        flat = wrap(OLD, 'NodeList', items)
        nested = wrap(NEW, 'NodeList', wrap('outer-item', 'NodeListItem', dom('outer-p') + flat))
        for content, count, nodes in [(flat, 10, 21), (nested, 11, 24)]:
            with self.subTest(count=count):
                blocks = Blocks(content).blocks
                self.assertEqual(len(blocks), nodes)  # Retain wrappers for audit/preservation.
                self.assertEqual(warnings(DOC, blocks, count), [])
                self.assertEqual(warnings(DOC, blocks, count - 1), [
                    {'kind': 'document-block-count', 'document': DOC, 'count': count, 'limit': count - 1}])

    def test_empty_content_leaves_and_code_count_but_document_and_container_blocks_do_not(self):
        leaves = dom(OLD, '') + dom(NEW, '', 'NodeHeading') + dom(CODE, 'word\n' * 101, 'NodeCodeBlock')
        leaves += dom('table', '', 'NodeTable')
        content = leaves
        for kind in ['NodeSuperBlock', 'NodeBlockquote', 'NodeDocument']:
            content = f'<div data-node-id="{kind}" data-type="{kind}">{content}</div>'
        blocks = Blocks(content).blocks
        self.assertEqual(len(blocks), 7)
        self.assertEqual(warnings(DOC, blocks, 3), [
            {'kind': 'document-block-count', 'document': DOC, 'count': 4, 'limit': 3}])

    def test_table_keeps_122_cell_words_separate_across_html_boundaries(self):
        cells = '<thead><tr><th>header</th><th>header</th></tr></thead><tbody>'
        cells += ''.join('<tr><td>word</td><td><span>word</span></td></tr>' for _ in range(60))
        content = f'<div data-node-id="{OLD}" data-type="NodeTable"><div contenteditable="false">'
        content += f'<table contenteditable="true">{cells}</tbody></table></div></div>'
        self.assertEqual(warnings(DOC, Blocks(content).blocks, 1), [
            {'kind': 'prose-length', 'document': DOC, 'block': OLD, 'count': 122, 'limit': 100}])

    def test_only_paragraph_internal_newlines_and_br_emit_actionable_single_line_warning(self):
        for text in ['first\nsecond', 'first<br>second', 'first<br/>second']:
            with self.subTest(text=text):
                notices = warnings(DOC, Blocks(dom(OLD, text)).blocks, 20)
                self.assertEqual(notices, [{'kind': 'multiline-paragraph', 'document': DOC, 'block': OLD,
                    'message': 'WARN [multiline-paragraph]: block contains internal linebreaks; split into separate paragraphs.'}])
        for kind in ['NodeCodeBlock', 'NodeMathBlock', 'NodeHTMLBlock', 'NodeTable', 'NodeHeading']:
            with self.subTest(kind=kind):
                self.assertEqual(warnings(DOC, Blocks(dom(OLD, 'first\nsecond<br>third', kind)).blocks, 20), [])
        content = dom(OLD, 'first') + dom(NEW, 'second')
        content += dom(UI, 'first<br>second', 'NodeCustomBlock', 'data-info="openui"')
        content += dom(CODE, 'one<div contenteditable="false">\n<br></div>two')
        self.assertEqual(warnings(DOC, Blocks(content).blocks, 20), [])
