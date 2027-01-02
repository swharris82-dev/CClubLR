"""Clubhouse IQ: the building controls' own schedules (1/2027).

Reading: opens each controller that keeps schedules, reads every BACnet schedule
object (name, weekly hours, how many special days, what it writes to) and sends
them to Clubhouse IQ, where Plant > Air side > Schedules shows them.

    python ciq_bas_schedules.py            read and print
    python ciq_bas_schedules.py --send     read, print and send
    python ciq_bas_schedules.py --dev 101,201 --send

It uses the scanner's settings, saved addresses and BACnet port + 1, so the
scanner keeps running meanwhile.

Changing: the control program (ciq_bas_control.py) calls change() for an edit
made in the app. That only happens once schedule editing is turned on there.
change() reads the hours first and stops if they aren't the ones the person was
looking at, saves the old week to schedule_backups, writes only the weekly hours,
reads them back, and puts the old week back if they don't match. Days that
didn't change are sent back exactly as they were. Holidays are never touched.

To put a saved week back by hand, with the control program stopped or not:

    python ciq_bas_schedules.py restore schedule_backups\\<file>.json
"""
import asyncio
import json
import os
import re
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


def spans(events):
    """Occupied stretches of one day in minutes, from [["05:00", 1], ["23:00", 0]]."""
    out, start = [], None
    for t, v in sorted(events or [], key=lambda e: e[0]):
        m = int(t[:2]) * 60 + int(t[3:5])
        if v is not None and v >= 1:
            start = m if start is None else start
        elif start is not None:
            if m > start:
                out.append((start, m))
            start = None
    if start is not None:
        out.append((start, 1440))
    return out


def same(a, b):
    """True when two weeks mean the same hours."""
    a, b = list(a or []), list(b or [])
    return [spans(a[i] if i < len(a) else []) for i in range(7)] == [spans(b[i] if i < len(b) else []) for i in range(7)]


def tags_of(v):
    t = getattr(v, "tagList", None)
    return list(getattr(t, "tagList", t) or [])


def pack(days):
    """A week as plain data, every value with its own BACnet type, for the backup file."""
    return [[{"time": [int(x) for x in tv.time], "tags": [[int(t.tag_number), int(t.tag_lvt), bytes(t.tag_data or b"").hex()] for t in tags_of(tv.value)]}
             for tv in (getattr(d, "daySchedule", None) or [])] for d in days]


def unpack(packed):
    """The BACnet week for pack()'s data."""
    from bacpypes3.basetypes import DailySchedule, TimeValue
    from bacpypes3.constructeddata import AnyAtomic
    from bacpypes3.primitivedata import Tag, TagClass, TagList, Time
    return [DailySchedule(daySchedule=[TimeValue(time=Time(tuple(e["time"])), value=AnyAtomic(TagList([Tag(TagClass.application, n, lvt, bytes.fromhex(h)) for n, lvt, h in e["tags"]])))
                                       for e in day]) for day in packed]


async def guarded(coro, timeout):
    try:
        return await asyncio.wait_for(coro, timeout), None
    except asyncio.CancelledError:
        raise
    except BaseException as e:  # noqa: BLE001
        if isinstance(e, (KeyboardInterrupt, SystemExit)):
            raise
        return None, f"{type(e).__name__}: {e}"[:160]


async def get_week(app, address, oid, timeout):
    """-> (raw days, events) or (None, why)."""
    v, err = await guarded(app.read_property(address, oid, "weekly-schedule"), timeout)
    try:
        days = list(v) if v is not None and not isinstance(v, (str, bytes)) else None
        if days is None or len(days) != 7:
            return None, str(err or v or "no weekly hours")[:120]
        return days, [day_events(d) for d in days]
    except Exception as e:  # noqa: BLE001
        return None, str(e if v is None else v)[:120]


async def put_week(app, address, oid, packed, only, timeout):
    """Write the week, all seven days in one message. A controller that won't take
    that gets just the changed days, one at a time. Returns what went wrong, or ''."""
    days = unpack(packed)
    resp, err = await guarded(app.write_property(address, oid, "weekly-schedule", days), timeout + 4)
    if not err and resp is None:
        return ""
    first = str(err or resp)[:120]
    if err and "Timeout" in err:
        return first  # it may have taken it; the read-back decides
    for i in only:
        resp, err = await guarded(app.write_property(address, oid, "weekly-schedule", days[i], i + 1), timeout + 4)
        if err or resp is not None:
            return f"{first}; one day at a time: {err or resp}"[:200]
    return ""


def new_week(packed, now, want):
    """packed with the changed days rebuilt. Values copy the type this schedule
    already uses. Returns (packed, changed days) or raises ValueError."""
    on = off = None
    for day, ev in zip(packed, now):
        for e in day:
            if len(e["tags"]) != 1:
                raise ValueError("This schedule holds a kind of value the app can't copy.")
    flat = [(e, v) for day, evs in zip(packed, now) for e, v in zip(sorted((x for x in day if x["time"][0] != 255), key=lambda x: (x["time"][0], 0 if x["time"][1] == 255 else x["time"][1])), [x[1] for x in evs])]
    for e, v in flat:
        if v is None and e["tags"][0][0] != 0:
            raise ValueError("This schedule holds a kind of value the app can't copy.")
        if v is not None and v not in (0.0, 1.0):
            raise ValueError("This schedule uses more than on and off, so it has to be changed in Compass.")
        if v == 1.0 and on is None:
            on = e["tags"]
        if v == 0.0 and (off is None or off[0][0] == 0):
            off = e["tags"]
        if v is None and off is None:
            off = e["tags"]
    out, changed = [], []
    for i in range(7):
        if spans(now[i]) == spans(want[i]):
            out.append(packed[i])
            continue
        changed.append(i)
        day = []
        for a, b in spans(want[i]):
            if on is None or (b < 1440 and off is None):
                raise ValueError("This schedule has no on and off times yet to copy, so set the first ones in Compass.")
            day.append({"time": [a // 60, a % 60, 0, 0], "tags": on})
            if b < 1440:
                day.append({"time": [b // 60, b % 60, 0, 0], "tags": off})
        out.append(day)
    return out, changed


def save_backup(folder, dev, instance, packed, why):
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{dev}_schedule_{instance}_{time.strftime('%Y-%m-%d_%H%M%S')}.json")
    n = 2
    while os.path.exists(path):  # never over an older one
        path, n = re.sub(r"(_\d+x)?\.json$", f"_{n}x.json", path), n + 1
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"device": dev, "instance": instance, "saved": time.strftime("%Y-%m-%d %H:%M:%S"), "why": why, "week": packed}, f, indent=1)
    return path


async def change(app, address, oid, dev, instance, want, expect, timeout=6.0, folder=None, settle=3.0):
    """One edit from the app. -> (ok, message, the hours there now or None)."""
    raw, now = await get_week(app, address, oid, timeout)
    if raw is None:
        return False, f"Could not read the hours first, so nothing was written: {now}"[:280], None
    if not same(now, expect):
        return False, "The hours on the controller are not the ones you were looking at. Nothing was written. Check them and try again.", now
    # Occupied by default would make an "unoccupied" day occupied, so leave those alone.
    dv, err = await guarded(app.read_property(address, oid, "schedule-default"), timeout)
    if err and "unknown-property" not in err:
        return False, f"Could not read what this schedule does outside its hours, so nothing was written: {err}"[:280], now
    try:
        d = atom(dv) if dv is not None and not isinstance(dv, str) else None
    except Exception:  # noqa: BLE001
        d = 1.0
    if d is not None and d >= 1:
        return False, "This schedule is occupied unless its hours say otherwise, so change it in Compass. Nothing was written.", now
    packed = pack(raw)
    try:
        new, changed = new_week(packed, now, want)
    except ValueError as e:
        return False, f"{e} Nothing was written.", now
    if not changed:
        return True, "It was already set to these hours.", now
    try:
        path = save_backup(folder or os.path.join(HERE, "schedule_backups"), dev, instance, packed, "before a change from the app")
    except OSError as e:
        return False, f"Could not save the old hours first, so nothing was written: {e}"[:280], now
    err = await put_week(app, address, oid, new, changed, timeout)
    await asyncio.sleep(settle)
    _raw, got = await get_week(app, address, oid, timeout)
    if _raw is not None and same(got, want):
        return True, f"Written and read back. Old hours saved on the HVAC PC as {os.path.basename(path)}.", got
    if _raw is not None and same(got, now):
        return False, f"The controller did not take the change. The old hours are still there. {err}".strip()[:280], got
    # Half written, or no answer: put the old week back and say how that went.
    await put_week(app, address, oid, packed, changed, timeout)
    await asyncio.sleep(settle)
    _raw, got = await get_week(app, address, oid, timeout)
    if _raw is not None and same(got, now):
        return False, f"The change did not read back right, so the old hours were put back. {err}".strip()[:280], got
    return False, f"CHECK THIS SCHEDULE IN COMPASS. The change did not read back right and the old hours could not be confirmed. They are saved on the HVAC PC as {os.path.basename(path)}.", got if _raw is not None else None


class Reader:
    """The few scanner calls read_device needs, on another program's BACnet connection."""

    def __init__(self, app, timeout):
        self.app, self.timeout = app, timeout

    async def rp(self, address, oid, prop, idx=None):
        return await guarded(self.app.read_property(address, oid, prop, idx), self.timeout)

    async def object_list(self, addr, dev):
        from bacpypes3.primitivedata import ObjectIdentifier
        oid = ObjectIdentifier(f"device,{dev}")
        v, err = await self.rp(addr, oid, "object-list")
        if v is not None and not isinstance(v, str):
            try:
                return list(v)
            except TypeError:
                pass
        n, err = await self.rp(addr, oid, "object-list", 0)
        if n is None:
            raise RuntimeError(f"object-list: {err}")
        out = []
        for i in range(1, min(int(n), 5000) + 1):
            o, _ = await self.rp(addr, oid, "object-list", i)
            if o is not None:
                out.append(o)
        return out


async def read_device(sc, short_obj, to_value, dev, addr):
    out = []
    objs = [o for o in await sc.object_list(addr, dev) if str(o[0]) == "schedule"][:MAX_SCHEDULES]
    for o in objs:
        e = {"dev": dev, "instance": int(o[1]), "name": "", "description": "", "week": [], "exceptions": 0, "value": None, "default": None, "refs": []}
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
        v, _ = await sc.rp(addr, o, "schedule-default")
        try:
            e["default"] = atom(v) if v is not None else None
        except Exception:  # noqa: BLE001
            pass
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


async def restore(path):
    """Put a saved week back."""
    import ciq_bas_scan as scan
    from bacpypes3.pdu import Address
    from bacpypes3.primitivedata import ObjectIdentifier
    with open(path, encoding="utf-8-sig") as f:
        b = json.load(f)
    dev, inst = int(b["device"]), int(b["instance"])
    cfg = scan.load_settings()
    sc = scan.Scanner(cfg, port=cfg["port"] + 1)
    await asyncio.sleep(1)
    a = (sc.cache.get("devices", {}).get(str(dev)) or {}).get("address") or (cfg.get("extra_devices") or {}).get(str(dev))
    if not a:
        print(f"Controller {dev}: address not known.")
        return
    addr, oid, want = Address(a), ObjectIdentifier(f"schedule,{inst}"), [day_events(d) for d in unpack(b["week"])]
    raw, now = await get_week(sc.app, addr, oid, 6.0)
    if raw is None:
        print("Could not read the schedule, so nothing was written:", now)
        return
    save_backup(os.path.join(HERE, "schedule_backups"), dev, inst, pack(raw), "before a restore by hand")
    err = await put_week(sc.app, addr, oid, b["week"], range(7), 6.0)
    await asyncio.sleep(3)
    raw, now = await get_week(sc.app, addr, oid, 6.0)
    print(f"Schedule {inst} on {dev}: " + ("the saved hours are back." if raw is not None and same(now, want) else f"NOT confirmed, check it in Compass. {err}"))


async def main():
    if len(sys.argv) > 2 and sys.argv[1] == "restore":
        await restore(sys.argv[2])
        return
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
