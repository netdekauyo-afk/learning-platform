# Classroom 教材の点検・改善・公開前検証

ChatGPT Work と Windows 版 GitHub Copilot で、過去の点検に使ったスクリプトを探すための入口です。標準例は小2算数 `em2-l021`〜`em2-l040` の4択教材です。**ブラウザの採点だけなら「準備」→ `snapshot.py` → `all.cjs`、旧履歴も調べるなら `old.cjs` → `keep.cjs`、学習進行は `flow.cjs` を使います。** 全体の合否には `audit.py` と `stats.py` も必要です。

- **A** は表の対象・入力を使えばそのまま実行できます。**B** は既存の対象に合わせたコードです。別の教材や環境で使うときは、非公開の作業用コピーで表の右端を見直します。
- 先に [問題作成のコツ](https://app.notion.com/p/42f01ab2d34081359316fb3eae0ef880) の Q-01・W-01、[Classroom問題ページデザイン](https://app.notion.com/p/42201ab2d340816981bafd99a4ed37ad)、[問題のIDつけ](https://app.notion.com/p/42301ab2d34081249523eceac380e972)、[学習サイトClassroom作成](https://app.notion.com/p/41f01ab2d34081f3acbaf878e13dcea8) を参照してください。閲覧には権限が必要な場合があります。正式公開は別工程です。
- **独立に解いてから照合します。** 先に問題文と図だけで解き、全選択肢の値・誤答原因を記録します。`data.py` の表示には正答印があり、`audit.py` にも過去の期待値があります。解き直す前に答え合わせ用の出力を見ないでください。自動検査は任意の文章題の意味・同義、学年相応の語彙、別問からの解法露出までは判断しません。
- 専用の空の作業場所で、信用できる教材と検証用ブラウザだけを使います。原本、ファイルID、認証情報、実際の学習履歴を公開リポジトリに置かないでください。記録HTMLには教材本文、原本リンク、画面、テスト履歴が入ります。ログも含めて非公開で扱います。

## ファイルの見つけ方

`W` は画面幅 `1280` と `390` です。実行コマンドは下記の順序を参照してください。Python の共通読込は [data.py](data.py)、Node の起動・ページ操作は [peek.cjs](peek.cjs) と [old.cjs](old.cjs) が担当します。ファイルを1本だけ抜き出すと依存先を読めない場合があります。

|分類・ファイル|用途と検査項目|入力 → 出力|対象を変えるときに確認する箇所|
|---|---|---|---|
|A [data.py](data.py)|小2算数の指定範囲から目標、文、ヒント、能力タグ、採点、選択肢の差分を一覧化|`review/` の教材・要約、`origin/main` → 標準出力|時限は引数。別学年は `slug`・`base`・`fp`、問題グループ、要約のセレクター。先頭1行がコメントの `.exam` を想定|
|B [refcheck.py](refcheck.py)|正式原本と変更前の教材の差分、手元の要約と原本のバイト列・目標を比較|`refs.json`、`refs/`、`review/` → `refcheck.json`、標準出力|範囲、`.goal p`・`.points li`、第21時限の出力。Drive からの取得は別作業。相違点を列挙するので内容の判断が必要|
|B [edit.py](edit.py)|既存の修正部品。正答位置照合、誤答別説明、タグ、筆算・テープ図・位の表、繰り上がり説明、Presentation MathML|基準版、確認済みの `change(...)` → 作業用 `.exam` と `checks.json`|下記の編集時のみ使用。範囲、件数、単位、式、図、個別指定。`carry` は繰り上がる場合専用|
|B [audit.py](audit.py)|正答期待値、加減算・単位換算、4択の全6組、固定ID・1点・単一正答・採点位置、能力タグ、`classroom:retry-by-choice`、説明、MathML、SVG、テープの比、許容差分、一覧リンク|`review/`、基準版、`refs/*.exam`、`checks.json` → `audit.json`、集計|`answers`、`norm`、`confirms`、ID別条件、位・桁数、図の寸法・合計、許容タグ・差分。短い期待値はGitHub上の比較対象に対応|
|B [snapshot.py](snapshot.py)|比較する2版の教材本文・採点情報を取り出す|`origin/main` と作業ツリー → `main.json` と `ready.json`|範囲、参照先、`parts[0]` と `steps[0]`。教材更新ごとに再生成|
|B [peek.cjs](peek.cjs)|共通の Chromium 起動、URL、画面幅、Shadow DOM 調査|ローカル教材 → 標準出力。単独実行は第3時限で1回採点|実行ファイル、ポート、学年URLとID、単独実行の例題。履歴出力は検証用のみ|
|B [old.cjs](old.cjs)|教材リクエストを基準版に差し替え、4択＋翌日の正解で旧履歴、認定、初回合格を作成|`main.json`、ローカル教材 → `mainW/時限.json`|範囲と `em2-l` の正規表現、旧選択肢の文字列、履歴キー、問題数。旧版の共通JSまでは差し替えない|
|B [all.cjs](all.cjs)|HTTP応答と教材、表示DOM、ヒント、MathML・図表、採点前、誤答3回→正解、×・再選択制限、履歴、タブ・再読込、枠外を確認|両方のスナップショット、ローカル教材 → `uiW/時限.json`、各問の `pre/ng/ng2/ng3/ok` のJPEG|範囲、4択、DOMと操作名、正誤見出し、URL末尾、履歴形式。出題順は表示位置と内部番号を別に記録|
|B [keep.cjs](keep.cjs)|旧履歴と初回合格日時を復元・照合。別タブの授業一覧、○、24時間再認定、再読込を確認|両スナップショット、`mainW/` 全件 → `keepW/` のJSON・画像|開始時限と件数、一覧の総数156、時計、3問合格の条件、記録用の時限とID|
|B [flow.cjs](flow.cjs)|残り1問で同じ時限から再開、全正解直後の画面保持、学習ホームから次時限の実ページへ移動|両スナップショット、ローカル教材 → `flowW/` のJSON・JPEG|`e2`、`math`、`e2:math`、時限、次のID、ホームの文言・選択方法、最終時限の扱い|
|B [stats.py](stats.py)|ID・採点・DOM・表示寸法・履歴・認定・進行と画像の件数を両幅で照合|`audit.json`、両スナップショット、`uiW/keepW/flowW` の各出力 → 標準出力|範囲、幅、件数、履歴5行、一覧156件、3問の初回合格、時刻、画像名|
|B [report.py](report.py)|再集計、両版とのバイト照合、各問11項目の表示照合、差分・解説・図・画面をまとめる|`stats.py` 一式、`refs/`、`refs.json`、`refcheck.json`、`rmeta.json`、`template.txt` → 指定したHTML|`aims`、`focus`、個別注記、画像名、基準版の説明欄と原本差分、合計、GitHubパス。3問×20時限を想定|
|B [template.txt](template.txt)|検証記録のHTML、一覧・問題ID移動、画像比較・拡大|`report.py` が `@@DATA@@` と `@@PHOTOS@@` を置換。単独実行なし|集計文、合格表示、対象・重点ID、図の説明、履歴の例、参照リンクを見直す。**過去の固定文言を今回の結果として使わない**|
|B [qa.cjs](qa.cjs)|生成HTMLの全問切替、画像読込・幅、表、横はみ出し、次問・画像拡大を確認|`rmeta.json` のHTML → 標準出力、`report-view.jpg` と `report-mobile.jpg`|第39時限M3→第40時限M1の固定移動先、表示枚数、テンプレートのDOM、幅|

## 準備

1. このディレクトリのスクリプトとテンプレートを、リポジトリの外にある空の作業ディレクトリへコピーします。以下の実行場所はその直下です。`review/` は検証対象をチェックアウトする別のGit作業ツリーです。`extras/test_question_progress.mjs` だけは元のリポジトリ直下で実行します。
2. Git、Python、Node.js、npm、日本語フォント、Chromium が必要です。`data.py` を使うスクリプトは Beautiful Soup、`audit*.py` はさらに lxml が必要です。`.cjs` は Node 版 Playwright を使います。Python 版 Playwright は既存の IndexedDB テスト用です。用意済みの環境ではインストールを省きます。
3. 基準版を `review` 内の `origin/main`、比較対象を作業ツリーに置きます。**検査中はこの基準版を動かさず、両方のSHAを記録します。** 通常は最新mainと今回の確認用コミットを選びます。次のコマンドは過去の検証を再現する例です。既存の作業ツリーや共有ブランチには実行しないでください。

```sh
git init review
git -C review config core.autocrlf false
git -C review fetch --no-tags --depth=1 https://github.com/netdekauyo-afk/learning-platform.git a1b9b18dcfb673a422beb0717b955ea53694abf4:refs/remotes/origin/main 0285b2463a7bab7ae43d0036026a7e7768bfe2e6:refs/remotes/origin/example
git -C review checkout --detach origin/example
git -C review rev-parse origin/main HEAD
```

初回の準備例です。Python は仮想環境で実行できます。`python` を環境の `python3` や `py -3.12` に読み替えます。`assert` を使うので **`python -O`、`-OO`、`PYTHONOPTIMIZE` は使いません**。

```sh
python -m pip install beautifulsoup4 lxml
npm install --no-save playwright
npx playwright install chromium
mkdir runtime main1280 ui1280 keep1280 flow1280 main390 ui390 keep390 flow390
ln -s "$(node -p "require('playwright').chromium.executablePath()")" runtime/chromium
```

- 上記の `mkdir` と `ln` は Linux / WSL 用です。`peek.cjs` は `runtime/chromium` を指定し、ヘッドレスで起動します。既存の Chromium がそこにあればリンク作成は不要です。元の起動オプションには `--no-sandbox` があります。隔離した検証環境で承認済みのローカル教材だけを開きます。
- **Windows 版 GitHub Copilot** ではエージェントの実行先を先に確認します。WSL で実行する場合は Git、Node、Python、Chromium、フォントを同じ Linux 環境にそろえます。Windows ネイティブと WSL のブラウザ実行ファイルや `node_modules` は混在させません。
- Windows PowerShell では `$env:PYTHONUTF8='1'`、フォルダ作成は `New-Item -ItemType Directory -Path runtime,main1280,ui1280,keep1280,flow1280,main390,ui390,keep390,flow390` が使えます。作業用コピーで `peek.cjs` の `executablePath` を Playwright の `chromium.executablePath()` または実在する `.exe` に合わせます。`data.py` の `raw` で `git show` に渡すパスを `fp(l).as_posix()` に、`report.py` のGitHubリンクのパスも `/` 区切りにします。`CHROMIUM` を参照するのは既存の Python 版ブラウザテストです。`peek.cjs` は参照しません。
- 自動改行変換や異なるフォントで、バイト照合・折り返し・図の寸法が変わることがあります。UTF-8、LF、日本語フォント、`ja-JP`、`Asia/Tokyo` と幅を確認します。Windows ネイティブ、WSL、Copilot からの起動はいずれも未実測です。
- 環境の参照先は [GitHub Copilot app](https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app)、[Playwright for Node.js](https://playwright.dev/docs/library)、[Playwright for Python](https://playwright.dev/python/docs/library) です。

## 入力の用意

**ブラウザの4本は `snapshot.py` の出力とローカル教材で実行できます。** 下記の個別資料は原本照合、数学的検算、全体集計、記録生成で使います。実データは同梱していません。

|非公開の入力|形式と用途|
|---|---|
|`refs/`|権限のある正式原本の読み取り用コピー。各時限の `em2-l021.exam` と `em2-l021-summary.html` のように配置。要約の比較先は `review/elementary/grade-2/math/lessons/em2-l021/summary.html`。基準版から要約が変わっていないか別途確認|
|`refs.json`|ファイル名からDriveのファイルIDへのJSONオブジェクト。例は `{"em2-l021.exam":"<ID>","em2-l021-summary.html":"<ID>"}`。全20時限40件分を非公開で用意。`refcheck.py` が読み、`report.py` が原本リンクに利用。API通信は行わない|
|`checks.json`|固定IDごとの独立検算結果。例は `{"em2-l021-M1":{"answer":1,"ability":"基本","calc":["計算1","計算2","計算3","計算4"],"reason":"修正理由","figure":""}}`。数値と文言は形式例。`answer` は内部順で1始まり、`calc` は同じ順で正答の根拠と誤答3件の具体的な過程を記載。問題ごとに実際の結果へ置き換える|
|`rmeta.json`|`{"main":"<基準版の完全SHA>","final":"<比較対象の完全SHA>","branch":"<教材の確認用ブランチ>","file":"local-preview.html"}`。両コミットを `review/` 内で `git show` できること。出力先は作業場所直下の新しいファイル名にする。内容はHTMLに埋め込まれるので余分な情報を入れない|

### 編集の依頼がある場合だけ

[edit.py](edit.py) は元の `change(...)` の個別指定を取り除いてあります。入力がない状態では `assert len(checks)==60` で終了します。検証だけなら実行せず、独立に作成済みの `checks.json` を使います。

- 部品だけ確認する場合は `python -c "from edit import vertical, tape, places, typeset, carry"`。インポート時に `origin/main` から20教材を読みます。
- 元の用法は、作業用コピー内のコメント位置に確認済みの `change(num, ans, t, calc, why, h, feedback, ...)` を入れ、`python edit.py` を実行するものです。`num` は `'21.1'` のような時限と問番号、`ans` は1始まり、`t` は能力名、`calc` は4項目、`feedback` は正答を除く3項目をそれぞれ `|` で連結します。`why` は修正理由、`h` はヒントです。任意指定は `s` が問題文、`p` が問い、`c` が1始まりの選択肢差分、`ok` が解説、`fig` が図です。
- 実行すると **`origin/main` を基に対象の全教材と `checks.json` を書き出します**。並行編集のある場所では使いません。既に MathML 化した教材への二重適用にも注意します。作業版で変更点を点検し、比較対象を確定した後に次へ進みます。

## 実行順序

### 1. 比較と静的検査

`data.py` は確認用です。ブラウザだけを動かす場合は `snapshot.py` から始めます。原本や期待値を照合していないときは、その検査を未実施として記録します。

```sh
python data.py 21 40
python refcheck.py
python audit.py
python snapshot.py
```

`refcheck.json` の `sameExam`・`sameSummary`・`sameObjective` と `difference` を確認します。`audit.py` は問題本体を照合します。`name` と `metadata` 以外の原本差分があるときはその原因を先に調べます。`report.py` は今回の2項目だけが異なる場合を想定し、完全一致の場合も条件の見直しが必要です。`norm` では単純な加減式や長さを比較しますが、例えば数字だけの `07` と `7` の同値性や文章表現の違いは独立検算でも確認します。

### 2. 実ブラウザで確認

別のターミナルで同じ作業場所から起動し、検証中だけ動かします。非公開の入力や記録のある親ディレクトリを配信しないでください。

```sh
python -m http.server 8237 --bind 127.0.0.1 --directory review
```

次のコマンドを作業場所直下で順に実行します。`node peek.cjs` は接続や DOM を調べるときだけ使います。`all.cjs` と `flow.cjs` は `old.cjs` をモジュールとして読み込みますが、旧履歴ファイルの完成を待つのは `keep.cjs` です。

```sh
node old.cjs 1280
node all.cjs 1280
node keep.cjs 1280
node flow.cjs 1280
node old.cjs 390
node all.cjs 390
node keep.cjs 390
node flow.cjs 390
```

- `all.cjs` は画面の問題文、問い、ヒント、4選択肢、4説明を教材の11項目と照合します。空白・一部属性を除外したテキストと数式・図表の構造を比較します。見た目や日本語の妥当性は画像と授業要約で確認します。
- `keep.cjs` は認定後の誤答で○が消え、23時間59分59秒の正解では戻らず、24時間ちょうどは追加解答なしで維持、24時間1秒後の再正解で戻ることを確認します。24時間ちょうどに採点する試験は含みません。
- `old.cjs`・`keep.cjs`・`flow.cjs` は既存の出力を読み飛ばすことがあります。別コミットや別範囲の検証には新しい作業場所を使います。`node all.cjs 390 29 34` は2時限だけの再実行例です。`node flow.cjs 390 last` は最後の1時限だけを実行します。部分実行だけで全件完了としないでください。
- `STOP`、`READ ERROR`、`UI ERROR`、`legacy over`、通信・ページエラー、ログ中のエラー配列も確認します。途中の終了コードだけでは判定できない項目があります。

### 3. 集計と検証記録

```sh
python stats.py
python report.py
node qa.cjs
```

両幅の集計に横・枠外の最大値 `0 0`、対象ID数、採点件数、全段階の再認定件数がそろうことを確認します。`qa.cjs` は `bad images []`、`qa 1280 0 []`、`qa 390 0 []`、`errors 0` を確認します。特に幅ごとの不具合件数は標準出力に出るため、ゼロかを読み取ってください。

**HTMLは過去の記録を基にした様式です。** 埋め込まれる実測データと、ヘッダー・集計・判定・原本差分・GitHub照合済みの記述などの固定文を区別します。前の判定・日付・件数・案内文が残っていないか確認します。`report.py` はリモートからの再取得や承認を行いません。出力する前に別途読み戻した対象コミットを指定し、根拠のない判定文は使わないでください。

## 以前の教材から残した検査

|分類・ファイルとコマンド|検証項目・入力 → 出力|対象変更・実測範囲|
|---|---|---|
|B [audit-figures.py](audit-figures.py)　`python audit-figures.py`|`data.py`、Beautiful Soup、lxml。基準版、`origin/muse`、作業版、`refs/*.exam`、`checks.json` → `audit.json`。2問と3問が混在する教材の採点位置、時刻・長さ、時計の針、グラフ、目盛り、表を検査|小2算数第1〜20時限、51問204択306組で確認。`audit.py` と出力名が同じなので別の作業場所で使用。3版の参照先、期待値、座標、表の値を変更|
|B [extras/survey-summaries.py](extras/survey-summaries.py)　`python extras/survey-summaries.py`|Python標準ライブラリ。`review/junior-high/grade-1/math/lessons/m1-l*/summary.html` → 標準出力。CSSの種類、本文属性、インライン指定を列挙|中1数学129件、スタイル100種で確認。学年パスとファイルパターンを変更。内容の正誤や描画の合否は判定しない|
|B [extras/jcheck8/audit.py](extras/jcheck8/audit.py)　`python extras/jcheck8/audit.py`|Python標準ライブラリ。同じフォルダの `cases.json`、`source-b64.json` と `extras/japanese_120_publish/source/*.exam` → 同じフォルダの `browser-cases.json`。原本バイト列、指定した正誤1組、ヒントの正答文字列、解説の形式を照合|中1国語8教材16問で確認。`j1-l`、2問構成、解説の括弧、比較先を変更。4択すべての検査とは範囲が異なる|
|A [extras/test_question_progress.mjs](extras/test_question_progress.mjs)　`node --test scripts/classroom-review/extras/test_question_progress.mjs`|Node標準テスト。リポジトリ直下で `assets/numbas/question-progress.js` と中1国語第1時限を使用 → 標準出力。問題識別子の安定性、最新解答、解答表示・別IDの除外|3件成功。既存2問の回帰テストとしてそのまま使える。別教材は入力パス、2問・内容変更時のIDに関する期待値を変更|

- 図表版で再確認した参照先は、基準版 `4791ac6ee2f68acf3c5708f385a31941641b47b6`、`origin/muse` に置いた比較版 `ae1aea4274af489153514f144d94f713e23b309e`、作業版 `fd6693992a74ef9755bcfc1ce7be96b9ef0162b9` です。この検査の `checks.json` は各IDの `answer` が必須です。
- 国語用の入力形式は `cases.json` が `[{"id":"001","pairs":[["正答1","誤答1"],["正答2","誤答2"]]}]`、`source-b64.json` が `[{"name":"j1-l001.exam","b64":"<原本のBase64>"}]` です。各時限の2問分を用意し、`browser-cases.json` の件数も照合します。

## リポジトリにある共通テスト

[tests](../../tests/) の9本と [IndexedDB のブラウザテスト](../../tests/calculation-store.browser.py) を再利用します。検証対象のリポジトリ直下で実行します。PowerShell でワイルドカードが展開されない場合は `node --test (Get-ChildItem tests/*.test.mjs).FullName` を使えます。

```sh
node --test tests/*.test.mjs
python -m pip install playwright
python -m playwright install chromium
python tests/calculation-store.browser.py
```

既に準備済みならインストールは省きます。IndexedDB は計算トレーニングの履歴移行・複数タブ・再起動・古いブックマーク・中断を扱います。通常の時限別問題に使う `localStorage` の互換性は `old.cjs` と `keep.cjs` で確認します。共通実装は [assets/numbas](../../assets/numbas/) を直接参照します。

## 保存時に再実行した範囲

- Work の Linux で Node.js 24.24.0、Node版 Playwright 1.62.1、Chromium 158.0.8127.0、Python 3.12.16、beautifulsoup4 4.15.0、lxml 6.1.1、Python版 Playwright 1.62.0 を使用しました。これは実測環境で、最低バージョンの判定はしていません。
- 「準備」の2コミットと当時の非公開入力で第21〜40時限を再現しました。60問、240択、360組、誤答180件、表示対象の MathML 915件、SVG 15点、表26点を集計しました。原本と基準版の教材本体は一致し、名称・メタデータと授業要約には差がありました。要約の照合は差分の検出までです。
- Chromium 1280×920 と 390×844 の**各幅**で240回の採点、DOM 660項目、旧履歴300件、初回合格20件、60問の再認定、全20時限の途中再開・次時限への進行を確認しました。第40→41時限も実際に開き、横はみ出しと枠外は各0pxでした。記録HTMLの画像392枚を復号し、両幅で60問を切り替えました。既存テストは77件成功、IndexedDBテストも成功しました。
- `edit.py` は筆算・テープ図・位の表・繰り上がり・MathMLの5部品を確認しました。教材の再書き出しは未実施です。以前の第1〜20時限版からは図表固有の検査を残しました。旧版を変換する `adapt.py` と個別修正用の `last.py`・`refine.py` は実行に不要です。
- これはスクリプトの再実行記録です。後続の教材修正、別学年への適用、Windows実機、スマートフォン実機、公開環境の確認は含みません。新しい範囲では学年・時限やパスの変更に加え、問題別の検算、意味と難易度、タグ、誤答原因、図の条件、報告文を毎回確認します。
