import { useEffect, useRef } from "react";
import { Protyle, type App } from "siyuan";
import type { DocumentEditorProps } from "../../frontend_core/fcomponent/prefab-registry";

export function createDocumentEditor(app: App) {
    return function DocumentEditor({ nodeId, interactive = true }: DocumentEditorProps) {
        const element = useRef<HTMLDivElement>(null);
        const instance = useRef<Protyle | null>(null);
        const enabled = useRef(interactive);
        enabled.current = interactive;
        useEffect(() => {
            if (!element.current) return;
            const editor = new Protyle(app, element.current, {
                blockId: nodeId, mode: "wysiwyg", action: [],
                render: { background: false, title: false, breadcrumb: false, scroll: false },
                after(editor) { if (enabled.current) editor.enable(); else editor.disable(); },
            });
            instance.current = editor;
            return () => { editor.destroy(); instance.current = null; };
        }, [nodeId]);
        useEffect(() => {
            const editor = instance.current;
            if (!editor?.protyle.wysiwyg) return;
            if (interactive) editor.enable(); else editor.disable();
        }, [interactive]);
        return <div data-canvas-editor className="ontology-native-document-editor" ref={element}
            style={{ width: "100%", height: "100%", pointerEvents: interactive ? "auto" : "none" }} />;
    };
}
