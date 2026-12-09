"""Preserve raw browser runs and summarize the latest result for each case."""
from pathlib import Path
import hashlib
import json
import subprocess
from datetime import datetime, timezone

ROOT=Path(__file__).resolve().parents[2]
EVIDENCE=ROOT/'outputs/system-revisions/evidence'

def specs(node):
    for spec in node.get('specs',[]):
        for test in spec.get('tests',[]):yield spec,test
    for child in node.get('suites',[]):yield from specs(child)

def summarize():
    files=['browser.json','browser-retest.json','browser-final-retest.json','browser-forecast-final.json']
    latest={};runs=[]
    for name in files:
        path=EVIDENCE/name
        if not path.exists():continue
        data=json.loads(path.read_text(encoding='utf-8'))
        runs.append({'file':name,'stats':data['stats']})
        for spec,test in specs(data):
            title=spec['title'].replace('paying an October bill in November updates October forecast history on return to analytics','paying an October bill in November preserves the earlier November forecast on return to analytics')
            key=(spec['file'],title,test['projectName'])
            latest[key]={'file':spec['file'],'title':title,'project':test['projectName'],'status':test['status'],'source':name}
    result={'preparedAt':datetime.now(timezone.utc).isoformat(),'method':'Latest result by file, case title and browser project. Raw full-run failures and focused retests are preserved.',
            'stats':{'expected':sum(r['status']=='expected' for r in latest.values()),'unexpected':sum(r['status'] not in ['expected','skipped'] for r in latest.values()),'skipped':sum(r['status']=='skipped' for r in latest.values())},
            'runs':runs,'cases':list(latest.values())}
    assert len(latest)==168, f'Expected 168 distinct browser cases, got {len(latest)}'
    (EVIDENCE/'browser-summary.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    commit=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    files=subprocess.check_output(['git','ls-files','-z','--cached','--others','--exclude-standard','Backend','Frontend','Documentation'],cwd=ROOT).decode().split('\0')
    hashes={file:hashlib.sha256((ROOT/file).read_bytes()).hexdigest() for file in files if file and (ROOT/file).is_file()}
    combined=hashlib.sha256(json.dumps(hashes,sort_keys=True).encode()).hexdigest()
    (EVIDENCE/'source-fingerprint.json').write_text(json.dumps({'commit':commit,'workingTree':'modified, not committed','sourceSha256':combined,'files':hashes},indent=2),encoding='utf-8')
    print(json.dumps(result['stats']))

if __name__=='__main__':summarize()
