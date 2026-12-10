// Step 1 of an export: read the class's Classwork and Stream pages in the
// user's tab. Step 2 (export.html) downloads the files and saves one zip.

importScripts("common.js");

let running = false;
const status = (s) => chrome.storage.local.set({ status: { ...s, at: Date.now() } });
const log = (msg) => status({ running: true, msg });

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m.type === "progress") log(m.msg);
  if (m.type === "start") {
    if (running) reply({ ok: false, error: "An export is already running." });
    else {
      reply({ ok: true });
      run(m.tabId, m.opts).catch((e) => status({ running: false, error: String((e && e.message) || e) }));
    }
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Waits for the tab to finish loading a URL.
async function openInTab(tabId, url) {
  const loaded = new Promise((resolve) => {
    const done = (id, info) => {
      if (id === tabId && info.status === "complete") { chrome.tabs.onUpdated.removeListener(done); resolve(); }
    };
    chrome.tabs.onUpdated.addListener(done);
    setTimeout(() => { chrome.tabs.onUpdated.removeListener(done); resolve(); }, 30000);
  });
  await chrome.tabs.update(tabId, { url });
  await loaded;
  await sleep(1500);
}

async function collect(tabId, kind) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["collect.js"] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (k) => window.__ccCollect(k),
    args: [kind],
  });
  if (!result || result.error) throw new Error(`Could not read the ${kind} page: ${result?.error || "no result"}`);
  return result;
}

async function run(tabId, opts) {
  running = true;
  // Chrome stops idle service workers after ~30s; keep this one alive.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  try {
    const tab = await chrome.tabs.get(tabId);
    const courseId = courseIdFrom(tab.url);
    if (!courseId) throw new Error("Open a class in Google Classroom first (its Stream or Classwork page).");
    const prefix = (new URL(tab.url).pathname.match(/^\/u\/\d+/) || [""])[0];
    const base = `https://classroom.google.com${prefix}`;

    let cw = null, st = null;
    if (opts.lectures || opts.assignments) {
      log("Reading Classwork…");
      await openInTab(tabId, `${base}/w/${courseId}/t/all`);
      cw = await collect(tabId, "classwork");
      // Materials are lectures; everything else (assignments, quizzes,
      // questions) counts as assignments. Drop whichever wasn't ticked.
      cw.items = cw.items.filter((it) => (/material/i.test(it.type) ? opts.lectures : opts.assignments));
    }
    if (opts.posts) {
      log("Reading Stream posts…");
      await openInTab(tabId, `${base}/c/${courseId}`);
      st = await collect(tabId, "stream");
    }

    // Hand over to the export page, which fetches the files and saves the zip.
    const job = { cw, st, files: opts.files, tabUser: authuserFrom(tab.url), sourceTab: tabId, at: Date.now() };
    await chrome.storage.local.set({ job });
    status({ running: false, msg: "Class read. Building your zip in the Classroom Export tab…" });
    await chrome.tabs.create({ url: chrome.runtime.getURL("export.html"), index: tab.index + 1 });
  } finally {
    clearInterval(keepAlive);
    running = false;
  }
}
