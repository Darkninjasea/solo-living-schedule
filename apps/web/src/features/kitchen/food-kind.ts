import type { InventoryLocation } from '@sls/shared';

export type FoodKind =
  | 'egg'
  | 'milk'
  | 'fish'
  | 'meat'
  | 'vegetable'
  | 'fruit'
  | 'citrus'
  | 'grain'
  | 'drink'
  | 'sweet'
  | 'cooked'
  | 'cleaning'
  | 'other';

/** English and Filipino names, whole words, first match wins. Anything else is a plain package. */
const WORDS: ReadonlyArray<[FoodKind, RegExp]> = [
  ['cleaning', /\b(soap|detergent|bleach|cleaner|shampoo|tissue|toothpaste|sabon|zonrox)\b/],
  ['cooked', /\b(adobo|sinigang|leftovers?|soup|sabaw|ulam|nilaga|tinola|kare-kare|sauce)\b/],
  ['egg', /\b(eggs?|itlog)\b/],
  ['milk', /\b(milk|gatas|yogh?urt|cheese|keso|butter|cream)\b/],
  ['fish', /\b(fish|isda|bangus|tilapia|galunggong|tuna|sardines?|shrimps?|hipon|squid|pusit)\b/],
  ['meat', /\b(pork|baboy|beef|baka|chicken|manok|tocino|longganisa|hotdogs?|ham|bacon|meat)\b/],
  ['citrus', /\b(calamansi|kalamansi|lemons?|oranges?|dalandan|limes?)\b/],
  [
    'fruit',
    /\b(apples?|bananas?|saging|mango(es)?|mangga|papaya|grapes?|pineapple|pinya|fruits?)\b/,
  ],
  [
    'vegetable',
    /\b(vegetables?|gulay|pechay|kangkong|cabbage|repolyo|carrots?|tomato(es)?|kamatis|onions?|sibuyas|garlic|bawang|potato(es)?|patatas|talong|eggplants?|ampalaya|malunggay|lettuce|ginger|luya|sitaw|kalabasa)\b/,
  ],
  [
    'grain',
    /\b(rice|bigas|bread|tinapay|pandesal|oats?|oatmeal|noodles?|pancit|pasta|flour|cereal)\b/,
  ],
  ['drink', /\b(coffee|kape|tea|juice|soda|softdrinks?|water|tubig|beer|milo)\b/],
  ['sweet', /\b(cake|cookies?|biscuits?|chocolates?|ice cream|candy|sugar|asukal)\b/],
];

export function foodKind(name: string, location: InventoryLocation): FoodKind {
  const n = name.toLocaleLowerCase();
  // "Ice cream" holds a dairy word, and "fish sauce" a fish: the longer names go first.
  if (/\bice cream\b/.test(n)) return 'sweet';
  const hit = WORDS.find(([, words]) => words.test(n));
  return hit ? hit[0] : location === 'HOUSEHOLD' ? 'cleaning' : 'other';
}
