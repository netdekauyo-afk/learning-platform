import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../assets/numbas/math-config.js", import.meta.url), "utf8");

function writesAtFiveSeconds(text) {
  const timers = [];
  const writes = [];
  let status = null;
  const document = {
    currentScript: { src: "https://example.test/assets/numbas/math-config.js" },
    addEventListener() {},
    getElementById(id) {
      assert.equal(id, "numbas-status");
      return status;
    },
  };
  const window = {
    URL,
    document,
    addEventListener() {},
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
    },
  };
  window.window = window;
  runInNewContext(source, window);
  assert.deepEqual(timers.map(timer => timer.delay), [5000]);

  if (text !== null) {
    status = {
      get textContent() { return text; },
      set textContent(value) {
        text = value;
        writes.push(value);
      },
    };
  }
  timers[0].callback();
  assert.equal(timers.length, 1);
  return writes;
}

test("5秒後にその時点の初期文言に合う案内を1回だけ表示する", () => {
  assert.deepEqual(writesAtFiveSeconds("問題を読み込んでいます。"), ["読み込みに時間がかかっています。少しお待ちください。"]);
  for (const text of ["問題を よみこんでいます。", "もんだいを よみこんでいます。"]) {
    assert.deepEqual(writesAtFiveSeconds(text), ["よみこみに じかんが かかっています。すこし まってね。"]);
  }
});

test("状態欄がない場合と初期文言に完全一致しない場合は書き込まない", () => {
  for (const text of [null, "", "もんだいを よみこめませんでした。", "採点中", "問題を読み込んでいます。 "]) {
    assert.deepEqual(writesAtFiveSeconds(text), []);
  }
});
