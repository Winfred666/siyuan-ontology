"""Pure stdlib rectangle placement in one parent-relative canvas coordinate space."""
from math import isfinite, sqrt


def rectangle(value):
    try:
        result = tuple(float(part) for part in value.split(','))
    except (ValueError, AttributeError):
        raise ValueError('custom-canvas must contain x,y,width,height.') from None
    if len(result) != 4 or not all(isfinite(v) for v in result) or min(result[2:]) <= 0:
        raise ValueError('Canvas coordinates must be finite and sizes positive.')
    return result


def number(value, minimum=None):
    if not isfinite(value) or (minimum is not None and value < minimum):
        raise ValueError('Expected a finite number' + (f' >= {minimum}.' if minimum is not None else '.'))
    return value


def encode(rect):
    return ','.join(format(number(v), '.15g') for v in rect)


def overlaps(a, b, gap=0):
    x, y, w, h = a
    u, v, s, t = b
    return x < u + s + gap and u < x + w + gap and y < v + t + gap and v < y + h + gap


def bounds(rects):
    x, y = min(r[0] for r in rects), min(r[1] for r in rects)
    return x, y, max(r[0] + r[2] for r in rects) - x, max(r[1] + r[3] for r in rects) - y


def beside(size, anchor, obstacles, side='right', gap=24):
    """Scan obstacle edges, choosing the closest free box on the requested side."""
    number(gap, 0)
    if side not in {'right', 'below', 'left', 'above'}:
        raise ValueError('side must be right, below, left or above.')
    w, h = size
    ax, ay, aw, ah = anchor
    x = ax + aw + gap if side == 'right' else ax - w - gap if side == 'left' else ax
    y = ay + ah + gap if side == 'below' else ay - h - gap if side == 'above' else ay
    return free_box((x, y, w, h), obstacles, gap, side)


def free_box(origin, obstacles, gap, side='right'):
    x, y, w, h = origin
    xs = {x} | {v for u, _, s, _ in obstacles for v in (u + s + gap, u - w - gap)}
    ys = {y} | {v for _, u, _, s in obstacles for v in (u + s + gap, u - h - gap)}
    candidates = ((u, v, w, h) for u in xs for v in ys
                  if (u >= x if side == 'right' else u <= x if side == 'left' else v >= y if side == 'below' else v <= y))
    for rect in sorted(candidates, key=lambda r: (abs(r[0] - x) + abs(r[1] - y), abs(r[0] - x), r[1], r[0])):
        if not any(overlaps(rect, other, gap) for other in obstacles):
            return rect
    raise ValueError('No free rectangle found.')


def pack(rects, gap):
    """Bottom-left bin packing, with a roughly square target width."""
    width = max(max(r[2] for r in rects), sqrt(sum((r[2] + gap) * (r[3] + gap) for r in rects)))
    placed = {}
    for index in sorted(range(len(rects)), key=lambda i: -rects[i][2] * rects[i][3]):
        w, h = rects[index][2:]
        xs = {0} | {r[0] + r[2] + gap for r in placed.values()}
        ys = {0} | {r[1] + r[3] + gap for r in placed.values()}
        candidates = ((x, y, w, h) for y in ys for x in xs if x + w <= width)
        placed[index] = next(r for r in sorted(candidates, key=lambda r: (r[1], r[0]))
                             if not any(overlaps(r, p, gap) for p in placed.values()))
    return [placed[i] for i in range(len(rects))]


def plan(operation, rects, *, anchor=None, obstacles=(), gap=None, axis=None, edge=None, dx=0, dy=0):
    if not rects:
        raise ValueError('At least one node is required.')
    gap = number(gap if gap is not None else 20 if operation == 'stack' else 24, 0)
    x, y, w, h = bounds(rects)
    result = [list(r) for r in rects]
    if operation == 'move-group':
        number(dx), number(dy)
        return [(r[0] + dx, r[1] + dy, *r[2:]) for r in rects]
    if operation in {'pack', 'stack'}:
        if operation == 'pack':
            result = pack(rects, gap)
        else:
            if axis not in {'row', 'col'}:
                raise ValueError('stack axis must be row or col.')
            offset, result = 0, []
            for r in rects:
                result.append((offset if axis == 'row' else 0, offset if axis == 'col' else 0, *r[2:]))
                offset += r[2 if axis == 'row' else 3] + gap
        _, _, width, height = bounds(result)
        target = beside((width, height), anchor, obstacles, gap=gap) if anchor else free_box((x, y, width, height), obstacles, gap)
        return [(r[0] + target[0], r[1] + target[1], *r[2:]) for r in result]
    if operation == 'align':
        if edge not in {'left', 'center-x', 'right', 'top', 'center-y', 'bottom'}:
            raise ValueError('Invalid alignment edge.')
        horizontal = edge in {'left', 'center-x', 'right'}
        dim = 0 if horizontal else 1
        factor = 0 if edge in {'left', 'top'} else 1 if edge in {'right', 'bottom'} else .5
        target = (x if horizontal else y) + (w if horizontal else h) * factor
        for r in result:
            r[dim] = target - r[dim + 2] * factor
    elif operation == 'distribute':
        if axis not in {'horizontal', 'vertical'}:
            raise ValueError('distribute axis must be horizontal or vertical.')
        dim = 0 if axis == 'horizontal' else 1
        ordered = sorted(result, key=lambda r: r[dim])
        if len(ordered) > 2:
            start = ordered[0][dim]
            spacing = (ordered[-1][dim] + ordered[-1][dim + 2] - start - sum(r[dim + 2] for r in ordered)) / (len(ordered) - 1)
            for r in ordered:
                r[dim], start = start, start + r[dim + 2] + spacing
    else:
        raise ValueError('Unknown layout operation.')
    return [tuple(r) for r in result]
