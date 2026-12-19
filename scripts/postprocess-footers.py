#!/usr/bin/env python3
# Post-process footers per docx skill toc.md:
#  - Section 2 (front matter) footer PAGE field -> \* ROMAN
#  - Section 3 (body) footer PAGE field -> \* arabic
#  - Strip empty <w:pgNumType/> from cover section
import zipfile, shutil, re, sys, os

path = "/home/z/my-project/download/SANAD-تقرير-التنفيذ-والأدلة-V2.0.docx"
tmp = path + ".tmp"

with zipfile.ZipFile(path, "r") as zin:
    names = zin.namelist()
    data = {n: zin.read(n) for n in names}

doc = data["word/document.xml"].decode("utf-8")

# 1. Strip empty pgNumType (confuses WPS)
doc = doc.replace("<w:pgNumType/>", "")

# 2. Locate sectPr blocks in order and their footerReference rIds
sect_blocks = re.findall(r"<w:sectPr[^>]*>.*?</w:sectPr>", doc, re.S)
rels = data["word/_rels/document.xml.rels"].decode("utf-8")
rid_to_target = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels))

footer_fmt = {}  # footer filename -> roman|arabic
for idx, block in enumerate(sect_blocks):
    refs = re.findall(r'<w:footerReference[^>]*r:id="([^"]+)"', block)
    for rid in refs:
        target = rid_to_target.get(rid, "")
        fname = "word/" + target.lstrip("/")
        if idx == 1:  # front matter section (2nd sectPr)
            footer_fmt[fname] = "ROMAN"
        elif idx == 2:  # body section (last)
            footer_fmt.setdefault(fname, "arabic")

print("sectPr count:", len(sect_blocks), "| footer mapping:", footer_fmt)

# 3. Patch each footer's PAGE instrText with explicit format switch
for fname, fmt in footer_fmt.items():
    if fname not in data:
        print("WARN missing", fname); continue
    xml = data[fname].decode("utf-8")
    xml2, n = re.subn(
        r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
        rf"\1 PAGE \\* {fmt} \\* MERGEFORMAT \2",
        xml,
    )
    data[fname] = xml2.encode("utf-8")
    print(f"patched {fname} with {fmt} ({n} fields)")

data["word/document.xml"] = doc.encode("utf-8")

with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    for n in names:
        zout.writestr(n, data[n])
shutil.move(tmp, path)
print("post-process done")
