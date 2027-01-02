# Vitals — project notes

How this dashboard came to exist, what the four years of Apple Health data
actually said, every decision taken and why, and exactly how each number on the
page is computed.

Written January 2027, at the start of the first season.

---

## 1. The source data

A full Apple Health export, taken 1 January 2027.

| | |
|---|---|
| `export.xml` | 659 MB, **1,435,596 records**, 28 Aug 2023 → 1 Jan 2027 |
| `export_cda.xml` | 434 MB — a redundant HL7 re-encoding of the same records. Ignored. |
| `workout-routes/` | 69 GPX traces |
| `attachments/` | one PDF — a glasses prescription, not bloodwork |

**88 distinct metric types.** Sources: Apple Watch (1.29 M records), iPhone
(141 K), Bevel (6.9 K), ActivX scale (1.3 K), Lifesum (475), Waking Up, Journal.

### What was present, and how densely

| Tier | Metrics | Coverage |
|---|---|---|
| Dense | HeartRate (343 K), RestingHR, HRV SDNN, RespiratoryRate, Steps, Distance, Flights, Active/Basal energy, Stand time, Exercise time, PhysicalEffort, SleepAnalysis with stages | daily since Aug 2023 |
| Periodic | VO₂max (59), Weight/BMI/BodyFat/LeanMass, walking speed and step length, walking steadiness, six-minute walk, stair speed, daylight, audio exposure | weekly-ish |
| Burst | 40 dietary fields including full micronutrients, MindfulSession (48), running power/cadence/ground-contact, workout effort scores | ~40 days ever |
| Absent | blood pressure, glucose, SpO₂, ECG, body temperature, **any bloodwork**, medications, mood | zero records |

---

## 2. What the data said

This section is the reason the dashboard looks the way it does.

### The January pattern

Workouts logged per month:

| | Jan | Feb | Mar |
|---|---|---|---|
| 2024 | **55** | 4 | 2 |
| 2026 | **36** | 0 | 0 |

Nutrition logging in 2026: every single day from 1–29 January, then nothing
until October. VO₂max climbed to 39.9 on 24 Jan 2026, then fell to 36.6 by
April. Three years, the same shape each time.

**This is why the habit grid exists, and why last year's stopping point is drawn
on it as a line.** The dashboard's single most useful job is to make February
visible before it happens.

### Everything trending down

```
            2023    2024    2025    2026    Q4-2026
steps(med)  6,892   5,873   5,888   4,659    2,336
resting HR     64      62      66      65       69
HRV            47      48      43      44       42
sleep(med)   6h53m   7h28m   7h18m   7h01m    6h43m
weight       69.0    67.6    66.3    69.2     70.2
```

Nights at 7 h: 217 (2024) → 165 (2025) → **94** (2026).
Days with ≥30 min exercise: 39 → 4 → 27, and 26 of those 27 were January.

### The watch went in a drawer

Last 93 days of 2026: heart rate on **14 days**, stand hours on 13, sleep on 11.
The iPhone logged steps on all 93. Phone in pocket, watch not worn.

### Schedule, from the data

- Median bedtime **23:50**, wake **07:15** — stable for three straight years.
  Not an erratic sleeper; about 35 minutes short.
- Activity peaks 12:00–15:00 and 18:00–21:00. Before 10:00 is only **7 %** of
  daily steps — yet every January 2026 run was 07:15–08:45. Mornings are
  possible, just not the default.
- Sunday is the deadest day: 4,752 steps against Tuesday's 7,611.

### Travel

Home base Bengaluru (13.08 N, 77.64 E). Routes from Prague, Iceland, Paris,
Brussels/Leuven (three separate trips), Dubai, Istanbul, Porto, Amsterdam,
Austria, Athens, Chennai. Roughly a fifth of the year is away from home, so
anything that breaks in a hotel breaks often.

### Running baseline

Eight sessions, Dec 2025 – Jan 2026:

```
longest       1.77 km / 15 min
pace          8.5–10.2 min/km
avg HR        147–160 bpm
max HR ever   188 bpm
VO₂max        39.9 peak → 36.6
```

At 188 max, those "easy" jogs sat at **80–86 % of maximum** — Zone 4 work at
jogging pace. That finding drove the easy-share metric and the 80/20 target.

### Body composition

1 Jan 2027: **70.2 kg, 16.4 % fat → 11.5 kg fat, 58.7 kg lean.**

Lean mass has sat between 57.6 and 59.1 kg for four years. Weight fell 69 → 66.3
across 2024–25 and came back to 70.2 in 2026.

---

## 3. Decisions, and the reasoning

### Body composition: the original target was self-defeating

The stated goal was 65 kg at under 15 % body fat. At 58.7 kg of lean mass, 65 kg
at 15 % means 55.25 kg lean — **throwing away 3.75 kg of muscle** while trying to
build stamina and lift. The two halves of the target fight each other.

Options put forward:

| Option | Result | |
|---|---|---|
| Fat-first: hold lean, cut fat | ~66.8 kg @ 13.2 % | keeps all muscle |
| Literal 65 kg, muscle intact | 65 kg @ **10 %** fat | athletic-lean, hard cut |
| 65 kg @ 15 % | 55 kg lean | muscle loss |

**Chosen: fat-first**, later refined to a target of **under 15 % body fat** with a
hard **58 kg lean-mass floor**. Weight is displayed but never scored — it cannot
tell you whether a kilo came off fat or muscle.

The fat-mass figure shown on the page is *derived*, not fixed: it is
`lean × 15/85` at today's lean mass, so it moves correctly if lean mass changes.
Currently **1.2 kg of fat to lose**.

Caveat carried through the UI: the ActivX scale is bioimpedance and reports body
fat in whole percents. Everything reads as a trend; no single reading is trusted.

### Watch policy: sleep and workouts only

Deliberate trade, and it costs about fifteen metrics:

| Survives | Lost |
|---|---|
| Sleep duration, stages, overnight HR, HRV, respiratory rate | Stand hours, all-day exercise minutes |
| All workout data — HR, pace, distance, power, cadence | All-day active energy, PhysicalEffort |
| VO₂max from outdoor sessions | Daylight, walking steadiness and asymmetry |
| Steps, distance, flights **from the iPhone** (93/93 days proven) | Reliable `RestingHeartRate` |

Resting heart rate is replaced by **sleeping heart rate**, computed here from the
heart-rate samples inside each night's sleep window. More stable than Apple's
figure and unaffected by daytime wear.

No panel was left on the page that this policy cannot feed.

### Jog before run

Everything on record is 8.5–12.4 min/km. The dashboard tags any session slower
than **7:00 min/km** a *jog*, and the quarterly ladder builds from jogging rather
than pretending the starting point is running.

### Nutrition: deficit, not logging rate

The early build scored "days logged". That measures compliance with the tool,
not progress. Replaced with **deficit against target**, and the habit grid now
distinguishes four outcomes instead of three — see §5.

### What Bevel turned out to provide

Checked before building anything on top of it:

- ✅ `HKWorkoutBrandName` carries the routine name — "Chest, Shoulder & Back",
  "Biceps And Triceps", "Legs". The muscle map populates itself from this.
- ✅ Every food carries a `BevelFoodLogId`, so nutrients group into individual
  items and cluster into meals by timestamp.
- ❌ No sets, reps or load — HealthKit has no fields for them. Hence the optional
  `data/manual/strength.csv`.
- ❌ No food names, only IDs.

### Privacy

Public repo, identity stripped. No name, no date of birth, no coordinates in any
published file — verified before the first push. The 1.1 GB raw export is
gitignored; your home GPS and the 69 route traces never leave the machine.
`meta.json` carries age, height and max heart rate, nothing else.

---

## 4. Architecture

```
build/config.py      targets, reference intakes, HR zones, muscle keywords
build/parse.py       single streaming pass over export.xml -> docs/data/*.json
build/trace_body.py  one-off: anatomy reference plate -> docs/bodymap.js
data/manual/         strength.csv (optional, hand-maintained)
docs/                the published site
  index.html         home: pulse + habit grid
  stamina.html  body.html  fuel.html  recovery.html
  app.js             shared by all five pages; zero dependencies
  styles.css         light theme
  data/*.json        generated
update.bat           export -> parse -> commit -> push, one click
```

**Parser.** One streaming pass over a 659 MB file, line-buffered, never loading
the document into memory. Heart-rate samples are kept as a sorted array and
binary-searched to attach them to sleep windows and workout windows.

**Frontend.** No libraries. Every chart is hand-built SVG — line, bar, stacked
bar, proportion bar, calendar heatmap, anatomical body map — so the page is
self-contained and loads instantly. Five pages share one `app.js`; each `<body>`
carries a `data-page` attribute and only that page's renderers run.

**The time range** (Today / 7 days / Month / Year) lives in the URL as `?r=` and
in `localStorage`, so it survives navigation between pages and return visits.

**How charts scale.** A day is never drawn wider than 34 px, so a young season
puts its marks side by side at the left and grows rightward, reaching the right
edge at roughly 10–19 days depending on card width. Past that the pitch
compresses to width ÷ days: about 7 px a day at three months, 2 px across a full
year. Per-day markers drop away above 70 points, because a dot per day over a
year is mud. The Year range spans season-start → today, never reserving blank
space for a future that hasn't happened.

Three rules exist because each was got wrong first. Axis ticks land on whole
days and never outnumber the days in view — spacing them as fractions of the
span printed "1 Jan, 1 Jan, 1 Jan, 2 Jan" on a two-day chart. Tick *density*
follows the width the series occupies rather than the card, so a 34 px-wide
chart shows one date instead of colliding two. And y-axis decimals come from the
tick step rather than the value's magnitude, which had rounded a 0.5-wide step
to "16, 16".

Marks are inset by half their width so a bar at the domain edge cannot spill
over the y labels, and target and baseline annotations are re-stacked above the
data rather than being painted over by it.

**Season isolation.** Only data from `SEASON_START` (2027-01-01) is scored.
Everything earlier is compiled once into `baseline.json` — percentile bands,
personal bests, and each prior year's stopping point — and appears only as faint
reference bands. Changing one constant replays any past year through the same
UI, which is how the whole thing was tested before 2027 had data in it.

---

## 5. Every metric, defined

### Stamina

**Efficiency factor.** Metres covered per minute ÷ average heart rate. The
1 Jan 2026 jog: 1.68 km in 16.2 min at 148 bpm = 104 m/min ÷ 148 = **0.70**.
Rises when you cover more ground per heartbeat, which is what getting fitter
means. It ignores how hard you chose to go that day. Only steady efforts
qualify: **8 minutes and 800 m minimum**, because a four-minute burst posts a
flattering number that means nothing. Baseline 0.70, target 0.95.

**Stamina score (0–100).** Weighted blend, each input scaled from baseline to
season target and capped:

| Input | Weight | Scale |
|---|---|---|
| Efficiency factor | 40 % | 0.70 → 0.95 |
| VO₂max | 25 % | 34 → 42 |
| Sleeping heart rate | 20 % | 72 → 54 bpm |
| Easy share | 15 % | 0 → 80 % |

The tile names which inputs are currently live. No run, no score.

**Load ratio (acute:chronic).** Distance over the last 7 days ÷ the weekly
average of the last 28. Below 0.8 is detraining; above 1.3 means volume grew
faster than tendons adapt. The band holds **all year** — it is a rate-of-change
guard, not a volume target. Volume itself grows through the quarterly ladder.
Hidden for the first two weeks, because one session in a 28-day window reads 4.00
and means nothing.

**Cardiac drift.** Average heart rate in the second half of a session against the
first half. Even pace with a climbing heart rate means the aerobic base ran out.
Under 5 % held; over 10 % was beyond sustainable; negative usually means you set
off too hard and settled.

**Heart-rate zones.** Percentages of the 188 bpm maximum observed across four
years: Z1 <113, Z2 113–132, Z3 132–151, Z4 151–170, Z5 170+.

**A sampling caveat.** Some sessions reach the export with only a handful of
heart-rate readings — the January 2026 jogs carry two to four each — while a
properly recorded session carries hundreds (1 Jan 2027: 588). Drift needs several
readings per half, so the table shows an **HR pts** column and says plainly when
a session is too thin rather than printing silent dashes.

### Body

**Body fat %** — primary, target under 15 %.
**Lean mass** — floor at 58 kg; the guard rail that stops the cut eating muscle.
**Fat mass** — `lean × 15/85` gives the target; the gap is kilos still to lose.
**Weight** — displayed, never scored.

Each trend panel carries its change since the season started, in absolute units
and as a percentage, written into the caption. Every metric uses **its own**
earliest reading, because a weigh-in without impedance gives a weight but no body
fat, and one shared start date would misreport three of the four rows.

**Muscle map.** Front and back anatomical SVG, shaded by minutes trained in the
selected period. Gym sessions map through the Bevel routine name; jogs, runs,
cycling and elliptical light the legs automatically. Walking is deliberately
excluded — a logged stroll is not training stimulus, and counting it buries real
work under leg minutes.

The figure is **traced from a reference anatomy plate**, not drawn by hand.
`build/trace_body.py` thresholds the image, separates the muscle bellies from
the hairline dividers with a morphological opening, finds connected components,
traces each boundary with a Moore-neighbour walk, simplifies it with
Ramer–Douglas–Peucker at 0.9 px, and assigns each blob to a muscle group from its
centroid position within the figure's bounding box. 110 blobs across the two
views, every one of the 13 groups represented. Run with `--debug` to get a
colour-coded PNG showing how each blob was classified — the only sane way to
check the assignments. Output lands in `docs/bodymap.js`; re-run it only if the
reference image changes.

### Fuel

**Energy burn** is modelled rather than read from Health, for two measured
reasons. On 1 Jan 2027 the export carried **two** full days of resting burn for a
single day — 1,688 kcal from the watch across 1,127 records and 1,637 kcal
written by ActivX in one record, summing to 3,325. And Apple's active energy only
covers the hours the watch was worn: 330 kcal that day, of which the jog alone
was 216, leaving 114 kcal for 6,428 steps — roughly half their real cost.

So burn is assembled from four components that do not overlap:

```
TDEE = BMR + TEF + NEAT + EAT
```

- **BMR** — Mifflin–St Jeor, 1,613 kcal, covering all 24 hours of resting
  metabolism. The watch's own figure on a properly worn day was 1,688, within
  5 %, which is the check that it holds.
- **TEF** — thermic effect of food, 10 % of what was actually eaten.
- **NEAT** — ordinary movement, from steps taken **outside** workout windows,
  priced at 0.00035 kcal per step per kg. That is the cost *above* resting
  (walking is ~3.3 METs gross, so ~2.3 net), because BMR already covers the
  whole day.
- **EAT** — measured active energy from the watch, workout windows only.
  All-day active energy is deliberately unused.

Three overlaps had to be removed to make those additive. Steps taken during a
workout are excluded from NEAT, because the watch has already priced those
minutes: on 1 Jan 2027 that was **4,465 of 6,428 steps**, and charging them
twice inflated the day by roughly 175 kcal. And the step cost is net rather than
gross, since a gross figure re-counts the resting metabolism already in BMR.
And the watch and the phone both log steps, with overlapping windows whenever
both are carried — summing the export double-counted 244 steps on 1 Jan.
HealthKit resolves this through its own statistics API; a raw export does not,
so `dedupe_steps()` lets the watch win where it has coverage and takes the phone
only for windows the watch never saw.

Together these moved 1 Jan from a 2,319 kcal burn and a −536 deficit to 2,050
and −266 — the earlier number was nearly double the real one.

Then the **level** self-corrects. Over rolling 28-day windows with at least 21
days of logging and three weigh-ins carrying body fat, the true figure is
back-solved from intake against fat-mass change (7,700 kcal per kg), fitted as a
line through the weigh-ins rather than trusting two endpoints. That yields a
correction **factor**, clamped to 0.75–1.35, applied to each day's modelled
figure.

The factor matters: an earlier version substituted the window's flat average,
which priced a 15 km hike and a desk day identically. Scaling preserves the
day-to-day shape the model gets right and fixes only the systematic level the
model guesses at.

**Four balance states**, not three:

| State | Range | Colour |
|---|---|---|
| Surplus — fat gained | > 0 | red |
| Maintenance — no fat lost | −150 … 0 | amber |
| On target | −150 … −500 | green |
| Deeper than planned | < −500 | orange |

Amber is not "bad" — it means you ate roughly what you burned, so nothing moved
that day. It was separated from "deeper than planned" because the earlier
three-state version painted both the same colour, hiding the difference between
standing still and cutting hard enough to risk muscle.

**Micronutrients** use the **median** across the period, not the mean. One
mis-scaled food entry in 2026 logged 102,365 mg of calcium; the mean said
10,782 mg/day, the median said 309. The median shrugs.

But the median only protects a period with several days in it. The median of a
single bad reading is that bad reading — on 2 Jan 2027, with two days logged and
102,552 mg of calcium among them, it would have reported a hundred times a lethal
dose as fact. Readings beyond a plausibility bound (four times the tolerable
upper limit, or fifteen times the RDA where no limit exists) are therefore
excluded from the statistic and listed underneath the grid. The raw value stays
in the data files and the CSV; only the displayed figure ignores it.

### Recovery

Sleep duration and stages; **sleeping heart rate** and **HRV** computed from
overnight samples inside the sleep window; respiratory rate; bed and wake times
on a 20:00 → 12:00 axis running downward so a bar hangs through the night.

Sleep is attributed to a night by start time: anything beginning at or after
18:00 belongs to the following date. Segments under 60 minutes are naps, not
nights.

---

## 6. Targets for 2027

| | Q1 | Q2 | Q3 | Q4 |
|---|---|---|---|---|
| Phase | Jog | Jog | Jog → run | Run |
| Longest continuous | 3 km | 5 km | 8 km | **10 km** |
| Efficiency factor | 0.78 | 0.85 | 0.90 | **0.95** |
| VO₂max | 38 | 40 | 41 | **42** |
| Easy share | 60 % | 70 % | 75 % | **80 %** |

Daily: 7 h sleep, 125 g protein, 30 g fiber, a 150–500 kcal deficit, three jogs
and three gym sessions a week.

Body: under 15 % fat, lean mass at or above 58 kg.

---

## 7. Getting the data out

Every chart has a table view behind its **Table** button. The home page offers
CSV downloads of the four underlying datasets — daily, sessions, nutrition, body
— generated in the browser from the same JSON the charts read, so a spreadsheet
and the page can never disagree.

`docs/data/*.json` is committed and directly fetchable if you want the raw shape.

---

## 8. Open items

- **Bloodwork.** Zero records across four years. A panel in January would anchor
  everything else: lipids, HbA1c, fasting insulin, vitamin D, B12, ferritin, TSH.
- **Blood pressure.** No records. An Omron cuff would fill it.
- **Subjective state.** No mood or energy log. HRV dropped 10 % across 2025 and
  there is nothing in the data to explain why.
- **Strength load.** The muscle map works without it, but sets, reps and weight
  need `data/manual/strength.csv` if progressive overload is to be tracked.
- **Targets are provisional.** Protein at 125 g and the 150–500 kcal deficit band
  were set from bodyweight and the cut rate, not from observed intake. Worth
  revisiting after a few weeks of real logging.
