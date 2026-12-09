import itertools
import unittest

from .layout import beside, bounds, overlaps, plan, rectangle


class LayoutTests(unittest.TestCase):
    def assert_separated(self, rects, obstacles=(), gap=0):
        for i, rect in enumerate(rects):
            for other in [*rects[i + 1:], *obstacles]:
                self.assertFalse(overlaps(rect, other, gap), (rect, other))

    def test_collision_scans_occupied_anchor_on_all_four_sides(self):
        anchor = (0, 0, 60, 60)
        for side, occupied in [('right', (84, 0, 60, 60)), ('below', (0, 84, 60, 60)),
                               ('left', (-84, 0, 60, 60)), ('above', (0, -84, 60, 60))]:
            with self.subTest(side=side):
                obstacles = [anchor, occupied]
                r = beside((60, 60), anchor, obstacles, side)
                self.assert_separated([r], obstacles, 24)
                self.assertEqual(abs(r[0]) + abs(r[1]), 168)
                self.assertTrue(r[0] >= 84 if side == 'right' else r[0] <= -84 if side == 'left'
                                else r[1] >= 84 if side == 'below' else r[1] <= -84)

    def test_exact_edge_gap_is_not_collision_and_empty_placement_is_tight(self):
        self.assertFalse(overlaps((0, 0, 60, 60), (84, 0, 60, 60), 24))
        self.assertEqual(beside((30, 40), (10, -20, 60, 80), [(10, -20, 60, 80)]), (94, -20, 30, 40))

    def test_pack_variable_sizes_is_compact_and_preserves_dimensions(self):
        rects = [(i * 500, 0, w, h) for i, (w, h) in enumerate([(60, 60), (90, 40), (40, 90), (60, 60)])]
        result = plan('pack', rects)
        self.assert_separated(result, gap=24)
        self.assertEqual([r[2:] for r in result], [r[2:] for r in rects])
        self.assertLess(bounds(result)[2], 300)
        self.assertLess(bounds(result)[3], 300)

    def test_pack_and_stack_groups_clear_occupied_anchor(self):
        rects = [(0, 0, 60, 60), (1000, 0, 90, 30), (0, 900, 40, 80)]
        obstacles = [(0, 0, 60, 60), (84, -100, 300, 500)]
        for operation in ['pack', 'stack']:
            result = plan(operation, rects, anchor=obstacles[0], obstacles=obstacles, axis='row')
            self.assert_separated(result, obstacles, 20 if operation == 'stack' else 24)

    def test_stack_row_and_col_use_input_order_and_uniform_edge_spacing(self):
        rects = [(50, 30, 30, 50), (0, 0, 80, 20), (1, 2, 60, 40)]
        for axis, dim in [('row', 0), ('col', 1)]:
            result = plan('stack', rects, axis=axis)
            self.assert_separated(result, gap=20)
            self.assertEqual(len({r[1 - dim] for r in result}), 1)
            for a, b in itertools.pairwise(result):
                self.assertEqual(b[dim] - a[dim] - a[dim + 2], 20)

    def test_align_all_six_edges_to_selection_bounds(self):
        rects = [(10, 20, 30, 40), (100, 200, 60, 80)]
        for edge, dim, factor, target in [('left', 0, 0, 10), ('center-x', 0, .5, 85), ('right', 0, 1, 160),
                                          ('top', 1, 0, 20), ('center-y', 1, .5, 150), ('bottom', 1, 1, 280)]:
            result = plan('align', rects, edge=edge)
            for a, b in zip(result, rects):
                self.assertEqual(a[dim] + a[dim + 2] * factor, target)
                self.assertEqual(a[1 - dim], b[1 - dim])
                self.assertEqual(a[2:], b[2:])

    def test_distribute_both_axes_preserves_outer_endpoints_and_other_coordinate(self):
        rects = [(100, 200, 60, 80), (0, 0, 30, 40), (500, 600, 50, 60)]
        for axis, dim in [('horizontal', 0), ('vertical', 1)]:
            result = plan('distribute', rects, axis=axis)
            ordered = sorted(result, key=lambda r: r[dim])
            self.assertEqual(ordered[0][dim], 0)
            self.assertEqual(ordered[-1], rects[-1])
            self.assertEqual(ordered[1][dim] - ordered[0][dim] - ordered[0][dim + 2],
                             ordered[2][dim] - ordered[1][dim] - ordered[1][dim + 2])
            for a, b in zip(result, rects):
                self.assertEqual(a[1 - dim], b[1 - dim])
            self.assertEqual(plan('distribute', rects[:2], axis=axis), rects[:2])

    def test_move_group_preserves_offsets_and_sizes(self):
        rects = [(10, 20, 30, 40), (90, -30, 80, 20)]
        self.assertEqual(plan('move-group', rects, dx=-100, dy=50), [(-90, 70, 30, 40), (-10, 20, 80, 20)])

    def test_bad_geometry_and_options_are_rejected(self):
        for value in ['0,0,0,20', '0,0,20,-1', 'nan,0,20,20', '0,0,inf,20', '0,0,20', '0,,20,20']:
            with self.assertRaises(ValueError):
                rectangle(value)
        for options in [{'gap': -1}, {'gap': float('nan')}, {'axis': 'diagonal'}]:
            with self.assertRaises(ValueError):
                plan('stack', [(0, 0, 60, 60)], **options)
        with self.assertRaises(ValueError):
            plan('move-group', [(0, 0, 60, 60)], dx=float('inf'))
