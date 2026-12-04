import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const url = source => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText).toString('base64');
const model = url(readFileSync(new URL('./a2ui-model.ts', import.meta.url), 'utf8'));
const { selectSurface, payloadText } = await import(url(readFileSync(new URL('./a2ui-draft.ts', import.meta.url), 'utf8')
    .replace('"./a2ui-model"', JSON.stringify(model))));

test('surface selection reuses ordered 1.0 messages without changing the saved draft', () => {
    const messages = ['one', 'two'].flatMap(surfaceId => [
        { version: '1.0', createSurface: { surfaceId } },
        { version: '1.0', updateComponents: { surfaceId, components: [{ id: 'root', component: 'Text', text: surfaceId }] } },
    ]);
    for (const source of [payloadText(messages), messages.map(message => JSON.stringify(message)).join('\n')]) {
        assert.deepEqual(selectSurface(source, 'two'), messages.slice(2));
        assert.equal(source.includes('one'), true);
    }
    assert.throws(() => selectSurface('{"version":"0.8","surfaceUpdate":{}}', 'one'));
});
