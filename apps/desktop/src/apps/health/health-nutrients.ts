/**
 * What Health counts in food, in the order the food table and the year files keep it (crates/mobius-workspace/src/health).
 * `daily` is the amount a day on US food labels (FDA Daily Values for adults), which 100% means unless the person chose
 * their own.
 */
export const NUTRIENT_IDS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satfat', 'monofat', 'polyfat', 'cholesterol', 'sodium', 'vita', 'vitc', 'vitd', 'vite', 'vitk', 'b1', 'b2', 'b3', 'b5', 'b6', 'folate', 'b12', 'choline', 'calcium', 'iron', 'magnesium', 'phosphorus', 'potassium', 'zinc', 'copper', 'manganese', 'selenium', 'water'] as const;
export type NutrientId = (typeof NUTRIENT_IDS)[number];
export const isNutrient = (id: string): id is NutrientId => (NUTRIENT_IDS as readonly string[]).includes(id);

export interface Nutrient { id: NutrientId; name: string; unit: string; daily: number; group: 'vitamin' | 'mineral' }
const v = (id: NutrientId, name: string, unit: string, daily: number): Nutrient => ({ id, name, unit, daily, group: 'vitamin' });
const m = (id: NutrientId, name: string, unit: string, daily: number): Nutrient => ({ id, name, unit, daily, group: 'mineral' });

/** The twenty on the page, in its order. */
export const TRACKED: readonly Nutrient[] = [
  v('vita', 'Vitamin A', 'mcg', 900), v('vitc', 'Vitamin C', 'mg', 90), v('vitd', 'Vitamin D', 'mcg', 20), v('vite', 'Vitamin E', 'mg', 15), v('vitk', 'Vitamin K', 'mcg', 120),
  v('b1', 'Thiamin, B1', 'mg', 1.2), v('b2', 'Riboflavin, B2', 'mg', 1.3), v('b3', 'Niacin, B3', 'mg', 16), v('b6', 'Vitamin B6', 'mg', 1.7), v('folate', 'Folate', 'mcg', 400), v('b12', 'Vitamin B12', 'mcg', 2.4),
  m('calcium', 'Calcium', 'mg', 1300), m('iron', 'Iron', 'mg', 18), m('magnesium', 'Magnesium', 'mg', 420), m('phosphorus', 'Phosphorus', 'mg', 1250), m('potassium', 'Potassium', 'mg', 4700),
  m('zinc', 'Zinc', 'mg', 11), m('copper', 'Copper', 'mg', 0.9), m('selenium', 'Selenium', 'mcg', 55), m('fiber', 'Fiber', 'g', 28),
];
/** Kept under, not reached. */
export const SODIUM_LIMIT = 2300;
/** From here on it counts as close. */
export const CLOSE = 0.75;

/** An amount as it is said: 1,080, 14, 5.2, 0.96. */
export const amountWords = (n: number): string => (n >= 10 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toFixed(n >= 1 ? 1 : 2))));
