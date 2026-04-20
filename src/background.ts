export {};

type Rec = {
  url: string;
  at: number;
  wayback?: string;
  archiveToday?: string;
  localFile?: string;
};

type Targets = { wayback: boolean; archiveToday: boolean; local: boolean };

chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  (async () => {
    try {
      if (msg?.type === "archive") {
        const rec = await archive(msg.url, msg.targets, msg.html, msg.title);
        reply({ ok: true, result: rec });
      } else if (msg?.type === "history") {
        const h = await loadHistory();
        reply({ history: h[msg.url] ?? [] });
      } else if (msg?.type === "clearHistory") {
        await chrome.storage.local.set({ history: {} });
        reply({ ok: true });
      }
    } catch (e: any) {
      reply({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true;
});

async function loadHistory(): Promise<Record<string, Rec[]>> {
  const { history } = await chrome.storage.local.get("history");
  return history || {};
}

async function pushRecord(url: string, rec: Partial<Rec>) {
  const h = await loadHistory();
  const list = h[url] || [];
  list.unshift({ url, at: Date.now(), ...rec });
  h[url] = list.slice(0, 30);
  await chrome.storage.local.set({ history: h });
}

async function archive(url: string, targets: Targets, html?: string, title?: string): Promise<Rec> {
  const rec: Rec = { url, at: Date.now() };

  if (targets.wayback) {
    try {
      const r = await fetch(`https://web.archive.org/save/${encodeURIComponent(url)}`, {
        redirect: "follow",
      });
      rec.wayback = r.url || `https://web.archive.org/web/*/${url}`;
    } catch {}
  }

  if (targets.archiveToday) {
    try {
      const fd = new FormData();
      fd.set("url", url);
      const r = await fetch("https://archive.ph/submit/", {
        method: "POST",
        body: fd,
        redirect: "follow",
      });
      rec.archiveToday = r.url?.includes("archive.ph") ? r.url : `https://archive.ph/${url}`;
    } catch {}
  }

  if (targets.local && html) {
    rec.localFile = await saveLocal(html, title);
  }

  await pushRecord(url, rec);
  return rec;
}

async function saveLocal(html: string, title?: string): Promise<string> {
  const slug = (title || "page").replace(/[^a-z0-9-]/gi, "_").slice(0, 60);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `archive-quick/${stamp}__${slug}.html`;

  const blob = new Blob([html], { type: "text/html" });
  const dataUrl = await blobToDataUrl(blob);

  const id = await chrome.downloads.download({ url: dataUrl, filename, saveAs: false });
  await waitForDownload(id);
  return filename;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function waitForDownload(id: number): Promise<void> {
  return new Promise((resolve) => {
    const poll = () =>
      chrome.downloads.search({ id }, (r) => {
        const state = r[0]?.state;
        if (state === "complete" || state === "interrupted") resolve();
        else setTimeout(poll, 200);
      });
    poll();
  });
}
