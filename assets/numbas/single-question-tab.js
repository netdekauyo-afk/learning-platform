export function createSingleQuestionTab(host, status, recognized, label) {
  const parent = host.parentNode;
  const tabs = document.createElement("div");
  tabs.className = "question-type-tabs";
  tabs.setAttribute("role", "tablist");
  const tab = document.createElement("button");
  tab.type = "button";
  tab.id = "question-type-tab-1";
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-selected", "true");
  tab.setAttribute("aria-controls", "question-type-panel");
  const title = document.createElement("span");
  title.textContent = label;
  const mark = document.createElement("span");
  mark.className = "question-type-mark";
  mark.setAttribute("aria-hidden", "true");
  tab.append(title, mark);
  tabs.append(tab);
  const panel = document.createElement("section");
  panel.id = "question-type-panel";
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", tab.id);
  parent.insertBefore(tabs, status);
  parent.insertBefore(panel, status);
  panel.append(status, host);
  const refresh = () => {
    const earned = recognized();
    mark.classList.toggle("is-recognized", earned);
    tab.setAttribute("aria-label", label + (earned ? "???????" : "????"));
  };
  refresh();
  parent.addEventListener("classroom:history-changed", refresh);
  window.addEventListener("pageshow", refresh);
  window.addEventListener("storage", refresh);
}
