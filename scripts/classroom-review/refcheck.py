"""Compare supplied originals with the pinned baseline. No credentials or network requests."""
from data import BS, clean, digest, job_arg, parse_exam, read, require, write


def goals(raw):
    doc = BS(raw.decode('utf-8-sig'), 'html.parser')
    return [clean(str(n)) for n in doc.select('.goal p,.points li')]


def references(job, run):
    refs = job.path('refs')
    mapping = read(job.path('refIds')) if 'refIds' in job.cfg else {}
    checks = {}
    for n in job.numbers:
        sid, path = job.slug(n), job.fp(n)
        name, summary = path.name, sid + '-summary.html'
        original = (refs / name).read_bytes()
        baseline = job.raw(path, job.before)
        a, b = map(parse_exam, (original, baseline))
        diff = sorted(k for k in a.keys() | b.keys() if k not in a or k not in b or a[k] != b[k])
        require(set(diff) <= {'name', 'metadata'}, f'{sid}: 原本と変更前の教材本体に差異 {diff}')
        first, second = (refs / summary).read_bytes(), job.raw(path.with_name('summary.html'))
        ga, gb = goals(first), goals(second)
        require(ga and gb, sid + ': 要約から目標を抽出できません')
        links = [mapping[name], mapping[summary]] if 'refIds' in job.cfg else []
        checks[n] = dict(difference=diff, sameExam=original == baseline, sameSummary=first == second,
                         sameObjective=ga == gb, driveGoal=ga, mainGoal=gb, links=links,
                         original=digest(original), baseline=digest(baseline))
        print(sid, '教材差分', diff, '要約一致', first == second, '目標一致', ga == gb)
    require(len(checks) == len(job.numbers), '原本の照合件数不足')
    if run:
        write(job.out / 'refcheck.json', dict(run=run, data=checks))
    return checks


if __name__ == '__main__':
    references(job_arg(), None)
