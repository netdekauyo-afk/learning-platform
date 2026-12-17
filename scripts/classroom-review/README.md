# Classroom 教材の独立点検と公開前検証

[問題作成のコツ（Q-01・W-01）](https://app.notion.com/p/42f01ab2d34081359316fb3eae0ef880) ／ [問題ページデザイン](https://app.notion.com/p/42201ab2d340816981bafd99a4ed37ad) ／ [問題のIDつけ](https://app.notion.com/p/42301ab2d34081249523eceac380e972) ／ [学習サイトClassroom作成](https://app.notion.com/p/41f01ab2d34081f3acbaf878e13dcea8)

**入口は [snapshot.py](snapshot.py) です。** Work と Windows 版 GitHub Copilot で同じファイルを実行します。学年・時限・比較する版・幅を作業ごとの JSON にまとめています。検証スクリプト本体を時限ごとに編集する必要はありません。

|用途|実行方法|得られる結果|
|---|---|---|
|選んだ授業の参照先と件数を確認|`python scripts/classroom-review/snapshot.py ../job.json --mode inventory`|`inventory.json`。教材の取得のみ。採点と独立検算は未検証|
|全選択肢、旧履歴、認定、進行、HTMLを確認|`python scripts/classroom-review/snapshot.py ../job.json --mode browser`|教材設定に対する実操作と構造の照合。独立検算・図の数量条件・正式原本は未検証と表示|
|独立検算と正式原本も照合|`python scripts/classroom-review/snapshot.py ../job.json --mode full`|上記に加え `checks` と `refs` を使って照合。省略時はこちら。必要な入力がなければ失敗|

`inventory` も含め **毎回未作成の出力先** を指定します。各モードは別々に完結するので、通常は目的に合う1コマンドだけを使います。正式公開、GitHubへの書き込み、原本取得・更新、問題DB登録は行いません。

## 1. 準備と最小の実行例

1. 上記のスクリプトがあるブランチのリポジトリ直下で実行します。プログラムの保存先は GitHub です。教材は `root` で指定した別のGit作業ツリーでも検証できます。検査対象の共通ファイル・教材を勝手に切り替えません。
2. Git、Python（3.12で確認）、Node.js（24で確認）、日本語フォントを用意します。インストール済みの依存先を優先します。準備が必要なら、作業用Python環境で `python -m pip install beautifulsoup4 lxml sympy`、Node から解決できる場所で `npm install --no-save playwright`、`npx playwright install chromium` を実行します。依存物はコミットしません。
3. 以下は検証コードのリポジトリの隣に検査用の `site` と非公開の `job.json` を置く例です。指定時点での main 同士を比較し、同一教材で履歴を再現できます。変更前後を比較するときは必ず `before` を実際の基準版に変更します。既存の作業ツリーを使う場合は新たな展開は不要です。

```sh
git fetch origin main
git -c core.autocrlf=false worktree add --detach ../site origin/main
```

`../job.json` の例です。`root` と入出力の相対パスはすべて **設定ファイルのある場所を基準** に解決します。

```json
{
  "root": "site",
  "school": "elementary",
  "grade": 2,
  "subject": "math",
  "lessons": 36,
  "before": "HEAD",
  "after": "HEAD",
  "widths": [390],
  "output": "runs/first"
}
```

```sh
python scripts/classroom-review/snapshot.py ../job.json --mode browser
```

終了コード0で `runs/first/report.html` と `qa.json` がそろえば、今回指定したブラウザ検査と記録の表示検査が完了しています。対象に対する合格承認は別途行います。指定外の問題やサイト全体を合格扱いにしないでください。

**実操作が完了しても、教材の保留が残ることがあります。** `browser` と `full` は未対応の演算・同値候補・通常文字の数式等を問題IDごとに `audit.json` とHTMLに記録します。照合とHTML検査を完了したうえで保留があれば終了コード2を返します。引数不正などでも非ゼロになるため、今回の出力先の `qa.json`、`report.html`、保留理由を必ず確認してください。採点・構造の不一致や未対応の問題形式はエラーで中断します。`browser` のみで独立検算や原本照合が済んだとは判断できません。

### 作業ごとに変える設定

|設定|指定例・意味|
|---|---|
|`school`、`grade`、`subject`|`elementary`（1〜6）または `junior-high`（1〜3）、学年の整数、科目のフォルダ名。例として中2数学は `"school":"junior-high","grade":2,"subject":"math"`|
|`lessons`|単独の整数、`[1,7,36]`、`"1,7-9,36"` のいずれか。授業一覧の `data-seq` に対応。ゼロ、重複、逆順の範囲、該当なし、同一番号の複数候補を拒否|
|`start` と `end`|`lessons` を外し、開始と終了の整数を両方指定する方法。両端を含む。指定範囲の欠落はエラー|
|`root`、`before`、`after`|`root` はサイトのGit作業ツリー。`before` はその中で参照できる変更前のコミットSHAまたはGit参照。`after` は同じツリーのHEADに一致するGit参照、または未コミットの教材なら `"WORKTREE"`（既定）。対象の教材・一覧・問題ページと指定コミットのバイト列を照合。別ブランチの版を検証する場合は `root` にその版を展開しておく|
|`intermediate`|任意。3版の差を確認する場合に中間コミットを指定。中間・最終版・基準版で採点位置が異なる場合は個別審査が必要|
|`widths`、`port`|検査する幅の整数配列。省略時は `[1280,390]`。`port` は省略時に空いているポートをOSが割り当てる。ローカル配信は `127.0.0.1`、配信元は `root` のみ。既存の外部サーバーは不要|
|`output`|教材ルートの外の、まだ存在しないフォルダ。既存結果をスキップしたり引き継いだりしない。リポジトリ内に記録・教材・履歴を保存しない|
|`repository`、`branch`|任意。記録用GitHubリポジトリURLと教材の確認用ブランチ名。省略時は本リポジトリと指定コミットへのリンク。リモートとの一致を保証する値ではない|
|`captionColor`|表の見出しの期待色。既定値は以前の白色検査と同じ `rgb(255, 255, 255)`。SVG内の明示色は教材の指定色をブラウザで正規化して比較|
|`checks`、`refs`、`refIds`|`full` 用。後述。`browser` に渡した場合は検査の取り違えを防ぐため終了する|
|`changes`、`cases`、`sourceB64`|編集候補の作成と国語の検査専用。下記参照|

### Windows 版 GitHub Copilot

- エージェントの作業場所をリポジトリに合わせます。PowerShell で `python` の代わりに `py -3.12` も利用できます。Python はUTF-8で読み書きし、Git内部のパスは `as_posix()` で変換します。JSONのパスは `C:/work/site` のように書けます。
- Chromium は `CHROMIUM` 環境変数を優先し、未指定なら Node版 Playwright の `chromium.executablePath()` を使います。個別指定する場合は `$env:CHROMIUM='C:/path/to/chrome.exe'`、Linux なら `export CHROMIUM=/path/to/chromium`。Playwright用のブラウザは実行するOSで準備します。
- Gitの改行変換が有効な場合、チェックアウトした教材のバイト列がコミットと異なります。検査用作業ツリーではLFを保ちます。比較目的で元の教材を書き直さないでください。フォント環境が違う場合は折り返しの実測結果も確認します。
- Python の `-O`、`-OO`、`PYTHONOPTIMIZE` は使用できません。検査に `assert` を使用します。ブラウザは新しいコンテキストで起動し、実利用者の履歴を読み込みません。信頼できる対象を隔離した作業環境で実行します。
- [GitHub Copilot app](https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app) ／ [Playwrightのブラウザ](https://playwright.dev/docs/browsers) ／ [Playwrightの検証用時計](https://playwright.dev/docs/clock)

## 2. 独立検算と正式原本

**問題文と図から先に解き、選択肢の計算結果と誤答原因を独立に用意します。** `matrix`、`advice`、正答用説明、採点済みの出力から期待値を作ってはいけません。`data.py` の通常出力にも採点情報が含まれます。自動照合は検算根拠の独立性や文章の意味まで証明しません。

`full` では設定に `"checks":"checks.json", "refs":"refs"` を加えます。

- `refs/` は今回の比較対象に対応する読取専用の正式原本です。各時限の `<教材ID>.exam` と `<教材ID>-summary.html` を置きます。教材は `before`、要約は `root` の `summary.html` と比較します。教材本体が一致しない場合は終了し、`name` と `metadata` の差、要約・抽出目標の差は個別に表示します。目標の抽出対象は `.goal p` と `.points li` です。差がある場合は内容を個別に確認します。
- `refIds` は任意です。原本リンクが必要なときにだけファイル名からDrive IDへのJSON辞書を指定します。この辞書、原本、独立検算、ログ、生成画像・HTML、履歴、認証情報はGitHubに登録しません。
- `checks.json` は固定IDをキーとするJSONです。指定した全問題のキーと過不足なく一致させます。以下は架空の1問で、位置はすべて表示をシャッフルする前の内部順です。

```json
{
  "example-l001-M1": {
    "answer": 2,
    "expected": "32",
    "ability": "基本",
    "maxDigits": 2,
    "calc": ["28に3を足した", "28＋4＝32", "28から4を引いた", "一の位の繰り上がりを落とした"],
    "choices": ["31", "32", "24", "22"],
    "aim": "繰り上がりのあるたし算",
    "reason": "誤答に応じて説明を分けた"
  }
}
```

|検算キー|意味|
|---|---|
|`answer`、`expected`|必須。独立に求めた正答の内部位置（1始まり）と値。値は正規化して全選択肢と照合し、該当が1件で位置と採点設定が一致することを検査|
|`ability`、`maxDigits`、`calc`|必須。能力名または順序付き配列、選択肢で許す最大桁数、各選択肢に対応する具体的な計算・判断過程|
|`aim`、`reason`、`focus`|学習目標、修正理由、重点項目名。未指定の修正理由は「入力なし」。過去の記録から補完しない|
|`choices`、`meanings`|選択肢の内容を内部順で照合する配列、または意味の違いを記す配列。同義の判断は独立に行う。複雑な文章・式ではこの情報も用意する|
|`requireAdvice`、`forbid`|正答解説に必要な文言、教材の禁止文言の配列。繰り上がり条件の「10ちょうど」などを個別指定|
|`rule`|単純な加減式の追加条件。`{"carry":true}`、`{"operator":"+","operands":[13,24]}`、`{"range":[0,9]}` など。`borrow`、`ones`、`firstOnes`、`result` も利用可能。`{"equation":true}` は単独指定で全等式の真偽を照合|
|`tables`|表ごとに各行の空白を除いた文字列を配列で指定。テープ図の外枠が表の場合も、空行を含めて記す|
|`figures`|SVGごとの独立した数量・座標条件を表示順に指定。実際に表やSVGがあるときに期待値が不足すると失敗|

[図表の検査](audit-figures.py) には、`kind` ごとに以下を渡します。値は教材の図から転記せず、独立した設問条件・作図仕様から決めます。

|`kind`|追加キー|
|---|---|
|`tape`|`parts` に左右の数量、`width` に作図上の全幅。左右の比、接合位置、全長、□の個数を検査|
|`clock`|`center` に中心座標、`angles` に時計の12時方向から時計回りの針の角度|
|`chart`|`origin`、`step`、`counts` に起点、間隔、各行の個数|
|`ticks`、`ruler`|`ticks` は目盛り位置の配列。`ruler` は `origin`、`step` と必要に応じて `bar` に始点と長さ|
|`paths`|`counts` に線、折れ線、パスの個数|

### 数式と意味の比較

- [audit.py](audit.py) は [lxml](https://lxml.de/parsing.html) で [Presentation MathML](https://www.w3.org/TR/mathml-core/) を読みます。`mfrac` は分子と分母、`msup` は底と指数を別々に読み、括弧を保ちます。`1/2` を `12` として扱うような連結はしません。
- [Pythonの構文木](https://docs.python.org/3/library/ast.html) で許可した数・一文字の変数・演算だけを [SymPy](https://docs.sympy.org/latest/modules/core.html) に渡します。小数は文字列から有理数にし、四則、範囲を限定した整数乗、簡単な多項式の展開を使います。教材文字列をプログラムとして実行しません。符号、先頭のゼロ、長さ・経過時間・温度の対応表は `simple`、`component`、`SCALE` を参照してください。
- 等式は両辺を保持します。`rule` に `{"equation":true}` を単独指定すると、**各候補の等式の真偽**と独立指定の正誤を照合します。真でも文章の条件に合わない式がある設問にこのルールは使いません。通常の数量の期待値と照合する場合、等式全体が成立するときだけその数値に一致します。
- 誤答同士を含む全組の状態は `pairs`、理由は `issues` に出ます。文章の同義性、説明に適した式の形、変数に条件が必要な等式、根号や添字等の未対応の構造、ゼロ除算は要独立検算です。文章中の単語から加減算を推測しません。計算できない値は `null` で、未判定同士を数値として比較しません。同値な候補は、設問条件と採点の一意性を別途確認するまで保留します。`calc` や `meanings` の記入だけで自動解除されません。
- 数式の構造と表示を別々に検査します。通常文字の数字・英字・演算記号、語句や助数詞の繰り返しは文脈に応じた判断が必要なので、フィールド名とともに保留理由に残します。具体的な語彙や説明条件は問題ごとに `forbid` と `requireAdvice` を指定してください。
- リポジトリ直下で `python -m doctest -v scripts/classroom-review/audit.py` を実行すると、符号付きの長さ、小数と分数、MathMLの分数と累乗、文章、誤った等式の6件を再検査できます。

## 3. 実行順と検査範囲

通常は `snapshot.py` が同一の実行IDで以下を順に呼びます。起動時に指定時限と教材を照合し、作業ディレクトリの存在、未対応形式、件数・ID不一致は失敗にします。処理の途中で失敗したらエラーと残った資料を確認し、新しい出力先でやり直します。

|ファイル|処理と出力|
|---|---|
|[data.py](data.py)・[snapshot.py](snapshot.py)|一覧からID・パス・次時限を取得。Gitの基準版と作業版を `main.json`、`ready.json` へ抽出。`run.json` に対象、実行ID、幅、SHA、設定のハッシュを記録|
|[refcheck.py](refcheck.py)・[audit.py](audit.py)・[audit-figures.py](audit-figures.py)|`full` で原本と独立した期待値を照合。`browser` でも採点・タグ・固定ID・同値候補・許容差分・MathML・図表構造を検査。出力は `refcheck.json`（full）、`audit.json`|
|[peek.cjs](peek.cjs)・[old.cjs](old.cjs)|ブラウザの起動とURL・保存先を共通化。変更前の教材を差し替えて解き、翌日に再正解して `main{幅}/` に旧履歴を作成。共通JSは検証対象の版|
|[all.cjs](all.cjs)|`ui{幅}/`。HTTP応答、出題・ヒント・全選択肢・全説明のDOM、MathML、SVG、表、採点前、誤答別説明、×、再選択不可、正答非表示、再挑戦、履歴、タブ・再読込、枠外表示を照合|
|[keep.cjs](keep.cjs)|`keep{幅}/`。旧履歴全件、初回合格日時、再認定、一覧の○と再読込を検査。旧履歴は各問の全選択肢と再正解の1件|
|[flow.cjs](flow.cjs)|`flow{幅}/`。残り1問での途中再開、全問正解した画面の保持、ホーム復帰と次時限の実表示。小学校は一覧順、中学校は時期対応表。コース末尾は完了状態を照合|
|[stats.py](stats.py)|実行ID・指定数・教材バイト列・全出力・採点・履歴・時刻・画面寸法を照合。`python scripts/classroom-review/stats.py ../job.json` は既存記録の再集計専用|
|[report.py](report.py)・[template.txt](template.txt)・[qa.cjs](qa.cjs)|実測値・画像・対象IDから `preview.html` を作成。全問を指定した全幅で切り替え、画像復号、幅、履歴表、移動・拡大、未定義表示を検査し、成功後のみ `qa.json` と `report.html` を確定|

本体に残している仕様は次のとおりです。

- 作問基準に従い、新作の主問題は Explore の固定ID `授業ID-M番号`、単一正答の四択、1点です。能力は基本・文章題・使い分け・組み合わせ・補助線で複数指定に対応します。表示順と内部の採点番号を分けます。各選択肢を1度ずつ採点し、実際の選択肢数から組合せ数と履歴件数を計算します。
- [認定実装](../../assets/numbas/question-progress.js) の24時間を維持します。認定後の誤答、23時間59分59秒後の正解、24時間ちょうどの追加操作なし、24時間1秒後の正解を区別します。24時間ちょうどに解答するケースは含みません。
- [時限別合格](../../assets/numbas/lesson-pass.js) は固定IDの主問題3問の場合だけ対象です。2問教材は初回合格の保存対象外です。[ホームの進行](../../assets/curriculum-page.js) は主問題の全正解を条件に別に検査します。検証用の開始日時は実行時点から設定します。
- 両版で主問題数・固定ID・配点・採点位置を照合します。主問題は1問1パートです。パートの `maxMarks` が省略されている場合も `marks`、問題側の `maxMarks`、実採点の満点が1点であることを検査します。
- 情報ヒントは基準版と同じ0件または1件です。存在すれば表示・ボタン消失・非採点・本文を確認し、ない場合は余分なボタンや本文がないことを確認します。空の `statement` は空であることを確認して、実在する表示項目だけをDOM件数に含めます。
- [共通の解説表示](../../assets/numbas/loader.js) に合わせ、通常は正答時の `advice`、旧方式では選択肢別の正答説明を照合します。冒頭の正誤見出しや「答え：」は必須にしません。両方に解説があるときは見出しと表記上の空白を除いた本文の整合性を検査します。本文欠落・誤答別説明の重複・正答の見出しの漏出は拒否します。解法の先出しなど意味上の妥当性は独立点検が必要です。
- `preamble.js` は基準版と同一の既存Explore用コードで、`lessonId`、固定IDによる回答記録、選択肢別の解説表示先を確認できるものに限定します。この照合は任意のJSの安全性を保証しません。変更されたJS、未対応のJS・分岐・複数ヒント・操作型タブ・記述・数値入力は実操作を完了できません。
- 旧履歴はNumbasが隣接する段落間に挿入する改行と数式の要素構造を区別します。表示された選択肢と保存された回答の文字列は一致させます。

## 4. 必要時だけ使う既存の補助処理

いずれもリポジトリ直下で実行します。各ファイル名の前に `scripts/classroom-review/` を付けます。

|ファイル|コマンド・用途|
|---|---|
|[data.py](data.py)|`python scripts/classroom-review/data.py ../job.json` で教材・要約・採点情報を確認。`--paths` はファイル一覧だけを出力|
|[edit.py](edit.py)|**教材編集の依頼がある場合のみ** `python scripts/classroom-review/edit.py ../job.json`。`before`、`checks`、`changes` を使用。未作成の `output` に候補の `.exam` と検算情報を出力し、対象サイトを上書きしない|
|[extras/survey-summaries.py](extras/survey-summaries.py)|`python scripts/classroom-review/extras/survey-summaries.py ../job.json`。対象の要約のスタイル、本文属性、インライン指定を標準出力へ列挙|
|[extras/jcheck8/audit.py](extras/jcheck8/audit.py)|`python scripts/classroom-review/extras/jcheck8/audit.py ../job.json`。`cases` と `sourceB64` を読み、国語の原本一致、各問の指定正誤1組、ヒント、解説形式を検査して `browser-cases.json` を出力|
|[extras/test_question_progress.mjs](extras/test_question_progress.mjs)|`node scripts/classroom-review/extras/test_question_progress.mjs ../job.json`。選択された教材ごとに内容由来ID、最新解答、旧ID・答え確認履歴の除外を検査。`questionProgress` の既存契約に従い旧2問形式専用。必要なら `PYTHON` にPython実行ファイルのパスを指定|

- 編集指定の `changes` は、固定IDから `hint`、正答を除く内部順の `feedback` 配列、正解後の `ok` を持つオブジェクトへの辞書です。問題文 `statement`、問い `prompt`、1始まりの `choices` 差分、`figure` は任意です。図はHTMLまたは `{"kind":"vertical","args":[12,"+",9]}` のように渡せます。部品は `vertical`、`places`、`tape`、繰り上がりのある加法の `carry`、MathML化の `typeset` です。既存の算数用部品には作図上の幅・配色、十進法、単位と改行の規則が残っています。編集の指定と検算結果は全問分を用意します。
- 国語用の `cases` は `[{"id":"001","pairs":[["正答1","誤答1"],["正答2","誤答2"]]}]`、`sourceB64` は `[{"name":"教材ID.exam","b64":"原本のBase64"}]` の形式で渡すファイルのパスです。全選択肢のブラウザ検査とは範囲が異なります。
- [共通テスト](../../tests/) は `node --test tests/*.test.mjs`、計算トレーニングの [IndexedDBテスト](../../tests/calculation-store.browser.py) は Python 版 Playwright を用意して `python tests/calculation-store.browser.py`。別工程なので今回のHTMLには成功と記録しません。

## 5. 確認範囲

数式判定と既存形式対応の修正時には、WorkのLinux環境でPython 3.12、SymPy 1.14、Node.js 24、Chromiumの390px幅を使用しました。小学校の算数は独立検算と実操作、中学校の数学は既存JS・ヒントなし・2行の数式を含む実操作を検査しました。実行時の件数・保留理由は今回の出力先で確認してください。

WorkのLinux環境で、実際の授業別教材を使い、390px幅の3問教材と2問教材、別学年の取得、存在しない時限を含む指定、既存の出力先の拒否を確認しました。HTMLの日付・集計・問題ID・画像・照合状態は実行時の結果から生成します。Windowsネイティブ、全学年、全画面幅、全コースの最終時限、編集や科目別補助処理の再実行は今回の実測範囲に含めていません。
