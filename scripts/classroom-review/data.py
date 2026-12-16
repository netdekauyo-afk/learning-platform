"""Shared target selection, local Git reads and Classroom course metadata."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit
from bs4 import BeautifulSoup as BS

if not __debug__:
    raise RuntimeError('検査には assert が必要です。Python の最適化を無効にしてください。')
for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, 'reconfigure'):
        stream.reconfigure(encoding='utf-8')

HERE = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f'JSONのキーが重複しています: {key}')
        result[key] = value
    return result


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'), object_pairs_hook=unique)


def write(path, value):
    with Path(path).open('x', encoding='utf-8', newline='\n') as f:
        json.dump(value, f, ensure_ascii=False, allow_nan=False)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def parse_exam(raw):
    return json.loads(re.sub(r'^\s*//[^\n]*\r?\n', '', raw.decode('utf-8-sig')), object_pairs_hook=unique)


def qs(exam):
    groups = exam['question_groups']
    require(len(groups) == 1 and groups[0]['questions'], '未対応のグループ構成、または設問が0件です')
    return groups[0]['questions']


def clean(s):
    soup = BS(s, 'html.parser')
    for node in soup.select('rt'):
        node.decompose()
    return ' '.join(soup.get_text(' ', strip=True).split())


def parts(q):
    p = q['parts'][0]
    return [q['statement'], p['prompt'], *(s['prompt'] for s in p['steps']),
            *p['choices'], *p['distractors']]


def displayed_statement(src):
    # Only the legacy navigation button is hidden by the Classroom theme.
    if 'data-classroom-menu' not in src:
        return src
    doc = BS(src, 'html.parser')
    for button in doc.select('button[data-classroom-menu]'):
        require(not button.select('math, table, svg'), '一覧ボタン内の教材要素には未対応です')
        button.decompose()
    return str(doc)


def explanation(src):
    # loader.js formatExploreResult replaces just the initial status in the first text node.
    doc = BS(src, 'html.parser')
    first = next((s for s in doc.strings if s.strip()), None)
    if first:
        body = re.sub(r'^\s*(?:正解です|誤答です|不正解です)。\s*', '', first)
        if body != first:
            first.replace_with(body)
            return str(doc)
    return src


def displayed_feedback(q):
    p = q['parts'][0]
    authored = bool(BS(p['prompt'], 'html.parser').select_one('[data-classroom-result]'))
    return [explanation(s) if authored or not correct else q['advice']
            for s, correct in zip(p['distractors'], p['matrix'])]


def tag(q):
    return [a[8:] for a in q['tags'] if a.startswith('ability:')]


def select_numbers(cfg):
    if 'lessons' in cfg:
        require('start' not in cfg and 'end' not in cfg, 'lessons と start/end は併用不可です')
        tokens = cfg['lessons']
        if not isinstance(tokens, list):
            tokens = str(tokens).split(',')
    else:
        tokens = [f"{cfg['start']}-{cfg['end']}"]
    numbers = []
    for token in tokens:
        match = re.fullmatch(r'([0-9]+)(?:-([0-9]+))?', str(token).strip())
        require(match, f'不正な時限指定: {token}')
        low, high = int(match[1]), int(match[2] or match[1])
        require(0 < low <= high <= 999, f'時限の範囲が不正です: {token}')
        numbers.extend(range(low, high + 1))
    require(numbers and len(numbers) == len(set(numbers)), '時限が0件または重複しています')
    return sorted(numbers)


def local_path(directory, url):
    parsed = urlsplit(url)
    rel = Path(unquote(parsed.path))
    require(not parsed.scheme and not parsed.netloc and not rel.anchor and
            '..' not in rel.parts and '\\' not in parsed.path, f'不正な教材リンク: {url}')
    return directory / rel


class Job:
    def __init__(self, path):
        self.config = Path(path).resolve()
        self.cfg = c = read(self.config)
        allowed = {'root', 'output', 'school', 'grade', 'subject', 'lessons', 'start', 'end', 'before',
                   'after', 'intermediate', 'widths', 'port', 'checks', 'refs', 'refIds', 'changes',
                   'sourceB64', 'cases', 'repository', 'branch', 'captionColor'}
        require(not set(c) - allowed, f'不明な設定です: {sorted(set(c)-allowed)}')
        self.root = self.path('root')
        self.out = self.path('output')
        require(self.root.is_dir(), f'教材ルートがありません: {self.root}')
        require(not self.out.is_relative_to(self.root), '出力先は教材ルートの外を指定してください')
        school, grade, subject = c['school'], c['grade'], c['subject']
        require(school in ('elementary', 'junior-high') and type(grade) is int and
                1 <= grade <= (6 if school == 'elementary' else 3), '学校・学年を確認してください')
        require(re.fullmatch('[a-z][a-z0-9-]*', subject), '科目はフォルダ名で指定してください')
        self.course = Path(school) / f'grade-{grade}' / subject
        self.grade_key = ('e' if school == 'elementary' else '') + str(grade)
        self.numbers = select_numbers(c)
        self.widths = c.get('widths', [1280, 390])
        require(isinstance(self.widths, list) and self.widths and
                all(type(w) is int and w > 0 for w in self.widths) and
                len(set(self.widths)) == len(self.widths), '画面幅が空・不正・重複しています')
        self.after = self.resolve(c.get('after', 'WORKTREE'))
        if self.after != 'WORKTREE':
            require(self.after == self.resolve('HEAD'), 'after と root の HEAD が不一致です')
        self.before = self.resolve(c['before']) if 'before' in c else None
        self.middle = self.resolve(c['intermediate']) if 'intermediate' in c else None
        self.rows, self.order = {}, []
        self.index = BS(self.raw(self.course / 'index.html').decode('utf-8-sig'), 'html.parser')
        self.title = self.index.title.get_text(strip=True).split('|')[0].strip()
        entries = self.index.select('.lesson-item[data-lesson-id]')
        self.sources = []
        ids = []
        for row in entries:
            sid = row['data-lesson-id']
            ids.append(sid)
            if row.has_attr('data-main-question-set'):
                self.sources.append(local_path(self.course, row['data-main-question-set']).as_posix())
            seq = row.get('data-seq', '')
            if seq.isdigit():
                self.rows.setdefault(int(seq), []).append(row)
        require(ids and len(ids) == len(set(ids)), '授業一覧が空またはIDが重複しています')
        self.order = ids
        missing = [n for n in self.numbers if len(self.rows.get(n, [])) != 1]
        require(not missing, f'指定{len(self.numbers)}時限のうち未検出または曖昧: {missing}')
        self.selected = {n: self.rows[n][0] for n in self.numbers}

    def path(self, key):
        require(isinstance(self.cfg[key], str) and self.cfg[key].strip(), f'{key} のパスが空です')
        return (self.config.parent / self.cfg[key]).resolve()

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), *args])

    def resolve(self, ref):
        if ref == 'WORKTREE':
            return ref
        require(isinstance(ref, str) and ref.strip(), '比較するGit参照が空です')
        return self.git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').decode().strip()

    def raw(self, rel, rev=None):
        def blob(sha):
            return self.git('show', f'{sha}:{rel.as_posix()}')
        if rev and rev != 'WORKTREE':
            return blob(rev)
        path = (self.root / rel).resolve()
        require(path.is_relative_to(self.root), f'ルート外の教材です: {rel}')
        data = path.read_bytes()
        if self.after != 'WORKTREE':
            require(data == blob(self.after), f'after とバイト不一致: {rel}（改行コードも確認）')
        return data

    def slug(self, n):
        return self.selected[n]['data-lesson-id']

    def fp(self, n):
        sid = self.slug(n)
        require(re.fullmatch(r'[a-zA-Z0-9_-]+', sid), f'教材IDが不正です: {sid}')
        return self.course / 'lessons' / sid / (sid + '.exam')

    def exam(self, n, rev=None):
        return parse_exam(self.raw(self.fp(n), rev))

    def source(self, n):
        sid, row = self.slug(n), self.selected[n]
        require(row.has_attr('data-main-question-set'), f'{sid}: 未対応の教材形式（主問題セットなし）')
        path = self.fp(n)
        page = path.with_name('questions.html')
        link = row.select_one('[data-kind=questions][data-published=true]')
        require(local_path(self.course, row['data-main-question-set']) == path and
                link and local_path(self.course, link['data-target']) == page,
                f'{sid}: 一覧の教材または問題ページが不一致')
        doc = BS(self.raw(page).decode('utf-8-sig'), 'html.parser')
        host = doc.select_one('#numbas-host[data-main-question-set][data-sequence-source]')
        require(host and local_path(page.parent, host['data-sequence-source']) == path,
                f'{sid}: 問題ページと教材の参照が不一致')
        require(not host.has_attr('data-interactive-src'), f'{sid}: 操作型問題を含むタブは未対応です')
        return dict(id=sid, number=n, file=path.as_posix(), page=page.as_posix())

    def progression(self):
        c = self.cfg
        if c['school'] == 'junior-high':
            path = Path('assets') / f"junior-high-grade-{c['grade']}-timing.json"
            timing = json.loads(self.raw(path))
            require(timing['version'] == 1 and timing['school'] == c['school'] and
                    int(timing['grade']) == c['grade'], '授業時期の対応表が不正です')
            ordered, last = [], 0
            for d in timing['days']:
                targets = d.get(c['subject'], [])
                require(d['dateNumber'] > last and isinstance(targets, list) and len(targets) <= 1,
                        '授業時期の順序が不正です')
                ordered.extend(targets)
                last = d['dateNumber']
            require(sorted(ordered) == sorted(self.order), '授業時期の対応表と授業一覧が不一致です')
            self.order = ordered
        else:
            require(all(len(rows) == 1 for rows in self.rows.values()) and
                    not self.index.select('.lesson-item[data-choice],.lesson-item[data-choice-variant]'),
                    '学習進行の順序を一意に決められません')
        require(self.sources and len(set(self.sources)) == len(self.sources), '授業一覧の教材参照に重複があります')
        targets = {}
        for n in self.numbers:
            i = self.order.index(self.slug(n))
            dest = self.order[i + 1] if i + 1 < len(self.order) else None
            if dest:
                row = self.index.find(class_='lesson-item', attrs={'data-lesson-id': dest})
                link = row.select_one('[data-kind=questions][data-published=true]')
                require(link and row.has_attr('data-main-question-set'), f'{dest}: 次時限が未公開または未対応です')
                page = local_path(self.course, link['data-target'])
                require(page.parent.name == dest and page.name == 'questions.html', f'{dest}: 次時限の参照不正')
                targets[n] = dict(id=dest, number=int(row['data-seq']), page=page.as_posix())
            else:
                targets[n] = None
        return targets


def job_arg():
    parser = argparse.ArgumentParser(description='Classroom 教材の対象指定')
    parser.add_argument('config', type=Path)
    if __name__ == '__main__':
        parser.add_argument('--paths', action='store_true', help='対象教材のパスだけを JSON で表示')
    args = parser.parse_args()
    job = Job(args.config)
    if getattr(args, 'paths', False):
        files = [dict(path=str(job.root / job.fp(n)), sha=digest(job.raw(job.fp(n)))) for n in job.numbers]
        print(json.dumps(dict(root=str(job.root), files=files)))
        raise SystemExit(0)
    return job


if __name__ == '__main__':
    job = job_arg()
    for n in job.numbers:
        path = job.fp(n)
        e = job.exam(n)
        summary = BS(job.raw(path.with_name('summary.html')).decode('utf-8-sig'), 'html.parser')
        print(n, job.slug(n), clean(''.join(map(str, summary.select('.goal p,.points li')))))
        old = qs(job.exam(n, job.before)) if job.before else []
        for i, q in enumerate(qs(e)):
            p = q['parts'][0]
            print(p['customName'], ','.join(tag(q)), *map(clean, parts(q)))
            print('採点', p['matrix'])
            if i < len(old):
                prev = old[i]['parts'][0]
                if prev['choices'] != p['choices'] or prev['matrix'] != p['matrix']:
                    print('旧', clean(old[i]['statement']), clean(prev['prompt']), prev['choices'], prev['matrix'])
