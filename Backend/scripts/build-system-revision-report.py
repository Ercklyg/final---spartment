"""Build the revision register and editable report from actual test artifacts.

Run using a Python environment with python-docx and pypdf. Export the DOCX to
PDF with Word or LibreOffice, then render and inspect every page before delivery.
"""
from pathlib import Path
from datetime import datetime, timezone, timedelta
import csv
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from docx import Document
from docx.shared import Inches, Pt
from docx.enum.section import WD_ORIENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'outputs/system-revisions'
EVIDENCE = OUT / 'evidence'
SOURCE = Path('C:/Users/labol/Downloads/Spartment_Final.pdf')

# Procedures, expected behavior and observed assertions. Evidence is checked
# against executed test names below; expected results never become actual results.
CASES = {
7: ('Extend an active lease; retry the same operation; submit a stale previous end date. Check rent, bills and lease count.', 'One audited extension; stale edit refused; existing rent and charges retained.', 'SQL: repeated extension created one renewal and retained one lease and PHP 3,000 agreed rent.', ['R7 R15:'], ''),
8: ('Confirm a reserved room for a family representative; attempt a second assignment and repeat its email in different case.', 'One responsible account per person/family and one active lease per room; duplicate email refused.', 'SQL: reserved room became occupied with one lease. Second assignment and case-variant email failed without changing the next room.', ['R8 R11 R14:'], ''),
9: ('Record the reported verbal confirmation of the renamed account holders; compare against authorized client records when available.', 'Names are client-confirmed, with the source and limits of confirmation stated.', 'The user reports landlord verbal confirmation of the names. No identity documents or independently verified tenant records were supplied.', [], 'Documentary identity verification remains pending; verbal confirmation has been recorded.'),
10: ('Request private routes while signed out; query another tenant\'s bills, payments and adjustment history under a tenant SQL role.', 'Private records are refused or excluded at HTTP and database layers.', 'HTTP requests returned 401. Cross-tenant SQL queries returned no financial/audit rows; admin operations were refused.', ['R10 R67 R68:'], ''),
11: ('Start five account-finalization transactions against one room using independent PostgreSQL connections.', 'One assignment and one active lease; losing transactions cannot occupy the room.', 'PostgreSQL: one of five transactions succeeded, four failed, and one active lease remained.', [], ''),
12: ('Test occupied, available, reserved and maintenance rooms; try manual occupied status and a stale status transition.', 'States remain distinct; occupancy requires a lease; stale edits are rejected.', 'SQL: four inventory states were counted independently. Manual occupied and stale transitions were refused.', ['R11 R12 R13 R14:', 'R25 R30 R31 R33:'], ''),
13: ('Send five competing reservation updates with the same expected available status. Also submit competing room assignments.', 'Only one reservation change succeeds; a reservation does not create occupancy.', 'PostgreSQL: one reservation accepted and four stale changes refused; room remained reserved without a lease.', [], ''),
14: ('Submit and review an inquiry; reserve its preferred room administratively; create its responsible tenant account on confirmation.', 'Inquiry alone does not occupy a room. Confirmed assignment creates one occupied lease.', 'Local SQL verifies reserved-to-occupied confirmation; existing browser tests verify inquiry/contact handling. A complete authenticated deployment walkthrough remains pending.', ['R8 R11 R14:'], 'Complete the inquiry-to-confirmation walkthrough on the isolated Supabase deployment.'),
15: ('Check expiration at 31, 30, 8 and 7 days; extend the end date and mark a lease ended.', 'Notice starts within 30 days, becomes high priority within 7 days, and follows the current active lease.', 'Logic/SQL: 31-day notice absent; 30/8 normal; 7 high; renewed/ended notice excluded; one renewal audit retained.', ['R15: expiration', 'R7 R15:'], ''),
16: ('Test normal billing, invalid periods/due dates, and mid-month move-in/departure using an agreed charge of PHP 1,250 against PHP 2,500 monthly rent.', 'The entered agreed charge is saved without automatic proration; lease boundaries, due dates and recurring rent remain correct.', 'User reports that mid-month rent is an agreed amount. SQL saved PHP 1,250 for both move-in and departure cases, retained PHP 2,500 monthly rent, and rejected invalid periods/due dates.', ['R16:', 'Room edits target'], ''),
17: ('Repeat the bill-generation request and issue five simultaneous requests for the same lease/type/month.', 'A unique charge remains; retries cannot duplicate rent or utility bills.', 'PostgreSQL: one bill created by five independent connections; four duplicate requests refused.', ['R17:'], ''),
18: ('Enter final electricity PHP 765.40 and water PHP 100.20; reject negative charges; compare against original client bills when available.', 'Entered amounts total PHP 865.60; invalid values rejected; no invented meter rate.', 'User reports verbal confirmation that final utility bill amounts are entered. Synthetic charges totaled PHP 865.60 and negative input failed. Original bills were unavailable.', ['R18:'], 'Historical utility amounts need original bill evidence; the verbally confirmed entry method is recorded.'),
19: ('Adjust PHP 3,000 rent to PHP 2,500 with a reason; retry; submit a stale edit and a reduction below payments.', 'Audit keeps original/revised charges, actor and time; invalid or stale requests save nothing.', 'SQL: one audit recorded PHP 3,000 to PHP 2,500 and the administrator. Retry was safe; stale and below-paid changes failed.', ['R19 R28:'], ''),
20: ('Pay PHP 1,000 toward PHP 3,000, retry the payment ID, and inspect the remaining balance.', 'One payment is recorded and PHP 2,000 stays due.', 'SQL: duplicate retry kept one PHP 1,000 payment. Independent-connection tests also capped total accepted payments at the bill amount.', ['R20 R21 R22 R69:'], ''),
21: ('Attempt payment one cent above the remaining amount and five PHP 1,000 payments against PHP 3,000.', 'Excess is refused; no negative balance or unsupported automatic future credit.', 'SQL rejected the one-cent excess. PostgreSQL accepted three of five PHP 1,000 payments and rejected two.', ['R20 R21 R22 R69:'], ''),
22: ('Record a partial payment against an explicitly selected bill and inspect its bill ID and the other obligations.', 'Payment belongs to its selected bill; no implicit cross-bill allocation.', 'Payment writer tests use the selected bill ID and exact remaining balance; revenue tests separate receipts from bill-month allocations.', ['R20 R21 R22 R69:', 'dashboard revenue counts'], ''),
23: ('Correct PHP 1,000 to PHP 900 with the expected old values and reason; retry; attempt an empty reason.', 'Authorized correction preserves original/revised values and actor; retry saves one audit.', 'SQL correction retained PHP 1,000 and PHP 900, the administrator and reason; duplicate retry created one audit; blank reason failed.', ['R23:'], ''),
24: ('Open rent and utility payment history; filter month/status, paginate, open receipts and correction history.', 'Readable tabular history preserves amounts, filters, receipts and controls.', 'Browser evidence covers ledger filters/pagination, payment details, receipts and correction actions on desktop/mobile.', [], ''),
25: ('Compare room table states/rates against fixtures and verify distinct current inventory counts.', 'Room table matches its records; rates and availability are accurate for the snapshot.', 'SQL inventory and browser room-table checks cover state counts, rates, assignments and availability.', ['R25 R30 R31 R33:'], ''),
26: ('Independently sum charges, receipts by payment date, bill-applied payments and unpaid balances.', 'Every displayed financial indicator has a defined basis and matches the source rows.', 'SQL fixture: August receipts PHP 1,100; payments applied to August bills PHP 1,000; outstanding PHP 4,000; overdue PHP 2,000.', ['R26 R27 R28:'], ''),
27: ('Include a receipt settling an older utility bill; compare cash receipts and selected bill-month collections.', 'The two indicators keep their distinct values instead of being treated as interchangeable.', 'SQL: August cash receipts PHP 1,100 included PHP 100 for an earlier bill; August bill-applied payments were PHP 1,000.', ['R26 R27 R28:'], ''),
28: ('Reconcile outstanding balances after a partial payment and an authorized charge adjustment.', 'Outstanding equals adjusted charges less recorded payments; overdue applies the due-date cutoff.', 'SQL: adjustment and partial payments produced exact reconciled balances; below-paid adjustments were rejected.', ['R19 R28:', 'R26 R27 R28:'], ''),
29: ('Select an inclusive July date range containing June and July bill receipts; test pagination and reversed/invalid/future dates.', 'Receipts use payment dates, exact cents and the same range throughout; invalid ranges read nothing.', 'Logic: two receipts of PHP 0.10 and PHP 0.20 totaled PHP 0.30. Browser screen and range PDF used the same snapshot.', ['R29 R35:', 'R29: invalid'], ''),
30: ('Use four rooms: occupied, available, reserved and maintenance. Divide occupied by all recorded rooms.', 'Occupancy is 1/4 = 25%; unavailable rooms remain identified in the denominator.', 'SQL returned 25% occupancy and one room in each current inventory state.', ['R25 R30 R31 R33:'], ''),
31: ('Compare available-room count with occupied, reserved and maintenance counts.', 'Available vacancy excludes reserved and maintenance; it is not automatically the complement of occupancy.', 'SQL: one available out of four; one reserved and one maintenance remained separate from the occupied room.', ['R25 R30 R31 R33:'], ''),
33: ('Use different monthly rates across room states and sum available rooms only.', 'Potential income excludes occupied, reserved and maintenance rooms and remains an estimate.', 'SQL: the available room contributed PHP 4,100; the maintenance rate PHP 9,000 and other states were excluded.', ['R25 R30 R31 R33:'], ''),
34: ('Inspect dashboard, analytics PDF and CSV for the removed Collection Health presentation.', 'Collection Health and its removed rate/aging sections are absent; required payment risk remains.', 'CSV regression test now omits Collection Health/rate fields. Browser/PDF tests cover its absence and retain payment risk.', ['R34:'], ''),
35: ('Export monthly analytics and a custom range; compare periods, receipt IDs and totals to the displayed snapshot.', 'Export uses the selected period and the same source values.', 'Unit and browser export checks cover periods and values, including PHP 0.30 range arithmetic and the same displayed range snapshot.', ['R29 R35:', 'PDF includes all validation'], ''),
40: ('Reproduce an SMA from three completed source months, then repeat using authenticated genuine historical records.', 'SMA equals the exact three-month average, with recorded source totals and issue cutoff.', 'Synthetic source totals PHP 300, PHP 600 and PHP 900 produced PHP 600. Genuine historical source evidence was not available for this run.', ['R48: a late receipt'], 'Run the calculation against three genuine authorized historical months.'),
41: ('Run with no records, fewer than three months and a missing middle month.', 'Forecast is unavailable with an explanation rather than an invented estimate.', 'Logic and browser tests cover empty/short/missing histories and the unavailable state.', ['a missing source month', 'empty and short histories'], ''),
42: ('Compare a missing month with a dated zero-month confirmation; ensure later confirmation cannot alter an earlier issue date.', 'Unknown remains unknown; only a zero confirmed before issue is usable as known history.', 'Logic and SQL distinguish explicit zero from absent records and prevent a new confirmation from establishing earlier knowledge.', ['R42:', 'R42 R48:'], ''),
43: ('Supply partial current-month and future records and request historical/current/future report months.', 'Incomplete months cannot become completed historical inputs or evaluated targets.', 'Logic tests exclude incomplete targets, current/future source months and payments beyond the evaluation cutoff.', ['selected historical month', 'month boundaries use'], ''),
44: ('Evaluate every eligible completed target using rolling three-month sources and record excluded months.', 'Multiple genuine targets are evaluated when sufficient historical coverage exists.', 'Synthetic rolling tests evaluate multiple targets correctly. Eligible genuine target coverage was not verified in this run.', ['rolling backtests use', 'R44 R45 R48:'], 'Supply and verify sufficient genuine historical coverage for multiple target months.'),
45: ('Compare SMA and previous-month baseline on identical eligible targets and input cutoffs.', 'Both methods use the same target set and independent error computations.', 'Rolling synthetic tests verify matching target months, independent input cutoffs, SMA MAE and previous-month MAE.', ['rolling backtests use', 'R44 R45 R48:'], ''),
48: ('Add a late receipt, a backdated entry and a later correction after a historical forecast issue date.', 'None can leak later knowledge into that earlier estimate.', 'Four targeted tests failed before the fix. They now preserve the original PHP 600 estimate and historical PHP 900 benchmark.', ['R48:', 'R49:', 'R44 R45 R48:'], ''),
49: ('Export source months/totals, issue cutoff, actual cutoff, estimates, actuals, errors and exclusions.', 'Another reviewer can reproduce each supported historical comparison.', 'Automated PDF tests cover the supporting figures and errors. New input snapshots include each source value and cutoff; authentic operational reproduction remains pending.', ['PDF includes all validation', 'R49:'], 'Repeat the exported calculation against verified operational history.'),
51: ('Count late bills within six months and inspect the two-bill rule.', 'Risk is a current/history rule, not a validated prediction of future default.', 'SQL threshold tests and the UI retain the two-late-bill rule and distinguish current overdue balances.', ['R51 R52 R53 R54:'], ''),
52: ('Test one, two and three late bills; test due-today versus past-due balances.', 'One is below the boundary; two and three meet it; unpaid due-today bills are not yet late.', 'SQL: one late bill did not flag; two and three did; a partial balance due today did not add a late bill.', ['R51 R52 R53 R54:'], ''),
53: ('Check zero/insufficient late history and accounts below the two-bill boundary.', 'New registration or an unsupported balance alone cannot establish repeated late-payment risk.', 'SQL does not include accounts below the two-late-bill boundary; an account with no qualifying history receives no repeated-late flag.', ['R51 R52 R53 R54:'], ''),
54: ('Check partial-payment risk effects and document the verbally described landlord review/correction process for disputed bills.', 'Confirmed entry errors use authorized audited corrections; any collection pause requires a separately stated rule.', 'Partial-payment and audited correction tests passed. The user answered yes to the review/correction question; this is recorded as the working interpretation. No collection pause or genuine dispute case was supplied.', ['R51 R52 R53 R54:', 'R19 R28:'], 'Verify a representative dispute review/correction case. Any collection-pause rule remains unspecified.'),
56: ('Compare representative classifications with genuine historical behavior and the administrator\'s assessment.', 'Recorded assessment supports or challenges each classification with reasons.', 'Synthetic boundary testing is complete. No genuine administrator assessment was collected.', [], 'Authorized payment history and administrator review are required.'),
57: ('Review the allowed recommendation actions and their generated steps for automatic tenant penalties or account changes.', 'Outputs remain advisory and require administrator review/agreement for arrangements.', 'Recommendation contract tests validate supportive approved actions, source-bound amounts and administrator/tenant agreement wording.', ['payment proposals split', 'every supported action'], ''),
58: ('Capture the generated Gemini prompt from a controlled fixture and inspect financial, occupancy and action fields.', 'Only the actual supported facts/action IDs and their correct metrics are supplied.', 'Prompt tests verify fact/action selection inputs; provider prose cannot replace server-owned figures or identities.', ['Gemini receives facts'], ''),
59: ('Inspect Gemini request content for tenant names and unnecessary contact details.', 'Tenant names and contact details are excluded from the external prompt.', 'Prompt tests verify omission of names and restriction to fact/action data. Provider logs also omit prompts, credentials and provider prose.', ['Gemini receives facts', 'diagnostic logs omit'], ''),
61: ('Retain prompt, computed inputs and generated output, then obtain the administrator\'s assessment.', 'A genuine reviewed example links all four pieces of evidence.', 'Controlled prompt/response fixtures are tested; no fresh genuine Gemini output with an administrator assessment was collected.', ['Gemini receives facts'], 'Capture a real authorized generation and its administrator assessment.'),
62: ('Use duplicate names, distinct tenant IDs, property totals, partial balances and selected bill months.', 'Every recommendation figure retains its tenant, indicator, scope and period.', 'Contract tests keep identical names separate, group by tenant ID and prevent property totals from being assigned to a tenant.', ['tenant evidence groups', 'identical display names', 'collection facts use'], ''),
63: ('Have the administrator assess collection follow-ups and vacancy recommendations and record reasons.', 'Practical usefulness is assessed by the actual administrator.', 'No administrator usefulness assessment was collected in this run.', [], 'Administrator must review and record an assessment; automated tests cannot supply this opinion.'),
64: ('Simulate invalid replies, quota, provider outage, missing configuration and delayed responses.', 'Dashboard remains usable; saved outputs retain truthful status/time; no invented fresh recommendations.', 'Automated failure tests preserve saved cards and timestamps, bound retries and handle invalid replies/configuration without fabricated output.', ['service failures, invalid responses', 'quota failure preserves', 'provider attempts remain'], ''),
65: ('Reload saved recommendations and simulate failed/late refreshes across months and accounts.', 'Original generation time and data period remain identifiable; failures do not claim new generation.', 'Storage/fallback tests retain generation time, separate scopes and reject older responses overwriting newer state.', ['saving and restoring retains', 'saved recommendations are isolated', 'delayed older requests'], ''),
67: ('Request private routes as a guest and query another tenant\'s finances as a tenant database role.', 'Guests receive 401; tenants cannot retrieve another tenant\'s protected records.', 'Actual local HTTP requests returned 401; SQL RLS tests excluded unrelated financial and audit rows.', ['R10 R67 R68:'], ''),
68: ('Bypass UI controls and directly invoke protected functions and financial/status writes.', 'Server/database authorization enforces the same restrictions.', 'SQL refused tenant calls to adjustment, renewal, forecast and room-status functions. Direct room-status UPDATE was denied.', ['R10 R67 R68:', 'R11 R12 R13 R14:'], ''),
69: ('Use five independent PostgreSQL connections for payments, identical retries, bill generation, room assignment and reservations.', 'Totals never exceed balances; retries do not duplicate records; at most one competing room assignment/reservation wins.', 'All five local PostgreSQL concurrency scenarios passed. Exact accepted/rejected counts and final records are in E-PG.', [], ''),
74: ('Check dashboard/analytics at supported desktop sizes, then repeat at the client\'s measured actual screen resolution.', 'Single-page layout works at the client\'s actual resolution without clipping controls.', 'Browser regression checks cover supported desktop sizes. The client\'s actual display/resolution was not measured.', [], 'Measure the actual client display and repeat the recorded layout checks there.'),
75: ('Use mobile tenant/guest workflows and the new range dialog at narrow widths; inspect horizontal overflow and controls.', 'All functions remain accessible, with deliberate table scrolling where needed.', 'Chrome/mobile browser checks include tenant/guest navigation and range views at 360 and 390 px; screenshots are retained.', [], ''),
76: ('Measure key operations ten times with dataset, device, network and backend state; distinguish local SQL from deployed end-to-end latency.', 'Measurements state conditions, repetitions and failures; no invented timing claims.', 'Ten local repetitions per SQL operation are recorded with synthetic dataset counts and psql connection overhead. Deployed browser/API/Gemini conditions were not measured.', [], 'Run end-to-end response-time measurements on the actual isolated deployment and client conditions.'),
}

def load_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

def requirements():
    result=[]
    for number,page in enumerate(PdfReader(SOURCE).pages,1):
        text=re.sub(r'\s+',' ',page.extract_text() or '')
        for match in re.finditer(r'(\d+)\.\s*\[(SYSTEM(?: AND MANUSCRIPT)?)\]\s*(.*?)(?=\s+\d+\.\s*\[|$)',text):
            body=re.sub(r'\s+[A-F]\.\s+.*$','',match[3]).strip()
            result.append(dict(revision=int(match[1]),kind=match[2],page=number,title=body.split('. ')[0],requirement=body))
    assert len(result)==55 and set(CASES)=={r['revision'] for r in result}
    return result

def paragraph(doc,text,bold=False,size=None):
    p=doc.add_paragraph();r=p.add_run(text);r.bold=bold
    if size:r.font.size=Pt(size)
    return p

def build(report_name='SPARTMENT System Revision Test Results',staging=False):
    reqs=requirements()
    online=OUT/'staging'
    if staging:
        for filename in ['browser-live-initial.json','browser-live-extended.json','browser-live.json']:
            result=load_json(online/filename)
            assert result['stats']['unexpected']==0 and result['stats']['expected']>0,filename
        assert load_json(online/'inquiry-flow.json')['result']=='Pass'
        timing=load_json(online/'online-performance.json')
        assert len(timing['measurements'])==4 and all(x['repetitions']==10 and x['failures']==0 for x in timing['measurements'])
        old=CASES[14];CASES[14]=(old[0],old[1],'Live staging: guest inquiry left the room available; administrator reviewed/contacted, reserved, confirmed one tenant and one lease, then resolved the inquiry. Repeated account creation was refused. Synthetic data only.',old[3],'')
        old=CASES[76];CASES[76]=(old[0],old[1],'Live staging: 10 HTTPS repetitions each for dashboard, analytics, billing workspace and CSV. All 40 responses succeeded. Raw samples, median, p95, maximum and conditions are recorded. Gemini, load testing and adviser-device measurements are excluded.',old[3],'')
    backend=list(ET.parse(online/'backend.xml' if staging else EVIDENCE/'backend.xml').getroot().iter('testcase'))
    assert backend and not any(t.find('failure') is not None for t in backend),'Backend has failed cases'
    browser=load_json(EVIDENCE/'browser-summary.json')
    assert browser['stats']['unexpected']==0,'Browser has unexpected failures'
    pg=load_json(EVIDENCE/'postgres-concurrency.json')
    assert len(pg['results'])==5 and all(r['status']=='Passed' for r in pg['results'])
    checks=load_json(EVIDENCE/'frontend-checks.json')
    assert checks['lintExit']==0 and checks['buildExit']==0
    names=[t.get('name','') for t in backend]
    rows=[]
    ui_revisions={7,14,19,24,25,29,34,35,41,43,49,51,52,57,62,64,65,74,75}
    for req in reqs:
        n=req['revision'];procedure,expected,actual,prefixes,pending=CASES[n]
        for prefix in prefixes:
            assert any(name.startswith(prefix) for name in names),(n,prefix)
        evidence='E-B'+(', E-UI' if n in ui_revisions else '')+(', E-PG' if n in [11,13,17,20,21,69] else '')
        if n in [9,56,63]:evidence='Required client evidence not supplied'
        if n in [9,16,18,54]:evidence=('E-B, ' if n!=9 else '')+'E-VERBAL'
        if n==76:evidence='E-PERF'
        if staging and n in [14,76]:evidence='E-LIVE'
        if staging and n in [7,10,12,13,19,20,21,28,29,75]:evidence+=', E-LIVE'
        if n in [24,74,75]:evidence='E-UI'
        matched=[name for name in names if any(name.startswith(prefix) for prefix in prefixes)]
        rows.append({**req,'case':f'TC-SYS-R{n:03d}','procedure':procedure,'expected':expected,'actual':actual,
                     'status':'Blocked' if pending else 'Passed','evidence':evidence,'backend_tests':'; '.join(matched),
                     'remaining':pending or ('Production release still requires scope-appropriate checks not covered by this report.' if staging else 'Verify the revised version through actual Supabase Auth/API before production release.')})
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'revision-register.json').write_text(json.dumps(rows,indent=2),encoding='utf-8')
    with (OUT/'revision-register.csv').open('w',newline='',encoding='utf-8-sig') as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)
    now=datetime.now(timezone(timedelta(hours=8)))
    counts=Counter(row['status'] for row in rows)
    doc=Document();section=doc.sections[0];section.orientation=WD_ORIENT.LANDSCAPE
    section.page_width=Inches(11.69);section.page_height=Inches(8.27)
    section.top_margin=Inches(.45);section.bottom_margin=Inches(.45)
    section.left_margin=Inches(.45);section.right_margin=Inches(.45)
    for style in doc.styles:
        if style.type==1:
            style.font.name='Times New Roman';style.font.size=Pt(10)
            style.paragraph_format.space_after=Pt(5)
    normal=doc.styles['Normal'];normal.paragraph_format.line_spacing=1.0
    header=section.header.paragraphs[0];header.alignment=1
    header.add_run('BATANGAS STATE UNIVERSITY\nThe National Engineering University\nBalayan Campus\nCollege of Informatics and Computing Sciences').bold=True
    header.paragraph_format.space_after=Pt(3)
    section.header_distance=Inches(.12)
    # Keep the body clear of the repeated institutional header.
    section.top_margin=Inches(.95)
    footer=section.footer.paragraphs[0];footer.alignment=1
    footer.add_run('SPARTMENT system revision verification  |  '+('Local and staging test evidence' if staging else 'Local test evidence')+'  |  Page ')
    field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');footer._p.append(field)
    paragraph(doc,'SYSTEM TEST CASES AND REVISION RESULTS',True,16)
    paragraph(doc,'SPARTMENT: Development of an AI-Driven Apartment Management System with Decision Support for Revenue and Vacancy Management',True,11)
    paragraph(doc,'Researchers: Erick Layug, John Aron M. Caay and Marco A. Labo-Labo')
    paragraph(doc,f'Report prepared: {now:%B %d, %Y, %I:%M %p} (Asia/Manila). Actual execution timestamps remain in the attached machine-readable evidence.')
    version=load_json(EVIDENCE/'source-fingerprint.json')
    paragraph(doc,f'Code version: {version["commit"][:12]} with uncommitted revisions. Source fingerprint: {version["sourceSha256"][:20]}. Revision migrations: 202612090001 and 202612090002.'+(' Staging also includes 202612100001, the hosted announcement-update fix.' if staging else ''))
    paragraph(doc,f'This report maps all 55 system-related revision items. Results within the stated scope: {counts["Passed"]} Passed and {counts["Blocked"]} Blocked. A pass establishes only the described checks; it does not certify genuine operational records or client acceptance.')
    paragraph(doc,f'Checks completed: {len(backend)} backend cases passed; latest browser outcomes across the full run and focused retests: {browser["stats"]["expected"]} passed, {browser["stats"]["skipped"]} skipped, {browser["stats"]["unexpected"]} unresolved; five PostgreSQL concurrency scenarios passed. Frontend lint and build passed. Raw runs preserve earlier failures.',True)
    paragraph(doc,'Local environment: Windows, Node.js, Chrome desktop and Pixel 7 emulation, Vite frontend, PGlite SQL tests, and a separate PostgreSQL 18 cluster on loopback port 55439. Data are synthetic. Local browser APIs are mocked; local PostgreSQL uses synthetic auth.uid/auth.role helpers.'+(' Separate live checks used actual Supabase Auth, Render, Vercel and private Storage without API mocking.' if staging else ' Actual Supabase Auth and hosted integration were not exercised.'))
    if staging:
        paragraph(doc,'Live staging: https://spartment-revisions-staging.vercel.app with a separate Free Supabase project and $0 Render backend. Twelve desktop/mobile workflow checks passed; two login/layout retests passed; ten unsigned HTTP checks passed; the complete inquiry-confirmation flow passed. This environment contains synthetic records only. Production resources were unchanged.',True)
    paragraph(doc,'Client rules reported verbally through the user: one responsible account for one person or family per room; partial payments leave the balance due; mid-month rent is an agreed amount; utilities are final bill amounts entered manually. The user also reports verbal confirmation of tenant names. The reply yes is understood as landlord review/correction of disputed bills. A collection pause was not specified. Original utility bills, identity records and a signed or recorded landlord interview were not supplied.')
    paragraph(doc,'Changes tested: historical forecast cutoffs/corrections, audited bill adjustment, audited lease renewal, guarded reservations and assignment, billing date boundaries, custom collection ranges/PDF, dated zero-month confirmation, risk due-date boundary, and removal of Collection Health from CSV.')
    paragraph(doc,'Status meanings: Passed = the described checks passed within their stated scope. Blocked = a required subcase needs genuine records, a client rule, administrator assessment, or actual device measurement. Blocked rows can contain successful subtests. No signature or client assessment has been invented.')
    for offset in range(0,len(rows),len(rows)):
        doc.add_page_break();paragraph(doc,'System revision test cases',True,12)
        table=doc.add_table(rows=1,cols=6);table.style='Table Grid';table.autofit=False
        widths=[.85,1.25,2.40,2.10,3.35,.80]
        for column,width in zip(table.columns,widths):column.width=Inches(width)
        for cell,width in zip(table.rows[0].cells,widths):cell.width=Inches(width)
        for cell,title in zip(table.rows[0].cells,['Test Case No.','Area / Revision','Procedure','Expected Result','Actual Result / Evidence','Status']):
            cell.text=title
            for run in cell.paragraphs[0].runs:run.bold=True
            shade=OxmlElement('w:shd');shade.set(qn('w:fill'),'D9D9D9');cell._tc.get_or_add_tcPr().append(shade)
        repeat=OxmlElement('w:tblHeader');table.rows[0]._tr.get_or_add_trPr().append(repeat)
        for row in rows:
            cells=table.add_row().cells
            contents=[row['case'],f'R{row["revision"]}: {row["title"]}',row['procedure'],row['expected'],row['actual']+' Evidence: '+row['evidence']+'.'+(' Pending: '+CASES[row['revision']][4] if CASES[row['revision']][4] else ''),row['status']]
            for cell,width,text in zip(cells,widths,contents):
                cell.width=Inches(width);cell.text=text
                for p in cell.paragraphs:
                    p.paragraph_format.space_after=Pt(0)
                    for run in p.runs:run.font.size=Pt(9)
            keep=OxmlElement('w:cantSplit');cells[0]._tc.getparent().get_or_add_trPr().append(keep)
    doc.add_page_break();paragraph(doc,'Evidence index and unresolved requirements',True,14)
    evidence=[
        ('E-B','evidence/backend.xml','Actual backend test names, results and durations. Includes SQL, service and unsigned HTTP tests.'),
        ('E-UI','evidence/browser-summary.json and browser*.json/artifact directories','Latest per-case outcomes plus original full-run/focused-retest results, screenshots, traces and videos where retained. APIs are mocked.'),
        ('E-PG','evidence/postgres-concurrency.json','Five independent-connection concurrency scenarios, engine/version, database and exact observations.'),
        ('E-PERF','evidence/local-performance.json','Ten local samples per SQL operation. Includes dataset, median, maximum and failures; psql overhead is included.'),
        ('E-INITIAL','evidence/forecast-before.txt','Four reproduced forecast failures before correction and their assertion values.'),
        ('E-CHECKS','evidence/frontend-checks.json, frontend-lint.txt and frontend-build.txt','Frontend validation exits and actual build/lint output.'),
        ('E-MATRIX','revision-register.csv and revision-register.json','All 55 original requirements, source PDF page, procedure, expectation, observation and remaining work.'),
        ('E-VERBAL','evidence/client-verbal-confirmation.json','User-relayed verbal confirmation and the interpretation of the brief dispute reply. No landlord signature, interview recording or conversation date is asserted.'),
    ]
    for label,path,description in evidence:paragraph(doc,f'{label}: {path}. {description}')
    if staging:
        paragraph(doc,'E-LIVE: staging/backend.xml, backend-smoke.json, browser-live-initial.json, browser-live-extended.json, browser-live.json, browser-ui-artifacts/, inquiry-flow.json, online-performance.json, dataset.json and deployment-status.json. These are actual staging requests and retained synthetic evidence. Recovery email-template customization is unavailable on the Free/default-mail-provider combination; no external mail delivery or Gemini generation was tested.')
        dataset=load_json(online/'dataset.json')['rows'][0]
        paragraph(doc,'Live synthetic dataset at measurement review: '+', '.join(f'{key}: {value}' for key,value in dataset.items())+'.')
        for item in timing['measurements']:paragraph(doc,f'Live {item["operation"]}: {item["repetitions"]} repetitions; median {item["medianMs"]:.1f} ms; p95 and maximum {item["maximumMs"]:.0f} ms; {item["failures"]} failures.')
        paragraph(doc,'Live timing conditions: Windows and Node.js '+timing['conditions']['node']+'; serial HTTPS requests through Vercel, Render and Supabase; no artificial throttling; first sample retained. Times include network/proxy work. Provider cold starts vary. These observations do not establish an SLA or performance on the adviser display.')
    perf=load_json(EVIDENCE/'local-performance.json')
    paragraph(doc,'Local performance conditions: '+perf['conditions'])
    paragraph(doc,'Synthetic dataset: '+', '.join(f'{key}: {value}' for key,value in perf['dataset'].items())+'.')
    for item in perf['measurements']:paragraph(doc,f'{item["operation"]}: {item["repetitions"]} repetitions; median {item["medianMs"]:.2f} ms; maximum {item["maximumMs"]:.2f} ms; {item["failures"]} failures.')
    paragraph(doc,'Validation notes: the first unrestricted backend run exhausted memory while starting embedded databases. The successful full run used two concurrent test files. The initial full browser run passed 164 cases and failed four forecast expectations. Forecast wording and tests were aligned with the revised issue-date cutoff, then affected cases were rerun; raw failures remain available. The production build retains its bundle-size advisory.')
    doc.add_page_break();paragraph(doc,'Remaining client and deployment verification',True,14)
    for row in rows:
        if row['status']=='Blocked':paragraph(doc,f'R{row["revision"]} - {CASES[row["revision"]][4]}')
    paragraph(doc,('Live authenticated checks covered the operations listed in E-LIVE. Other local subcases retain their stated limits. A hosted tenant-creation failure was reproduced (SQLSTATE 21000: unbounded announcement count UPDATE), corrected with migration 202612100001 and retested successfully through actual Auth/API tenant creation. The incomplete diagnostic account was retained as synthetic test data. ' if staging else 'All locally passed items still require an authenticated smoke test on an isolated deployment. ')+'No production migration or deployment was performed. Original operational totals, identity authenticity and recommendation usefulness have not been certified by these synthetic tests.')
    paragraph(doc,'Forecast interpretation: historical inputs use records created before target-month start and reverse later payment corrections. Actuals use the stated evaluation cutoff and may include later receipts. These are reconstructed comparisons, not forecasts proven to have been issued in the past. Imported records do not prove earlier knowledge. A missing period remains unknown unless a dated zero confirmation establishes coverage at the issue cutoff.')
    paragraph(doc,'Source references: Spartment_Final.pdf, system-related revisions (PDF pages 1-5); Spartment -- Revised Manuscript.pdf, approved objectives/scope and current system descriptions; Test-Cases-System-RESULTS-2026-12-09-updated.pdf, table/report-format reference only. The laundry-system observations and signatures were not reused.')
    signoffs=doc.add_table(rows=1,cols=2)
    for cell,label in zip(signoffs.rows[0].cells,['Tested/reviewed by','Noted by: Mr. Angelo I. Posadas, Capstone Project Adviser']):
        p=cell.paragraphs[0];p.paragraph_format.space_before=Pt(44)
        p.add_run('________________________________________\n'+label+'\nDate: ____________________')
    keep=OxmlElement('w:cantSplit');signoffs.rows[0]._tr.get_or_add_trPr().append(keep)
    assert Path(report_name).name==report_name, 'Use a filename without directory components'
    path=OUT/(report_name+'.docx');doc.save(path)
    (OUT/'report-summary.json').write_text(json.dumps({'preparedAt':now.isoformat(),'backendPassed':len(backend),'browser':browser['stats'],'revisionStatuses':dict(counts),'files':str(path)},indent=2),encoding='utf-8')
    print(json.dumps({'docx':str(path),'backend':len(backend),'revisionStatuses':dict(counts)}))

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--name',default='SPARTMENT System Revision Test Results')
    parser.add_argument('--staging',action='store_true')
    args=parser.parse_args();build(args.name,args.staging)
