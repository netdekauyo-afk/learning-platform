/* Load the already-proven MathJax configuration used by Classroom's Numbas engine. */
(function() {
  const engine = new URL("./engine/", document.currentScript.src);
  window.MathJax = {
    tex: { packages: { "[+]": ["numbas", "texhtml"] }, allowTexHTML: true },
    loader: {
      load: ["[numbas]/numbas-mathjax.js", "[tex]/texhtml"],
      paths: { numbas: new URL("numbas-runtime/scripts/standalone_scripts", engine).href },
      versionWarnings: false,
    },
  };

  // This script runs before the deferred engine and the chapter module.
  const startup = window.classroomNumbasStartup = {
    ready: false, failures: [], stages: [],
    // Match the question links in curriculum-actions.js, including under a Pages subpath.
    isLowerElementary: /(?:^|\/)elementary\/grade-[12](?:\/|$)/.test(window.location?.pathname),
  };
  const scripts = ["numbas.js", "tex-svg.js", "chapter-practice.js"];

  function showChapterFailure() {
    const status = document.getElementById("numbas-status");
    if (status) status.textContent = startup.isLowerElementary
      ? "もんだいを よみこめませんでした。" : "問題を読み込めませんでした。";
    return Boolean(status);
  }

  function reportFailure(url, kind, detail) {
    if (!url) return;
    let file;
    try {
      file = new URL(url, document.baseURI).pathname.split("/").pop();
    } catch (error) {
      return;
    }
    if (!scripts.includes(file) || startup.failures.some(f => f.file === file && f.kind === kind)) return;

    // A module element also reports a failure to fetch one of its static imports.
    const source = file === "chapter-practice.js" ? file + " またはその静的 import" : file;
    const message = kind === "load" ? source + " の読み込みに失敗しました。" : file + " の実行に失敗しました。 " + detail;
    const failure = { file, kind, message };
    startup.failures.push(failure);
    window.dispatchEvent(new CustomEvent("classroom:numbas-script-error", { detail: failure }));

    // The chapter entry cannot show its own startup error when it fails to run.
    if (file === "chapter-practice.js" && !showChapterFailure()) {
      document.addEventListener("DOMContentLoaded", showChapterFailure, { once: true });
    }
  }

  document.addEventListener("error", function(event) {
    if (event.target.tagName === "SCRIPT") reportFailure(event.target.src, "load");
  }, true);
  window.addEventListener("error", function(event) {
    if (!startup.ready && event instanceof ErrorEvent) reportFailure(event.filename, "execution", event.message);
  });

  setTimeout(() => {
    const status = document.getElementById("numbas-status");
    const text = status?.textContent;
    if (text === "問題を読み込んでいます。") {
      status.textContent = "読み込みに時間がかかっています。少しお待ちください。";
    } else if (text === "問題を よみこんでいます。" || text === "もんだいを よみこんでいます。") {
      status.textContent = "よみこみに じかんが かかっています。すこし まってね。";
    }
  }, 5000);
})();
