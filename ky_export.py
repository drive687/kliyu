#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把跨领域的一条 assistant 回复导出成可下载的 Word / PDF / Excel / CSV。"""

from __future__ import annotations

import csv
import io
import re
from typing import Any, Dict, List, Optional, Tuple
from xml.sax.saxutils import escape as xml_escape


class ExportError(ValueError):
    pass


def clean_markdown(text: str) -> str:
    text = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u200b", "").replace("\ufeff", "")
    # 整条消息被一个 Markdown 围栏包住时拆掉最外层围栏。
    m = re.fullmatch(r"\s*```(?:markdown|md|text)?\s*\n(.*?)\n```\s*", text, re.S | re.I)
    if m:
        text = m.group(1)
    return text.strip()


def strip_inline(text: str) -> str:
    s = str(text or "")
    s = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", s)
    s = re.sub(r"__([^_]+)__", r"\1", s)
    s = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"\1", s)
    s = re.sub(r"~~([^~]+)~~", r"\1", s)
    return s.strip()


def _split_table_row(line: str) -> List[str]:
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [x.strip().replace("\\|", "|") for x in re.split(r"(?<!\\)\|", s)]


def _is_table_separator(line: str) -> bool:
    s = line.strip()
    if "|" not in s:
        return False
    parts = _split_table_row(s)
    return bool(parts) and all(re.fullmatch(r":?-{2,}:?", p.replace(" ", "")) for p in parts)


def _is_block_start(line: str) -> bool:
    s = line.strip()
    return bool(
        not s
        or re.match(r"^#{1,6}\s+", s)
        or s.startswith("```")
        or s.startswith(">")
        or s.startswith("|")
        or re.match(r"^(?:[-*+]|\d{1,3}[.)])\s+", s)
        or re.fullmatch(r"(?:-{3,}|\*{3,}|_{3,})", s)
    )


def parse_blocks(text: str) -> List[Dict[str, Any]]:
    """很克制的一组 Markdown 块：标题 / 段落 / 列表 / 引用 / 表格 / 代码 / 分隔线。"""
    lines = clean_markdown(text).split("\n")
    blocks: List[Dict[str, Any]] = []
    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        s = line.strip()
        if not s:
            i += 1
            continue
        fm = re.match(r"^```\s*([^\s`]*)\s*$", s)
        if fm:
            lang = (fm.group(1) or "").lower()
            i += 1
            buf: List[str] = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            if i < len(lines):
                i += 1
            blocks.append({"type": "code", "lang": lang, "text": "\n".join(buf)})
            continue
        hm = re.match(r"^(#{1,6})\s+(.*)$", s)
        if hm:
            blocks.append({"type": "heading", "level": len(hm.group(1)), "text": hm.group(2).strip()})
            i += 1
            continue
        if re.fullmatch(r"(?:-{3,}|\*{3,}|_{3,})", s):
            blocks.append({"type": "hr"})
            i += 1
            continue
        if s.startswith("|") and i + 1 < len(lines) and _is_table_separator(lines[i + 1]):
            header = _split_table_row(line)
            i += 2
            rows: List[List[str]] = []
            while i < len(lines) and lines[i].strip() and "|" in lines[i]:
                rows.append(_split_table_row(lines[i]))
                i += 1
            blocks.append({"type": "table", "header": header, "rows": rows})
            continue
        if re.match(r"^(?:[-*+]|\d{1,3}[.)])\s+", s):
            ordered = bool(re.match(r"^\d", s))
            items: List[str] = []
            while i < len(lines) and lines[i].strip():
                mm = re.match(r"^\s*(?:[-*+]|\d{1,3}[.)])\s+(.*)$", lines[i])
                if mm:
                    items.append(mm.group(1).strip())
                    i += 1
                elif items and lines[i].startswith(("  ", "\t")):
                    items[-1] += " " + lines[i].strip()
                    i += 1
                else:
                    break
            blocks.append({"type": "list", "ordered": ordered, "items": items})
            continue
        if s.startswith(">"):
            buf = []
            while i < len(lines) and lines[i].lstrip().startswith(">"):
                buf.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            blocks.append({"type": "quote", "text": "\n".join(buf).strip()})
            continue
        # 普通段落：吃掉连续的普通行
        buf = [s]
        i += 1
        while i < len(lines) and lines[i].strip() and not _is_block_start(lines[i]):
            buf.append(lines[i].strip())
            i += 1
        blocks.append({"type": "paragraph", "text": "\n".join(buf)})
    return blocks


def tables_from_blocks(blocks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [b for b in blocks if b.get("type") == "table" and b.get("header")]


def _inline_docx_runs(p: Any, text: str) -> None:
    """给 Word 段落塞 run；粗体 / 行内代码 / 链接标签尽量保留。"""
    from docx.shared import Pt

    token_re = re.compile(r"(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|!?\[[^\]]+\]\([^)]*\))")
    pos = 0
    for m in token_re.finditer(text or ""):
        if m.start() > pos:
            p.add_run(text[pos:m.start()])
        token = m.group(0)
        if token.startswith(("**", "__")) and token.endswith(("**", "__")):
            r = p.add_run(strip_inline(token))
            r.bold = True
        elif token.startswith("`") and token.endswith("`"):
            r = p.add_run(token[1:-1])
            r.font.name = "Consolas"
            r.font.size = Pt(9.5)
        elif token.startswith("!["):
            r = p.add_run(re.sub(r"^!\[|\]\([^)]*\)$", "", token))
        elif token.startswith("["):
            r = p.add_run(re.sub(r"^\[|\]\([^)]*\)$", "", token))
        else:
            p.add_run(token)
        pos = m.end()
    if pos < len(text or ""):
        p.add_run(text[pos:])


def _page_number_footer(section: Any) -> None:
    """页脚居中：第 X 页（Word 域）。"""
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run("第 ")
    fld1 = OxmlElement("w:fldChar")
    fld1.set(qn("w:fldCharType"), "begin")
    run._r.append(fld1)
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    run._r.append(instr)
    fld2 = OxmlElement("w:fldChar")
    fld2.set(qn("w:fldCharType"), "end")
    run._r.append(fld2)
    p.add_run(" 页")


def docx_bytes(text: str, title: str = "") -> bytes:
    try:
        from docx import Document
        from docx.enum.table import WD_TABLE_ALIGNMENT
        from docx.oxml.ns import qn
        from docx.shared import Cm, Pt
    except Exception as e:
        raise ExportError("Word 导出组件没装好：%s" % e)

    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.54)
    sec.bottom_margin = Cm(2.54)
    sec.left_margin = Cm(3.0)
    sec.right_margin = Cm(2.54)
    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(11.5)
    normal.paragraph_format.line_spacing = 1.5
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    for lvl in range(1, 5):
        try:
            st = doc.styles["Heading %d" % lvl]
            st.font.name = "Arial"
            st._element.rPr.rFonts.set(qn("w:eastAsia"), "黑体")
        except Exception:
            pass
    _page_number_footer(sec)
    if title:
        p = doc.add_paragraph()
        p.alignment = 1
        r = p.add_run(title)
        r.bold = True
        r.font.size = Pt(18)
        r.font.name = "Arial"
        r._element.rPr.rFonts.set(qn("w:eastAsia"), "黑体")

    blocks = parse_blocks(text)
    for block in blocks:
        typ = block["type"]
        if typ == "heading":
            level = max(1, min(3, int(block["level"])))
            try:
                doc.add_heading(strip_inline(block["text"]), level)
            except Exception:
                doc.add_paragraph(strip_inline(block["text"]))
        elif typ == "paragraph":
            p = doc.add_paragraph()
            _inline_docx_runs(p, block["text"])
        elif typ == "list":
            for idx, item in enumerate(block["items"], 1):
                prefix = ("%d. " % idx) if block["ordered"] else "• "
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Cm(0.65)
                _inline_docx_runs(p, prefix + item)
        elif typ == "quote":
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.8)
            _inline_docx_runs(p, block["text"])
            for r in p.runs:
                r.italic = True
        elif typ == "code":
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.6)
            r = p.add_run(block["text"])
            r.font.name = "Consolas"
            r.font.size = Pt(9.5)
        elif typ == "table":
            header = block["header"]
            ncols = max(1, max([len(header)] + [len(r) for r in block["rows"]]))
            table = doc.add_table(rows=1, cols=ncols)
            try:
                table.style = "Table Grid"
                table.alignment = WD_TABLE_ALIGNMENT.CENTER
            except Exception:
                pass
            for cidx in range(ncols):
                cell = table.rows[0].cells[cidx]
                cell.text = strip_inline(header[cidx]) if cidx < len(header) else ""
                for r in cell.paragraphs[0].runs:
                    r.bold = True
            for row in block["rows"]:
                cells = table.add_row().cells
                for cidx in range(ncols):
                    cells[cidx].text = strip_inline(row[cidx]) if cidx < len(row) else ""
            doc.add_paragraph("")
        elif typ == "hr":
            doc.add_paragraph("")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _pdf_styles():
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.enums import TA_LEFT

    return {
        "body": ParagraphStyle("Body", fontName="STSong-Light", fontSize=11.5, leading=18,
                               wordWrap="CJK", alignment=TA_LEFT, spaceAfter=5, firstLineIndent=0),
        "quote": ParagraphStyle("Quote", fontName="STSong-Light", fontSize=10.5, leading=17,
                                leftIndent=18, textColor=colors.HexColor("#55584d"), wordWrap="CJK"),
        "code": ParagraphStyle("Code", fontName="STSong-Light", fontSize=9, leading=13,
                               leftIndent=14, backColor=colors.HexColor("#f2eee3"), wordWrap="CJK"),
        "cell": ParagraphStyle("Cell", fontName="STSong-Light", fontSize=8.5, leading=12,
                               wordWrap="CJK"),
        "head": {
            1: ParagraphStyle("H1", fontName="STSong-Light", fontSize=20, leading=27,
                              spaceBefore=12, spaceAfter=8),
            2: ParagraphStyle("H2", fontName="STSong-Light", fontSize=15, leading=22,
                              spaceBefore=9, spaceAfter=6),
            3: ParagraphStyle("H3", fontName="STSong-Light", fontSize=12.5, leading=18,
                              spaceBefore=6, spaceAfter=4),
        },
    }


def pdf_bytes(text: str, title: str = "") -> bytes:
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib import colors
        from reportlab.lib.units import cm
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.cidfonts import UnicodeCIDFont
        from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer,
                                        Table, TableStyle, Preformatted, HRFlowable)
    except Exception as e:
        raise ExportError("PDF 导出组件没装好：%s" % e)
    if "STSong-Light" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))

    styles = _pdf_styles()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=2.8 * cm, rightMargin=2.2 * cm,
        topMargin=2.2 * cm, bottomMargin=2.2 * cm,
        title=title or "跨领域文档", author="跨领域",
    )
    story = []
    if title:
        story.append(Paragraph(xml_escape(title), styles["head"][1]))
    for block in parse_blocks(text):
        typ = block["type"]
        if typ == "heading":
            lvl = max(1, min(3, int(block["level"])))
            story.append(Paragraph(xml_escape(strip_inline(block["text"])), styles["head"][lvl]))
        elif typ == "paragraph":
            story.append(Paragraph(xml_escape(strip_inline(block["text"])), styles["body"]))
        elif typ == "list":
            for idx, item in enumerate(block["items"], 1):
                prefix = ("%d. " % idx) if block["ordered"] else "• "
                story.append(Paragraph(xml_escape(prefix + strip_inline(item)), styles["body"]))
        elif typ == "quote":
            story.append(Paragraph(xml_escape(strip_inline(block["text"])), styles["quote"]))
        elif typ == "code":
            story.append(Preformatted(block["text"], styles["code"]))
            story.append(Spacer(1, 5))
        elif typ == "table":
            header = block["header"]
            ncols = max(1, max([len(header)] + [len(r) for r in block["rows"]]))
            rows = []
            for r in [header] + block["rows"]:
                rows.append([Paragraph(xml_escape(strip_inline(r[i] if i < len(r) else "")),
                                       styles["cell"]) for i in range(ncols)])
            t = Table(rows, repeatRows=1)
            t.setStyle(TableStyle([
                ("FONTNAME", (0, 0), (-1, -1), "STSong-Light"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#bdb9ae")),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e4ebdf")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]))
            story.append(t)
            story.append(Spacer(1, 6))
        elif typ == "hr":
            story.append(HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#bdb9ae"),
                                     spaceBefore=5, spaceAfter=5))

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("STSong-Light", 8.5)
        canvas.setFillColor(colors.HexColor("#898778"))
        canvas.drawCentredString(A4[0] / 2, 1.2 * cm, "第 %d 页" % canvas.getPageNumber())
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()


def xlsx_bytes(text: str, title: str = "") -> bytes:
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter
    except Exception as e:
        raise ExportError("Excel 导出组件没装好：%s" % e)
    blocks = parse_blocks(text)
    tables = tables_from_blocks(blocks)
    if not tables:
        raise ExportError("这条回复里没有找到 Markdown 表格，没法导成 Excel。")
    wb = Workbook()
    wb.remove(wb.active)
    thin = Side(style="thin", color="CFCBC0")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    for idx, block in enumerate(tables, 1):
        ws = wb.create_sheet("表%d" % idx)
        header = block["header"]
        rows = block["rows"]
        ncols = max(1, max([len(header)] + [len(r) for r in rows]))
        for ri, row in enumerate([header] + rows, 1):
            for ci in range(ncols):
                val = strip_inline(row[ci]) if ci < len(row) else ""
                cell = ws.cell(row=ri, column=ci + 1, value=val)
                cell.alignment = Alignment(wrap_text=True, vertical="top")
                cell.border = border
                if ri == 1:
                    cell.font = Font(bold=True)
                    cell.fill = PatternFill("solid", fgColor="E4EBDF")
            for ci in range(ncols):
                # 中文字符粗略按 2 个宽度算
                raw = str(row[ci]) if ci < len(row) else ""
                w = sum(2 if ord(ch) > 127 else 1 for ch in raw)
                ws.column_dimensions[get_column_letter(ci + 1)].width = max(10, min(46, w * 0.95))
        ws.freeze_panes = "A2"
        if rows:
            ws.auto_filter.ref = ws.dimensions
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def csv_bytes(text: str) -> bytes:
    tables = tables_from_blocks(parse_blocks(text))
    if not tables:
        raise ExportError("这条回复里没有找到 Markdown 表格，没法导成 CSV。")
    table = tables[0]
    out = io.StringIO(newline="")
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow([strip_inline(x) for x in table["header"]])
    for row in table["rows"]:
        writer.writerow([strip_inline(x) for x in row])
    return ("\ufeff" + out.getvalue()).encode("utf-8")


def export_bytes(fmt: str, text: str, title: str = "") -> Tuple[bytes, str, str]:
    """返回 (bytes, content_type, extension)。"""
    f = (fmt or "").lower()
    if f == "docx":
        return docx_bytes(text, title), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"
    if f == "pdf":
        return pdf_bytes(text, title), "application/pdf", ".pdf"
    if f == "xlsx":
        return xlsx_bytes(text, title), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"
    if f == "csv":
        return csv_bytes(text), "text/csv; charset=utf-8", ".csv"
    raise ExportError("不支持这种导出格式。")
