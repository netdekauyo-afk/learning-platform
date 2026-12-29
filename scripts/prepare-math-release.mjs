// P-01: run in a clean checkout of main with only the approved changes staged.
// Prepare the same tree for a local commit or a GitHub API commit. Never push here.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const map = 'assets/math-knowledge-map.json';
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const node = (...args) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });

if (git('status', '--porcelain', '--', map)) {
  throw new Error('知識マップに既存の変更があります。最新mainと承認済み教材だけの作業領域で実行してください。');
}
if (git('diff', '--name-only', '--', 'junior-high', 'assets', 'tests', 'scripts')) {
  throw new Error('テスト対象と公開差分を一致させるため、承認済み変更をステージしてください。');
}
const tests = readdirSync(new URL('../tests/', import.meta.url))
  .filter(name => name.endsWith('.test.mjs')).sort().map(name => 'tests/' + name);
if (!tests.length) throw new Error('自動テストが見つかりません。');
import.meta.resolve('fake-indexeddb');
node('scripts/build-math-knowledge-map.mjs', '--write');
try {
  node('--test', ...tests);
} catch (error) {
  git('restore', '--worktree', '--', map);
  throw error;
}
git('add', '--', map);
console.log('公開対象ファイル（ステージ済み）');
console.log(git('diff', '--cached', '--name-only'));
