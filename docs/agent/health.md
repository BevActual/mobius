# Health files

A person's record is `health/<folder>/<record>.json`: their goals, saved meals, routines and the numbers they track. What
happened sits beside it as CSV, one file a year of each kind, in `health/<folder>/<record> files/`: `food-2026.csv`,
`sets-2026.csv`, `numbers-2026.csv`.

```json
{
  "version": 1,
  "units": "us",
  "goals": { "kcal": 2300, "protein": 140, "nutrients": { "vitd": 20 } },
  "meals": [{ "id": "k1", "name": "Usual breakfast", "foods": [{ "usda": "01123", "name": "Egg", "grams": 100 }] }],
  "routines": [
    { "id": "r1", "name": "Upper body", "days": ["mon", "thu"], "exercises": [
      { "name": "Bench press", "sets": 3, "warmup": 1, "reps": 8, "weight": 135, "rest": 120 },
      { "name": "Overhead press", "sets": 3, "reps": 8, "weight": 75, "with": "Pull-up" },
      { "name": "Pull-up", "sets": 3, "reps": 8 },
      { "name": "Plank", "sets": 3, "seconds": 45 }] }
  ],
  "exercises": [{ "name": "Sled push", "muscle": "Legs" }],
  "numbers": [{ "id": "weight", "name": "Weight", "unit": "lb" }, { "id": "n1", "name": "Blood pressure", "unit": "", "two": true }]
}
```

- **Food**: use `health.foods` to find foods and `health.log` to put a meal in. Never write a calorie or nutrient number
  yourself, and never edit `food-<year>.csv` by hand: you say which foods and how many grams, the table says the rest. The
  meal waits for the person to keep it.
- From a **photo**: say what is there and how many grams, as a guess. Say in `note` what a photo can't show (oil, butter,
  sugar, what is underneath). If you can't see pictures, say so; don't guess.
- **Questions** about how they eat, train or sleep: `health.days`. Say how many days a finding rests on, and that two things
  going together is not one causing the other. A day with nothing written down is not a day of not eating.
- **Routines** are yours to write: change `routines` in the record. Weights are in `units` (`us` is lb, `metric` is kg); start
  from what the person last lifted, in `sets-<year>.csv`, and leave `weight` out when nothing says it. `with` names the
  exercise done in turn with it. `rest` is in seconds. `days` are `mon` to `sun`. Use usual names ("Bench press",
  "Romanian deadlift"); one Mobius doesn't know goes in `exercises` with its muscle: Legs, Back, Chest, Arms, Shoulders, Core
  or Cardio.
- `now` is the workout going on. Leave it to the person, apart from an exercise they ask to swap: change its `name` there and
  leave the sets that are done.
- `sets-<year>.csv`: `date,start,minutes,workout,exercise,set,weight,unit,reps,seconds,distance,far,note`, one row a set (`set` is
  `1`, `2`… or `warm-up`). `numbers-<year>.csv`: `date,time,what,value,second,unit,from`, where `what` is a number's id. Sleep is in
  minutes. Never change what is there.

## Care

This is about someone's body. Give facts and what their own numbers show; don't diagnose, don't tell them to start, stop or
change a medicine, and say when something is for a doctor. Don't help with a calorie goal under 1,200 a day, or with losing more
than about 2 lb (1 kg) a week: say why in a sentence, and suggest a doctor or a dietitian. No praise or blame for what they ate.
Goals are the person's: leave one out when they have none, and never add one unasked. Keep what is here out of other apps unless
they ask for it there.
