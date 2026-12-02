#!/usr/bin/env python3
"""
build_arabic_pack.py

Converts "Fault Codes.xlsx" (Sheet1: "<CODE> <English name>" | Arabic text)
into src/knowledge/packs/data/arabic-dtc-pack-v1.json, a brand-pack-format
file the existing loader (loadPackFromJson) reads with no schema change.

Rules (every one of them is deliberate):
  * Only rows WITH Arabic text are emitted. English-only rows add nothing:
    the community pack already carries them.
  * Severity is never invented. Every entry is severity=null.
  * brandVerified is copied from the existing community pack's own scope
    classification (generic -> true, manufacturer / unknown -> false).
    A manufacturer-range code is a hint, not a diagnosis.
  * A code that appears twice with different definitions (the B13xx airbag
    block) keeps BOTH, because the same code means different things on
    different makes. It is a hint either way.
  * Arabic text is normalised only for layout: backslash separators become
    " - ", runs of whitespace collapse. Words are never changed.

usage:
  python3 build_arabic_pack.py "Fault Codes.xlsx" \
      src/knowledge/packs/data/dtc-core-pack-v1.json \
      src/knowledge/packs/data/arabic-dtc-pack-v1.json
"""
import json
import re
import sys

import openpyxl

CODE_ROW = re.compile(r"^\s*([PCBU][0-9A-Fa-f]{4})\s*[:\-–]?\s*(.*)$", re.S)
SYSTEM_BY_LETTER = {"P": "powertrain", "C": "chassis", "B": "body", "U": "network"}


def cell(v):
    return "" if v is None else str(v).strip()


def clean_ar(text: str) -> str:
    text = text.replace("\\", " - ")
    # Layout only: a closing bracket glued to the next Arabic word.
    text = re.sub(r"\)(?=[؀-ۿ])", ") ", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"(\s-)+\s*$", "", text).strip()  # trailing separator
    return text


def clean_en(text: str) -> str:
    # The workbook's English column carries a mis-decoded pair of curly
    # quotes ("¡°" and "¡±", e.g. 'Sensor ¡°A¡± Signal'). Restore them.
    text = text.replace("¡°", '"').replace("¡±", '"')
    return re.sub(r"\s+", " ", text).strip()


def main(xlsx_path, community_path, out_path):
    community = json.load(open(community_path, encoding="utf-8"))
    generic_codes = {c["code"] for c in community["codes"] if c.get("scope") == "generic"}

    ws = openpyxl.load_workbook(xlsx_path, data_only=True)["Sheet1"]

    variants = {}  # code -> list[(en, ar)]
    skipped_no_arabic = []
    skipped_not_code = []
    for i, row in enumerate(ws.iter_rows(values_only=True), start=1):
        if i == 1:
            continue  # header
        a, b = cell(row[0]), cell(row[1]) if len(row) > 1 else ""
        if not a and not b:
            continue
        m = CODE_ROW.match(a)
        if not m:
            skipped_not_code.append((i, a))
            continue
        code, en, ar = m.group(1).upper(), clean_en(m.group(2)), clean_ar(b)
        if not ar:
            skipped_no_arabic.append(code)
            continue
        bucket = variants.setdefault(code, [])
        if (en, ar) not in bucket:
            bucket.append((en, ar))

    entries = {}
    conflicts = []
    for code in sorted(variants):
        vs = variants[code]
        ars = []
        ens = []
        for en, ar in vs:
            if ar not in ars:
                ars.append(ar)
            if en and en not in ens:
                ens.append(en)
        if len(ars) > 1 or len(ens) > 1:
            conflicts.append(code)
        ar_text = ars[0] if len(ars) == 1 else (
            ars[0] + " (أو حسب الماركة: " + " / ".join(ars[1:]) + ")"
        )
        entry = {
            "titleAr": ar_text,
            "descriptionAr": ar_text,
            "severity": None,
            "recommendedActionAr": None,
            "system": SYSTEM_BY_LETTER[code[0]],
            "causes": [],
            "reviewStatus": "pending",
            "brandVerified": code in generic_codes,
        }
        if ens:
            entry["descriptionEn"] = (
                ens[0] if len(ens) == 1
                else ens[0] + " (or, by make: " + " / ".join(ens[1:]) + ")"
            )
        entries[code] = entry

    pack = {
        "packId": "automind.arabic-core.v1",
        "scope": "generic",
        "provenance": {
            "source": (
                "AutoMind in-house Arabic text and English names from the "
                "maintainer's 'Fault Codes.xlsx'. Code assignments follow SAE "
                "J2012 for generic-range codes; manufacturer-range codes carry "
                "no brand attribution and are hints only. Severity is NOT "
                "provided. Not reviewed by a qualified technician."
            ),
            "license": "public-standard",
            "revision": "2026.12",
            "verifiedAt": None,
        },
        "entries": entries,
    }

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(pack, f, ensure_ascii=False, indent=1)
        f.write("\n")

    bf = sum(1 for e in entries.values() if e["brandVerified"])
    print(f"entries written ........ {len(entries)}")
    print(f"  brandVerified=true ... {bf}")
    print(f"  brandVerified=false .. {len(entries) - bf}")
    print(f"conflicting variants ... {len(conflicts)} {conflicts}")
    print(f"skipped (no Arabic) .... {len(skipped_no_arabic)}")
    print(f"skipped (not a code) ... {skipped_not_code}")
    return skipped_no_arabic


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
