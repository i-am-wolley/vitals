"""Tunable constants for the health dashboard pipeline.

Everything here is either a physiological constant, a measured baseline, or a
2027 target. Nothing identifying lives in this file or in anything it emits.
"""

# ---------------------------------------------------------------- season
SEASON_START = "2027-01-01"          # scoring starts here; everything before is baseline

# ---------------------------------------------------------------- subject
AGE = 35
HEIGHT_CM = 173
MAX_HR = 188                          # highest observed in 4 years of samples

# Heart-rate zones as fractions of MAX_HR.
ZONES = [
    ("Z1", 0.00, 0.60),
    ("Z2", 0.60, 0.70),
    ("Z3", 0.70, 0.80),
    ("Z4", 0.80, 0.90),
    ("Z5", 0.90, 1.01),
]

# ---------------------------------------------------------------- targets
TARGETS = {
    # Body fat percentage is the goal; the lean floor is what stops the cut
    # eating muscle. The fat-mass figure the dashboard shows is derived from
    # these two at display time, not hard-coded, so it tracks real lean mass.
    "body_fat_pct": 15.0,
    "body_fat_start": 16.4,      # fallback only — the first season reading wins
    "lean_floor_kg": 58.0,

    # Stamina
    "ef": 0.95,                       # efficiency factor, m/min per bpm
    "ef_start": 0.70,
    "vo2max": 42.0,
    "vo2max_pb": 39.9,
    "longest_run_km": 10.0,
    "z2_share": 0.80,                 # of weekly run minutes

    # Daily habits
    "sleep_min": 420,                 # 7h
    "sleep_stretch_min": 450,         # 7h30
    "steps": 7000,
    "protein_g": 125,                 # ~1.8 g/kg lean mass while cutting
    "fiber_g": 30,
    "water_ml": 2500,
    "runs_per_week": 3,
    "strength_per_week": 3,
    "deficit_kcal": 300,              # target daily energy deficit
    "deficit_band": (150, 500),       # green band
}

# A session slower than this is a jog, not a run. At 8.5-10 min/km today,
# everything on record is a jog — the ladder below builds from there rather
# than pretending the starting point is running.
JOG_PACE_MIN_PER_KM = 7.0

# Quarterly stamina checkpoints: jog first, run later.
QUARTERLY = [
    {"q": "Q1", "phase": "Jog", "longest_km": 3.0, "ef": 0.78, "vo2max": 38.0, "z2": 0.60,
     "note": "continuous jog, no walk breaks"},
    {"q": "Q2", "phase": "Jog", "longest_km": 5.0, "ef": 0.85, "vo2max": 40.0, "z2": 0.70,
     "note": "same jog pace, longer"},
    {"q": "Q3", "phase": "Jog → run", "longest_km": 8.0, "ef": 0.90, "vo2max": 41.0, "z2": 0.75,
     "note": "pace drops under 7:00 /km"},
    {"q": "Q4", "phase": "Run", "longest_km": 10.0, "ef": 0.95, "vo2max": 42.0, "z2": 0.80,
     "note": "continuous, at running pace"},
]

# ---------------------------------------------------------------- energy model
# Built from components that do not overlap:
#
#   TDEE = BMR + TEF + NEAT + EAT
#
#   BMR   Mifflin-St Jeor, covering all 24 hours of resting metabolism
#   TEF   thermic effect of food, ~10% of what was eaten
#   NEAT  non-exercise movement, from steps taken OUTSIDE workout windows
#   EAT   measured active energy from the watch, inside workout windows
#
# Two things make the components additive rather than double-counted. Steps
# logged during a workout are excluded from NEAT, because the watch has already
# measured that effort directly — on 1 Jan 2027 that was 4,465 of 6,428 steps.
# And the step cost below is NET of resting metabolism, since BMR already covers
# the whole day: walking is ~3.3 METs gross, so ~2.3 METs net, which at roughly
# 110 steps a minute works out at 0.00035 kcal per step per kg.
TEF_FRACTION = 0.10
NET_KCAL_PER_STEP_PER_KG = 0.00035    # ~0.025 kcal/step at 70 kg, above resting
KCAL_PER_KG_FAT = 7700

# ---------------------------------------------------------------- micronutrients
# Reference daily intakes for a 35-year-old male (WHO/ICMR/NIH blend).
# (key in the export, display label, unit, RDA, "high is bad" ceiling or None)
MICROS = [
    ("DietaryFiber",           "Fiber",         "g",   30,    None),
    # Sodium is a ceiling, not a goal to reach — no RDA so it reads as a limit.
    ("DietarySodium",          "Sodium",        "mg",  None,  2300),
    ("DietarySugar",           "Sugar",         "g",   None,  50),
    ("DietaryCholesterol",     "Cholesterol",   "mg",  None,  300),
    ("DietaryCalcium",         "Calcium",       "mg",  1000,  2500),
    ("DietaryIron",            "Iron",          "mg",  17,    45),
    ("DietaryPotassium",       "Potassium",     "mg",  3500,  None),
    ("DietaryMagnesium",       "Magnesium",     "mg",  400,   None),
    ("DietaryZinc",            "Zinc",          "mg",  11,    40),
    ("DietaryPhosphorus",      "Phosphorus",    "mg",  700,   4000),
    ("DietaryCopper",          "Copper",        "mg",  0.9,   10),
    ("DietaryManganese",       "Manganese",     "mg",  2.3,   11),
    ("DietarySelenium",        "Selenium",      "mcg", 55,    400),
    ("DietaryIodine",          "Iodine",        "mcg", 150,   1100),
    ("DietaryVitaminA",        "Vitamin A",     "mcg", 900,   3000),
    ("DietaryVitaminC",        "Vitamin C",     "mg",  90,    2000),
    ("DietaryVitaminD",        "Vitamin D",     "mcg", 15,    100),
    ("DietaryVitaminE",        "Vitamin E",     "mg",  15,    1000),
    ("DietaryVitaminK",        "Vitamin K",     "mcg", 120,   None),
    ("DietaryThiamin",         "Thiamin (B1)",  "mg",  1.2,   None),
    ("DietaryRiboflavin",      "Riboflavin (B2)", "mg", 1.3,  None),
    ("DietaryNiacin",          "Niacin (B3)",   "mg",  16,    35),
    ("DietaryPantothenicAcid", "B5",            "mg",  5,     None),
    ("DietaryVitaminB6",       "Vitamin B6",    "mg",  1.3,   100),
    ("DietaryBiotin",          "Biotin (B7)",   "mcg", 30,    None),
    ("DietaryFolate",          "Folate (B9)",   "mcg", 400,   1000),
    ("DietaryVitaminB12",      "Vitamin B12",   "mcg", 2.4,   None),
    ("DietaryMolybdenum",      "Molybdenum",    "mcg", 45,    2000),
    ("DietaryCaffeine",        "Caffeine",      "mg",  None,  400),
]

MACROS = [
    ("DietaryEnergyConsumed",    "Energy",     "kcal"),
    ("DietaryProtein",           "Protein",    "g"),
    ("DietaryCarbohydrates",     "Carbs",      "g"),
    ("DietaryFatTotal",          "Fat",        "g"),
    ("DietaryFatSaturated",      "Sat. fat",   "g"),
    ("DietaryFatMonounsaturated","Mono. fat",  "g"),
    ("DietaryFatPolyunsaturated","Poly. fat",  "g"),
    ("DietaryWater",             "Water",      "mL"),
]

# ---------------------------------------------------------------- muscle map
# Bevel writes the routine name into HKWorkoutBrandName. Keyword match it onto
# muscle groups; the SVG body uses these ids.
MUSCLE_KEYWORDS = [
    ("chest",       ["chest", "pec", "bench", "push"]),
    ("shoulders",   ["shoulder", "delt", "press", "overhead"]),
    ("lats",        ["back", "lat", "pull", "row"]),
    ("traps",       ["back", "trap", "shrug", "row"]),
    ("biceps",      ["bicep", "curl", "pull"]),
    ("triceps",     ["tricep", "push", "dip", "extension"]),
    ("forearms",    ["forearm", "grip", "curl"]),
    ("abs",         ["ab", "core", "plank", "crunch"]),
    ("obliques",    ["oblique", "core", "twist"]),
    ("quads",       ["leg", "quad", "squat", "lunge"]),
    ("hamstrings",  ["leg", "hamstring", "deadlift", "curl"]),
    ("glutes",      ["leg", "glute", "squat", "hip", "deadlift"]),
    ("calves",      ["leg", "calf", "calves", "raise"]),
]

# Priority keywords win outright: if a routine says "Legs", do not also light up
# the arms just because "curl" appears elsewhere in the string.
MUSCLE_GROUPS = [m for m, _ in MUSCLE_KEYWORDS]
