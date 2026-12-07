import { focusCanvasNodes } from "./canvas-focus";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNodesInitialized, useReactFlow, type Viewport } from "@xyflow/react";

export type CameraCallbacks = {
    loadCamera?: () => Promise<Viewport | undefined>;
    saveCamera?: (camera: Viewport) => Promise<void>;
    flushCamera?: () => Promise<void>;
};

export function useCanvasCamera({ loadCamera, saveCamera, flushCamera }: CameraCallbacks, visible: boolean) {
    const [loaded, setLoaded] = useState(false);
    const [camera, setCamera] = useState<Viewport>();
    const [error, setError] = useState("");
    const initialized = useRef(false);
    const initializing = useRef(false);
    const minimapMoving = useRef(false);
    const flow = useReactFlow();
    const nodesReady = useNodesInitialized();
    useEffect(() => {
        let active = true;
        void (loadCamera?.() ?? Promise.resolve(undefined)).then(value => {
            if (active) { setCamera(value); setLoaded(true); }
        }, reason => { if (active) setError(String(reason)); });
        return () => { active = false; void flushCamera?.().catch(() => {}); };
    }, [loadCamera, flushCamera]);
    useEffect(() => {
        if (!loaded || !visible || !nodesReady || !flow.viewportInitialized || initialized.current || initializing.current) return;
        initializing.current = true;
        void (camera ? flow.setViewport(camera) : focusCanvasNodes(flow)).then(() => {
            initialized.current = true;
            initializing.current = false;
        });
    }, [loaded, visible, nodesReady, flow, camera]);
    const save = useCallback((viewport: Viewport) => {
        if (!initialized.current || !visible) return;
        void saveCamera?.(viewport).then(() => setError(""), reason => setError(String(reason)));
    }, [saveCamera, visible]);
    const onMoveEnd = useCallback((_: unknown, viewport: Viewport) => {
        if (!minimapMoving.current) save(viewport);
    }, [save]);
    const onMinimapStart = useCallback(() => { minimapMoving.current = true; }, []);
    const onMinimapEnd = useCallback(() => {
        minimapMoving.current = false;
        save(flow.getViewport());
    }, [flow, save]);
    return { loaded, camera, error, onMoveEnd, onMinimapStart, onMinimapEnd };
}
