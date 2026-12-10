// Helpers shared by background.js and export.js.

// Windows-safe file/folder name.
function clean(s, max = 80) {
  let t = String(s || "").replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim();
  t = t.slice(0, max).replace(/[. ]+$/, "");
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t)) t = "_" + t;
  return t || "untitled";
}

function courseIdFrom(url) {
  const m = new URL(url).pathname.match(/^(?:\/u\/\d+)?\/(?:c|w|r)\/([^/]+)/);
  return m ? m[1] : null;
}

// Which signed-in Google account to use (matters if you have several).
function authuserFrom(url, fallback = "0") {
  const u = new URL(url);
  return u.searchParams.get("authuser") || (u.pathname.match(/^\/u\/(\d+)\//) || [])[1] || fallback;
}

// Turns an attachment link into a direct download URL, or null for things
// that are links only (YouTube, Forms, websites, folders).
function downloadUrl(href, authuser) {
  let u;
  try { u = new URL(href); } catch { return null; }
  const au = `authuser=${authuser}`;
  if (u.hostname === "drive.google.com") {
    if (u.pathname.includes("/folders/")) return null;
    const id = u.searchParams.get("id") || (u.pathname.match(/\/file\/d\/([^/]+)/) || [])[1];
    return id ? { id, ext: "", url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t&${au}` } : null;
  }
  if (u.hostname === "docs.google.com") {
    const m = u.pathname.match(/^\/(document|presentation|spreadsheets)\/d\/([^/]+)/);
    if (!m) return null; // Forms, drawings, etc.
    const [, kind, id] = m;
    if (kind === "document") return { id, ext: ".pdf", url: `https://docs.google.com/document/d/${id}/export?format=pdf&${au}` };
    if (kind === "presentation") return { id, ext: ".pdf", url: `https://docs.google.com/presentation/d/${id}/export/pdf?${au}` };
    return { id, ext: ".xlsx", url: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx&${au}` };
  }
  return null;
}

// Which popup checkbox a classwork item belongs to. Anything in a topic named
// like "Books" / "Textbook" is a book, anything in an "Assignments" topic is an
// assignment; other materials are lectures; the rest (assignments, quizzes,
// questions) are assignments.
function classworkKind(it) {
  if (/\b(text)?books?\b/i.test(it.topic || "")) return "books";
  if (/\bassignments?\b/i.test(it.topic || "")) return "assignments";
  return /material/i.test(it.type || "") ? "lectures" : "assignments";
}

// ---------- markdown ----------

function attachmentLines(atts, files) {
  return atts.map((a) => {
    const f = files.get(a.url);
    if (f?.ok) return `- 📎 ${a.name} → \`${f.path}\``;
    if (f && !f.ok) return `- 📎 ${a.name} (${a.kind}) — not downloaded (${f.why}): ${a.url}`;
    return `- 🔗 ${a.name}${a.kind ? ` (${a.kind})` : ""}: ${a.url}`;
  });
}

function classworkMd(cw, files) {
  const out = [`# ${cw.course} — Classwork`, "", `Exported ${new Date().toLocaleString()}. ${cw.items.length} items.`, ""];
  const topics = [...new Set(cw.items.map((i) => i.topic))];
  for (const t of topics) {
    out.push(`## ${t}`, "");
    for (const it of cw.items.filter((i) => i.topic === t)) {
      out.push(`### ${it.title}`, "", `*${it.type}${it.date ? " · " + it.date : ""}*`, "");
      if (it.description) out.push(it.description, "");
      if (it.attachments.length) out.push("Attachments:", ...attachmentLines(it.attachments, files), "");
      if (it.link) out.push(`[Open in Classroom](${it.link})`, "");
    }
  }
  return out.join("\n");
}

function postsMd(st, files) {
  const out = [`# ${st.course} — Stream posts (announcements)`, "", `Exported ${new Date().toLocaleString()}. ${st.posts.length} posts, newest first.`, ""];
  for (const p of st.posts) {
    out.push(`## ${p.date || "Undated"} — ${p.author}`, "");
    if (p.text) out.push(p.text, "");
    if (p.attachments.length) out.push("Attachments:", ...attachmentLines(p.attachments, files), "");
  }
  return out.join("\n");
}

function readme(course, cw, st, files) {
  const ok = [...files.values()].filter((f) => f.ok).length;
  const failed = [...files.values()].filter((f) => !f.ok);
  return [
    `# ${course}`,
    "",
    "Exported from Google Classroom. Contents:",
    "",
    cw ? "- `classwork.md` — every classwork item (assignments, materials, questions) by topic, with instructions and attachments" : "",
    st ? "- `posts.md` — every announcement from the Stream (syllabus, exam notes, reminders)" : "",
    ok ? `- \`Classwork/\` and \`Posts/\` — ${ok} downloaded files (Google Docs/Slides saved as PDF, Sheets as Excel)` : "",
    "",
    failed.length ? `${failed.length} file(s) could not be downloaded; they are listed with links in the .md files.` : "",
    "",
    "Tip: give an LLM the two .md files first, then the files for the topic you are studying.",
  ].filter((l, i, a) => l || a[i - 1]).join("\n");
}

if (typeof module !== "undefined") {
  module.exports = { clean, courseIdFrom, authuserFrom, downloadUrl, classworkKind, classworkMd, postsMd, readme };
}
