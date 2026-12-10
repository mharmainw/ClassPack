const $ = (id) => document.getElementById(id);

function show(s) {
  if (!s) return;
  $("status").textContent = s.error || s.msg || "";
  $("status").className = s.error ? "err" : s.done ? "ok" : "";
  $("go").disabled = !!s.running && Date.now() - s.at < 15 * 60 * 1000;
}

chrome.storage.local.get(["status", "opts"], ({ status, opts }) => {
  show(status);
  // Remember the last choice of checkboxes.
  if (opts) for (const k of ["lectures", "books", "assignments", "posts", "files"]) if (k in opts) $(k).checked = opts[k];
});
chrome.storage.onChanged.addListener((c) => c.status && show(c.status.newValue));

$("go").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url?.startsWith("https://classroom.google.com/")) {
    show({ error: "Open a class in Google Classroom in this tab first." });
    return;
  }
  const opts = {
    lectures: $("lectures").checked,
    books: $("books").checked,
    assignments: $("assignments").checked,
    posts: $("posts").checked,
    files: $("files").checked,
  };
  if (!opts.lectures && !opts.books && !opts.assignments && !opts.posts) {
    show({ error: "Tick at least one of lectures, books, assignments or posts." });
    return;
  }
  chrome.storage.local.set({ opts });
  show({ running: true, at: Date.now(), msg: "Starting… The tab will switch between Classwork and Stream, then a Classroom Export tab opens and saves the zip. You can close this popup." });
  const r = await chrome.runtime.sendMessage({ type: "start", tabId: tab.id, opts });
  if (!r?.ok) show({ error: r?.error || "Could not start." });
};
