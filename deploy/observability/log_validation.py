"""Independent, closed-schema validation of WeFix website events."""
import json
import re

MAX_BATCH = 128
MAX_LINE_BYTES = 512
MAX_AGE_NS = 60 * 1_000_000_000
MAX_FUTURE_NS = 5 * 1_000_000_000
REQUIRED_FIELDS = frozenset(("schema","event","operation","status","duration_ms"))
REQUEST_ID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")
OPERATIONS = frozenset(("auth","support","help","processing","waitlist","app","website"))

def unique_pairs(pairs):
    result={}
    for k,v in pairs:
        if k in result:
            raise ValueError("duplicate key")
        result[k]=v
    return result

def validate_line(line):
    try:
        if type(line) is not str or not 1<=len(line)<=MAX_LINE_BYTES or not line.isascii() or any(ord(c)<32 or ord(c)==127 for c in line):
            return None
        obj=json.loads(line,object_pairs_hook=unique_pairs)
        if type(obj) is not dict or set(obj) not in (REQUIRED_FIELDS, REQUIRED_FIELDS | {"requestId"}):
            return None
        if "requestId" in obj and (type(obj["requestId"]) is not str or REQUEST_ID.fullmatch(obj["requestId"]) is None):
            return None
        if type(obj["schema"]) is not int or obj["schema"]!=1 or obj["event"]!="http_response" or obj["operation"] not in OPERATIONS:
            return None
        if type(obj["status"]) is not int or not 100<=obj["status"]<=599 or type(obj["duration_ms"]) is not int or not 0<=obj["duration_ms"]<=3600000:
            return None
        return json.dumps(obj,sort_keys=True,separators=(",",":"),allow_nan=False)
    except Exception:
        return None

def validate_batch(records, *, now_ns):
    if type(now_ns) is not int or now_ns<=0 or type(records) not in (tuple,list) or len(records)>MAX_BATCH:
        return ()
    result=[]
    for record in records:
        if type(record) is not tuple or len(record)!=2:
            continue
        stamp,line=record
        if type(stamp) is not int or stamp<=now_ns-MAX_AGE_NS or stamp>now_ns+MAX_FUTURE_NS:
            continue
        safe=validate_line(line)
        if safe is not None:
            result.append((stamp,safe))
    return tuple(result)
