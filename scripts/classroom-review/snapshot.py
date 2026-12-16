"""Take a new pair of snapshots. Run the existing checks on this pair only."""
import argparse
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import shutil
import subprocess
import sys
from threading import Thread
import uuid
from data import (HERE, Job, digest, displayed_feedback, displayed_statement, parse_exam,
                  qs, require, tag, write)


def extract(job, n, ref, inventory=False):
    raw = job.raw(job.fp(n), ref)
    e = parse_exam(raw)
    sid = job.slug(n)
    require(e['name'].split()[0] == sid, f'{sid}: 教材名のIDが不一致')
    questions = []
    for i, q in enumerate(qs(e), 1):
        key = f'{sid}-M{i}'
        require(len(q['parts']) == 1, f'{key}: 未対応の補助問題または複合パート')
        p = q['parts'][0]
        require(p['customName'] == key and key in q['tags'] and p['useCustomName'], f'{key}: 固定ID不一致')
        require(q['partsMode'] == 'explore' and p['type'] == '1_n_2' and
                not p.get('nextParts') and p['minAnswers'] == p['maxAnswers'] == 1 and
                p['shuffleChoices'], f"{key}: 未対応の形式・分岐・選択設定 {p['type']}")
        choices, matrix = p['choices'], p['matrix']
        require(len(choices) == len(matrix) == len(p['distractors']) and len(choices) >= 2
                and all(isinstance(x, str) and x.strip() for x in choices),
                f'{key}: 選択肢・採点・説明の数または内容が不正')
        require(all(type(x) in (int, float) and x in (0, 1) for x in matrix)
                and sum(matrix) == 1 and p['marks'] == q['maxMarks'] == 1
                and p.get('maxMarks', p['marks']) == 1, f'{key}: 単一正答・配点が不正')
        require(len(p['steps']) <= 1, f'{key}: 未対応の複数ヒント')
        if not inventory:
            # The current authoring rule is four choices. Never infer an exception from a broken file.
            require(len(choices) == 4, f'{key}: 正式な四択教材の対象外です。実操作は未検証')
            for step in p['steps']:
                require(step['type'] == 'information' and not step.get('marks') and step['prompt'].strip()
                        and not step.get('steps') and not step.get('nextParts'), f'{key}: 不正な情報ヒント')
            if ref is None:
                require(not any(t.startswith('level:') for t in q['tags']), f'{key}: legacy level tag')
                require('classroom:retry-by-choice' in q['tags'] and
                        all(isinstance(s, str) and s.strip() for s in p['distractors']),
                        f'{key}: 再挑戦設定か選択肢別説明がありません')
        questions.append(dict(p, state=displayed_statement(q['statement']), feedback=displayed_feedback(q),
                              hint=p['steps'][0]['prompt'] if p['steps'] else '',
                              tag=tag(q), advice=q['advice'], name=q['customName']))
    return dict(raw=raw.decode('utf-8'), sha256=digest(raw), qs=questions)


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main(job, mode):
    require(not job.out.exists(), f'{job.out}: 既存の結果は再使用できません。新規の出力先を指定してください')
    selected = {n: job.source(n) for n in job.numbers}
    inventory = mode == 'inventory'
    ready = {n: extract(job, n, None, inventory) for n in selected}
    ids = [q['customName'] for row in ready.values() for q in row['qs']]
    total = sum(len(q['choices']) for row in ready.values() for q in row['qs'])
    require(len(ready) == len(job.numbers) and len(set(ids)) == len(ids) and total > 0, '対象件数またはID不一致')
    run = uuid.uuid4().hex
    c = job.cfg
    manifest = dict(run=run, mode=mode, school=c['school'], grade=c['grade'], subject=c['subject'],
                    gradeKey=job.grade_key, course=job.course.as_posix(), title=job.title, lessons=job.numbers,
                    rows=selected, ids=ids, choices=total, widths=job.widths, before=job.before, after=job.after,
                    started=datetime.now(timezone.utc).isoformat(), sources=job.sources,
                    captionColor=c.get('captionColor', 'rgb(255, 255, 255)'),
                    configHash=digest(job.config.read_bytes()))
    print(f'指定 {len(job.numbers)} 時限 / 取得 {len(ready)} 時限 / {len(ids)} 問 / {total} 選択肢', ids, flush=True)
    if inventory:
        job.out.mkdir(parents=True)
        write(job.out / 'inventory.json', dict(manifest, status='取得のみ・採点未検証', ready=ready))
        print('対象取得のみ。検算・採点・実ブラウザは未検証です。')
        return
    require(not (mode == 'browser' and any(k in c for k in ('checks', 'refs', 'refIds'))),
            'browser では独立検算・原本を検査しません。full を選ぶか、実操作用の設定から該当キーを外してください')
    require(job.before and job.before != 'WORKTREE', '変更前のGit参照 before を指定してください')
    before = {n: extract(job, n, job.before) for n in selected}
    for n, nxt in job.progression().items():
        selected[n]['next'] = nxt
        old, new = before[n]['qs'], ready[n]['qs']
        require(len(old) == len(new) and all(a['customName'] == b['customName'] and a['matrix'] == b['matrix']
                for a, b in zip(old, new)), f'{job.slug(n)}: 変更前後の問数・ID・採点位置が異なります')
    require(shutil.which('node'), 'Node.js が見つかりません')
    job.out.mkdir(parents=True)
    for name, data in [('main', before), ('ready', ready)]:
        write(job.out / (name + '.json'), dict(run=run, data=data))

    def node(script, *args):
        subprocess.run([shutil.which('node'), str(HERE / script), *map(str, args)], cwd=job.out,
                       env=dict(os.environ, CLASSROOM_RUN=run), check=True)

    port = c.get('port', 0)
    require(type(port) is int and 0 <= port <= 65535, 'port が不正です')
    with ThreadingHTTPServer(('127.0.0.1', port), partial(QuietServer, directory=str(job.root))) as server:
        manifest['base'] = f'http://127.0.0.1:{server.server_port}/'
        write(job.out / 'run.json', manifest)
        from audit import audit
        from refcheck import references
        if mode == 'full':
            references(job, run)
        pending = audit(job, run, independent=mode == 'full')
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for width in job.widths:
                for script in ('old.cjs', 'all.cjs', 'keep.cjs', 'flow.cjs'):
                    node(script, width)
        finally:
            server.shutdown()
    from report import report
    report(job, manifest)
    node('qa.cjs')
    (job.out / 'preview.html').rename(job.out / 'report.html')
    print(job.out / 'report.html', 'ブラウザ照合完了' if mode == 'full' else '実操作のみ。独立検算・原本照合は未検証')

    if pending:
        print(f'保留 {pending} 問。要独立検算・表記の指摘は audit.json と HTML を参照してください。')
        raise SystemExit(2)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('config')
    parser.add_argument('--mode', choices=('inventory', 'browser', 'full'), default='full')
    args = parser.parse_args()
    try:
        main(Job(args.config), args.mode)
    except Exception as exc:
        print(f'未完了 [{args.mode}] {exc}', file=sys.stderr)
        raise
