from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT / 'Avirasphere-360-Studio-Sales-Sheet.docx'
IMG = ROOT / 'assets' / 'avirasphere-360-studio-hero.png'

def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr(); shd = OxmlElement('w:shd'); shd.set(qn('w:fill'), fill); tcPr.append(shd)
def margins(cell, top=100, start=140, bottom=100, end=140):
    tc = cell._tc; tcPr = tc.get_or_add_tcPr(); mar = tcPr.first_child_found_in('w:tcMar')
    if mar is None: mar = OxmlElement('w:tcMar'); tcPr.append(mar)
    for side, val in [('top',top),('start',start),('bottom',bottom),('end',end)]:
        node = mar.find(qn('w:'+side))
        if node is None: node = OxmlElement('w:'+side); mar.append(node)
        node.set(qn('w:w'), str(val)); node.set(qn('w:type'), 'dxa')
def borderless(table):
    tblPr = table._tbl.tblPr; borders = OxmlElement('w:tblBorders')
    for edge in ('top','left','bottom','right','insideH','insideV'):
        e = OxmlElement('w:'+edge); e.set(qn('w:val'),'nil'); borders.append(e)
    tblPr.append(borders)
def set_cell_text(cell, title, body):
    cell.text=''; p=cell.paragraphs[0]; p.paragraph_format.space_after=Pt(3)
    r=p.add_run(title); r.bold=True; r.font.size=Pt(10); r.font.color.rgb=RGBColor(81,66,200)
    p=cell.add_paragraph(body); p.paragraph_format.space_after=Pt(0); p.paragraph_format.line_spacing=1.05
    for r in p.runs: r.font.size=Pt(8.4); r.font.color.rgb=RGBColor(55,57,70)
    cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.TOP; margins(cell)

doc=Document(); sec=doc.sections[0]; sec.top_margin=Inches(.42); sec.bottom_margin=Inches(.38); sec.left_margin=Inches(.58); sec.right_margin=Inches(.58)
styles=doc.styles; styles['Normal'].font.name='Aptos'; styles['Normal'].font.size=Pt(9); styles['Normal'].font.color.rgb=RGBColor(55,57,70)

p=doc.add_paragraph(); p.paragraph_format.space_after=Pt(1); r=p.add_run('AVIRASPHERE'); r.bold=True; r.font.size=Pt(11); r.font.color.rgb=RGBColor(103,87,231)
p=doc.add_paragraph(); p.paragraph_format.space_after=Pt(3); r=p.add_run('Turn every vehicle into an immersive showroom.'); r.bold=True; r.font.size=Pt(25); r.font.color.rgb=RGBColor(23,25,37)
p=doc.add_paragraph('Avirasphere 360 Studio helps dealer and agency teams build, publish, and manage 360° tours from the Business Center they already use.'); p.paragraph_format.space_after=Pt(8)
if IMG.exists():
    p=doc.add_paragraph(); p.paragraph_format.space_after=Pt(8); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run().add_picture(str(IMG), width=Inches(7.25), height=Inches(2.15))

t=doc.add_table(rows=1, cols=3); t.alignment=WD_TABLE_ALIGNMENT.CENTER; t.autofit=True; borderless(t)
items=[('Explore every angle','Multi-scene 360° panoramas, responsive controls, and optional auto-rotation help shoppers stay oriented.'),('Guide the journey','Use hotspots, scene navigation, vehicle spins, and image galleries to put the right detail in reach.'),('Publish with confidence','Share or embed tours from an account-scoped workspace, with a repeatable Task Manager fulfillment path.')]
for c,(a,b) in zip(t.rows[0].cells,items): shade(c,'F6F7FA'); set_cell_text(c,a,b)

p=doc.add_paragraph(); p.paragraph_format.space_before=Pt(8); p.paragraph_format.space_after=Pt(3); r=p.add_run('Built for modern vehicle merchandising'); r.bold=True; r.font.size=Pt(13); r.font.color.rgb=RGBColor(23,25,37)
p=doc.add_paragraph('Studio gives your team a focused way to turn imagery into an experience shoppers can control—across desktop and mobile, in listings, campaigns, and follow-up messages. Business Center launch and account-scoped access keep every client workspace organized.'); p.paragraph_format.space_after=Pt(7)

t=doc.add_table(rows=1, cols=2); t.alignment=WD_TABLE_ALIGNMENT.CENTER; borderless(t)
set_cell_text(t.cell(0,0),'Ideal for','Automotive dealers • equipment dealers • dealership agencies • inventory and merchandising teams')
set_cell_text(t.cell(0,1),'Start a practical pilot','Map Studio to one inventory push, one showroom workflow, or one client account. We’ll help define the path from capture to published tour.')

p=doc.add_paragraph(); p.paragraph_format.space_before=Pt(9); p.paragraph_format.space_after=Pt(2); r=p.add_run('Book a 360 Studio demo'); r.bold=True; r.font.size=Pt(15); r.font.color.rgb=RGBColor(81,66,200)
p=doc.add_paragraph('info@avirasphere.com  •  601-265-1324  •  avirasphere.com/contact-us/'); p.paragraph_format.space_after=Pt(0)

doc.save(OUT); print(OUT)
