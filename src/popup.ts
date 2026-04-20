export {};

type Target = "wayback" | "archiveToday" | "local";

type ArchiveRow = {
  url: string;
  at: number;
  wayback?: string;
  archiveToday?: string;
  localFile?: string;
};

const titleEl = document.getElementById("title")!;
const hostEl = document.getElementById("host")!;
const faviconEl = document.getElementById("favicon")!;
const listEl = document.getElementById("historyList") as HTMLUListElement;
const emptyEl = document.getElementById("historyEmpty")!;
const clearBtn = document.getElementById("clearBtn") as HTMLButtonElement;
const toast = document.getElementById("toast")!;

const waybackBtn = document.querySelector("[data-target=wayback]") as HTMLButtonElement;
const archiveTodayBtn = document.querySelector("[data-target=archiveToday]") as HTMLButtonElement;
const localBtn = document.querySelector("[data-target=local]") as HTMLButtonElement;
const allBtn = document.getElementById("allBtn") as HTMLButtonElement;

let tab: chrome.tabs.Tab | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showToast(text: string, err = false) {
  toast.textContent = text;
  toast.classList.toggle("err", err);
  toast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function setBusy(btn: HTMLButtonElement, busy: boolean) {
  btn.classList.toggle("loading", busy);
  btn.disabled = busy;
}

function fmtTime(ms: number) {
  const diff = (Date.now() - ms) / 1000;
  if (diff < 60) return `${Math.round(diff)}s ago`;
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  const days = Math.round(diff / 86400);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

async function init() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!t?.url || !/^https?:/.test(t.url)) {
    titleEl.textContent = "can't archive this page";
    hostEl.textContent = t?.url ?? "";
    waybackBtn.disabled = archiveTodayBtn.disabled = localBtn.disabled = allBtn.disabled = true;
    return;
  }

  tab = t;
  titleEl.textContent = t.title ?? t.url;
  try {
    hostEl.textContent = new URL(t.url).host;
  } catch {
    hostEl.textContent = t.url;
  }
  if (t.favIconUrl) faviconEl.style.backgroundImage = `url("${t.favIconUrl}")`;

  waybackBtn.onclick = () => runOne("wayback", waybackBtn);
  archiveTodayBtn.onclick = () => runOne("archiveToday", archiveTodayBtn);
  localBtn.onclick = () => runOne("local", localBtn);
  allBtn.onclick = runAll;
  clearBtn.onclick = async () => {
    await chrome.runtime.sendMessage({ type: "clearHistory" });
    await refreshHistory();
    showToast("history cleared");
  };

  await refreshHistory();
}

async function grabHtml() {
  if (!tab?.id) return undefined;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const doctype = document.doctype
          ? `<!DOCTYPE ${document.doctype.name}>`
          : "<!DOCTYPE html>";
        const root = document.documentElement.cloneNode(true) as HTMLElement;
        const head = root.querySelector("head");
        if (head) {
          for (const old of head.querySelectorAll("base")) old.remove();
          const base = document.createElement("base");
          base.href = location.href;
          head.prepend(base);
          const meta = document.createElement("meta");
          meta.setAttribute("charset", "utf-8");
          head.prepend(meta);
          const note = document.createElement("meta");
          note.setAttribute("name", "archive-quick");
          note.setAttribute("content", `saved ${new Date().toISOString()} from ${location.href}`);
          head.appendChild(note);
        }
        for (const s of root.querySelectorAll("script")) s.remove();
        return `${doctype}\n${root.outerHTML}`;
      },
    });
    return res?.result;
  } catch {
    return undefined;
  }
}

async function runOne(target: Target, btn: HTMLButtonElement) {
  if (!tab?.url) return;
  setBusy(btn, true);
  try {
    const html = target === "local" ? await grabHtml() : undefined;
    const res = await chrome.runtime.sendMessage({
      type: "archive",
      url: tab.url,
      targets: {
        wayback: target === "wayback",
        archiveToday: target === "archiveToday",
        local: target === "local",
      },
      html,
      title: tab.title,
    });
    if (!res?.ok) throw new Error(res?.error || "failed");
    showToast("archived");
    await refreshHistory();
  } catch (e: any) {
    showToast(e?.message || "failed", true);
  } finally {
    setBusy(btn, false);
  }
}

async function runAll() {
  if (!tab?.url) return;
  setBusy(allBtn, true);
  try {
    const html = await grabHtml();
    const res = await chrome.runtime.sendMessage({
      type: "archive",
      url: tab.url,
      targets: { wayback: true, archiveToday: true, local: true },
      html,
      title: tab.title,
    });
    if (!res?.ok) throw new Error(res?.error || "failed");
    showToast("archived everywhere");
    await refreshHistory();
  } catch (e: any) {
    showToast(e?.message || "failed", true);
  } finally {
    setBusy(allBtn, false);
  }
}

async function refreshHistory() {
  if (!tab?.url) return;
  const res = await chrome.runtime.sendMessage({ type: "history", url: tab.url });
  const records = (res?.history ?? []) as ArchiveRow[];

  listEl.innerHTML = "";
  if (records.length === 0) {
    emptyEl.style.display = "block";
    return;
  }
  emptyEl.style.display = "none";

  for (const rec of records) {
    const li = document.createElement("li");

    const row1 = document.createElement("div");
    row1.className = "row1";
    row1.innerHTML = `<span>${fmtTime(rec.at)}</span><span>${new Date(rec.at).toLocaleString()}</span>`;
    li.appendChild(row1);

    const row2 = document.createElement("div");
    row2.className = "row2";
    if (rec.wayback) row2.appendChild(mkLink(rec.wayback, "wayback"));
    if (rec.archiveToday) row2.appendChild(mkLink(rec.archiveToday, "archive.today"));
    if (rec.localFile) {
      const tag = document.createElement("span");
      tag.textContent = `local: ${rec.localFile.replace(/^archive-quick\//, "")}`;
      tag.style.cssText =
        "font-size:11px;color:var(--muted);padding:3px 7px;border:1px solid var(--border);border-radius:5px;";
      row2.appendChild(tag);
    }
    if (row2.children.length > 0) li.appendChild(row2);

    listEl.appendChild(li);
  }
}

function mkLink(href: string, label: string) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = label;
  return a;
}

init();
