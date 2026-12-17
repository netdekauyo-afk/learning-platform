from pathlib import Path
from collections import Counter, defaultdict
import hashlib
import re

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from data import job_arg

job = job_arg()
repo = job.root
pages = [repo / job.fp(n).with_name('summary.html') for n in job.numbers]
styles = defaultdict(list)
patterns = Counter()
attrs = defaultdict(list)
for p in pages:
    content = job.raw(p.relative_to(repo)).decode("utf-8-sig")
    blocks = re.findall(r'<style\b[^>]*>(.*?)</style\s*>', content, re.S | re.I)
    sig = '\n'.join(blocks)
    styles[hashlib.sha256(sig.encode()).hexdigest()[:12]].append(p)
    patterns['style blocks ' + str(len(blocks))] += 1
    patterns['body ' + repr(re.search(r'<body\b[^>]*>', content, re.I).group())] += 1
    patterns['head stylesheets ' + str(len(re.findall(r'<link\b[^>]*rel=["\']stylesheet', content, re.I)))] += 1
    body = re.split(r'</head\s*>', content, flags=re.I)[-1]
    for tag in re.findall(r'<[^>]+\sstyle=["\'][^"\']*["\'][^>]*>', body, flags=re.I):
        attrs[tag].append(str(p.relative_to(repo)))
print('PAGE COUNT', len(pages))
print('PATTERNS', dict(patterns))
print('STYLE VARIANTS', len(styles))
for sha, paths in styles.items():
    print('STYLE', sha, 'count', len(paths), 'first paths', [str(p.relative_to(repo)) for p in paths[:6]])
    content = job.raw(paths[0].relative_to(repo)).decode('utf-8-sig')
    for block in re.findall(r'<style\b[^>]*>(.*?)</style\s*>', content, re.S | re.I):
        print(block.strip())
print('INLINE BODY STYLES', len(attrs))
for tag, paths in list(attrs.items())[:35]:
    print(repr(tag),len(paths),paths[:2])
