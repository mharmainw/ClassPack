// Step 2 of an export: fetch every attached file with the user's Google
// login, put everything in one zip, and save it with a single download.

const PARALLEL = 4;
const MAX_FILE = 300 * 1024 * 1024;   // skip single files above 300 MB
const MAX_TOTAL = 1900 * 1024 * 1024; // plain ZIP tops out at 4 GB; stay well under

const $ = (id) => document.getElementById(id);
const say = (t, err) => { $("msg").textContent = t; $("msg").className = err ? "err" : ""; };
const bar = (f) => ($("fill").style.width = `${Math.round(f * 100)}%`);

const TYPE_EXT = {
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/msword": ".doc",
  "application/vnd.ms-powerpoint": ".ppt",
  "text/plain": ".txt",
  "image/png": ".png",
  "image/jpeg": ".jpg",
};

function nameFromHeaders(res) {
  const cd = res.headers.get("content-disposition") || "";
  const star = cd.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
  if (star) { try { return decodeURIComponent(star[1].trim()); } catch {} }
  const plain = cd.match(/filename\s*=\s*"([^"]+)"/) || cd.match(/filename\s*=\s*([^;]+)/);
  return plain ? plain[1].trim() : "";
}

// First meaningful line of a post, skipping greetings like "Dear Students,".
function postLabel(p) {
  const lines = p.text.split("\n").map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => !/^(dear|hello|hi|hey|assalam|salam|good (morning|afternoon|evening))\b[^.!?]{0,30}[,!.:]?$/i.test(l));
  // Also drop a greeting at the start of a longer line ("Assalamualaikum everyone! Please…").
  const trimmed = (line || "").replace(/^(dear|hello|hi|hey|assalam\w*|salam|good (morning|afternoon|evening))\b[^.!?,:]{0,25}[,!.:]\s*/i, "");
  return trimmed || line || lines[0] || p.author;
}

function row(label) {
  const li = document.createElement("li");
  li.innerHTML = `<span class="s">⏳</span><span class="n"></span><span class="why"></span>`;
  li.querySelector(".n").textContent = label;
  $("list").appendChild(li);
  return (ok, why) => {
    li.querySelector(".s").textContent = ok ? "✅" : "⚠️";
    li.querySelector(".why").textContent = why || "";
  };
}

async function fetchFile(job) {
  const res = await fetch(job.url, { credentials: "include" });
  if (!res.ok) throw new Error(res.status === 404 ? "file not found" : res.status === 403 ? "no access" : `error ${res.status}`);
  const type = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (type === "text/html") throw new Error("Google sent a web page instead (no access, or not signed in)");
  const len = +res.headers.get("content-length") || 0;
  if (len > MAX_FILE) throw new Error(`too large (${Math.round(len / 1048576)} MB)`);
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length > MAX_FILE) throw new Error(`too large (${Math.round(data.length / 1048576)} MB)`);
  let name = nameFromHeaders(res) || job.att.name;
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += job.ext || TYPE_EXT[type] || "";
  return { data, name };
}

async function main() {
  const { job } = await chrome.storage.local.get("job");
  if (!job) { say("Nothing to export. Start from the Classroom Export button on a class.", true); return; }
  const { cw, st } = job;
  const course = clean(cw?.course || st?.course || "Course");
  document.title = `Exporting ${course}`;
  $("course").textContent = course;

  // Work out which attachments are downloadable; each Drive file once.
  const jobs = [];
  const aliases = [];
  const seen = new Map();
  const add = (atts, folder) => {
    for (const a of atts) {
      const d = downloadUrl(a.url, authuserFrom(a.url, job.tabUser));
      if (!d) continue;
      if (seen.has(d.id)) { aliases.push([a.url, d.id]); continue; }
      seen.set(d.id, true);
      jobs.push({ att: a, url: d.url, id: d.id, ext: d.ext, folder });
    }
  };
  if (job.files) {
    cw?.items.forEach((it) => add(it.attachments, `Classwork/${clean(it.topic, 50)}/${clean(it.title, 60)}`));
    st?.posts.forEach((p) => add(p.attachments, `Posts/${clean(p.date || "post", 30)} - ${clean(postLabel(p), 40)}`));
  }

  const files = new Map();   // attachment url -> { ok, path, why }
  const byId = new Map();    // drive id -> same
  const entries = [];        // zip entries
  const used = new Set();
  let total = 0, done = 0;

  const uniquePath = (p) => {
    if (!used.has(p.toLowerCase())) { used.add(p.toLowerCase()); return p; }
    const m = p.match(/^(.*?)(\.[^./]*)?$/);
    for (let i = 2; ; i++) {
      const q = `${m[1]} (${i})${m[2] || ""}`;
      if (!used.has(q.toLowerCase())) { used.add(q.toLowerCase()); return q; }
    }
  };

  const queue = [...jobs];
  const worker = async () => {
    for (let j; (j = queue.shift()); ) {
      const mark = row(j.att.name);
      let res;
      try {
        const { data, name } = await fetchFile(j);
        if (total + data.length > MAX_TOTAL) throw new Error("zip is full (about 1.9 GB)");
        total += data.length;
        const path = uniquePath(`${j.folder}/${clean(name, 120)}`);
        entries.push({ path: `${course}/${path}`, data });
        res = { ok: true, path };
        mark(true, `${(data.length / 1048576).toFixed(1)} MB`);
      } catch (e) {
        res = { ok: false, why: e.message || String(e) };
        mark(false, res.why);
      }
      files.set(j.att.url, res);
      byId.set(j.id, res);
      done++;
      bar(done / jobs.length);
      say(`Downloading files: ${done} of ${jobs.length}`);
    }
  };
  say(jobs.length ? `Downloading files: 0 of ${jobs.length}` : "No files to download.");
  await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));
  for (const [url, id] of aliases) files.set(url, byId.get(id));

  // Text files go first in the zip.
  const enc = new TextEncoder();
  const text = [[`${course}/README.md`, readme(course, cw, st, files)]];
  if (cw) text.push([`${course}/classwork.md`, classworkMd(cw, files)]);
  if (st) text.push([`${course}/posts.md`, postsMd(st, files)]);
  entries.unshift(...text.map(([path, s]) => ({ path, data: enc.encode(s) })));

  say("Packing the zip…");
  const blob = makeZip(entries);
  const url = URL.createObjectURL(blob);
  const save = () => chrome.downloads.download({
    url,
    filename: `Classroom Export/${course}.zip`,
    saveAs: false,
    conflictAction: "uniquify",
  });
  let id = await save();

  const failed = [...files.values()].filter((f) => f && !f.ok).length;
  const ok = jobs.length - [...byId.values()].filter((f) => !f.ok).length;
  bar(1);
  say(
    `Done. Saved ${course}.zip (${(blob.size / 1048576).toFixed(1)} MB) to Downloads/Classroom Export: ` +
    `${cw ? cw.items.length + " classwork items, " : ""}${st ? st.posts.length + " posts, " : ""}${ok} files` +
    (failed ? `. ${failed} attachment(s) couldn't be downloaded; they're marked ⚠️ below and listed with links in the .md files.` : ".")
  );
  document.title = `Done: ${course}`;
  $("actions").style.display = "flex";
  $("show").onclick = () => chrome.downloads.show(id);
  $("again").onclick = async () => { id = await save(); };
  await chrome.storage.local.remove("job");
  chrome.storage.local.set({ status: { running: false, done: true, msg: `Done: ${course}.zip saved to Downloads/Classroom Export.`, at: Date.now() } });
}

main().catch((e) => say(`Something went wrong: ${e.message || e}`, true));
