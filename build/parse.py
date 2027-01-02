"""Apple Health export -> dashboard JSON.

Streams export.xml once, derives everything the dashboard needs, and writes
identity-stripped JSON into docs/data/.

Nothing that leaves this script contains a name, a date of birth, or a
coordinate. Dates, numbers and muscle-group labels only.

    python build/parse.py [--export <path to apple_health_export>]
"""
from __future__ import annotations

import argparse
import calendar
import collections
import csv
import datetime as dt
import json
import os
import re
import statistics as st
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import config as C  # noqa: E402

ATTR = re.compile(rb'([A-Za-z]+)="([^"]*)"')
OUT_DIR = os.path.join(ROOT, "docs", "data")

# Local-time helpers ---------------------------------------------------------


def epoch(b: bytes) -> int:
    """'2026-01-02 12:15:19 +0530' -> unix seconds."""
    y, mo, d = int(b[0:4]), int(b[5:7]), int(b[8:10])
    h, mi, s = int(b[11:13]), int(b[14:16]), int(b[17:19])
    base = calendar.timegm((y, mo, d, h, mi, s, 0, 0, 0))
    if len(b) >= 25 and b[20:21] in (b"+", b"-"):
        off = int(b[21:23]) * 3600 + int(b[23:25]) * 60
        base -= off if b[20:21] == b"+" else -off
    return base


def day(b: bytes) -> str:
    return b[:10].decode()


def minutes(a: int, b: int) -> float:
    return (b - a) / 60.0


def median(xs):
    xs = [x for x in xs if x is not None]
    return round(st.median(xs), 2) if xs else None


def pct(xs, p):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    return round(xs[min(len(xs) - 1, int(len(xs) * p))], 2)


def r(x, n=2):
    return None if x is None else round(x, n)


# ---------------------------------------------------------------- collection


class Collector:
    def __init__(self):
        self.hr = []                                   # (ts, bpm)
        self.steps = []                                # (local_date, start, end, count, is_watch)
        self.hrv = []                                  # (ts, ms)
        self.resp = []                                 # (ts, rpm)
        self.daily = collections.defaultdict(lambda: collections.defaultdict(float))
        self.sleep = []                                # (start_ts, end_ts, stage, local_start)
        self.workouts = []
        self.nutrition = []                            # (ts, local_date, key, value, log_id)
        self.body = collections.defaultdict(dict)      # date -> {weight,bodyfat,lean,bmi}
        self.vo2 = []                                  # (date, value)
        self.resting_hr = []                           # (date, bpm) when Apple still publishes it

    # -- per-record dispatch ------------------------------------------------
    def record(self, a: dict, meta: dict):
        t = a.get(b"type", b"").decode()
        sd = a.get(b"startDate")
        if not sd:
            return
        short = t.replace("HKQuantityTypeIdentifier", "").replace("HKCategoryTypeIdentifier", "")
        d = day(sd)
        try:
            val = float(a[b"value"]) if b"value" in a else None
        except ValueError:
            val = None

        if short == "HeartRate" and val:
            self.hr.append((epoch(sd), val))
        elif short == "HeartRateVariabilitySDNN" and val:
            self.hrv.append((epoch(sd), val))
        elif short == "RespiratoryRate" and val:
            self.resp.append((epoch(sd), val))
        elif short == "RestingHeartRate" and val:
            self.resting_hr.append((d, val))
        elif short == "VO2Max" and val:
            self.vo2.append((d, val))
        elif short in ("StepCount", "DistanceWalkingRunning", "FlightsClimbed",
                       "ActiveEnergyBurned", "BasalEnergyBurned", "AppleExerciseTime"):
            if val:
                if short == "StepCount":
                    # Held as intervals, not summed here: the watch and the phone
                    # both log steps and their windows overlap, so the day's total
                    # is resolved in dedupe_steps() rather than by addition. The
                    # local date travels with the record so days stay aligned
                    # with every other metric when the timezone moves.
                    self.steps.append((d, epoch(sd), epoch(a.get(b"endDate", sd)), val,
                                       "Watch" in a.get(b"sourceName", b"").decode()))
                else:
                    self.daily[d][short] += val
        elif short == "BodyMass" and val:
            self.body[d]["weight"] = val
        elif short == "BodyFatPercentage" and val:
            self.body[d]["bodyfat"] = val * 100 if val < 1 else val
        elif short == "LeanBodyMass" and val:
            self.body[d]["lean"] = val
        elif short == "BodyMassIndex" and val:
            self.body[d]["bmi"] = val
        elif short == "SleepAnalysis":
            stage = a.get(b"value", b"").decode().replace("HKCategoryValueSleepAnalysis", "")
            self.sleep.append((epoch(sd), epoch(a.get(b"endDate", sd)), stage, sd[:19].decode()))
        elif short.startswith("Dietary") and val is not None:
            self.nutrition.append((epoch(sd), d, short, val, meta.get("BevelFoodLogId")))

    def workout(self, a: dict, meta: dict, stats: dict):
        sd = a.get(b"startDate")
        if not sd:
            return
        self.workouts.append({
            "date": day(sd),
            "start": epoch(sd),
            "end": epoch(a.get(b"endDate", sd)),
            "local": sd[11:16].decode(),
            "type": a.get(b"workoutActivityType", b"").decode().replace("HKWorkoutActivityType", ""),
            "min": round(float(a.get(b"duration", b"0") or 0), 2),
            "source": a.get(b"sourceName", b"").decode(),
            "brand": meta.get("HKWorkoutBrandName"),
            "indoor": meta.get("HKIndoorWorkout") == "1",
            "stats": stats,
        })


def parse_export(path: str) -> Collector:
    col = Collector()
    buf = b""
    pending = None          # (kind, attrs, meta, stats) while inside a multi-line element
    size = os.path.getsize(path)
    read = 0
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1 << 22)
            if not chunk:
                break
            read += len(chunk)
            sys.stderr.write("\r  parsing %3d%%" % (read * 100 // size))
            buf += chunk
            lines = buf.split(b"\n")
            buf = lines.pop()
            for line in lines:
                ls = line.lstrip()
                if ls.startswith(b"<Record "):
                    a = dict(ATTR.findall(ls))
                    if ls.rstrip().endswith(b"/>"):
                        col.record(a, {})
                    else:
                        pending = ["record", a, {}, {}]
                elif ls.startswith(b"<Workout "):
                    a = dict(ATTR.findall(ls))
                    pending = ["workout", a, {}, {}]
                elif pending is not None:
                    if ls.startswith(b"<MetadataEntry"):
                        m = dict(ATTR.findall(ls))
                        if b"key" in m:
                            pending[2][m[b"key"].decode()] = m.get(b"value", b"").decode()
                    elif ls.startswith(b"<WorkoutStatistics"):
                        m = dict(ATTR.findall(ls))
                        k = m.get(b"type", b"").decode().replace("HKQuantityTypeIdentifier", "")
                        for field in (b"sum", b"average", b"maximum", b"minimum"):
                            if field in m:
                                try:
                                    pending[3]["%s_%s" % (k, field.decode())] = float(m[field])
                                except ValueError:
                                    pass
                    elif ls.startswith(b"</Record>"):
                        if pending[0] == "record":
                            col.record(pending[1], pending[2])
                        pending = None
                    elif ls.startswith(b"</Workout>"):
                        col.workout(pending[1], pending[2], pending[3])
                        pending = None
    sys.stderr.write("\r  parsing 100%\n")
    return col


# ---------------------------------------------------------------- derivation


def build_nights(col: Collector):
    """Group sleep segments into nights; attach sleeping HR / HRV / respiration."""
    nights = collections.defaultdict(lambda: {
        "stages": collections.defaultdict(float), "segs": [], "asleep": []})
    for s, e, stage, local in col.sleep:
        hour = int(local[11:13])
        d = dt.date(int(local[0:4]), int(local[5:7]), int(local[8:10]))
        night = (d + dt.timedelta(days=1)) if hour >= 18 else d
        n = nights[night.isoformat()]
        n["stages"][stage] += minutes(s, e)
        n["segs"].append((s, e))
        if stage.startswith("Asleep"):
            n["asleep"].append((s, e))

    hr = sorted(col.hr)
    hrv = sorted(col.hrv)
    resp = sorted(col.resp)

    def within(samples, spans):
        if not spans:
            return []
        lo = min(a for a, _ in spans)
        hi = max(b for _, b in spans)
        out = []
        import bisect
        i = bisect.bisect_left(samples, (lo, 0))
        while i < len(samples) and samples[i][0] <= hi:
            ts, v = samples[i]
            if any(a <= ts <= b for a, b in spans):
                out.append(v)
            i += 1
        return out

    rows = []
    for night, n in sorted(nights.items()):
        asleep = sum(v for k, v in n["stages"].items() if k.startswith("Asleep"))
        if asleep < 60:                       # naps and fragments are not nights
            continue
        spans = n["asleep"]
        hrs = within(hr, spans)
        rows.append({
            "d": night,
            "asleep": r(asleep, 1),
            "deep": r(n["stages"].get("AsleepDeep", 0), 1),
            "rem": r(n["stages"].get("AsleepREM", 0), 1),
            "core": r(n["stages"].get("AsleepCore", 0), 1),
            "awake": r(n["stages"].get("Awake", 0), 1),
            "start": dt.datetime.fromtimestamp(min(a for a, _ in spans)).strftime("%H:%M") if spans else None,
            "end": dt.datetime.fromtimestamp(max(b for _, b in spans)).strftime("%H:%M") if spans else None,
            "start_ts": min(a for a, _ in spans) if spans else None,
            "sleep_hr": r(st.mean(hrs), 1) if hrs else None,
            "sleep_hr_min": r(min(hrs), 1) if hrs else None,
            "hrv": r(st.mean(within(hrv, spans)), 1) if within(hrv, spans) else None,
            "resp": r(st.mean(within(resp, spans)), 1) if within(resp, spans) else None,
        })
    return rows


def zone_of(bpm: float) -> str:
    frac = bpm / C.MAX_HR
    for name, lo, hi in C.ZONES:
        if lo <= frac < hi:
            return name
    return "Z5"


def build_workouts(col: Collector):
    """Per-session detail, with efficiency factor, zones and cardiac drift for runs."""
    hr = sorted(col.hr)
    import bisect
    out = []
    for w in col.workouts:
        s = w["stats"]
        dist = s.get("DistanceWalkingRunning_sum") or s.get("DistanceCycling_sum")
        avg_hr = s.get("HeartRate_average")
        kcal = s.get("ActiveEnergyBurned_sum")

        i = bisect.bisect_left(hr, (w["start"], 0))
        samples = []
        while i < len(hr) and hr[i][0] <= w["end"]:
            samples.append(hr[i])
            i += 1

        zones = collections.Counter()
        for _, v in samples:
            zones[zone_of(v)] += 1
        total = sum(zones.values())

        # Apple thins exported heart-rate samples heavily — a 15-minute run can
        # carry only a handful — so require a few points per half, not a big total.
        drift = None
        if len(samples) >= 6:
            mid = w["start"] + (w["end"] - w["start"]) / 2
            first = [v for ts, v in samples if ts < mid]
            second = [v for ts, v in samples if ts >= mid]
            if len(first) >= 3 and len(second) >= 3 and st.mean(first):
                drift = r((st.mean(second) - st.mean(first)) / st.mean(first) * 100, 1)

        if not avg_hr and samples:
            avg_hr = st.mean(v for _, v in samples)

        ef = None
        pace = None
        if dist and dist > 0.3 and w["min"] > 0:
            pace = r(w["min"] / dist, 2)
            # Efficiency factor is only comparable across steady efforts: a
            # 4-minute sprint posts a flattering number that means nothing.
            if avg_hr and w["min"] >= 8 and dist >= 0.8:
                ef = r((dist * 1000 / w["min"]) / avg_hr, 3)

        out.append({
            "d": w["date"],
            "t": w["local"],
            "type": w["type"],
            "kind": None if (w["type"] != "Running" or pace is None)
                    else ("jog" if pace >= C.JOG_PACE_MIN_PER_KM else "run"),
            "min": w["min"],
            "km": r(dist, 2),
            "pace": pace,
            "hr": r(avg_hr, 1),
            "hr_max": r(s.get("HeartRate_maximum"), 0),
            "kcal": r(kcal, 0),
            "ef": ef,
            "drift": drift,
            "hr_n": len(samples),
            "brand": w["brand"],
            "source": w["source"],
            "indoor": w["indoor"],
            "zones": {k: r(v / total, 3) for k, v in zones.items()} if total else {},
            "muscles": muscles_for(w),
        })
    return out


#: Cardio trains muscle too — a jog is a leg session whether or not it was
#: labelled one, so these light up the map without needing a routine name.
#: Walking is deliberately absent: a logged stroll is not training stimulus,
#: and counting it buries real work under leg minutes.
CARDIO_MUSCLES = {
    "Running": ["quads", "hamstrings", "glutes", "calves"],
    "Cycling": ["quads", "glutes", "calves"],
    "Elliptical": ["quads", "hamstrings", "glutes", "calves"],
}


def muscles_for(w: dict):
    """Derive muscle groups from the activity type, or the Bevel routine name."""
    if w["type"] in CARDIO_MUSCLES:
        return CARDIO_MUSCLES[w["type"]]
    if "Strength" not in w["type"] and "Core" not in w["type"]:
        return []
    brand = (w.get("brand") or "").lower()
    if not brand:
        return []
    hits = []
    for group, keys in C.MUSCLE_KEYWORDS:
        if any(k in brand for k in keys):
            hits.append(group)
    # "legs" should not drag in arm groups via generic words like "curl"
    if "leg" in brand and "arm" not in brand:
        hits = [g for g in hits if g in ("quads", "hamstrings", "glutes", "calves")]
    return sorted(set(hits))


def load_manual_strength():
    """Optional data/manual/strength.csv for load and progressive overload."""
    path = os.path.join(ROOT, "data", "manual", "strength.csv")
    if not os.path.exists(path):
        return []
    rows = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if not row.get("date"):
                continue
            try:
                sets = float(row.get("sets") or 0)
                reps = float(row.get("reps") or 0)
                wt = float(row.get("weight_kg") or 0)
            except ValueError:
                continue
            name = (row.get("exercise") or "").lower()
            groups = [g for g, keys in C.MUSCLE_KEYWORDS if any(k in name for k in keys)]
            explicit = (row.get("muscles") or "").strip()
            if explicit:
                groups = [g.strip() for g in explicit.split("|") if g.strip()]
            rows.append({
                "d": row["date"][:10],
                "exercise": row.get("exercise", ""),
                "sets": sets, "reps": reps, "weight_kg": wt,
                "volume": round(sets * reps * wt, 1),
                "muscles": sorted(set(groups)),
            })
    return rows


def build_nutrition(col: Collector):
    """Daily macro + micro totals, plus per-item grouping and the eating window."""
    wanted = {k for k, _, _ in C.MACROS} | {k for k, _, _, _, _ in C.MICROS}
    daily = collections.defaultdict(lambda: collections.defaultdict(float))
    items = collections.defaultdict(lambda: collections.defaultdict(float))
    item_day = {}
    item_ts = {}
    times = collections.defaultdict(list)

    for ts, d, key, val, log_id in col.nutrition:
        if key not in wanted:
            continue
        daily[d][key] += val
        if key != "DietaryWater":
            times[d].append(ts)
        if log_id:
            items[log_id][key] += val
            item_day[log_id] = d
            item_ts[log_id] = min(item_ts.get(log_id, ts), ts)

    # Cluster a day's food items into meals: a gap over 75 minutes starts a new one.
    meals = collections.defaultdict(list)
    by_day = collections.defaultdict(list)
    for log_id, d in item_day.items():
        by_day[d].append((item_ts[log_id], log_id))
    for d, lst in by_day.items():
        lst.sort()
        cur = []
        last = None
        for ts, log_id in lst:
            if last is not None and ts - last > 75 * 60:
                meals[d].append(cur)
                cur = []
            cur.append(log_id)
            last = ts
        if cur:
            meals[d].append(cur)

    rows = []
    for d in sorted(daily):
        vals = daily[d]
        day_meals = []
        for group in meals.get(d, []):
            agg = collections.defaultdict(float)
            for log_id in group:
                for k, v in items[log_id].items():
                    agg[k] += v
            first = min(item_ts[g] for g in group)
            day_meals.append({
                "t": dt.datetime.fromtimestamp(first).strftime("%H:%M"),
                "kcal": r(agg.get("DietaryEnergyConsumed", 0), 0),
                "p": r(agg.get("DietaryProtein", 0), 1),
                "c": r(agg.get("DietaryCarbohydrates", 0), 1),
                "f": r(agg.get("DietaryFatTotal", 0), 1),
                "items": len(group),
            })
        ts_list = sorted(times.get(d, []))
        window = r((ts_list[-1] - ts_list[0]) / 3600.0, 1) if len(ts_list) > 1 else None
        row = {"d": d, "meals": day_meals, "window_h": window,
               "first_meal": dt.datetime.fromtimestamp(ts_list[0]).strftime("%H:%M") if ts_list else None,
               "last_meal": dt.datetime.fromtimestamp(ts_list[-1]).strftime("%H:%M") if ts_list else None}
        for k in wanted:
            if vals.get(k):
                row[k] = r(vals[k], 2)
        rows.append(row)
    return rows


def build_body(col: Collector):
    rows = []
    for d in sorted(col.body):
        b = col.body[d]
        w = b.get("weight")
        bf = b.get("bodyfat")
        lean = b.get("lean")
        if w and bf and not lean:
            lean = w * (1 - bf / 100)
        fat = (w * bf / 100) if (w and bf) else None
        rows.append({"d": d, "weight": r(w, 2), "bodyfat": r(bf, 1),
                     "lean": r(lean, 2), "fat": r(fat, 2), "bmi": r(b.get("bmi"), 1)})
    return rows


def dedupe_steps(col: Collector):
    """Resolve the day's steps across two devices that both log them.

    The watch and the phone each write step records, and their windows overlap
    whenever both are carried. Summing the export double-counts those minutes —
    on 1 Jan 2027, 244 steps. HealthKit resolves this when queried through its
    own statistics API; a raw export does not.

    The watch wins where it has coverage, since it is on the wrist. The phone
    contributes only for windows the watch never saw, which on this profile is
    most of the day.

    Returns (per-day total, per-day accepted records) so the caller can also ask
    which of those steps fell inside a workout.
    """
    import bisect

    by_day = collections.defaultdict(list)
    for d, s, e, v, is_watch in col.steps:
        by_day[d].append((s, e, v, is_watch))

    totals = collections.defaultdict(float)
    accepted = collections.defaultdict(list)
    for day, recs in by_day.items():
        watch = sorted((s, e) for s, e, _, w in recs if w)
        merged = []
        for s, e in watch:
            if merged and s <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], e)
            else:
                merged.append([s, e])
        starts = [m[0] for m in merged]

        for s, e, v, is_watch in recs:
            if not is_watch:
                i = bisect.bisect_right(starts, s) - 1
                covered = i >= 0 and merged[i][1] > s
                if not covered and merged:
                    j = bisect.bisect_left(starts, s)
                    covered = j < len(merged) and merged[j][0] < e
                if covered:
                    continue
            totals[day] += v
            accepted[day].append((s, v))
    return totals, accepted


def steps_in_workouts(accepted, workouts):
    """Of the accepted steps, those inside a workout window, per day.

    The watch already measures the energy of those minutes directly, so charging
    the same steps again through the movement model counts them twice. On
    1 Jan 2027 that was 4,465 of 6,428 steps. Records are attributed by start
    time; one straddling a boundary lands where it began, which at this
    granularity is immaterial.
    """
    out = collections.defaultdict(float)
    for w in workouts:
        for s, v in accepted.get(w["date"], ()):
            if w["start"] <= s < w["end"]:
                out[w["date"]] += v
    return out


def build_daily(col: Collector, nights, workouts, nutrition, body):
    """One row per calendar day, everything joined."""
    night_by = {n["d"]: n for n in nights}
    nut_by = {n["d"]: n for n in nutrition}
    body_by = {b["d"]: b for b in body}
    vo2_by = dict(col.vo2)
    rhr_by = dict(col.resting_hr)
    wk_by = collections.defaultdict(list)
    for w in workouts:
        wk_by[w["d"]].append(w)
    step_totals, accepted_steps = dedupe_steps(col)
    wk_steps = steps_in_workouts(accepted_steps, col.workouts)

    # step_totals is its own source now that steps are deduped rather than summed
    dates = (set(col.daily) | set(step_totals) | set(night_by) | set(nut_by)
             | set(body_by) | set(wk_by))
    rows = []
    for d in sorted(dates):
        dd = col.daily.get(d, {})
        ws = wk_by.get(d, [])
        runs = [w for w in ws if w["type"] == "Running"]
        strength = [w for w in ws if "Strength" in w["type"] or "Core" in w["type"]]
        n = night_by.get(d)
        nut = nut_by.get(d)
        b = body_by.get(d)
        rows.append({
            "d": d,
            "steps": r(step_totals.get(d), 0),
            "steps_workout": r(min(wk_steps.get(d, 0), step_totals.get(d, 0)), 0),
            "km": r(dd.get("DistanceWalkingRunning"), 2),
            "flights": r(dd.get("FlightsClimbed"), 0),
            "active_kcal": r(dd.get("ActiveEnergyBurned"), 0),
            "basal_kcal": r(dd.get("BasalEnergyBurned"), 0),
            "sleep": n["asleep"] if n else None,
            "sleep_deep": n["deep"] if n else None,
            "sleep_rem": n["rem"] if n else None,
            "sleep_core": n["core"] if n else None,
            "sleep_awake": n["awake"] if n else None,
            "bed": n["start"] if n else None,
            "wake": n["end"] if n else None,
            "sleep_hr": n["sleep_hr"] if n else None,
            "hrv": n["hrv"] if n else None,
            "resp": n["resp"] if n else None,
            "rhr": r(rhr_by.get(d), 0),
            "vo2max": r(vo2_by.get(d), 2),
            "run_km": r(sum(w["km"] or 0 for w in runs), 2) if runs else None,
            "run_min": r(sum(w["min"] for w in runs), 1) if runs else None,
            "run_kind": next((w["kind"] for w in runs if w["kind"]), None),
            "strength_min": r(sum(w["min"] for w in strength), 1) if strength else None,
            "muscles": sorted({m for w in strength for m in w["muscles"]}) or None,
            "workout_kcal": r(sum(w["kcal"] or 0 for w in ws), 0) if ws else None,
            "kcal_in": (nut or {}).get("DietaryEnergyConsumed"),
            "protein": (nut or {}).get("DietaryProtein"),
            "carbs": (nut or {}).get("DietaryCarbohydrates"),
            "fat_g": (nut or {}).get("DietaryFatTotal"),
            "fiber": (nut or {}).get("DietaryFiber"),
            "water": (nut or {}).get("DietaryWater"),
            "weight": (b or {}).get("weight"),
            "fat_mass": (b or {}).get("fat"),
            "lean": (b or {}).get("lean"),
            "bodyfat": (b or {}).get("bodyfat"),
        })
    return rows


def add_energy(rows):
    """TDEE as BMR + TEF + NEAT + EAT, each component kept for inspection.

    Weight is carried forward between weigh-ins.
    """
    last_w = None
    for row in rows:
        if row.get("weight"):
            last_w = row["weight"]
        w = last_w or 70.0

        bmr = 10 * w + 6.25 * C.HEIGHT_CM - 5 * C.AGE + 5
        neat_steps = max(0, (row.get("steps") or 0) - (row.get("steps_workout") or 0))
        neat = neat_steps * C.NET_KCAL_PER_STEP_PER_KG * w
        eat = row.get("workout_kcal") or 0

        # TEF is a share of what was eaten. With nothing logged there is nothing
        # to digest, so fall back to a share of the rest.
        tef = C.TEF_FRACTION * (row["kcal_in"] if row.get("kcal_in") else bmr + neat + eat)

        tdee = bmr + tef + neat + eat
        row["bmr"] = round(bmr)
        row["tef"] = round(tef)
        row["neat"] = round(neat)
        row["neat_steps"] = round(neat_steps)
        row["eat"] = round(eat)
        row["tdee_model"] = round(tdee)      # kept so calibration can scale it
        row["tdee"] = round(tdee)
        if row.get("kcal_in"):
            row["balance"] = round(row["kcal_in"] - tdee)
    return rows


def calibrate_tdee(rows):
    """Back-solve real TDEE from intake vs fat-mass change over 28-day windows."""
    out = []
    logged = [r_ for r_ in rows if r_.get("kcal_in")]
    if len(logged) < 14:
        return out
    by_date = {r_["d"]: r_ for r_ in rows}
    dates = sorted(by_date)
    for i in range(len(dates)):
        window = dates[max(0, i - 27):i + 1]
        if len(window) < 21:
            continue
        ins = [by_date[d]["kcal_in"] for d in window if by_date[d].get("kcal_in")]
        fats = [(d, by_date[d]["fat_mass"]) for d in window if by_date[d].get("fat_mass")]
        # Bioimpedance reports body fat in whole percents, so a single pair of
        # readings can imply a 0.7 kg jump that never happened. Need at least
        # three weigh-ins across the window, and fit a line through them rather
        # than trusting the endpoints.
        if len(ins) < len(window) * 0.7 or len(fats) < 3:
            continue
        t0 = dt.date.fromisoformat(fats[0][0])
        xs = [(dt.date.fromisoformat(d) - t0).days for d, _ in fats]
        ys = [v for _, v in fats]
        span = xs[-1] - xs[0]
        if span < 14:
            continue
        n = len(xs)
        mx, my = st.mean(xs), st.mean(ys)
        denom = sum((x - mx) ** 2 for x in xs)
        if denom == 0:
            continue
        slope = sum((xs[j] - mx) * (ys[j] - my) for j in range(n)) / denom  # kg fat/day
        tdee = st.mean(ins) - slope * C.KCAL_PER_KG_FAT
        model_mean = st.mean(by_date[d]["tdee_model"] for d in window)
        if model_mean <= 0:
            continue
        # A correction factor on the model, not a replacement for it. Clamped so
        # one bad impedance reading can't drag the whole window somewhere silly.
        factor = min(1.35, max(0.75, tdee / model_mean))
        out.append({"d": dates[i], "tdee": round(tdee), "n": len(ins), "weighins": n,
                    "model_mean": round(model_mean), "factor": round(factor, 4)})
    return out


def apply_calibration(rows, calibrated):
    """Correct the model's *level* from measured fat-mass change, per day.

    The formula gets the shape of a day right — a long jog costs more than a
    desk day — but its overall level rests on an assumed activity factor and a
    step cost. Fat-mass change over a 28-day window measures that level
    directly, so the window yields a correction factor which is applied to each
    day's modelled figure. Substituting the window's flat average instead would
    price a hiking day and a sedentary one identically.
    """
    by_date = {c["d"]: c["factor"] for c in calibrated}
    for row in rows:
        factor = by_date.get(row["d"])
        if factor is None:
            continue
        row["tdee"] = round(row["tdee_model"] * factor)
        row["tdee_src"] = "calibrated"
        row["tdee_factor"] = factor
        if row.get("kcal_in"):
            row["balance"] = round(row["kcal_in"] - row["tdee"])
    return rows


def build_baseline(rows, nights, workouts):
    """Pre-2027 reference: percentile bands, monthly medians, personal bests."""
    hist = [r_ for r_ in rows if r_["d"] < C.SEASON_START]
    bands = {}
    for key in ("steps", "sleep", "sleep_hr", "hrv", "resp", "weight", "fat_mass",
                "lean", "km", "kcal_in", "protein", "vo2max"):
        vals = [r_[key] for r_ in hist if r_.get(key)]
        if len(vals) >= 10:
            bands[key] = {"p10": pct(vals, .10), "p25": pct(vals, .25), "p50": pct(vals, .50),
                          "p75": pct(vals, .75), "p90": pct(vals, .90), "n": len(vals)}

    monthly = collections.defaultdict(lambda: collections.defaultdict(list))
    for r_ in hist:
        m = r_["d"][:7]
        for key in ("steps", "sleep", "sleep_hr", "hrv", "weight", "fat_mass", "vo2max"):
            if r_.get(key):
                monthly[m][key].append(r_[key])
    months = [{"m": m, **{k: median(v) for k, v in d.items()}} for m, d in sorted(monthly.items())]

    hist_runs = [w for w in workouts if w["type"] == "Running" and w["d"] < C.SEASON_START]
    pbs = {
        "longest_km": max((w["km"] for w in hist_runs if w["km"]), default=None),
        "longest_min": max((w["min"] for w in hist_runs), default=None),
        "best_ef": max((w["ef"] for w in hist_runs if w["ef"]), default=None),
        "best_pace": min((w["pace"] for w in hist_runs if w["pace"]), default=None),
        "vo2max": max((r_["vo2max"] for r_ in hist if r_.get("vo2max")), default=None),
        "max_hr": max((w["hr_max"] for w in workouts if w["hr_max"]), default=None),
    }

    # The February cliff: per prior year, the last day of the longest active streak
    # that began in January.
    cliffs = []
    for year in sorted({r_["d"][:4] for r_ in hist}):
        active = sorted(r_["d"] for r_ in hist
                        if r_["d"][:4] == year and (r_.get("run_min") or r_.get("strength_min")))
        if not active:
            continue
        cliffs.append({"year": year, "first": active[0], "last": active[-1],
                       "sessions": len(active),
                       "jan_sessions": len([d for d in active if d[5:7] == "01"])})
    return {"bands": bands, "monthly": months, "pb": pbs, "cliffs": cliffs,
            "n_days": len(hist)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", default=os.path.join(ROOT, "Apple Health Data", "apple_health_export"))
    ap.add_argument("--season", default=None,
                    help="override the season start (e.g. 2026-01-01) to preview a past year")
    args = ap.parse_args()
    if args.season:
        C.SEASON_START = args.season
    xml = os.path.join(args.export, "export.xml")
    if not os.path.exists(xml):
        sys.exit("export.xml not found at %s" % xml)

    print("Reading %s (%.0f MB)" % (xml, os.path.getsize(xml) / 1e6))
    col = parse_export(xml)
    print("  %d HR, %d sleep segments, %d workouts, %d dietary records"
          % (len(col.hr), len(col.sleep), len(col.workouts), len(col.nutrition)))

    nights = build_nights(col)
    workouts = build_workouts(col)
    nutrition = build_nutrition(col)
    body = build_body(col)
    rows = add_energy(build_daily(col, nights, workouts, nutrition, body))
    tdee = calibrate_tdee(rows)
    apply_calibration(rows, tdee)
    manual = load_manual_strength()
    baseline = build_baseline(rows, nights, workouts)

    season = [r_ for r_ in rows if r_["d"] >= C.SEASON_START]
    season_workouts = [w for w in workouts if w["d"] >= C.SEASON_START]
    season_nutrition = [n for n in nutrition if n["d"] >= C.SEASON_START]
    season_body = [b for b in body if b["d"] >= C.SEASON_START]
    season_manual = [m for m in manual if m["d"] >= C.SEASON_START]

    os.makedirs(OUT_DIR, exist_ok=True)

    def write(name, obj):
        path = os.path.join(OUT_DIR, name)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(obj, f, separators=(",", ":"), allow_nan=False)
        print("  wrote %-16s %7.1f KB" % (name, os.path.getsize(path) / 1024))

    write("meta.json", {
        "generated": dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
        "season_start": C.SEASON_START,
        "age": C.AGE, "height_cm": C.HEIGHT_CM, "max_hr": C.MAX_HR,
        "zones": [{"z": z, "lo": round(lo * C.MAX_HR), "hi": round(hi * C.MAX_HR)} for z, lo, hi in C.ZONES],
        "jog_pace": C.JOG_PACE_MIN_PER_KM,
        "targets": {k: list(v) if isinstance(v, tuple) else v for k, v in C.TARGETS.items()},
        "quarterly": C.QUARTERLY,
        "micros": [{"key": k, "label": l, "unit": u, "rda": rda, "ceiling": ceil}
                   for k, l, u, rda, ceil in C.MICROS],
        "macros": [{"key": k, "label": l, "unit": u} for k, l, u in C.MACROS],
        "muscles": C.MUSCLE_GROUPS,
        "history_days": baseline["n_days"],
    })
    write("daily.json", season)
    write("workouts.json", season_workouts)
    write("nutrition.json", season_nutrition)
    write("body.json", season_body)
    write("strength_manual.json", season_manual)
    write("tdee.json", tdee)
    write("baseline.json", baseline)
    print("\nSeason rows: %d (from %s)" % (len(season), C.SEASON_START))


if __name__ == "__main__":
    main()
