"""Advisory counts from native block DOM, not a second note validator."""
import re
from html.parser import HTMLParser

STRUCTURAL = {'NodeDocument', 'NodeList', 'NodeListItem', 'NodeBlockquote', 'NodeSuperBlock'}

CJK = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af\U00020000-\U000323af]')


class Blocks(HTMLParser):
    def __init__(self, dom):
        super().__init__()
        self.blocks = {}
        self.stack = []
        self.feed(dom)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        parent, excluded, editable = self.stack[-1][1:] if self.stack else (None, False, False)
        id = attrs.get('data-node-id', parent)
        excluded = excluded or (attrs.get('data-type') == 'NodeCodeBlock' or 'code' in attrs.get('data-type', '').split() or tag in {'pre', 'code'}) or attrs.get('data-info') in {'openui', 'ontology/openui'}
        editable = attrs.get('contenteditable', str(editable).lower()) == 'true'
        if 'data-node-id' in attrs:
            self.blocks[id] = {'text': '', 'visible': '', 'excluded': excluded, 'parent': parent,
                               'kind': attrs.get('data-type'), 'multiline': False, 'media': False}
        if editable and (tag in {'img', 'iframe', 'video', 'audio', 'input', 'svg'} or
                         ('data-type' in attrs and 'data-node-id' not in attrs)):
            for owner in {entry[1] for entry in self.stack} & self.blocks.keys():
                self.blocks[owner]['media'] = True
        if attrs.get('contenteditable') == 'true':
            for owner in {entry[1] for entry in self.stack} & self.blocks.keys():
                if self.blocks[owner]['visible']:
                    self.blocks[owner]['visible'] += '\n'
        if tag == 'br' and editable:
            for owner in {entry[1] for entry in self.stack} & self.blocks.keys():
                self.blocks[owner]['visible'] += '\n'
        if id in self.blocks:
            self.blocks[id]['text'] += ' '
            if tag == 'br' and editable and not excluded:
                self.blocks[id]['multiline'] = True
        if tag not in {'br', 'hr', 'img', 'input', 'meta', 'link', 'wbr', 'source', 'area', 'base', 'embed', 'param', 'track', 'col'}:
            self.stack.append((tag, id, excluded, editable))

    def handle_endtag(self, tag):
        if self.stack and self.stack[-1][1] in self.blocks:
            self.blocks[self.stack[-1][1]]['text'] += ' '
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                del self.stack[index:]
                break

    def handle_data(self, data):
        if self.stack:
            _, id, excluded, editable = self.stack[-1]
            if editable:
                for owner in {entry[1] for entry in self.stack} & self.blocks.keys():
                    self.blocks[owner]['visible'] += data.replace('\u200b', '').replace('\u2060', '')
            if id in self.blocks and editable and not excluded:
                self.blocks[id]['text'] += data
                self.blocks[id]['multiline'] |= '\n' in data


def warnings(document, blocks, block_limit):
    leaves = {id: block for id, block in blocks.items() if block['kind'] not in STRUCTURAL
              and (not block['excluded'] or block['kind'] == 'NodeCodeBlock')}
    result = []
    for id, block in leaves.items():
        if block['excluded']:
            continue
        content = block['text']
        # One CJK character equals one prose word; other words use Unicode boundaries.
        words = len(CJK.findall(content)) + len(re.findall(r'\w+', CJK.sub(' ', content)))
        if words > 100:
            result.append({'kind': 'prose-length', 'document': document, 'block': id, 'count': words, 'limit': 100})
        if block['kind'] == 'NodeParagraph' and block['multiline']:
            result.append({'kind': 'multiline-paragraph', 'document': document, 'block': id,
                           'message': 'WARN [multiline-paragraph]: block contains internal linebreaks; split into separate paragraphs.'})
    if block_limit > 0 and len(leaves) > block_limit:
        result.append({'kind': 'document-block-count', 'document': document, 'count': len(leaves), 'limit': block_limit})
    return result
