// Changes a LibreOffice document with no window: LibreOffice itself, started hidden with an empty profile of its own, opens a
// copy, does the steps (shared/documentCall.ts), writes the result beside it, and then opens that file again to say what it holds.
// Python as text, as the PowerShell and JXA of system.ts are: it runs with the computer's Python (Linux) or LibreOffice's own.
// Never run here: macros (MacroExecutionMode 0), links to other files (UpdateDocMode 0), formulas that reach out (BANNED).
export const OFFICE_PY = String.raw`
import json, os, re, signal, subprocess, sys, time
import uno
from com.sun.star.beans import PropertyValue
from com.sun.star.lang import Locale
from com.sun.star.awt import Rectangle
from com.sun.star.table import CellRangeAddress, TableSortField
from com.sun.star.sheet import DataPilotFieldGroupInfo
from com.sun.star.style import LineSpacing

def enum(kind, name):
    return uno.Enum('com.sun.star.' + kind, name)

ROW, COLUMN, DATA = (enum('sheet.DataPilotFieldOrientation', x) for x in ('ROW', 'COLUMN', 'DATA'))
TO_BOTTOM, TO_RIGHT = (enum('sheet.FillDirection', x) for x in ('TO_BOTTOM', 'TO_RIGHT'))
TEXT, FORMULA = (enum('table.CellContentType', x) for x in ('TEXT', 'FORMULA'))
BOLD, PLAIN = 150.0, 100.0
PARAGRAPH_BREAK = 0

US = Locale('en', 'US', '')
BANNED = re.compile(r'\b(WEBSERVICE|FILTERXML|DDE|IMPORT\w*|RTD|CALL|REGISTER|INFO|CELL|MACRO|HYPERLINK)\s*\(|file:|https?:|\bvnd\.|\]|\|', re.I)
FILTERS = {'ods': 'calc8', 'xlsx': 'Calc MS Excel 2007 XML', 'xls': 'MS Excel 97', 'odt': 'writer8', 'docx': 'MS Word 2007 XML', 'doc': 'MS Word 97',
           'rtf': 'Rich Text Format', 'odp': 'impress8', 'pptx': 'Impress MS PowerPoint 2007 XML', 'ppt': 'MS PowerPoint 97'}
FACTORY = {'sheet': 'scalc', 'text': 'swriter', 'slides': 'simpress'}

class Told(Exception):
    pass

def prop(n, v):
    p = PropertyValue()
    p.Name = n
    p.Value = v
    return p

def ext(p):
    return os.path.splitext(p)[1][1:].lower()

def separator(path):
    try:
        with open(path, encoding='utf-8-sig', errors='replace') as f:
            head = re.sub(r'"[^"]*"', '', f.readline())
    except (OSError, TypeError):
        head = ''
    sep = max(',;\t', key=head.count)
    return sep if head.count(sep) else ','

# The last value is the sheet: all of them when read, the first one when written (all would be one file each).
def csv_options(sep, sheet):
    # Not every word quoted; numbers in words told apart when read; cells as they are shown when written.
    return '%d,34,76,1,,0,false,true,%s,false,false,%d' % (ord(sep), 'true' if sheet == 0 else 'false', sheet)

SHOWN = ['0.0', '0.00', '0.000', '0.0000', '#,##0', '#,##0.00', '$#,##0', '$#,##0.00', '$0.00', '0%', '0.0%', '0.00%', 'YYYY-MM-DD', 'M/D/YYYY', 'MM/DD/YYYY', 'M/D/YY', 'MM/DD/YY', 'D/M/YYYY', 'DD/MM/YYYY', 'DD.MM.YYYY', 'HH:MM', 'HH:MM:SS']

def as_written(doc, path):
    # LibreOffice reads 80.00 as 80 and 007 as 7, and would write that: every cell keeps the look it has in the file.
    import csv
    sh, last = doc.Sheets.getByIndex(0), {}
    with open(path, encoding='utf-8-sig', errors='replace', newline='') as f:
        for r, row in enumerate(csv.reader(f, delimiter=separator(path))):
            for c, was in enumerate(row):
                if not re.search(r'\d', was) or re.fullmatch(r'-?(0|[1-9]\d{0,8})(\.\d{0,5}[1-9])?', was):
                    continue
                x = sh.getCellByPosition(c, r)
                if x.String == was:
                    continue
                for code in ([last[c]] if c in last else []) + SHOWN:
                    x.NumberFormat = fmt(doc, code)
                    if x.String == was:
                        last[c] = code
                        break
                else:
                    x.NumberFormat = fmt(doc, '@')
                    x.String = was

def load(desktop, path):
    args = [prop('MacroExecutionMode', 0), prop('UpdateDocMode', 0), prop('AsTemplate', False)]
    if ext(path) == 'csv':
        args += [prop('FilterName', 'Text - txt - csv (StarCalc)'), prop('FilterOptions', csv_options(separator(path), -1))]
    doc = desktop.loadComponentFromURL(uno.systemPathToFileUrl(path), '_blank', 0, tuple(args))
    if doc is None:
        raise Told('LibreOffice could not open that file: it may be damaged, or have a password.')
    if ext(path) == 'csv':
        as_written(doc, path)
    return doc

def kind_of(doc):
    for k, s in (('sheet', 'com.sun.star.sheet.SpreadsheetDocument'), ('slides', 'com.sun.star.presentation.PresentationDocument'), ('text', 'com.sun.star.text.TextDocument')):
        if doc.supportsService(s):
            return k
    raise Told('That is not a spreadsheet, a text document or a presentation.')

def save(doc, path, kind, was=None):
    e = ext(path)
    if e == 'csv':
        args = [prop('FilterName', 'Text - txt - csv (StarCalc)'), prop('FilterOptions', csv_options(separator(was if was and ext(was) == 'csv' else None), 0))]
    elif e == 'txt':
        args = [prop('FilterName', 'Text (encoded)'), prop('FilterOptions', 'UTF8,LF,,,')]
    elif e == 'pdf':
        args = [prop('FilterName', {'sheet': 'calc_pdf_Export', 'text': 'writer_pdf_Export', 'slides': 'impress_pdf_Export'}[kind])]
    else:
        args = [prop('FilterName', FILTERS[e])]
    try:
        doc.storeToURL(uno.systemPathToFileUrl(path), tuple(args))
    except Exception:
        raise Told('LibreOffice could not write this kind of document as .%s.' % e)
    if kind == 'sheet' and e in ('ods', 'xlsx'):
        freeze_in_file(path)
    if e == 'csv':
        lines_as(path, was if was and ext(was) == 'csv' else None)

def lines_as(path, was):
    # LibreOffice ends lines as the system it runs on does: they end as in the file before (a break inside quotes is no end).
    old = b''
    if was:
        with open(was, 'rb') as f:
            old = f.read()
    with open(path, 'rb') as f:
        new = f.read().replace(b'\r\n', b'\n')
    if b'\r\n' in old:
        new = re.sub(rb'"[^"]*"|\n', lambda m: b'\r\n' if m[0] == b'\n' else m[0], new)
    if old.startswith(b'\xef\xbb\xbf') and not new.startswith(b'\xef\xbb\xbf'):
        new = b'\xef\xbb\xbf' + new
    with open(path, 'wb') as f:
        f.write(new)

def color(c):
    names = {'black': '000000', 'white': 'ffffff', 'red': 'ff0000', 'green': '00a000', 'blue': '0000ff', 'yellow': 'ffff00', 'orange': 'ff8000', 'purple': '800080', 'gray': '808080', 'grey': '808080',
             'light red': 'ffc7ce', 'light green': 'c6efce', 'light blue': 'bdd7ee', 'light yellow': 'ffeb9c', 'light gray': 'd9d9d9', 'light grey': 'd9d9d9'}
    h = names.get(c.strip().lower(), c.strip().lstrip('#'))
    if not re.fullmatch(r'[0-9a-fA-F]{6}', h):
        raise Told('“%s” is no color it knows: give one like #ff0000.' % c)
    return int(h, 16)

# ---- Spreadsheets ----

def letters(i):
    s = ''
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s

def number(s):
    n = 0
    for ch in s.upper():
        n = n * 26 + ord(ch) - 64
    return n - 1

def used(sh):
    c = sh.createCursor()
    c.gotoStartOfUsedArea(False)
    c.gotoEndOfUsedArea(True)
    return c.RangeAddress

def sheet_of(doc, step):
    n = step.get('sheet')
    if not n:
        return doc.CurrentController.ActiveSheet if doc.Sheets.Count > 1 else doc.Sheets.getByIndex(0)
    if not doc.Sheets.hasByName(n):
        raise Told('There is no sheet “%s”. The sheets are %s.' % (n, ', '.join(doc.Sheets.ElementNames)))
    return doc.Sheets.getByName(n)

def header_col(sh, name):
    u = used(sh)
    same = lambda s: re.sub(r'[\s_]+', ' ', s.strip().lower())
    for c in range(u.StartColumn, u.EndColumn + 1):
        if same(sh.getCellByPosition(c, u.StartRow).String) == same(name):
            return c, u.StartRow
    return None

def area(sh, spec):
    """A1, A1:C9, D2:D (to the last row), C, C:D, 1, 1:2, or a column by its name in the first row (its cells under it)."""
    u = used(sh)
    s = spec.strip().replace('$', '')
    m = re.fullmatch(r'([A-Za-z]{1,3})(\d+)(?::([A-Za-z]{1,3})(\d*))?', s)
    if m:
        a, b = number(m[1]), int(m[2]) - 1
        c = number(m[3]) if m[3] else a
        d = int(m[4]) - 1 if m[4] else (max(u.EndRow, b) if m[3] else b)
        return min(a, c), min(b, d), max(a, c), max(b, d)
    named = None if re.fullmatch(r'\d+(:\d+)?', s) else header_col(sh, s)
    if named:
        return named[0], min(named[1] + 1, max(u.EndRow, named[1] + 1)), named[0], max(u.EndRow, named[1] + 1)
    m = re.fullmatch(r'([A-Za-z]{1,3})(?::([A-Za-z]{1,3}))?', s)
    if m:
        a, c = number(m[1]), number(m[2] or m[1])
        return min(a, c), 0, max(a, c), u.EndRow
    m = re.fullmatch(r'(\d+)(?::(\d+))?', s)
    if m:
        a, c = int(m[1]) - 1, int(m[2] or m[1]) - 1
        return 0, min(a, c), u.EndColumn, max(a, c)
    raise Told('“%s” is no range of cells and no column name there. The columns are %s.' % (spec, ', '.join('“%s”' % sh.getCellByPosition(c, u.StartRow).String for c in range(u.StartColumn, min(u.EndColumn, 40) + 1))))

def rng(sh, spec):
    return sh.getCellRangeByPosition(*area(sh, spec))

def formula(f):
    out, i, quote = [], 0, None
    for ch in f:
        if quote:
            quote = None if ch == quote else quote
        elif ch in '"\'':
            quote = ch
        elif ch == ',':
            ch = ';'
        out.append(ch)
    s = re.sub(r"('[^']+'|\b[A-Za-z_]\w*)!(?=\$?[A-Za-z]{1,3}\$?\d)", r'$\1.', ''.join(out))
    bare = re.sub(r'"[^"]*"', '""', f)
    if BANNED.search(bare) or re.search(r'https?:|file:', f, re.I):
        raise Told('The formula “%s” reaches outside the document, so it is not written.' % f[:80])
    return s

def fmt(doc, code):
    nf = doc.NumberFormats
    k = nf.queryKey(code, US, False)
    try:
        return k if k != -1 else nf.addNew(code, US)
    except Exception:
        raise Told('“%s” is no number format: like 0.00, 0%%, $#,##0.00 or MM/DD/YYYY.' % code)

def serial(doc, y, m, d):
    import datetime
    n = doc.NullDate
    return (datetime.date(y, m, d) - datetime.date(n.Year, n.Month, n.Day)).days

def put(doc, cell, v, bad):
    if v is None:
        cell.clearContents(1023 & ~32)
    elif isinstance(v, bool):
        cell.Formula = '=TRUE()' if v else '=FALSE()'
    elif isinstance(v, (int, float)):
        cell.Value = v
    elif v.startswith('=') and len(v) > 1:
        cell.Formula = formula(v)
        if cell.getError():
            bad.append('%s gives an error (%s)' % (cell.AbsoluteName.split('.')[-1].replace('$', ''), cell.String))
    else:
        m = re.fullmatch(r'(\d{4})-(\d\d)-(\d\d)', v)
        try:
            if m:
                cell.Value = serial(doc, int(m[1]), int(m[2]), int(m[3]))
                cell.NumberFormat = fmt(doc, 'YYYY-MM-DD')
                return
        except ValueError:
            pass
        cell.String = v

def do_cells(doc, step, notes):
    sh = sheet_of(doc, step)
    a, b, c, d = area(sh, step['at'])
    if 'fill' in step:
        first = sh.getCellByPosition(a, b)
        put(doc, first, step['fill'], notes)
        r = sh.getCellRangeByPosition(a, b, c, d)
        if isinstance(step['fill'], str) and step['fill'].startswith('='):
            if d > b:
                r.fillAuto(TO_BOTTOM, 1)
            if c > a:
                r.fillAuto(TO_RIGHT, 1)
            for y in range(b, min(d, b + 5000) + 1):
                if sh.getCellByPosition(a, y).getError():
                    notes.append('%s%d gives an error (%s)' % (letters(a), y + 1, sh.getCellByPosition(a, y).String))
                    break
        else:
            for y in range(b, d + 1):
                for x in range(a, c + 1):
                    put(doc, sh.getCellByPosition(x, y), step['fill'], notes)
        return
    for y, row in enumerate(step['rows']):
        for x, v in enumerate(row):
            put(doc, sh.getCellByPosition(a + x, b + y), v, notes)

def is_total(sh, u, r):
    return any(re.fullmatch(r'(grand )?totals?:?', sh.getCellByPosition(c, r).String.strip(), re.I) for c in range(u.StartColumn, min(u.EndColumn, u.StartColumn + 3) + 1))

def table_area(sh, step):
    if step.get('range'):
        return area(sh, step['range'])
    u = used(sh)
    end = u.EndRow
    while end > u.StartRow + 1 and is_total(sh, u, end):
        end -= 1
    return u.StartColumn, u.StartRow, u.EndColumn, end

def do_sort(doc, step, notes):
    sh = sheet_of(doc, step)
    a, b, c, d = table_area(sh, step)
    fields = []
    for by in step['by'] if isinstance(step['by'], list) else [step['by']]:
        col = (header_col(sh, by) or area(sh, by))[0]
        if not a <= col <= c:
            raise Told('The column “%s” is not in what is sorted.' % by)
        f = TableSortField()
        f.Field = col - a
        f.IsAscending = not step.get('descending')
        fields.append(f)
    sh.getCellRangeByPosition(a, b, c, d).sort((prop('SortFields', uno.Any('[]com.sun.star.table.TableSortField', tuple(fields))), prop('ContainsHeader', True), prop('IsSortColumns', False), prop('BindFormatsToContent', True)))

def look(target, step, para):
    for k, names in (('CharWeight', 'bold'), ('CharPosture', 'italic')):
        if names in step:
            on = step[names]
            setattr(target, k, (BOLD if on else PLAIN) if k == 'CharWeight' else enum('awt.FontSlant', 'ITALIC' if on else 'NONE'))
    if 'font' in step:
        target.CharFontName = step['font']
    if 'size' in step:
        target.CharHeight = float(step['size'])
    if 'color' in step:
        target.CharColor = color(step['color'])

def do_format(doc, step, notes):
    sh = sheet_of(doc, step)
    r = rng(sh, step['range'])
    look(r, step, False)
    if 'background' in step:
        r.CellBackColor = color(step['background'])
    if 'align' in step:
        r.HoriJustify = enum('table.CellHoriJustify', {'left': 'LEFT', 'center': 'CENTER', 'right': 'RIGHT', 'justify': 'BLOCK'}[step['align']])
    if 'number' in step:
        key = fmt(doc, step['number'])
        r.NumberFormat = key
        if re.search(r'[ymd]', step['number'], re.I):
            a = r.RangeAddress
            words = 0
            for y in range(a.StartRow, min(a.EndRow, a.StartRow + 20000) + 1):
                for x in range(a.StartColumn, a.EndColumn + 1):
                    cell = sh.getCellByPosition(x, y)
                    m = cell.Type == TEXT and re.fullmatch(r"'?(\d{4})-(\d\d)-(\d\d)", cell.String.strip())
                    if m:
                        cell.Value = serial(doc, int(m[1]), int(m[2]), int(m[3]))
                    elif cell.Type == TEXT and re.search(r'\d', cell.String):
                        words += 1
            if words:
                notes.append('%d cells there are words, not dates, so the format changes nothing in them' % words)
    if step.get('fit'):
        r.Columns.OptimalWidth = True

def do_freeze(doc, step, notes):
    ctl = doc.CurrentController
    ctl.setActiveSheet(sheet_of(doc, step))
    columns, rows = int(step.get('columns', 0)), int(step.get('rows', 0))
    ctl.freezeAtPosition(columns, rows)
    FROZEN[ctl.ActiveSheet.Name] = (columns, rows)

# What is to be frozen in the saved file, by sheet: as it was, and as the steps say. LibreOffice measures it in the window,
# which has no size on a Mac with no window, so the file itself is looked at and put right after it is saved.
FROZEN = {}

def parts_of(path):
    import zipfile
    with zipfile.ZipFile(path) as z:
        return [(i, z.read(i)) for i in z.infolist()]

def xlsx_sheets(parts):
    # Each sheet's name and its part, in the order of the workbook.
    import posixpath, xml.etree.ElementTree as ET
    got = {i.filename: d for i, d in parts}
    where = {r.get('Id'): posixpath.normpath(posixpath.join('xl', r.get('Target'))) if not r.get('Target').startswith('/') else r.get('Target')[1:] for r in ET.fromstring(got['xl/_rels/workbook.xml.rels'])}
    main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
    return [(s.get('name'), where[s.get(rel)]) for s in ET.fromstring(got['xl/workbook.xml']).iter(main + 'sheet')]

CONFIG = '{urn:oasis:names:tc:opendocument:xmlns:config:1.0}'

def ods_views(settings):
    import xml.etree.ElementTree as ET
    root = ET.fromstring(settings)
    tables = next((m for m in root.iter(CONFIG + 'config-item-map-named') if m.get(CONFIG + 'name') == 'Tables'), None)
    return root, {e.get(CONFIG + 'name'): e for e in tables} if tables is not None else {}

def frozen_in(path):
    # What is frozen in a saved .ods or .xlsx, by its sheet: (columns, rows). Nothing known of one another program made its own way.
    try:
        return frozen_now(path)
    except Exception:
        return {}

def frozen_now(path):
    import re as rx
    parts, out = parts_of(path), {}
    got = {i.filename: d for i, d in parts}
    if ext(path) == 'xlsx':
        for name, part in xlsx_sheets(parts):
            m = rx.search(rb'<pane\b[^>]*>', got.get(part, b''))
            if m and b'state="frozen' in m[0]:
                at = {k: int(float(v)) for k, v in rx.findall(rb'([xy])Split="([\d.]+)"', m[0])}
                out[name] = (at.get(b'x', 0), at.get(b'y', 0))
        return out
    if 'settings.xml' not in got:
        return out
    for name, e in ods_views(got['settings.xml'])[1].items():
        v = {x.get(CONFIG + 'name'): x.text for x in e}
        c, r = (int(v.get(k + 'SplitPosition') or 0) if v.get(k + 'SplitMode') == '2' else 0 for k in ('Horizontal', 'Vertical'))
        if c or r:
            out[name] = (c, r)
    return out

def freeze_in_file(path):
    import zipfile, xml.etree.ElementTree as ET
    now = frozen_in(path)
    todo = {n: at for n, at in FROZEN.items() if any(at) and now.get(n) != at}
    if not todo:
        return
    parts, change = parts_of(path), {}
    got = {i.filename: d for i, d in parts}
    if ext(path) == 'xlsx':
        for name, part in xlsx_sheets(parts):
            if name not in todo:
                continue
            c, r = todo[name]
            pane = '<pane%s%s topLeftCell="%s%d" activePane="%s" state="frozen"/>' % (' xSplit="%d"' % c if c else '', ' ySplit="%d"' % r if r else '', letters(c), r + 1, 'bottomRight' if c and r else 'topRight' if c else 'bottomLeft')
            xml = re.sub(rb'<pane\b[^>]*/>', b'', got[part])
            # A view with nothing in it, or one with what is chosen in it: its pane goes first, and what was chosen for the whole is dropped.
            xml = re.sub(rb'(<sheetView\b[^>]*?)(?:/>|>.*?</sheetView>)', lambda m: m[1] + b'>' + pane.encode() + b'</sheetView>', xml, count=1, flags=re.S)
            change[part] = xml
    else:
        for k, u in (('office', 'urn:oasis:names:tc:opendocument:xmlns:office:1.0'), ('xlink', 'http://www.w3.org/1999/xlink'), ('config', CONFIG[1:-1]), ('ooo', 'http://openoffice.org/2004/office')):
            ET.register_namespace(k, u)
        root, views = ods_views(got['settings.xml'])
        for name, (c, r) in todo.items():
            e = views.get(name)
            if e is None:
                continue
            for k, t, v in (('HorizontalSplitMode', 'short', 2 if c else 0), ('VerticalSplitMode', 'short', 2 if r else 0), ('HorizontalSplitPosition', 'int', c), ('VerticalSplitPosition', 'int', r),
                            ('ActiveSplitRange', 'short', 3 if c and r else 1 if c else 2), ('PositionLeft', 'int', 0), ('PositionRight', 'int', c), ('PositionTop', 'int', 0), ('PositionBottom', 'int', r)):
                x = next((x for x in e if x.get(CONFIG + 'name') == k), None)
                if x is None:
                    x = ET.SubElement(e, CONFIG + 'config-item', {CONFIG + 'name': k})
                x.set(CONFIG + 'type', t)
                x.text = str(v)
        xml = ET.tostring(root, encoding='UTF-8', xml_declaration=True)
        if b'xmlns:ooo=' not in xml:
            # Only names in the values use it, which the writer does not see; without it LibreOffice passes over all of it.
            xml = re.sub(rb'<office:document-settings\b', b'<office:document-settings xmlns:ooo="http://openoffice.org/2004/office"', xml, count=1)
        change['settings.xml'] = xml
    if change:
        with zipfile.ZipFile(path, 'w') as z:
            for i, d in parts:
                z.writestr(i, change.get(i.filename, d), compress_type=i.compress_type)
    # A sheet that was renamed or taken out is not looked for.
    now, names = frozen_in(path), [n for n, _ in xlsx_sheets(parts)] if ext(path) == 'xlsx' else list(ods_views(got['settings.xml'])[1])
    if any(now.get(n) != at for n, at in todo.items() if n in names):
        raise Told('The frozen rows or columns could not be kept in this file.')

def do_highlight(doc, step, notes):
    sh = sheet_of(doc, step)
    r = rng(sh, step['range'])
    styles = doc.StyleFamilies.getByName('CellStyles')
    n = 1
    while styles.hasByName('Highlight %d' % n):
        n += 1
    st = doc.createInstance('com.sun.star.style.CellStyle')
    styles.insertByName('Highlight %d' % n, st)
    st.ParentStyle = 'Default'
    if 'background' not in step and 'color' not in step:
        raise Told('highlight needs a background or a color.')
    if 'background' in step:
        st.CellBackColor = color(step['background'])
    if 'color' in step:
        st.CharColor = color(step['color'])
    if step.get('bold'):
        st.CharWeight = BOLD
    w = step['when'].strip()
    m = re.fullmatch(r'(>=|<=|<>|>|<|==?)\s*(.+)', w)
    b = re.fullmatch(r'between\s+(\S+)\s+and\s+(\S+)', w, re.I)
    ops = {'>': 'GREATER', '<': 'LESS', '>=': 'GREATER_EQUAL', '<=': 'LESS_EQUAL', '=': 'EQUAL', '==': 'EQUAL', '<>': 'NOT_EQUAL'}
    a = r.RangeAddress
    src = sh.getCellByPosition(a.StartColumn, a.StartRow).CellAddress
    if b:
        op, one, two = 'BETWEEN', b[1], b[2]
    elif m:
        v = m[2].strip()
        op, one, two = ops[m[1]], v if re.fullmatch(r'-?[\d.]+|"[^"]*"|\$?[A-Za-z]{1,3}\$?\d+', v) else '"%s"' % v.replace('"', '""'), ''
    else:
        op, one, two = 'FORMULA', formula('=' + w.lstrip('='))[1:], ''
    cf = r.ConditionalFormat
    cf.addNew((prop('Operator', enum('sheet.ConditionOperator', op)), prop('Formula1', one), prop('Formula2', two), prop('SourcePosition', src), prop('StyleName', st.Name)))
    r.ConditionalFormat = cf

def do_pivot(doc, step, notes):
    sh = sheet_of(doc, step)
    a, b, c, d = table_area(sh, step)
    name = step.get('to') or 'Pivot'
    if doc.Sheets.hasByName(name):
        raise Told('There is a sheet “%s” already: give another name in to.' % name)
    heads = [sh.getCellByPosition(x, b).String.strip() for x in range(a, c + 1)]
    def split(x):
        m = re.fullmatch(r'(.+?)\s*(?:by|:)\s*(day|month|quarter|year)s?', x.strip(), re.I)
        return (m[1].strip(), m[2].lower()) if m and x.strip() not in heads else (x.strip(), None)
    def at(x):
        same = [i for i, h in enumerate(heads) if h.lower() == x.lower()]
        if not same:
            raise Told('There is no column “%s”. The columns are %s.' % (x, ', '.join('“%s”' % h for h in heads)))
        return same[0]
    doc.Sheets.insertNewByName(name, doc.Sheets.Count)
    out = doc.Sheets.getByName(name)
    tables = out.DataPilotTables
    dp = tables.createDataPilotDescriptor()
    src = CellRangeAddress()
    src.Sheet, src.StartColumn, src.StartRow, src.EndColumn, src.EndRow = sh.RangeAddress.Sheet, a, b, c, d
    dp.setSourceRange(src)
    dp.ShowFilterButton = False
    dates = []
    for where, side in ((step.get('rows') or [], ROW), (step.get('columns') or [], COLUMN)):
        for x in where:
            col, by = split(x)
            i = at(col)
            if by:
                text = sum(1 for y in range(b + 1, d + 1) if sh.getCellByPosition(a + i, y).Type == TEXT)
                if text:
                    do_format(doc, {'sheet': sh.Name, 'range': '%s%d:%s%d' % (letters(a + i), b + 2, letters(a + i), d + 1), 'number': 'YYYY-MM-DD'}, notes)
                dates.append((heads[i], by))
            dp.DataPilotFields.getByIndex(i).Orientation = side
    val = step.get('sum') or step.get('count') or step.get('average')
    f = dp.DataPilotFields.getByIndex(at(val))
    f.Orientation = DATA
    f.Function = enum('sheet.GeneralFunction', 'SUM' if step.get('sum') else 'COUNT' if step.get('count') else 'AVERAGE')
    tables.insertNewByName(name, out.getCellByPosition(0, 0).CellAddress, dp)
    for col, by in dates:
        g = DataPilotFieldGroupInfo()
        g.HasAutoStart = g.HasAutoEnd = g.HasDateValues = True
        g.GroupBy = {'day': 8, 'month': 16, 'quarter': 32, 'year': 64}[by]
        g.Step = 0
        tables.getByName(name).DataPilotFields.getByName(col).createDateGroup(g)
    doc.CurrentController.setActiveSheet(out)

def do_chart(doc, step, notes):
    sh = sheet_of(doc, step)
    a, b, c, d = table_area(sh, step)
    ad = CellRangeAddress()
    ad.Sheet, ad.StartColumn, ad.StartRow, ad.EndColumn, ad.EndRow = sh.RangeAddress.Sheet, a, b, c, d
    pos = sh.getCellByPosition(used(sh).EndColumn + 2, b).Position
    # Named as LibreOffice names its own.
    n = 1
    while sh.Charts.hasByName('Object %d' % n):
        n += 1
    sh.Charts.addNewByName('Object %d' % n, Rectangle(pos.X, pos.Y, 16000, 9000), (ad,), True, True)
    ch = sh.Charts.getByName('Object %d' % n).EmbeddedObject
    t = step.get('type', 'bar')
    ch.Diagram = ch.createInstance('com.sun.star.chart.' + {'bar': 'BarDiagram', 'bar_sideways': 'BarDiagram', 'line': 'LineDiagram', 'pie': 'PieDiagram', 'area': 'AreaDiagram'}[t])
    if t == 'bar_sideways':
        ch.Diagram.Vertical = True
    if step.get('title'):
        ch.HasMainTitle = True
        ch.Title.String = step['title']
    ch.HasLegend = t == 'pie' or c - a > 1

def do_sheet(doc, step, notes):
    n = step['name']
    if doc.Sheets.hasByName(n):
        raise Told('There is a sheet “%s” already.' % n)
    if step.get('sheet'):
        sheet_of(doc, step).Name = n
    else:
        doc.Sheets.insertNewByName(n, doc.Sheets.Count)

def do_lines(doc, step, notes, add):
    sh = sheet_of(doc, step)
    s = step['range'].strip().replace('$', '')
    a, b, c, d = area(sh, s)
    if re.match(r'\d', s):
        sh.Rows.insertByIndex(b, d - b + 1) if add else sh.Rows.removeByIndex(b, d - b + 1)
    else:
        sh.Columns.insertByIndex(a, c - a + 1) if add else sh.Columns.removeByIndex(a, c - a + 1)

# ---- Text documents ----

def paragraphs(text):
    e = text.createEnumeration()
    while e.hasMoreElements():
        p = e.nextElement()
        if p.supportsService('com.sun.star.text.Paragraph'):
            yield p
        elif p.supportsService('com.sun.star.text.TextTable'):
            for n in p.CellNames:
                yield from paragraphs(p.getCellByName(n))

def style_name(doc, name):
    fam = doc.StyleFamilies.getByName('ParagraphStyles')
    for n in fam.ElementNames:
        if n.lower() == name.strip().lower() or fam.getByName(n).DisplayName.lower() == name.strip().lower():
            return n
    raise Told('There is no paragraph style “%s”: like Heading 1, Title or Text body.' % name)

RUN = re.compile(r'\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*([^\s*](?:.*?[^\s*])?)\*(?![\w*])')

def run_in(text, cur, words):
    def add(s, **how):
        if not s:
            return
        for k in ('CharWeight', 'CharPosture'):
            cur.setPropertyToDefault(k)
        if how.get('bold'):
            cur.CharWeight = BOLD
        if how.get('italic'):
            cur.CharPosture = enum('awt.FontSlant', 'ITALIC')
        text.insertString(cur, s, False)
    at = 0
    for m in RUN.finditer(words):
        add(words[at:m.start()])
        add(m[1] or m[2] or m[3], bold=bool(m[1] or m[2]), italic=bool(m[3]))
        at = m.end()
    add(words[at:])
    for k in ('CharWeight', 'CharPosture'):
        cur.setPropertyToDefault(k)

def do_write(doc, step, notes):
    text = doc.Text
    where = step.get('where', 'end')
    lines = [l.rstrip() for l in step['text'].replace('\r', '').split('\n')]
    lines = [l for i, l in enumerate(lines) if l.strip()]
    if where == 'instead':
        text.String = ''
    cur = text.createTextCursor()
    cur.gotoStart(False) if where == 'start' else cur.gotoEnd(False)
    empty = not text.String.strip()
    if where == 'start' and not empty:
        text.insertControlCharacter(cur, PARAGRAPH_BREAK, False)
        cur.gotoStart(False)
    elif not empty:
        text.insertControlCharacter(cur, PARAGRAPH_BREAK, False)
    for i, line in enumerate(lines):
        if i:
            text.insertControlCharacter(cur, PARAGRAPH_BREAK, False)
        h = re.match(r'(#{1,6})\s+(.*)', line)
        b = re.match(r'\s*[-*•]\s+(.*)', line)
        n = re.match(r'\s*\d+[.)]\s+(.*)', line)
        cur.ParaStyleName = 'Heading %d' % len(h[1]) if h else 'Text body'
        cur.NumberingStyleName = 'List 1' if b else 'Numbering 123' if n else ''
        run_in(text, cur, (h[2] if h else b[1] if b else n[1] if n else line).strip())

def do_text_format(doc, step, notes):
    finds = step.get('find')
    finds = finds if isinstance(finds, list) else [finds] if finds else None
    st = style_name(doc, step['as']) if step.get('as') else None
    targets = []
    if finds is None:
        c = doc.Text.createTextCursor()
        c.gotoStart(False)
        c.gotoEnd(True)
        targets = [c]
        if st:
            raise Told('as needs find: which paragraphs become “%s”.' % step['as'])
    else:
        for f in finds:
            if st:
                same = [p for p in paragraphs(doc.Text) if p.String.strip().lower() == f.strip().lower()]
                if not same:
                    raise Told('No paragraph is just “%s”.' % f[:80])
                targets += same
                continue
            q = doc.createSearchDescriptor()
            q.SearchString = f
            q.SearchWords = bool(re.fullmatch(r'\w[\w -]*', f))
            hit = doc.findAll(q)
            if not hit.Count:
                q.SearchWords = False
                hit = doc.findAll(q)
            if not hit.Count:
                raise Told('“%s” is not in the document.' % f[:80])
            targets += [hit.getByIndex(i) for i in range(hit.Count)]
    for t in targets:
        if st:
            t.ParaStyleName = st
        look(t, step, True)
        if 'spacing' in step:
            ls = LineSpacing()
            ls.Mode, ls.Height = 0, int(round(float(step['spacing']) * 100))
            t.ParaLineSpacing = ls
        if 'align' in step:
            t.ParaAdjust = enum('style.ParagraphAdjust', {'left': 'LEFT', 'center': 'CENTER', 'right': 'RIGHT', 'justify': 'BLOCK'}[step['align']])

def do_replace(doc, step, notes):
    q = doc.createReplaceDescriptor()
    q.SearchString, q.ReplaceString = step['find'], step['with']
    q.SearchCaseSensitive = True
    n = sum(p.replaceAll(q) for p in (doc.Sheets.getByIndex(i) for i in range(doc.Sheets.Count))) if hasattr(doc, 'Sheets') else doc.replaceAll(q)
    if not n:
        raise Told('“%s” is not in the document.' % step['find'][:80])
    notes.append('replaced in %d places' % n)

OFFICE = {}

def graphic(path):
    # The picture itself, and its size in 1/100 mm.
    # Read by LibreOffice itself: this helper's own side has no reader of pictures, and falls over when asked.
    ctx = OFFICE['ctx']
    stream = ctx.ServiceManager.createInstanceWithContext('com.sun.star.ucb.SimpleFileAccess', ctx).openFileRead(uno.systemPathToFileUrl(path))
    g = ctx.ServiceManager.createInstanceWithContext('com.sun.star.graphic.GraphicProvider', ctx).queryGraphic((prop('InputStream', stream),))
    if g is None:
        raise Told('That picture could not be read: %s' % os.path.basename(path))
    size = g.Size100thMM
    if not size.Width or not size.Height:
        size.Width, size.Height = g.SizePixel.Width * 26, g.SizePixel.Height * 26
    return g, size

def fitted(size, width, height):
    by = min(width / size.Width, height / size.Height, 1 if size.Width > 3000 else 4)
    s = uno.createUnoStruct('com.sun.star.awt.Size')
    s.Width, s.Height = int(size.Width * by), int(size.Height * by)
    return s

def do_picture(doc, step, notes):
    g, size = graphic(step['file'])
    text = doc.Text
    cur = text.createTextCursor()
    cur.gotoEnd(False)
    if text.String.strip() or doc.GraphicObjects.Count:
        text.insertControlCharacter(cur, PARAGRAPH_BREAK, False)
    cur.ParaStyleName = 'Text body'
    cur.NumberingStyleName = ''
    shape = doc.createInstance('com.sun.star.text.TextGraphicObject')
    shape.Graphic = g
    shape.AnchorType = uno.Enum('com.sun.star.text.TextContentAnchorType', 'AS_CHARACTER')
    shape.Size = fitted(size, 16500, 11000)
    text.insertTextContent(cur, shape, False)
    if step.get('title'):
        text.insertControlCharacter(cur, PARAGRAPH_BREAK, False)
        run_in(text, cur, step['title'])

def do_contents(doc, step, notes):
    ix = doc.createInstance('com.sun.star.text.ContentIndex')
    ix.CreateFromOutline = True
    ix.Title = step.get('title', 'Table of Contents')
    c = doc.Text.createTextCursor()
    c.gotoStart(False)
    doc.Text.insertTextContent(c, ix, False)
    ix.update()

# ---- Presentations ----

def do_slides(doc, step, notes):
    pages = doc.DrawPages
    fresh = pages.Count == 1 and not any(getattr(pages.getByIndex(0).getByIndex(i), 'String', '').strip() for i in range(pages.getByIndex(0).Count))
    for i, s in enumerate(step['slides']):
        pg = pages.getByIndex(0) if fresh and i == 0 else pages.insertNewByIndex(pages.Count)
        lines = [re.sub(r'^\s*[-*•]\s+', '', l) for l in s.get('lines', []) if l.strip()]
        pg.Layout = 1 if lines else 19
        shapes = [pg.getByIndex(k) for k in range(pg.Count)]
        title = next((x for x in shapes if x.supportsService('com.sun.star.presentation.TitleTextShape')), None)
        body = next((x for x in shapes if x.supportsService('com.sun.star.presentation.OutlinerShape')), None)
        if title is None or (lines and body is None):
            raise Told('LibreOffice made a slide without its places for a title and text.')
        title.String = s['title']
        if lines:
            body.String = '\n'.join(lines)
        if s.get('picture'):
            g, size = graphic(s['picture'])
            shape = doc.createInstance('com.sun.star.drawing.GraphicObjectShape')
            pg.add(shape)
            shape.Graphic = g
            # Beside its lines, or alone under the title.
            top = int(pg.Height * 0.25)
            wide, high = int(pg.Width * (0.44 if lines else 0.86)), int(pg.Height * 0.65)
            if lines:
                half = body.Size
                half.Width = int(pg.Width * 0.44)
                body.Size = half
            shape.Size = fitted(size, wide, high)
            at = uno.createUnoStruct('com.sun.star.awt.Point')
            at.X = int(pg.Width * 0.52) if lines else (pg.Width - shape.Size.Width) // 2
            at.Y = top
            shape.Position = at
        if s.get('notes'):
            np = pg.NotesPage
            n = next((np.getByIndex(k) for k in range(np.Count) if np.getByIndex(k).supportsService('com.sun.star.presentation.NotesShape')), None)
            if n is not None:
                n.String = s['notes']

DO = {
    'sheet': {'cells': do_cells, 'sort': do_sort, 'format': do_format, 'freeze': do_freeze, 'highlight': do_highlight, 'pivot': do_pivot, 'chart': do_chart, 'sheet': do_sheet, 'replace': do_replace,
              'insert': lambda d, s, n: do_lines(d, s, n, True), 'remove': lambda d, s, n: do_lines(d, s, n, False)},
    'text': {'write': do_write, 'format': do_text_format, 'replace': do_replace, 'contents': do_contents, 'picture': do_picture},
    'slides': {'slides': do_slides, 'replace': do_replace},
}

# ---- What a file holds ----

def look_of(p, usual):
    how = []
    try:
        if p.CharWeight and p.CharWeight >= 150:
            how.append('bold')
        f = '%s %g' % (p.CharFontName, p.CharHeight)
        if f != usual:
            how.append(f)
        s = p.ParaLineSpacing
        if s.Mode == 0 and s.Height not in (100, 115):
            how.append('spacing %g' % (s.Height / 100))
    except Exception:
        how.append('mixed looks')
    return how

def tell_text(doc, room):
    out = []
    paras = [p for p in paragraphs(doc.Text)]
    looks = {}
    for p in paras:
        try:
            k = '%s %g' % (p.CharFontName, p.CharHeight)
            looks[k] = looks.get(k, 0) + len(p.String)
        except Exception:
            pass
    usual = max(looks, key=looks.get) if looks else ''
    out.append('A text document, %d paragraphs%s. Contents tables: %d. Pictures: %d.' % (len(paras), ', mostly ' + usual if usual else '', doc.DocumentIndexes.Count, doc.GraphicObjects.Count))
    for p in paras:
        if not p.String.strip():
            continue
        bold = []
        e = p.createEnumeration()
        whole = True
        while e.hasMoreElements():
            r = e.nextElement()
            if r.String.strip():
                if r.CharWeight >= 150:
                    bold.append(r.String.strip())
                else:
                    whole = False
        how = look_of(p, usual)
        if bold and not whole:
            how = [h for h in how if h != 'mixed looks'] + ['bold: ' + ', '.join(bold)[:200]]
        name = doc.StyleFamilies.getByName('ParagraphStyles').getByName(p.ParaStyleName).DisplayName
        out.append('[%s%s] %s%s' % (name, '; ' + '; '.join(how) if how else '', (p.ListLabelString or '•') + ' ' if p.NumberingStyleName and p.NumberingIsNumber and not name.startswith(('Heading', 'Contents')) else '', p.String))
    return '\n'.join(out)[:room]

OPS = {0: 1, 1: 5, 2: 3, 3: 6, 4: 4, 5: 2, 6: 7}

def look_at(doc, name):
    try:
        st = doc.StyleFamilies.getByName('CellStyles').getByName(name)
        return ' (%s)' % ', '.join('%s #%06x' % (w, c) for w, c in (('background', st.CellBackColor), ('words', st.CharColor)) if c >= 0)
    except Exception:
        return ''

def tell_sheet(doc, room, path):
    out = []
    frozen = frozen_in(path) if ext(path) in ('ods', 'xlsx') else {}
    for i in range(min(doc.Sheets.Count, 20)):
        sh = doc.Sheets.getByIndex(i)
        u = used(sh)
        facts = []
        for k in range(sh.Charts.Count):
            c = sh.Charts.getByIndex(k).EmbeddedObject
            facts.append('a %s chart%s of %s' % (c.Diagram.DiagramType.split('.')[-1].replace('Diagram', '').lower(), ' “%s”' % c.Title.String if c.HasMainTitle else '', ', '.join('%s%d:%s%d' % (letters(r.StartColumn), r.StartRow + 1, letters(r.EndColumn), r.EndRow + 1) for r in sh.Charts.getByIndex(k).Ranges)))
        if sh.DataPilotTables.Count:
            facts.append('pivot table %s' % ', '.join(sh.DataPilotTables.ElementNames))
        if sh.Name in frozen:
            facts.append('frozen: %d rows, %d columns' % frozen[sh.Name][::-1])
        try:
            for f in sh.ConditionalFormats.getConditionalFormats():
                rs = f.Range.RangeAddressesAsString if hasattr(f, 'Range') else ''
                for k in range(f.Count):
                    e = f.getByIndex(k)
                    facts.append('highlight %s when %s %s%s' % (rs, {1: 'equal to', 2: 'not', 3: 'over', 4: 'at least', 5: 'under', 6: 'at most', 7: 'between'}.get(OPS.get(e.Operator), 'true:') if hasattr(e, 'Operator') else '', e.Formula1, look_at(doc, e.StyleName)))
        except Exception:
            pass
        out.append('Sheet “%s”, cells %s%d:%s%d%s' % (sh.Name, letters(u.StartColumn), u.StartRow + 1, letters(u.EndColumn), u.EndRow + 1, '; ' + '; '.join(facts) if facts else ''))
        rows = list(range(u.StartRow, u.EndRow + 1))
        shown = rows if len(rows) <= 40 else rows[:25] + [None] + rows[-8:]
        for r in shown:
            if r is None:
                out.append('… %d rows more' % (len(rows) - 33))
                continue
            cells = []
            for c in range(u.StartColumn, min(u.EndColumn, u.StartColumn + 30) + 1):
                x = sh.getCellByPosition(c, r)
                s = x.String
                if x.Type == FORMULA and not sh.DataPilotTables.Count:
                    s = '%s {%s}' % (s, x.Formula)
                if x.CharWeight >= 150 and s:
                    s = '**%s**' % s
                cells.append(s)
            out.append('%d\t%s' % (r + 1, '\t'.join(cells)))
    return '\n'.join(out)[:room]

def tell_slides(doc, room):
    out = ['A presentation, %d slides.' % doc.DrawPages.Count]
    for i in range(doc.DrawPages.Count):
        pg = doc.DrawPages.getByIndex(i)
        n = sum(1 for k in range(pg.Count) if pg.getByIndex(k).supportsService('com.sun.star.drawing.GraphicObjectShape'))
        out.append('Slide %d%s: %s' % (i + 1, ' (%d picture%s)' % (n, '' if n == 1 else 's') if n else '', ' | '.join(getattr(pg.getByIndex(k), 'String', '').replace('\n', ' / ') for k in range(pg.Count) if getattr(pg.getByIndex(k), 'String', '').strip())))
    return '\n'.join(out)[:room]

def tell(desktop, path, room=9000):
    if ext(path) in ('pdf', 'txt'):
        return '%d bytes' % os.path.getsize(path)
    doc = load(desktop, path)
    try:
        return {'sheet': tell_sheet, 'text': tell_text, 'slides': tell_slides}[kind_of(doc)](doc, room, *([path] if kind_of(doc) == 'sheet' else []))
    finally:
        doc.close(True)

def main():
    # Stopped by the person, or too slow: LibreOffice goes with it.
    signal.signal(signal.SIGTERM, lambda *a: sys.exit(1))
    req = json.load(open(sys.argv[1], encoding='utf-8'))
    pipe = 'friedliver' + os.urandom(8).hex()
    p = subprocess.Popen([req['soffice'], '--headless', '--invisible', '--norestore', '--nologo', '--nodefault', '--nolockcheck', '--accept=pipe,name=%s;urp;' % pipe, '-env:UserInstallation=' + uno.systemPathToFileUrl(req['profile'])],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    if req.get('pid'):
        with open(req['pid'], 'w') as f:
            f.write(str(p.pid))
    desktop = None
    try:
        local = uno.getComponentContext()
        res = local.ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', local)
        until = time.time() + 40
        while True:
            try:
                ctx = res.resolve('uno:pipe,name=%s;urp;StarOffice.ComponentContext' % pipe)
                # It answers a moment before it is whole.
                desktop = ctx.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', ctx)
                if desktop is not None:
                    OFFICE['ctx'] = ctx
                    break
                raise OSError('not whole yet')
            except Exception:
                if time.time() > until:
                    raise Told('LibreOffice did not start.')
                time.sleep(0.03)
        notes = []
        if not req.get('out'):
            return {'holds': tell(desktop, req['in'])}
        doc = load(desktop, req['in']) if req.get('in') else desktop.loadComponentFromURL('private:factory/' + FACTORY[req['new']], '_blank', 0, ())
        kind = kind_of(doc)
        if req.get('in') and ext(req['in']) in ('ods', 'xlsx'):
            FROZEN.update(frozen_in(req['in']))
        try:
            for i, s in enumerate(req['steps']):
                f = DO[kind].get(s['do'])
                if not f:
                    raise Told('Step %d: “%s” is not for %s. There: %s.' % (i + 1, s['do'], {'sheet': 'a spreadsheet', 'text': 'a text document', 'slides': 'a presentation'}[kind], ', '.join(DO[kind])))
                if ext(req['out']) == 'xls' and s['do'] == 'freeze':
                    raise Told('Step %d (freeze): give save_as with an .ods or .xlsx file: in an .xls it cannot be checked.' % (i + 1))
                if ext(req['out']) == 'csv' and s['do'] in ('format', 'freeze', 'highlight', 'pivot', 'chart', 'sheet') and not s.get('number'):
                    raise Told('Step %d (%s): a .csv keeps only words and numbers, so this would be lost. Give save_as with an .ods or .xlsx file.' % (i + 1, s['do']))
                try:
                    f(doc, s, notes)
                except Told as err:
                    raise Told('Step %d (%s): %s' % (i + 1, s['do'], err))
                except Exception as err:
                    raise Told('Step %d (%s): LibreOffice did not take it (%s).' % (i + 1, s['do'], str(getattr(err, 'Message', '') or err or type(err).__name__)[:200]))
            if kind == 'text':
                for i in range(doc.DocumentIndexes.Count):
                    doc.DocumentIndexes.getByIndex(i).update()
            save(doc, req['out'], kind, req.get('in'))
        finally:
            doc.close(True)
        return {'holds': tell(desktop, req['out']), 'notes': notes[:20]}
    finally:
        try:
            if desktop is not None:
                desktop.terminate()
            p.wait(5 if desktop is not None else 0)
        except Exception:
            try:
                os.killpg(p.pid, signal.SIGKILL) if hasattr(os, 'killpg') else p.kill()
            except OSError:
                pass

def twice():
    # A stumble that no step caused ('illegal object given!' as it started: CI run 52942240801). All of it is on copies.
    try:
        return main()
    except Told:
        raise
    except Exception:
        return main()

try:
    answer = twice()
except Told as err:
    answer = {'error': str(err)}
except Exception as err:
    answer = {'error': 'LibreOffice could not do it: ' + str(getattr(err, 'Message', '') or err or type(err).__name__)[:300]}
sys.stdout.buffer.write(json.dumps(answer).encode('utf-8'))
`;
