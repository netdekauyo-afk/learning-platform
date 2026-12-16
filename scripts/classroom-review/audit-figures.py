"""Use the independent, per-question geometry in checks. No lesson-specific branches."""
from math import atan2, degrees, isclose
import re
from data import BS, parts, require


def check_figures(key, question, expected):
    doc = BS(''.join(parts(question)), 'html.parser')
    tables = [[re.sub(r'\s', '', row.get_text()) for row in table.select('tr')]
              for table in doc.select('table')]
    drawings = doc.select('svg')
    if expected is not None:
        require(tables == expected.get('tables', []), f'{key}: 表の行・数値・件数不一致 {tables}')
        figures = expected.get('figures', [])
        require(len(drawings) == len(figures), f'{key}: 図と独立した検査条件の数が不一致')
        for svg, spec in zip(drawings, figures):
            lines = svg.select('line')
            kind = spec['kind']
            if kind == 'tape':
                a, b = spec['parts']
                width = spec['width']
                left, right = svg.select('rect')
                cut = float(left['width'])
                assert a > 0 and b > 0 and width > 0 and float(left['x']) == 0
                assert abs(cut - width * a / (a+b)) < .01 and float(right['x']) == cut
                assert abs(cut + float(right['width']) - width) < .01
                assert float(svg['viewbox'].split()[2]) == width
                assert BS(question['statement'], 'html.parser').get_text().count('□') == 1
            elif kind == 'clock':
                cx, cy = spec['center']
                assert [int(t.text) for t in svg.select('text')] == list(range(1, 13))
                angles = [round(degrees(atan2(float(u['x2'])-cx, cy-float(u['y2']))) % 360) for u in lines]
                assert angles == spec['angles'] and len(angles) == 2
            elif kind == 'chart':
                rows = {}
                for dot in svg.select('circle'):
                    rows.setdefault(int(dot['cy']), []).append(int(dot['cx']))
                assert rows and [len(xs) for xs in rows.values()] == spec['counts']
                assert all(xs == [spec['origin'] + spec['step']*i for i in range(len(xs))]
                           for xs in rows.values())
            elif kind == 'ticks':
                assert lines and [int(u['x1']) for u in lines] == spec['ticks']
            elif kind == 'ruler':
                labels = svg.select('text')
                origin, step = spec['origin'], spec['step']
                assert lines and len(lines) == len(labels) and step > 0
                assert all(float(t['x1']) == int(n.text)*step+origin for t, n in zip(lines, labels))
                if 'bar' in spec:
                    rect = svg.select('rect')[-1]
                    assert isclose((float(rect['x'])-origin)/step, spec['bar'][0])
                    assert isclose(float(rect['width'])/step, spec['bar'][1])
            elif kind == 'paths':
                assert [len(svg.select(t)) for t in ('line', 'polyline', 'path')] == spec['counts']
            else:
                raise ValueError(f'{key}: 未対応の図 {kind}')
    return len(tables), len(drawings)


if __name__ == '__main__':
    from audit import audit
    from data import job_arg
    audit(job_arg(), None, independent=True)
