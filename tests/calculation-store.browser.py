"""Run with Python, Playwright and its Chromium (or CHROMIUM=/path/to/chromium).
All state lives in a temporary profile on a new loopback origin.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import os

from playwright.sync_api import sync_playwright


class LocalModules(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


setup = """async () => {
  const { openCalculation } = await import('/assets/numbas/calculation-store.js');
  const path = '/elementary/grade-5/calculation-training/chapters/em5-ct002/questions.html';
  const ids = ['em5-ct002-M4', 'em5-ct002-M5', 'em5-ct002-M6'];
  const key = 'classroom:practice-history:v1:' + path;
  const at = '2026-01-02T00:00:00.000Z';
  const wrong = { at, questionId: ids[0], kind:'wrong', part:'p0', score:1, maximum:2, answer:'1、2' };
  const open = async () => { window.s = await openCalculation(path, ids, 0); };
  const commit = (i, next, round = s.round('normal'), reset = false) => s.commit({
    mode:'normal', round, reset, solved:ids[i],
    entry:{...wrong, questionId:ids[i], kind:'correct', score:2, answer:'3、4'},
    plan:() => ({nextId:ids[next], finished:false})
  }).then(() => true, () => false);
  Object.assign(window, {openBook:open, ids, key, wrong, commit});
}"""


def delayed_import(old, new):
    # Keep the reader open without an automatic storage listener, so the
    # legacy notification is delivered only after the new answer is committed.
    for num, kind, delay in [(1, "reveal", 1000), (2, "wrong", 86400001), (3, "wrong", 0)]:
        path = f"/elementary/grade-5/calculation-training/chapters/em5-ct9{num}/questions.html"
        qid = f"em5-ct9{num}-M1"
        key = "classroom:practice-history:v1:" + path
        new.evaluate("""async ([path, id]) => {
          const {openCalculation} = await import('/assets/numbas/calculation-store.js');
          window.reopen = () => openCalculation(path, [id], 0);
          window.store = await reopen();
        }""", [path, qid])
        old.evaluate("""([key, id, kind]) => localStorage.setItem(key, JSON.stringify([
          {questionId:id, kind, at:'2026-01-01T00:00:00.000Z'}
        ]))""", [key, qid, kind])
        results = new.evaluate("""async ([id, delay]) => {
          const {recognitionState} = await import('/assets/numbas/question-progress.js?v=training-1');
          const answer = {...wrong, questionId:id, kind:'correct', score:2,
            at:new Date(Date.UTC(2026,0,1)+delay).toISOString()};
          await store.commit({mode:'normal', round:0, entry:answer});
          const snapshot = () => {
            const rows = store.data.history.get(id);
            return [rows.map(r => r.kind), store.data.last.kind, recognitionState(rows, id, 0),
              store.data.review.get(id) ?? null];
          };
          await store.sync(true);
          const live = snapshot();
          store.close();
          window.store = await reopen();
          const restored = snapshot();
          store.close();
          return [live, restored];
        }""", [qid, delay])
        recognized = delay >= 86400000
        deadline = 0 if recognized else 1767312000000  # 2026-01-02 00:00 UTC
        expected = [[kind, "correct"], "correct", {"recognized": recognized, "waitUntil": deadline},
                    deadline if kind == "wrong" and not recognized else None]
        assert results == [expected, expected], results


def mixed_urls(a, b):
    # The .html stream has already migrated when the second source appears.
    for page, suffix in [(a, ".html"), (b, "")]:
        page.evaluate("""async suffix => {
          const {openCalculation} = await import('/assets/numbas/calculation-store.js');
          const path = '/learning-platform/elementary/grade-5/calculation-training/chapters/em5-ct901/questions';
          const id = 'em5-ct901-M1';
          const short = 'classroom:practice-history:v1:' + path;
          const primary = short + '.html';
          const eventAt = (kind, ms) => ({questionId:id, kind, at:new Date(Date.UTC(2026,0,1)+ms).toISOString()});
          const openPath = () => openCalculation(path + suffix, [id], 0);
          Object.assign(window, {short, primary, id, eventAt, openPath});
        }""", suffix)
    a.evaluate("""async () => {
      localStorage.setItem(primary, JSON.stringify([eventAt('reveal', 0)]));
      const first = await openPath();
      await first.commit({mode:'normal', round:0, solved:id, entry:eventAt('correct',86400001),
        plan:() => ({finished:true})});
      first.close();
      localStorage.setItem(short, JSON.stringify([eventAt('wrong',1)]));
    }""")
    for page in (a, b):
        page.evaluate("() => { window.pendingOpen = openPath() }")
    for page in (a, b):
        assert page.evaluate("""async () => {
          window.mixed = await pendingOpen;
          return mixed.data.history.get(id).map(x => x.kind).join() === 'reveal,wrong,correct' &&
            mixed.data.last.kind === 'correct' && !mixed.data.review.has(id) && mixed.resume.normal.finished;
        }""")
    b.evaluate("""() => {
      for (const key of [short, primary]) {
        const rows = JSON.parse(localStorage.getItem(key));
        rows.push(eventAt('wrong',86400002));
        localStorage.setItem(key, JSON.stringify(rows));
      }
    }""")
    for page in (a, b):
        assert page.evaluate("""async () => {
          await mixed.sync(true);
          mixed.close();
          window.mixed = await openPath();
          return mixed.data.history.get(id).length === 5 && mixed.data.counts.get(id).wrong === 3 &&
            mixed.data.review.has(id) && [short,primary].every(k => JSON.parse(localStorage.getItem(k)).length === 2);
        }""")
    b.evaluate("localStorage.setItem(short, '[]')")
    assert a.evaluate("mixed.sync(true).then(() => false, () => mixed.data.history.get(id).length === 5)")
    for page in (a, b):
        page.evaluate("mixed.close()")


def check(pw, origin, profile):
    def launch():
        return pw.chromium.launch_persistent_context(
            profile, executable_path=os.getenv("CHROMIUM"), headless=True,
            args=["--disable-gpu", "--disable-dev-shm-usage"])

    def prepare(page):
        page.goto(origin + "/assets/numbas/exercise-settings.js")
        page.evaluate(setup)
        return page

    context = launch()
    # A non-training chapter sets the controller to false. It must load even
    # when IndexedDB is unavailable, and it must never request this module.
    page = context.new_page()
    page.add_init_script("Object.defineProperty(window, 'indexedDB', {get(){throw new Error('disabled')}})")
    for path in ("chapter-0/questions.html", "chapter-7/questions.html?mode=entrance"):
        page.goto(origin + "/junior-high/grade-1/math/chapters/" + path)
        page.locator(".practice-history").first.wait_for(state="visible", timeout=15000)
        assert not page.evaluate("performance.getEntriesByType('resource').some(x => x.name.includes('calculation-store.js'))")
    page.close()
    page = context.pages[0]
    page.goto(origin + "/assets/numbas/exercise-settings.js")
    assert not page.evaluate("indexedDB.databases().then(ds => ds.some(x => x.name === 'classroom-calculation'))")
    a = prepare(page)
    old = prepare(context.new_page())
    delayed_import(old, a)
    mixed_urls(a, old)
    old.close()
    a.evaluate("""() => {
      localStorage.setItem(key, JSON.stringify(Array(410).fill(wrong)));
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (row, id) {
        if (this.name === 'events' && id[1] === 409) this.transaction.abort();
        return add.apply(this, arguments);
      };
    }""")
    assert a.evaluate("openBook().then(() => false, () => true)")
    context.close()

    context = launch()
    a, b = prepare(context.pages[0]), prepare(context.new_page())
    for page in (a, b):
        page.evaluate("() => { window.ready = openBook() }")
    for page in (a, b):
        page.evaluate("ready")
        assert page.evaluate("s.data.counts.get(ids[0]).wrong") == 410
        assert page.evaluate("JSON.stringify(s.data.history.get(ids[0])) === localStorage.getItem(key)")

    a.evaluate("() => { window.saved = commit(0, 1) }")
    b.evaluate("() => { window.saved = commit(1, 2) }")
    for page in (a, b):
        assert page.evaluate("saved")
        page.evaluate("s.sync()")
        assert page.evaluate("s.resume.normal.correctIds.length") == 2
        assert page.evaluate("s.resume.normal.nextId === ids[ids.indexOf(s.data.last.questionId) + 1]")

    assert a.evaluate("commit(1, 2, 0, true)")
    assert b.evaluate("commit(0, 1, 0)")
    assert b.evaluate("s.resume.normal.nextId === ids[2] && s.resume.normal.correctIds.length === 1")
    assert b.evaluate("s.data.history.get(ids[0]).length") == 412

    b.evaluate("localStorage.setItem(key, JSON.stringify([...JSON.parse(localStorage.getItem(key)), wrong]))")
    for page in (a, b):
        page.evaluate("s.sync(true)")
        assert page.evaluate("s.data.counts.get(ids[0]).wrong") == 411
        assert page.evaluate("s.resume.normal.nextId === ids[2]")

    a.evaluate("""() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () {
        if (this.name === 'books') return this.transaction.abort();
        return put.apply(this, arguments);
      };
    }""")
    assert not a.evaluate("commit(2, 0)")
    b.evaluate("s.sync()")
    assert b.evaluate("!s.data.history.has(ids[2]) && s.resume.normal.nextId === ids[2]")
    b.evaluate("localStorage.setItem(key, '[]')")
    assert b.evaluate("s.sync(true).then(() => false, () => true)")
    assert b.evaluate("s.data.counts.get(ids[0]).wrong") == 411
    context.close()


if __name__ == "__main__":
    project = Path(__file__).resolve().parents[1]
    handler = partial(LocalModules, directory=str(project))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with TemporaryDirectory() as profile, sync_playwright() as pw:
                check(pw, f"http://127.0.0.1:{server.server_port}", profile)
        finally:
            server.shutdown()
    print("IndexedDB migration, two tabs, restart, stale bookmark and abort OK")
