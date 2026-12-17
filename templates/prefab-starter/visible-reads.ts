import { useCallback, useRef } from "react";

// SiYuan keeps inactive tabs mounted even while the document is visible.
export function useVisibleReads() {
    const visible = useRef(false);
    const ref = useCallback((element: HTMLElement | null) => {
        if (!element) return;
        const observer = new IntersectionObserver(([entry]) => { visible.current = entry.isIntersecting; });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return { ref, options: { shouldRetryOnError: false, refreshInterval: 10_000, isVisible: () => visible.current && !document.hidden } };
}
