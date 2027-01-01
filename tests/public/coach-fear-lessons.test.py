"""Read-only printable F.E.A.R. packet contract."""
from html.parser import HTMLParser
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public"
HTML = PUBLIC / "coaches/team/culture.html"
LESSONS = PUBLIC / "coaches/team/lessons"
class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.pdfs = []
        self.h1 = 0
        self.track_count = 0
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "h1":
            self.h1 += 1
        if tag == "details" and a.get("name") == "fear-age":
            self.track_count += 1
        if tag == "a" and a.get("href", "").endswith(".pdf"):
            assert a.get("target") == "_blank"
            assert "noopener" in a.get("rel","").split()
            self.pdfs.append(a["href"])
p = Links()
s = HTML.read_text()
p.feed(s)
expected = {f"/coaches/team/lessons/{age}/{standard}.pdf" for age in ("youth","teen") for standard in ("focus","effort","attitude","respect")}
assert p.h1 == 1 and p.track_count == 2
assert len(p.pdfs) == 8 and set(p.pdfs) == expected
assert set("/"+str(x.relative_to(PUBLIC)) for x in LESSONS.rglob("*.pdf")) == expected
assert "/coaches/team/" in s
for doctrine in ("Life is F.E.A.R.", "Creed · Code · Goal · Mission", "Identity System", "Development Lanes", "Everyone Starts at Zero."):
    assert doctrine in s
assert not re.search(r'<(?:form|input|textarea|iframe)\b', s, re.I)
assert '/coaches/_ui/coach-shell.js?v=4' in s
for path in sorted(expected):
    file = PUBLIC / path.lstrip("/")
    info = subprocess.check_output(["pdfinfo",str(file)],text=True)
    assert re.search(r"^Pages:\s+3$",info,re.M), path
    _,_,_,_,age,standard = path.split("/")
    standard = standard.removesuffix(".pdf").upper()
    for i in range(1,4):
        page = subprocess.check_output(["pdftotext","-f",str(i),"-l",str(i),str(file),"-"],text=True)
        assert age.upper() in page and standard in page and "Coach review:" in page
        assert len(page.strip())>200
print("PASS: 8 links, 24 printable lesson pages, original doctrine and no form writes.")
