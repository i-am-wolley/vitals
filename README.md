# Vitals

A personal health dashboard built from Apple Health exports. The 2027 season
starts from zero — earlier data is used only to set honest baselines and to draw
the faint comparison bands.

**Live:** https://i-am-wolley.github.io/vitals/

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

## What it tracks

| Section | Reads from | Notes |
|---|---|---|
| **Pulse** | everything | Five headline numbers with progress against season targets |
| **Habit grid** | everything | Calendar squares per habit, with last year's stopping point marked |
| **Stamina** | watch, during runs | Efficiency factor, zones, load ratio, cardiac drift, VO₂max |
| **Body** | ActivX scale | Fat mass and lean mass tracked separately; muscle map from routine names |
| **Fuel** | Bevel | Macros, 29 micronutrients, energy balance, eating window |
| **Recovery** | watch, overnight | Duration, stages, sleeping HR, HRV, bed/wake consistency |

Because the watch is worn for sleep and workouts only, all-day metrics (stand
hours, exercise minutes, active energy outside workouts) are deliberately absent.
Steps, distance and flights come from the iPhone and are continuous. Resting
heart rate is replaced by **sleeping heart rate**, computed here from overnight
samples — more stable than Apple's figure and unaffected by daytime wear.

---

## Targets

Set in `build/config.py`, derived from four years of the user's own data rather
than generic advice.

- **Body** — fat mass 11.2 → 8.8 kg while holding lean mass at or above 58 kg.
  Weight is shown as an output. Chasing 65 kg at 15 % body fat would mean
  shedding roughly 3.75 kg of muscle, so fat mass is the metric that is scored.
- **Stamina** — efficiency factor 0.70 → 0.95, VO₂max to 42, longest continuous
  run to 10 km, and 80 % of run minutes in Z1–Z2.
- **Daily** — 7 h sleep, 125 g protein, 30 g fiber, a 150–500 kcal deficit.

Bioimpedance reports body fat in whole percents, so the dashboard reads rolling
averages and trends rather than individual readings.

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
data/manual/         strength.csv (optional, yours to maintain)
docs/                the published site
  index.html
  app.js             no dependencies; every chart is hand-built SVG
  styles.css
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
