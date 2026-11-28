const relatedCatalog = fetch(new URL("./chapter-related.json", import.meta.url))
  .then(response => response.ok ? response.json() : null)
  .catch(() => null);

function questionURL(id, target, preferredGroup) {
  const url = new URL("../../" + target.page, import.meta.url);
  url.searchParams.set("question", id);
  if (Object.keys(target.groups).length > 1 && Object.hasOwn(target.groups, preferredGroup)) {
    url.searchParams.set("relatedGroup", preferredGroup);
  }
  return url;
}

// Bookmarks and previous links to a relocated chapter problem keep working.
export async function movedQuestionURL(previousId, preferredGroup) {
  const catalog = await relatedCatalog;
  const match = Object.entries(catalog || {}).find(([, target]) => target?.previousId === previousId);
  return match ? questionURL(match[0], match[1], preferredGroup) : null;
}

function difficultyMarks(rank) {
  if (!Number.isSafeInteger(rank) || rank < 1) return null;
  const marks = document.createElement("span");
  marks.className = "chapter-difficulty-marks";
  marks.setAttribute("role", "img");
  marks.setAttribute("aria-label", "グループ内の難易度順 " + rank);
  marks.style.setProperty("--rank", String(rank));
  return marks;
}

export async function showRelatedQuestions(section, questionId) {
  const catalog = await relatedCatalog;
  const preferredGroup = new URLSearchParams(location.search).get("relatedGroup");
  const groups = catalog?.[questionId]?.groups;
  if (!groups || !section.isConnected || section.getRootNode().host?.inert) return;
  const groupId = Object.hasOwn(groups, preferredGroup) ? preferredGroup : Object.keys(groups)[0];
  const membership = groups[groupId];
  const currentMarks = difficultyMarks(membership?.rank);
  if (!currentMarks || !Array.isArray(membership.related)) return;

  const rating = document.createElement("div");
  rating.className = "chapter-current-difficulty";
  rating.append("この問題の難易度", currentMarks);
  section.querySelector(".classroom-question-card")?.append(rating);

  const list = document.createElement("ul");
  for (const id of new Set(membership.related)) {
    const target = catalog[id];
    const marks = difficultyMarks(target?.groups?.[groupId]?.rank);
    if (id === questionId || !marks || !target.grade || !target.title || typeof target.page !== "string") continue;
    const link = document.createElement("a");
    link.href = questionURL(id, target, groupId).href;
    const grade = document.createElement("span");
    grade.className = "chapter-related-grade";
    grade.textContent = target.grade;
    const title = document.createElement("span");
    title.className = "chapter-related-title";
    title.textContent = target.title;
    link.append(grade, title, marks);
    const item = document.createElement("li");
    item.append(link);
    list.append(item);
    if (list.childElementCount === 2) break;
  }
  if (!list.childElementCount) return;
  const nav = document.createElement("nav");
  nav.className = "chapter-related";
  const heading = document.createElement("h2");
  heading.id = "chapter-related-heading-" + questionId;
  heading.textContent = "関連問題";
  const legend = document.createElement("span");
  legend.textContent = "易しい → 難しい";
  const header = document.createElement("div");
  header.className = "chapter-related-header";
  header.append(heading, legend);
  nav.setAttribute("aria-labelledby", heading.id);
  nav.append(header, list);
  section.after(nav);
}
