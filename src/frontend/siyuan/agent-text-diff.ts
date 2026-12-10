export type CharRange = [number, number];

interface Token {
    value: string;
    start: number;
    end: number;
}

function tokenize(text: string): Token[] {
    const tokens: Token[] = [];
    for (const match of text.matchAll(/\s+|[A-Za-z0-9_]+|./gu)) {
        const start = match.index ?? 0;
        tokens.push({ value: match[0], start, end: start + match[0].length });
    }
    return tokens;
}

function mergeRanges(ranges: CharRange[]): CharRange[] {
    const merged: CharRange[] = [];
    for (const [start, end] of ranges) {
        if (start >= end) continue;
        const last = merged[merged.length - 1];
        if (last && start <= last[1]) last[1] = Math.max(last[1], end);
        else merged.push([start, end]);
    }
    return merged;
}

export function diffText(oldText: string, newText: string): { removed: CharRange[]; added: CharRange[] } {
    if (oldText === newText) return { removed: [], added: [] };
    const a = tokenize(oldText), b = tokenize(newText);
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix].value === b[prefix].value) ++prefix;
    let suffix = 0;
    while (suffix < a.length - prefix && suffix < b.length - prefix &&
        a[a.length - 1 - suffix].value === b[b.length - 1 - suffix].value) ++suffix;
    const midA = a.slice(prefix, a.length - suffix), midB = b.slice(prefix, b.length - suffix);
    if (!midA.length) return { removed: [], added: [[midB[0].start, midB[midB.length - 1].end]] };
    if (!midB.length) return { removed: [[midA[0].start, midA[midA.length - 1].end]], added: [] };
    if (midA.length * midB.length > 40000) {
        return {
            removed: [[midA[0].start, midA[midA.length - 1].end]],
            added: [[midB[0].start, midB[midB.length - 1].end]],
        };
    }
    const n = midA.length, m = midB.length;
    const dp = new Uint16Array((n + 1) * (m + 1));
    const stride = m + 1;
    for (let i = n - 1; i >= 0; --i) {
        for (let j = m - 1; j >= 0; --j) {
            dp[i * stride + j] = midA[i].value === midB[j].value
                ? dp[(i + 1) * stride + j + 1] + 1
                : Math.max(dp[(i + 1) * stride + j], dp[i * stride + j + 1]);
        }
    }
    const removed: CharRange[] = [], added: CharRange[] = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
        if (midA[i].value === midB[j].value) { ++i; ++j; }
        else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
            removed.push([midA[i].start, midA[i].end]);
            ++i;
        } else {
            added.push([midB[j].start, midB[j].end]);
            ++j;
        }
    }
    while (i < n) { removed.push([midA[i].start, midA[i].end]); ++i; }
    while (j < m) { added.push([midB[j].start, midB[j].end]); ++j; }
    return { removed: mergeRanges(removed), added: mergeRanges(added) };
}
