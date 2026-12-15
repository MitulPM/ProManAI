#!/usr/bin/env python3
"""Build the combined docs PDF: cover, contents with page numbers, every page in order.

Requires: python3 with `markdown`, `pdftotext` (poppler), and Chrome or Chromium.
Run from the repo root:  python3 docs/build-pdf.py [output.pdf]
"""
import html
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
h1 { font-size: 17pt; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 2px solid #1f4b3f; color: #1f4b3f; }
h2 { font-size: 12.5pt; margin: 16px 0 6px; color: #23302c; }
h3 { font-size: 11pt; margin: 12px 0 4px; }
p { margin: 0 0 7px; }
ul, ol { margin: 0 0 8px 18px; padding: 0; }
li { margin: 0 0 3px; }
code { font-family: "DejaVu Sans Mono", monospace; font-size: 8.8pt; background: #f1f3f2; padding: 1px 3px; border-radius: 2px; }
pre { background: #f6f7f6; border: 1px solid #dfe3e1; border-radius: 3px; padding: 8px 10px; overflow: hidden; page-break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8.4pt; line-height: 1.35; white-space: pre-wrap; }
table { border-collapse: collapse; width: 100%; margin: 6px 0 12px; font-size: 9pt; page-break-inside: avoid; }
th, td { border: 1px solid #d8dedb; padding: 4px 6px; text-align: left; vertical-align: top; }
th { background: #eef2f0; font-weight: 600; }
a { color: #1f4b3f; text-decoration: underline; text-decoration-color: #a9c1b7; }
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
        "<p>The backend service, its question bank, its evaluation pipeline and the guide for the front end.</p>"
        "<p>Version 1.0 &middot; 14 December 2026 &middot; Team 1 - ProManAI</p></div></div>"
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
        parts.append(
            "<div class='section'><h1 id='%s'>%s</h1>%s</div>" % (page["slug"], html.escape(page["title"]), page["body"])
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
        body = markdown.markdown(raw, extensions=["tables", "fenced_code", "sane_lists"])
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
