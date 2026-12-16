#!/usr/bin/env python3
"""Build the combined docs PDF: cover, contents with page numbers, every page in order.

Requires: python3 with `markdown`, `pdftotext` (poppler), and Chrome or Chromium.
Run from the repo root:  python3 docs/build-pdf.py [output.pdf]
"""
import base64
import html
import mimetypes
import os
import re
import subprocess
import sys
import tempfile

import markdown

HERE = os.path.dirname(os.path.abspath(__file__))

# The pack, in reading order.
DOCS = [
    ("README.md", "Overview"),
    ("onboarding/start-here.md", "Start here"),
    ("backend-handover.md", "Backend handover"),
    ("architecture/overview.md", "Architecture"),
    ("architecture/session-engine.md", "The session engine"),
    ("architecture/evaluation-and-guard.md", "Evaluation and the guard"),
    ("architecture/question-libraries.md", "The question bank"),
    ("architecture/frontend.md", "The prototype front end"),
    ("product/scope.md", "Scope"),
    ("stack.md", "Stack, platforms and storage"),
    ("backend-rest.md", "REST reference"),
    ("frontend-guide.md", "Front end guide"),
    ("how-to/run-locally.md", "Run it locally"),
    ("how-to/deploy.md", "Deploy it"),
    ("how-to/edit-questions.md", "Edit questions"),
    ("how-to/connect-the-frontend.md", "Connect the front end"),
    ("how-to/mega-storage.md", "Store interview audio on MEGA"),
    ("reference/errors.md", "Error codes"),
    ("reference/environment.md", "Environment variables"),
    ("reference/routes.md", "Client routes"),
    ("decisions/README.md", "Decision records"),
    ("decisions/0007-hosting-vercel.md", "0007 Hosting on Vercel"),
    ("decisions/0008-storage-neon-postgres.md", "0008 Storage on Neon Postgres"),
    ("decisions/0009-question-bank-source.md", "0009 The question bank source"),
    ("decisions/0010-no-sign-in.md", "0010 No sign-in in this build"),
    ("decisions/0011-object-storage-free-cloud.md", "0011 Interview audio on free cloud storage"),
    ("roadmap.md", "Roadmap"),
    ("product/personas-jtbd.md", "Appendix: personas and jobs to be done"),
    ("product/dropped-ideas.md", "Appendix: dropped ideas"),
    ("login-decision.md", "Appendix: login options"),
    ("storage-options.md", "Appendix: storage options"),
]

CSS = """
@page { size: A4; margin: 18mm 16mm 16mm 16mm; }
body { font-family: "DejaVu Sans", Arial, sans-serif; font-size: 10.2pt; line-height: 1.45; color: #1b1b1b; }
h1, h2, h3 { page-break-after: avoid; break-after: avoid; }
h1 { font-size: 17pt; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 2px solid #1f4b3f; color: #1f4b3f; }
h2 { font-size: 12.5pt; margin: 16px 0 6px; color: #23302c; }
h3 { font-size: 11pt; margin: 12px 0 4px; }
p { margin: 0 0 7px; orphans: 2; widows: 2; }
li { orphans: 2; widows: 2; }
tr { page-break-inside: avoid; }
ul, ol { margin: 0 0 8px 18px; padding: 0; }
li { margin: 0 0 3px; }
code { font-family: "DejaVu Sans Mono", monospace; font-size: 8.8pt; background: #f1f3f2; padding: 1px 3px; border-radius: 2px; }
pre { background: #f6f7f6; border: 1px solid #dfe3e1; border-radius: 3px; padding: 8px 10px; overflow: hidden; page-break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8.4pt; line-height: 1.35; white-space: pre-wrap; }
table { border-collapse: collapse; width: 100%; margin: 6px 0 12px; font-size: 9pt; }
thead { display: table-header-group; }
th, td { border: 1px solid #d8dedb; padding: 4px 6px; text-align: left; vertical-align: top; }
th { background: #eef2f0; font-weight: 600; }
a { color: #1f4b3f; text-decoration: underline; text-decoration-color: #a9c1b7; }
p.verified { font-size: 8.8pt; color: #5d6f68; margin: 0 0 12px; padding-bottom: 7px; border-bottom: 1px solid #eef2f0; }
div.keep { page-break-inside: avoid; break-inside: avoid; }
figure { margin: 10px 0 14px; page-break-inside: avoid; }
figure img { display: block; width: 100%; max-width: 100%; height: auto; border: 1px solid #dfe3e1; border-radius: 3px; }
figcaption { font-size: 9pt; color: #46524d; margin-top: 5px; line-height: 1.4; }
a.dead { color: inherit; text-decoration: none; }
.section { page-break-before: always; }
.section:first-of-type { page-break-before: avoid; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; }
.cover h1 { border: none; font-size: 30pt; margin: 0; }
.cover .kicker { font-size: 11pt; letter-spacing: 2px; text-transform: uppercase; color: #5d6f68; }
.cover .meta { font-size: 10pt; color: #46524d; }
.toc h1 { border-bottom: 2px solid #1f4b3f; }
.toc table { font-size: 10pt; }
.toc td { border: none; border-bottom: 1px dotted #c9d2ce; padding: 5px 4px; }
.toc td.num { text-align: right; width: 40px; color: #46524d; }
.toc td.sec { width: 26px; color: #8a9994; }
"""


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def inline_images(body, doc_path):
    """Embed every local image as a data URI, so the PDF never depends on a file path."""
    def repl(m):
        src = m.group(1)
        if src.startswith(("http://", "https://", "data:")):
            return m.group(0)
        path = os.path.normpath(os.path.join(HERE, os.path.dirname(doc_path), src))
        mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
        with open(path, "rb") as fh:
            data = base64.b64encode(fh.read()).decode("ascii")
        return 'src="data:%s;base64,%s"' % (mime, data)
    body = re.sub(r'src="([^"]+)"', repl, body)
    # An image paragraph followed by an italic caption becomes one figure, so the two never split.
    body = re.sub(
        r"<p><img ([^>]*)></p>\s*<p><em>(.*?)</em></p>",
        r"<figure><img \1><figcaption><em>\2</em></figcaption></figure>",
        body, flags=re.S)
    return body


def keep_footer_with_last_block(body):
    """Wrap the last block and the verification footer in one unbreakable div."""
    marker = '<p class="foot">'
    i = body.rfind(marker)
    if i < 0:
        return body
    closes = [(body.rfind(t, 0, i), t) for t in ("</p>", "</table>", "</ul>", "</ol>", "</pre>")]
    close_pos, close_tag = max(closes)
    if close_pos < 0:
        return body
    tag = close_tag[2:]
    depth = 0
    start = -1
    for m in reversed(list(re.finditer(r"<(/?)%s\b[^>]*>" % tag, body[:close_pos + len(close_tag)]))):
        if m.group(1):
            depth += 1
        else:
            depth -= 1
            if depth == 0:
                start = m.start()
                break
    if start < 0:
        return body
    head, tail = body[:start], body[start:]
    if not tail.rstrip().endswith("</p>"):
        return body
    return head + '<div class="keep">' + tail + "</div>"


def rewrite_links(body, doc_path, included):
    def repl(m):
        target = m.group(1)
        if target.startswith("#") or target.startswith("http"):
            return m.group(0)
        path, _, frag = target.partition("#")
        resolved = os.path.normpath(os.path.join(os.path.dirname(doc_path), path))
        if resolved in included:
            return 'href="#%s"' % included[resolved]
        return 'class="dead"'
    return re.sub(r'href="([^"]+)"', repl, body)


def build_html(pages, page_numbers=None, title="ProManAI backend"):
    parts = [f"<html><head><meta charset='utf-8'><style>{CSS}</style></head><body>"]
    parts.append(
        "<div class='cover'><div><div class='kicker'>ProManAI</div>"
        "<h1>Backend: architecture, decisions and how to run it</h1></div>"
        "<div class='meta'><p>AI mock interviewer for PM and APM candidates.</p>"
        "<p>The backend service as it stands: its routes, its Postgres store, its question bank in Google Sheets,"
        " its session rules, its output guard, its report and plan, its storage and its environment variables.</p>"
        "<p>Version 2.0 &middot; 16 December 2026 &middot; Team 1 - ProManAI</p>"
        "<p>Checked against commit 36d2a2d on branch Features, and against the deployed preview.</p></div></div>"
    )
    rows = []
    for i, page in enumerate(pages, 1):
        number = (page_numbers or {}).get(page["path"], "")
        rows.append(
            "<tr><td class='sec'>%d</td><td><a href='#%s'>%s</a></td><td class='num'>%s</td></tr>"
            % (i, page["slug"], html.escape(page["title"]), number)
        )
    parts.append("<div class='section toc'><h1>Contents</h1><table>%s</table></div>" % "".join(rows))
    for page in pages:
        meta = "<p class='verified'>%s</p>" % html.escape(page["verified"]) if page.get("verified") else ""
        parts.append(
            "<div class='section'><h1 id='%s'>%s</h1>%s%s</div>"
            % (page["slug"], html.escape(page["title"]), meta, page["body"])
        )
    parts.append("</body></html>")
    return "".join(parts)


def render(html_text, out_pdf, workdir):
    src = os.path.join(workdir, "pack.html")
    with open(src, "w", encoding="utf-8") as fh:
        fh.write(html_text)
    chrome = next((c for c in ("google-chrome", "chromium", "chromium-browser") if subprocess.call(["which", c], stdout=subprocess.DEVNULL) == 0), None)
    if not chrome:
        raise SystemExit("Chrome or Chromium is required to render the PDF.")
    subprocess.run(
        [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer",
         "--generate-pdf-document-outline", f"--print-to-pdf={out_pdf}", "--virtual-time-budget=4000",
         "file://" + src],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def page_of_each_section(pdf, pages):
    """Find the page each section starts on. Searched forward only, because the same words can
    appear as a heading inside an earlier page and sections are always in order."""
    text = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True, check=True).stdout
    chunks = text.split("\f")
    found = {}
    cursor = 0
    for page in pages:
        needle = page["title"]
        for index in range(cursor, len(chunks)):
            lines = [l.strip() for l in chunks[index].splitlines()]
            if needle in lines:          # the heading sits on its own line
                found[page["path"]] = index + 1
                cursor = index
                break
    return found


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "ProManAI-backend-docs.pdf")
    included = {}
    pages = []
    for i, (rel, title) in enumerate(DOCS, 1):
        path = os.path.join(HERE, rel)
        slug = "doc-%02d" % i
        included[rel] = slug
        pages.append({"path": rel, "title": title, "slug": slug, "source": path})
    for page in pages:
        raw = open(page["source"], encoding="utf-8").read()
        verified = re.search(r"^_Last verified:(.*?)_$", raw, flags=re.M)
        page["verified"] = ("Last verified:" + verified.group(1)).strip() if verified else ""
        raw = re.sub(r"^_Last verified:.*?_[ \t]*$\n?", "", raw, flags=re.M)
        body = markdown.markdown(raw, extensions=["tables", "fenced_code", "sane_lists"])
        body = inline_images(body, page["path"])
        # The verification footer keeps the section's last block company, so it is never alone on a page.
        body = re.sub(r"<p><em>(Last verified:[^<]*)</em></p>", "", body)
        body = rewrite_links(body, page["path"], included)
        # The page's own H1 is rendered by the wrapper, so drop it from the body.
        body = re.sub(r"<h1[^>]*>.*?</h1>", "", body, count=1, flags=re.S)
        page["body"] = body

    with tempfile.TemporaryDirectory() as workdir:
        numbers = {}
        for _ in range(2):
            render(build_html(pages, numbers), out, workdir)
            numbers = page_of_each_section(out, pages)
        render(build_html(pages, numbers), out, workdir)

    size = os.path.getsize(out)
    missing = [p["title"] for p in pages if p["path"] not in numbers]
    print("wrote %s (%d KB, %d sections)" % (out, size // 1024, len(pages)))
    if missing:
        print("no page number found for:", ", ".join(missing))


if __name__ == "__main__":
    main()
