// Injected into a Classroom tab. Defines window.__ccCollect(kind), which reads
// the Classwork page ("classwork") or the Stream page ("stream") and returns
// plain data. Classroom's CSS class names are obfuscated and change, so this
// leans on data-* attributes, jsname, aria-labels and hrefs instead.

(() => {
  if (window.__ccCollect) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const BLOCK = new Set(["DIV", "P", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "TR", "BLOCKQUOTE", "PRE"]);

  // Text with line breaks kept (textContent loses <br> and block breaks).
  function toText(node) {
    let out = "";
    const walk = (n) => {
      if (n.nodeType === Node.TEXT_NODE) { out += n.nodeValue; return; }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      if (n.tagName === "BR") { out += "\n"; return; }
      if (n.tagName === "A") {
        const href = n.getAttribute("href") || "";
        const t = n.textContent.trim();
        out += href.startsWith("http") && t !== href ? `${t} (${href})` : t;
        return;
      }
      const block = BLOCK.has(n.tagName);
      if (block) out += "\n";
      n.childNodes.forEach(walk);
      if (block) out += "\n";
    };
    walk(node);
    return out.replace(/[ \t ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  // Attachments: anchors whose aria-label starts with "Attachment:".
  function attachments(root) {
    const seen = new Map();
    for (const a of root.querySelectorAll('a[aria-label^="Attachment"]')) {
      const url = a.href;
      const label = a.getAttribute("aria-label").replace(/^Attachment:\s*/, "");
      const m = label.match(/^([^:]+):\s*(.*)$/);
      let kind = m ? m[1].trim() : "";
      let name = m ? m[2].trim() : label;
      const title = a.getAttribute("title");
      if (/^Link to /i.test(label)) { kind = "Link"; name = title && title !== "Link" ? title : url; }
      else if (title && (!name || /^(Drive file|Unknown)$/i.test(name))) name = title;
      const prev = seen.get(url);
      if (!prev || (title && prev.name.length < name.length)) seen.set(url, { url, kind, name });
    }
    // Google Docs/Slides/Sheets/Drive files linked inside the text itself
    // (not as attachments). Skips cards such as "Your work" (your own files).
    const FILE_LINK = /^https:\/\/(docs\.google\.com\/(document|presentation|spreadsheets)\/d\/|drive\.google\.com\/(file\/d\/|open\?id=))/;
    for (const a of root.querySelectorAll("a[href]")) {
      if (a.closest('[jsname="UYewLd"]') || a.hasAttribute("aria-label")) continue;
      const url = a.href;
      if (!FILE_LINK.test(url) || seen.has(url)) continue;
      const t = a.textContent.trim();
      seen.set(url, { url, kind: "Linked in text", name: t && !t.startsWith("http") ? t : "Linked file" });
    }
    return [...seen.values()];
  }

  // Body text minus attachment cards and the "View material" button.
  function bodyText(el) {
    if (!el) return "";
    const c = el.cloneNode(true);
    c.querySelectorAll('[jsname="UYewLd"], [jsname="QkPyvd"], a[aria-label^="Attachment"], a[href*="/details"]')
      .forEach((x) => x.remove());
    // Assignment bodies start with a "Posted <date>" line plus your submission
    // status ("Missing", "Turned in"...). Drop that small block.
    for (const s of c.querySelectorAll("span")) {
      // "Posted Sep 24", "Posted Sep 13, 2024 (Edited Nov 14, 2024)", "Edited 10:30 AM"…
      if (s.children.length || !/^(Posted|Edited)\s+(\w{3,9}\.?\s+\d{1,2}\b|\d{1,2}:\d{2})/.test(s.textContent.trim())) continue;
      let n = s;
      while (n.parentElement && n.parentElement !== c && n.parentElement.children.length === 1) n = n.parentElement;
      const p = n.parentElement;
      if (p && p !== c && [...p.children].every((k) => k.textContent.trim().length < 80)) p.remove();
      else n.remove();
      break;
    }
    return toText(c)
      .split("\n")
      .filter((l) => !/^(View (material|instructions|question|assignment)|Add comment|Add class comment|No class comments|\d+ class comments?)$/i.test(l.trim()))
      .join("\n")
      .trim();
  }

  // Topics with many items hide the older ones behind a "View more" button.
  // Clicks every visible one (each at most 3 times, in case one does nothing);
  // returns how many it clicked.
  const clicks = new WeakMap();
  function clickViewMore() {
    const btns = [...document.querySelectorAll('button[aria-label^="View more"], [jsname="t6Kl7b"]')]
      .filter((b) => b.getClientRects().length && !b.disabled && (clicks.get(b) || 0) < 3 &&
        /view more/i.test(b.getAttribute("aria-label") || b.textContent));
    btns.forEach((b) => { clicks.set(b, (clicks.get(b) || 0) + 1); b.scrollIntoView({ block: "center" }); b.click(); });
    return btns.length;
  }

  // Sections and older posts load as you scroll or click "View more". Keep
  // going until the number of items stops growing, no spinner is left and
  // there is no "View more" button left to click.
  async function loadAll(selector, label, progress) {
    for (let i = 0; i < 60 && !document.querySelector(selector); i++) await sleep(250);
    let last = -1, stable = 0;
    for (let round = 0; round < 300 && stable < 3; round++) {
      window.scrollTo(0, document.scrollingElement.scrollHeight);
      document.querySelectorAll("[role=main], main").forEach((m) => (m.scrollTop = m.scrollHeight));
      const clicked = clickViewMore();
      await sleep(clicked ? 1500 : 1000);
      const n = document.querySelectorAll(selector).length;
      const busy = document.querySelector('main [role="progressbar"], [role="main"] [role="progressbar"]');
      progress?.(`Loading ${label} (${n} so far)`);
      stable = n === last && !busy && !clicked ? stable + 1 : 0;
      last = n;
    }
    window.scrollTo(0, 0);
  }

  async function collectClasswork(progress) {
    await loadAll("li[data-stream-item-id]", "classwork", progress);
    const course = document.title.replace(/^Classwork for\s*/i, "").replace(/\s*-\s*Classroom$/i, "").trim();
    const lis = [...document.querySelectorAll("li[data-stream-item-id]")];
    const headOf = (li) => li.querySelector('[jsname="tdoU3e"]') || li.firstElementChild;
    const bodyOf = (li) => li.querySelector('[jsname="xILaRb"]');
    // Details load only after an item is opened, and attachments arrive
    // seconds after the text. Open everything first, then wait for the page to
    // settle, then read.
    for (let i = 0; i < lis.length; i++) {
      const li = lis[i];
      if ((bodyOf(li)?.textContent || "").trim()) continue;
      progress?.(`Opening classwork item ${i + 1} of ${lis.length}`);
      li.scrollIntoView({ block: "center" });
      headOf(li)?.click();
      await sleep(300);
    }
    let size = -1, still = 0;
    for (let t = 0; t < 120 && still < 6; t++) {
      await sleep(500);
      const empty = lis.filter((li) => !(bodyOf(li)?.textContent || "").trim()).length;
      const s = lis.reduce((n, li) => n + (bodyOf(li)?.innerHTML.length || 0), 0);
      still = s === size && !empty ? still + 1 : 0;
      size = s;
      progress?.(`Waiting for attachments to load${empty ? ` (${empty} items left)` : ""}`);
    }
    const items = [];
    for (const li of lis) {
      const head = headOf(li);
      const bodyEl = () => bodyOf(li);
      const lines = (head?.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const labelled = [...(head?.querySelectorAll("[aria-label]") || [])]
        .map((e) => e.getAttribute("aria-label"))
        .find((l) => l && !/options/i.test(l));
      const topicBox = li.closest("[data-topic-id]");
      const topic = topicBox?.querySelector("h2")?.textContent.trim() || "No topic";
      const detail = li.querySelector('a[href*="/details"]');
      items.push({
        id: li.dataset.streamItemId,
        type: lines[0] || "Item",
        title: labelled || lines[2] || lines[1] || "Untitled",
        date: lines.find((l) => /^(Due|Posted|Edited|No due date)/i.test(l)) || "",
        topic,
        description: bodyText(bodyEl()),
        attachments: bodyEl() ? attachments(bodyEl()) : [],
        link: detail ? detail.href : "",
      });
    }
    return { course, items };
  }

  async function collectStream(progress) {
    await loadAll("[data-stream-item-id]", "posts", progress);
    const course = document.title.replace(/\s*-\s*Classroom$/i, "").trim();
    const roots = [...document.querySelectorAll("[data-stream-item-id]")]
      .filter((e) => !e.parentElement.closest("[data-stream-item-id]"));
    const posts = [];
    for (const root of roots) {
      const h2 = [...root.querySelectorAll("h2")].find((h) => /^Post by /i.test(h.textContent.trim()));
      if (!h2) continue; // "Material posted" notices: already covered by Classwork.
      // root > box (the post; its sibling is the comments) > header (has the
      // "Post by" heading and date), followed by the body (text + attachments).
      let box = h2;
      while (box.parentElement !== root) box = box.parentElement;
      let header = h2;
      while (header.parentElement !== box) header = header.parentElement;
      const date = [...header.querySelectorAll("span")]
        .filter((s) => !s.children.length)
        .map((s) => s.textContent.trim())
        .find((t) => /^(Created|Edited|Posted)\s/i.test(t)) || "";
      const body = document.createElement("div");
      for (let n = header.nextElementSibling; n; n = n.nextElementSibling) body.appendChild(n.cloneNode(true));
      posts.push({
        id: root.dataset.streamItemId,
        author: h2.textContent.trim().replace(/^Post by\s*/i, ""),
        date: date.replace(/^Created\s*/i, ""),
        text: bodyText(body),
        attachments: attachments(body),
      });
    }
    return { course, posts };
  }

  // A small banner on the page, so it's clear what the tab is doing.
  function banner() {
    let b = document.getElementById("cc-export-banner");
    if (!b) {
      b = document.createElement("div");
      b.id = "cc-export-banner";
      b.style.cssText =
        "position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);" +
        "display:flex;align-items:center;gap:10px;padding:10px 16px;border-radius:999px;" +
        "background:#0b8043;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);";
      const icon = document.createElement("img");
      icon.src = chrome.runtime.getURL("icons/icon32.png");
      icon.style.cssText = "width:20px;height:20px";
      const text = document.createElement("span");
      b.append(icon, text);
      document.body.appendChild(b);
    }
    return b.lastChild;
  }

  window.__ccCollect = async (kind) => {
    const progress = (msg) => {
      try { banner().textContent = `Classroom Export: ${msg}. Please keep this tab open.`; } catch {}
      try { chrome.runtime.sendMessage({ type: "progress", msg }).catch(() => {}); } catch {}
    };
    try {
      progress(kind === "stream" ? "Reading posts" : "Reading classwork");
      return kind === "stream" ? await collectStream(progress) : await collectClasswork(progress);
    } catch (e) {
      return { error: String(e && e.stack || e) };
    } finally {
      document.getElementById("cc-export-banner")?.remove();
    }
  };
})();
