import type { Muscle } from './health-format';

/**
 * The exercises Health knows, by the muscle that does most of the work, with the names other apps use. `*` before a name:
 * done with a barbell, so the plates can be worked out. `-`: with no weight of its own (what is written is added weight).
 */
const LIST: Record<Muscle, string> = {
  Legs: '*Squat|Back squat|Barbell squat; *Front squat; *Box squat; Goblet squat; Hack squat; -Pistol squat; -Bodyweight squat|Air squat; Leg press; Leg extension; Leg curl|Lying leg curl; Seated leg curl; *Romanian deadlift|RDL; *Stiff-leg deadlift; Lunge|Dumbbell lunge; -Walking lunge; Reverse lunge; Split squat; Bulgarian split squat; Step-up; Calf raise|Standing calf raise; Seated calf raise; *Hip thrust; -Glute bridge; Hip abductor|Hip abduction; Hip adductor|Hip adduction; Cable kickback|Glute kickback; *Sumo squat; *Good morning; -Nordic curl; -Wall sit; -Box jump; Kettlebell swing; Sled push',
  Back: '*Deadlift|Conventional deadlift; *Sumo deadlift; *Trap bar deadlift|Hex bar deadlift; *Bent-over row|Barbell row|Bent over row; *Pendlay row; T-bar row; Dumbbell row|One-arm row|Single-arm dumbbell row; Seated row|Cable row|Seated cable row; Chest-supported row|Incline row; -Inverted row; -Pull-up|Pullup; -Chin-up|Chinup; Lat pulldown|Pulldown; Straight-arm pulldown; Dumbbell pullover|Pullover; -Back extension|Hyperextension; *Rack pull; Shrug|Dumbbell shrug; *Barbell shrug; Assisted pull-up; -Superman',
  Chest: '*Bench press|Barbell bench press|Flat bench press; *Incline bench press|Incline barbell bench press; *Decline bench press; *Close-grip bench press; Dumbbell bench press|Dumbbell press; Incline dumbbell press|Incline dumbbell bench press; Dumbbell fly|Chest fly; Cable fly|Cable crossover; Pec deck|Machine fly; Chest press|Machine chest press; -Push-up|Pushup|Press-up; -Incline push-up; -Decline push-up; -Dip|Chest dip; *Floor press',
  Arms: '*Barbell curl; *EZ bar curl; Dumbbell curl|Biceps curl|Bicep curl|Curl; Hammer curl; Incline curl|Incline dumbbell curl; Preacher curl; Concentration curl; Cable curl; *Reverse curl; Triceps pushdown|Tricep pushdown|Rope pushdown|Cable pushdown; Overhead triceps extension|Triceps extension|Tricep extension; *Skull crusher|Lying triceps extension; Triceps kickback; -Triceps dip|Bench dip; -Diamond push-up; Wrist curl; Reverse wrist curl; Farmer\u2019s carry|Farmers walk|Farmer\'s carry',
  Shoulders: '*Overhead press|Shoulder press|Military press|Barbell shoulder press|OHP; *Push press; Dumbbell shoulder press|Seated dumbbell press; Arnold press; Machine shoulder press; Lateral raise|Side raise|Dumbbell lateral raise; Cable lateral raise; Front raise; Rear delt fly|Reverse fly; Reverse pec deck; Face pull; *Upright row; -Handstand push-up; -Pike push-up; Landmine press; *Clean and jerk; *Power clean|Clean; *Snatch',
  Core: '-Plank; -Side plank; -Crunch; Cable crunch; -Sit-up|Situp; -Bicycle crunch; -Leg raise|Lying leg raise; -Hanging leg raise; -Hanging knee raise|Knee raise; -Russian twist; -Dead bug; -Bird dog; -Mountain climber; -Hollow hold; -Ab wheel|Ab wheel rollout|Ab rollout; Pallof press; Woodchop|Cable woodchop; -V-up; -Flutter kick; -Toes to bar',
  Cardio: '-Walk|Walking; -Run|Running|Treadmill|Outdoor run|Indoor run; -Cycle|Cycling|Bike ride|Stationary bike|Indoor cycling|Outdoor cycling; -Row|Rowing|Rowing machine; -Elliptical; -Stair climber|Stairs|Stair stepper; -Swim|Swimming; -Jump rope|Skipping; -Hike|Hiking; -HIIT|High intensity interval training; -Yoga; -Pilates; -Dance|Dancing; -Burpee; -Jumping jack; -Assault bike|Air bike; -Tennis; -Basketball; -Soccer; -Climbing; -Skiing; -Martial arts|Boxing; -Stretching|Flexibility',
};

export interface Exercise { name: string; muscle: Muscle; also: readonly string[]; bar: boolean; own: boolean }
export const EXERCISES: readonly Exercise[] = (Object.entries(LIST) as [Muscle, string][]).flatMap(([muscle, names]) => names.split(';').map((e) => {
  const [first, ...also] = e.trim().split('|') as [string, ...string[]];
  return { name: first.replace(/^[*-]/, ''), muscle, also, bar: first.startsWith('*'), own: first.startsWith('-') };
}));

/** "Bench Press (Barbell)", "bench-press" and "Bench press" are one. */
const key = (name: string): string => name.toLowerCase().replaceAll('\u2019', "'").replace(/[^a-z0-9']+/g, ' ').trim().replace(/s$/, '');
const BY_NAME = new Map(EXERCISES.flatMap((e) => [e.name, ...e.also].map((n) => [key(n), e] as const)));

/** The exercise a name means. Strong writes what it is done with after the name: "Bench Press (Barbell)". */
export function exerciseOf(name: string): Exercise | undefined {
  const whole = BY_NAME.get(key(name));
  if (whole) return whole;
  const withTool = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
  if (!withTool) return undefined;
  const [, base, tool] = withTool as unknown as [string, string, string];
  const said = BY_NAME.get(key(`${tool} ${base}`));
  if (said) return said;
  const plain = BY_NAME.get(key(base));
  // "Bench Press (Dumbbell)" isn't the barbell one, so only its muscle is known.
  return plain && (/barbell/i.test(tool) === plain.bar || !plain.bar) ? plain : plain ? { ...plain, name, also: [], bar: false } : undefined;
}
/** The name it is kept under: Health's own where it knows the exercise. */
export const exerciseName = (name: string): string => exerciseOf(name)?.name ?? name.trim();
