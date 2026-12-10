"""Time-limited shadow comparison. No secrets, git writes, or deployment."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import partial
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import Request, urlopen

PUBLIC = 'https://taggens.github.io/parnumaa-ohukeskus-avalik/data/'
NAMES = ('radar','power','warnings','roads-fallback','rivers','marine','observation-history','state')
SCRIPTS = {
    'radar': (('radar',), (('update_public_radar.py','docs/data/radar.json'),), 0),
    'power': (('power',), (('update_power.py','--output','docs/data/power.json'),), 12*60),
    'warnings': (('warnings',), (('update_official_warnings.py','--output','docs/data/warnings.json'),), 12*60),
    'roads-fallback': (('roads-fallback',), (('update_roads_fallback.py',),), 12*60),
    'rivers': (('rivers',), (('update_rivers.py','--output','docs/data/rivers.json'),), 45*60),
    'marine': (('marine','observation-history'), (('update_marine.py','--output','docs/data/marine.json'),('update_observation_history.py',)), 17*60),
}
FIELDS = {'radar':'frame','power':'attempted_at_utc','warnings':'checked_at_utc',
          'roads-fallback':'checked_at_utc','rivers':'generated_at_utc',
          'marine':'generated_at_utc','state':'published_at_utc'}


def stamp(obj, name):
    v = obj.get(FIELDS.get(name))
    if name == 'radar':
        return v if type(v) is int and v > 0 else None
    if isinstance(v,str):
        try:
            t = datetime.fromisoformat(v)
            return t.timestamp() if t.tzinfo else None
        except ValueError:
            pass
    return None


def load(path):
    data = json.loads(path.read_bytes())
    if not isinstance(data,dict):
        raise ValueError('not an object')
    return data


def collect(source, root, work, baseline, start):
    names, commands, gap = SCRIPTS[source]
    initial = stamp(baseline[source],source)
    if gap and initial and start-initial < gap:
        return source, 'not_due', {}, 0
    before = time.monotonic()
    stage = work/source
    shutil.copytree(root/'scripts', stage/'scripts', ignore=shutil.ignore_patterns('__pycache__'))
    shutil.copytree(root/'docs/data',stage/'docs/data')
    try:
        log=[]
        for command in commands:
            result = subprocess.run([sys.executable,'-B',f'scripts/{command[0]}',*command[1:]], cwd=stage,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=100, check=False)
            log.append(result.stdout.decode(errors='replace')[-350:])
            if result.returncode:
                raise ValueError(f'collector exit {result.returncode}: {log[-1]}')
        data={n:load(stage/'docs/data'/f'{n}.json') for n in names}
        if any(data[n].get('schema')!=baseline[n].get('schema') for n in names):
            raise ValueError('schema mismatch')
        value = stamp(data[source],source)
        if value is None or value > time.time()+120 or (initial is not None and value < initial):
            raise ValueError('missing, future or regressing timestamp')
        if source=='radar' and not data[source].get('image'):
            raise ValueError('missing radar image')
        if source=='radar' and value==initial:
            return source,'same_frame',{},round(time.monotonic()-before,3)
        outcome = 'source_unavailable' if data[source].get('status')=='unavailable' else 'ready'
        return source,outcome,data,round(time.monotonic()-before,3)
    except (OSError,ValueError,subprocess.TimeoutExpired) as exc:
        print(f'{source}: {exc}',file=sys.stderr)
        return source,'collector_failed',{},round(time.monotonic()-before,3)


def public(name):
    try:
        req = Request(f'{PUBLIC}{name}.json?shadow={time.time_ns()}',headers={'Cache-Control':'no-cache'})
        with urlopen(req,timeout=10) as result:
            data=json.load(result)
        return {'timestamp':stamp(data,name),'status':data.get('status'),'ok':True}
    except (OSError,ValueError,AttributeError):
        return {'ok':False}


def run(root, output):
    start=time.time()
    baseline={n:load(root/'docs/data'/f'{n}.json') for n in NAMES}
    with tempfile.TemporaryDirectory() as temp:
        t=Path(temp)
        candidate=dict(baseline)
        with ThreadPoolExecutor(max_workers=6) as pool:
            rows=list(pool.map(partial(collect,root=root,work=t,baseline=baseline,start=start), SCRIPTS))
        for _,_,updates,_ in rows:
            candidate.update(updates)
        # One atomic local artifact; public GH Pages sees none of these writes.
        payload=t/'candidate.tmp'
        payload.write_text(json.dumps(candidate,ensure_ascii=False,sort_keys=True))
        candidate_ready=time.time()
        payload.replace(t/'candidate.json')
        assert set(load(t/'candidate.json'))==set(NAMES)
        digest=hashlib.sha256((t/'candidate.json').read_bytes()).hexdigest()
    with ThreadPoolExecutor(max_workers=8) as pool:
        public_data=dict(zip(NAMES,pool.map(public,NAMES),strict=True))
    report={'start':start,'candidate_ready':candidate_ready,'candidate_sha256':digest,
            'file_count':len(candidate),'public_sample_time':time.time(),
            'sources':{s:{'outcome':status,'seconds':elapsed} for s,status,_,elapsed in rows},
            'files':{n:{'candidate_timestamp':stamp(candidate[n],n),'candidate_status':candidate[n].get('status'),
                        'baseline_timestamp':stamp(baseline[n],n),'public':public_data[n]} for n in NAMES}}
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report))
    return report


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
