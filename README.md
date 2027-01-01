# Vitals

A personal health dashboard built from Apple Health exports. The 2027 season
starts from zero — earlier data is used only to set honest baselines and to draw
the faint comparison bands.

**Live:** https://i-am-wolley.github.io/vitals/

**[PROJECT.md](PROJECT.md)** is the full write-up: what four years of export data
actually said, every design decision and its reasoning, and the exact definition
of every number on the page.

---

## The weekly loop

1. On the iPhone: **Health → profile picture → Export All Health Data**.
2. Unzip it into this folder so the path is `Apple Health Data/apple_health_export/export.xml`
   (replacing the previous one).
3. Double-click **`update.bat`**.

That parses the export, regenerates `docs/data/*.json`, commits and pushes. The
live page refreshes about a minute later.

The raw export is gitignored — it is roughly 1 GB and contains your name, date of
birth and GPS traces. Only the derived JSON is published, and that carries dates,
numbers and muscle-group labels, nothing else.

---

## The pages

**Home** carries the five pulse tiles and the habit grid. The other four are one
click away, and the Today / 7 days / Month / Year control at the top applies to
all of them — it rides along in the URL, so switching pages keeps the window you
were looking at.

| Page | Reads from | Notes |
|---|---|---|
| **Home** | everything | Five headline numbers; habit calendars for running, nutrition and sleep, with last year's stopping point marked |
| **Stamina** | watch, during sessions | Efficiency factor, zones, load ratio, VO₂max; every session tagged jog or run by pace |
| **Body** | ActivX scale | Body fat % against a lean-mass floor; muscle map from routine names |
| **Fuel** | Bevel | Deficit against target, macros, 29 micronutrients, eating window |
| **Recovery** | watch, overnight | Duration, stages, sleeping HR, HRV, bed/wake consistency |

The habit grid always shows the whole year regardless of the range control — a
calendar of a single day is just a square.

Because the watch is worn for sleep and workouts only, all-day metrics (stand
hours, exercise minutes, active energy outside workouts) are deliberately absent.
Steps, distance and flights come from the iPhone and are continuous. Resting
heart rate is replaced by **sleeping heart rate**, computed here from overnight
samples — more stable than Apple's figure and unaffected by daytime wear.

---

## Targets

Set in `build/config.py`, derived from four years of the user's own data rather
than generic advice.

- **Body** — body fat 16 % → 13.5 %, with lean mass held at or above 58 kg.
  Weight is shown as an output. Chasing 65 kg at 15 % body fat would mean
  shedding roughly 3.75 kg of muscle, so the lean floor is what makes the
  percentage target mean something.
- **Stamina** — efficiency factor 0.70 → 0.95, VO₂max to 42, longest continuous
  effort to 10 km, and 80 % of session minutes in Z1–Z2. Jog first, run later:
  everything on record so far is 8.5–10 min/km, and anything slower than
  7:00 min/km is tagged a jog. The quarterly ladder builds from there.
- **Daily** — 7 h sleep, 125 g protein, 30 g fiber, a 150–500 kcal deficit.

Bioimpedance reports body fat in whole percents, so the dashboard reads rolling
averages and trends rather than individual readings.

Two measurement limits worth knowing: Apple's export thins heart rate to about
one reading every five minutes, so short sessions carry too few points for
cardiac drift and their zone split is indicative rather than precise.

---

## Optional: strength logging

`data/manual/strength.csv` adds load and progressive-overload tracking. The
muscle map works without it — Bevel writes the routine name into HealthKit and
that is parsed into muscle groups — but HealthKit has no fields for sets, reps or
weight, so those have to come from here.

```csv
date,exercise,sets,reps,weight_kg,muscles
2027-01-06,Barbell bench press,4,8,60,
2027-01-06,Lat pulldown,3,10,50,lats|biceps
```

`muscles` is optional; leave it blank and the exercise name is matched against
the keyword map in `build/config.py`. Use `|` to separate several groups.

---

## Layout

```
build/config.py      targets, reference intakes, zones, muscle keywords
build/parse.py       streaming parser -> docs/data/*.json
build/trace_body.py  one-off: traces the anatomy reference into docs/bodymap.js
data/manual/         strength.csv (optional, yours to maintain)
docs/                the published site
  index.html         home: pulse + habit grid
  stamina.html  body.html  fuel.html  recovery.html
  app.js             shared by all five; no dependencies, every chart hand-built SVG
  styles.css         light theme; series colours validated against the white surface
  data/*.json        generated — do not edit
update.bat           the weekly one-click refresh
```

### Running it by hand

```bash
python build/parse.py                      # rebuild from the current export
python build/parse.py --season 2026-01-01  # preview a past year in the same UI
cd docs && python -m http.server           # serve locally at :8000
```

`--season` is useful for sanity-checking the dashboard against a year that
already has data in it.

### Energy balance

The watch is off during the day, so burn cannot be measured — it is modelled:
Mifflin–St Jeor basal rate, a step-based movement cost, plus measured workout
energy. Once there are about three weeks of food logs and three weigh-ins, the
dashboard back-solves actual TDEE from intake against fat-mass change over
rolling 28-day windows and shows that instead. Treat the early figures as
approximate.
