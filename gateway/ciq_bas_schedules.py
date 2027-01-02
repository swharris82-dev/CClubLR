"""Clubhouse IQ: read the building controls' own schedules once (1/2027).

Read only. It never writes to the BAS and it doesn't replace any running
program. It opens each controller that keeps schedules, reads every BACnet
schedule object (name, weekly hours, how many special days, what it writes to)
and sends them to Clubhouse IQ, where Plant > Air side > Schedules shows them.

    python ciq_bas_schedules.py            read and print
    python ciq_bas_schedules.py --send     read, print and send
    python ciq_bas_schedules.py --dev 101,201 --send

Run it again after hours are changed in Compass. It uses the scanner's settings,
saved addresses and BACnet port + 1, so the scanner keeps running meanwhile.
"""
import asyncio
import json
import os
import ssl
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # the .bat starts Python with -I, which leaves this folder out

DEFAULT_DEVS = [101, 201]  # the two global controllers
MAX_SCHEDULES = 150


def atom(v):
    """The number in a time/value pair: 1, 0, another number, or None for null."""
    tags = getattr(v, "tagList", None)
    if tags is None:
        try:
            return float(v)
        except Exception:  # noqa: BLE001
            return {"active": 1.0, "inactive": 0.0, "true": 1.0, "false": 0.0}.get(str(v).lower())
    from bacpypes3.primitivedata import Boolean, Enumerated, Integer, Real, Unsigned
    kind = {1: Boolean, 2: Unsigned, 3: Integer, 4: Real, 9: Enumerated}.get(int(tags[0].tag_number))
    if kind is None:
        return None
    x = v.cast_out(kind)
    return (1.0 if bool(x) else 0.0) if kind is Boolean else float(x)


def day_events(day):
    """One day -> [["05:00", 1], ["23:00", 0]]. Entries with no hour are left out."""
    out = []
    for tv in (getattr(day, "daySchedule", None) or []):
        t = tv.time
        if t[0] == 255:
            continue
        out.append([f"{int(t[0]):02d}:{0 if t[1] == 255 else int(t[1]):02d}", atom(tv.value)])
    return sorted(out, key=lambda e: e[0])


async def read_device(sc, short_obj, to_value, dev, addr):
    out = []
    objs = [o for o in await sc.object_list(addr, dev) if str(o[0]) == "schedule"][:MAX_SCHEDULES]
    for o in objs:
        e = {"dev": dev, "instance": int(o[1]), "name": "", "description": "", "week": [], "exceptions": 0, "value": None, "refs": []}
        v, _ = await sc.rp(addr, o, "object-name")
        e["name"] = str(v) if v is not None else ""
        v, _ = await sc.rp(addr, o, "description")
        e["description"] = str(v) if v is not None else ""
        v, err = await sc.rp(addr, o, "weekly-schedule")
        try:
            e["week"] = [day_events(d) for d in list(v)[:7]] if v is not None else []
        except Exception as ex:  # noqa: BLE001
            err = ex
        if not e["week"]:
            print(f"  {dev} schedule {e['instance']} {e['name']!r}: no weekly hours ({err})", flush=True)
        v, _ = await sc.rp(addr, o, "exception-schedule")
        try:
            e["exceptions"] = len(list(v)) if v is not None else 0
        except Exception:  # noqa: BLE001
            pass
        v, _ = await sc.rp(addr, o, "present-value")
        try:
            e["value"] = atom(v) if v is not None else None
        except Exception:  # noqa: BLE001
            x = to_value(v)
            e["value"] = x if isinstance(x, (int, float)) else None
        v, _ = await sc.rp(addr, o, "list-of-object-property-references")
        try:
            for r in (list(v) if v is not None else []):
                d = getattr(r, "deviceIdentifier", None)
                e["refs"].append([int(d[1]) if d is not None else dev, short_obj(r.objectIdentifier)])
        except Exception:  # noqa: BLE001
            pass
        out.append(e)
    return out


def text_of(s):
    days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    lines = [f"{s['dev']} schedule {s['instance']}: {s['name']} {s['description']}".rstrip()]
    for i, d in enumerate(s["week"]):
        lines.append(f"    {days[i]}  " + (", ".join(f"{t} {'null' if v is None else int(v) if v == int(v) else v}" for t, v in d) or "nothing"))
    if s["refs"]:
        lines.append("    writes to " + ", ".join(f"{d} {o}" for d, o in s["refs"]))
    return "\n".join(lines)


def send(cfg, found):
    body = json.dumps({"schedules": found}).encode()
    req = urllib.request.Request(cfg["server_url"] + "/api/plant/bas/schedules", data=body, method="POST",
                                 headers={"Content-Type": "application/json", "X-Plant-Key": cfg["plant_key"]})
    with urllib.request.urlopen(req, timeout=60, context=ssl.create_default_context()) as r:
        return r.read()[:200].decode(errors="replace")


async def main():
    import ciq_bas_scan as scan
    cfg = scan.load_settings()
    want = sys.argv[sys.argv.index("--dev") + 1] if "--dev" in sys.argv and sys.argv.index("--dev") + 1 < len(sys.argv) else ""
    devs = [int(x) for x in want.split(",") if x.strip().isdigit()] or list(cfg.get("schedule_devices") or DEFAULT_DEVS)
    sc = scan.Scanner(cfg, port=cfg["port"] + 1)
    await asyncio.sleep(1)
    addrs = {int(k): v.get("address") for k, v in sc.cache.get("devices", {}).items() if v.get("address")}
    for k, v in (cfg.get("extra_devices") or {}).items():
        addrs.setdefault(int(k), v)
    found = []
    for dev in devs:
        if not addrs.get(dev):
            print(f"Controller {dev}: address not known yet. The scanner has not found it.", flush=True)
            continue
        try:
            got = await read_device(sc, scan.short_obj, scan.to_value, dev, addrs[dev])
            print(f"Controller {dev}: {len(got)} schedules", flush=True)
            found += got
        except Exception as e:  # noqa: BLE001
            print(f"Controller {dev} at {addrs[dev]}: could not read schedules: {e}", flush=True)
    print(time.strftime("Read %Y-%m-%d %H:%M"))
    print("\n".join(text_of(s) for s in found) or "No schedules were read.")
    if "--send" in sys.argv and found:
        try:
            print("Sent to Clubhouse IQ:", send(cfg, found))
        except Exception as e:  # noqa: BLE001
            print("Could not send:", e)


if __name__ == "__main__":
    asyncio.run(main())
