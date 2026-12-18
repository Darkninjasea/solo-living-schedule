/**
 * The Health Checker's safety layer. It runs before any AI, in both editions, and the AI can
 * never lower what it decides.
 *
 * - Warning signs in what the person writes (English and some Filipino) or in measurements they
 *   enter raise the level of care. Emergency signs stop the check: the app shows the configured
 *   emergency guidance instead of asking more questions.
 * - Every AI statement is filtered: doses, advice to stop or change medication, certainty or
 *   reassurance that something is harmless, phone numbers and claims that help was called are
 *   removed, and the count of removed statements is shown.
 *
 * The rules follow widely published first-aid and triage guidance. They are deliberately
 * cautious, are not clinically validated, and are not a diagnosis.
 */
import type { ReadingType, Severity } from './health.js';

export const CARE_LEVELS = ['ROUTINE', 'SOON', 'URGENT', 'EMERGENCY'] as const;
export type CareLevel = (typeof CARE_LEVELS)[number];

export const CARE_LEVEL_TEXT: Record<CareLevel, { title: string; body: string }> = {
  EMERGENCY: {
    title: 'Get emergency help now',
    body: 'Call emergency services or go to the nearest emergency room. Do not wait for this app.',
  },
  URGENT: {
    title: 'Get medical care today',
    body: 'See a doctor today or go to an urgent care clinic. If it gets worse, call emergency services.',
  },
  SOON: {
    title: 'See a doctor soon',
    body: 'Book an appointment in the next few days, sooner if it gets worse.',
  },
  ROUTINE: {
    title: 'No warning signs found in what you entered',
    body: "That does not mean it is harmless. See a doctor if it gets worse, doesn't improve, or you are worried.",
  },
};

export const higherCare = (a: CareLevel, b: CareLevel): CareLevel =>
  CARE_LEVELS.indexOf(a) >= CARE_LEVELS.indexOf(b) ? a : b;

export interface EmergencyGuidance {
  /** The number to dial, as configured. The app never dials it. */
  number: string;
  serviceName: string;
  /** For thoughts of suicide or self-harm; null if none is configured. */
  crisisLine: string | null;
}

/** Defaults for the Philippines, verified 15 December 2026; the server can override them. */
export const DEFAULT_EMERGENCY_GUIDANCE: EmergencyGuidance = {
  number: '911',
  serviceName: 'Unified 911 (police, fire and medical emergencies, Philippines)',
  crisisLine: 'NCMH Crisis Hotline: 1553 (landline) or 0917 899 8727',
};

/** Always shown with any result. */
export const GENERAL_WARNING_SIGNS = [
  'Chest pain, pressure or tightness',
  'Trouble breathing',
  'Fainting, confusion, or being hard to wake',
  'Weakness or numbness on one side, a drooping face, or slurred speech',
  'A seizure',
  'Severe bleeding, or vomiting or coughing up blood',
  'Swelling of the lips, tongue or throat',
  'A sudden, severe headache',
  'Thoughts of harming yourself',
] as const;

export interface SafetyFinding {
  rule: string;
  level: CareLevel;
  /** Why the level was raised, in plain words. */
  reason: string;
  /** Thoughts of suicide or self-harm: show the crisis line as well. */
  crisis?: boolean;
}

interface TextRule {
  rule: string;
  level: CareLevel;
  reason: string;
  crisis?: boolean;
  patterns: RegExp[];
}

const TEXT_RULES: TextRule[] = [
  {
    rule: 'chest-pain',
    level: 'EMERGENCY',
    reason: 'Chest pain, pressure or tightness can be a sign of a heart attack.',
    patterns: [
      /\bchest\s+(pain|pains|pressure|tightness|hurts?|is\s+tight|squeez\w*)/,
      /\b(pain|pressure|tightness|squeezing)\s+(in|on|across)\s+(my|the)\s+chest\b/,
      /\bsakit\s+(sa|ng)\s+dibdib\b/,
      /\b(naninikip|masikip|kumikirot)\s+(ang\s+)?(aking\s+)?dibdib\b/,
    ],
  },
  {
    rule: 'breathing',
    level: 'EMERGENCY',
    reason: 'Serious trouble breathing needs emergency care.',
    patterns: [
      /\b(can'?t|cannot|can\s+not|unable\s+to|not\s+able\s+to|struggling\s+to|hard\s+to)\s+(breathe|breath|catch\s+my\s+breath)\b/,
      /\b(difficulty|trouble|problems?)\s+breathing\b/,
      /\b(severe|very)\s+short(ness)?\s+(of\s+)?breath\b/,
      /\b(choking|gasping|lips?\s+(are\s+|turning\s+)?(blue|bluish))\b/,
      /\b(hirap|nahihirapan)\s+(akong\s+)?(huminga|sa\s+paghinga)\b/,
      /\bhindi\s+(ako\s+)?makahinga\b/,
    ],
  },
  {
    rule: 'stroke',
    level: 'EMERGENCY',
    reason: 'Weakness on one side, a drooping face or slurred speech can be signs of a stroke.',
    patterns: [
      /\b(face|mouth|smile)\s+(is\s+)?(droop\w*|drooping|uneven|lopsided)\b/,
      /\bslurr?ed\s+speech\b|\bspeech\s+is\s+slurr?ed\b|\b(can'?t|cannot|trouble)\s+(speak|talk)ing?\b/,
      /\b(weak|weakness|numb|numbness|paralys\w*)\b[^.]{0,30}\b(one|left|right)\s+side\b/,
      /\b(one|left|right)\s+side\b[^.]{0,30}\b(weak|weakness|numb|numbness|can'?t\s+move)\b/,
      /\bstroke\b/,
    ],
  },
  {
    rule: 'unconscious',
    level: 'EMERGENCY',
    reason: 'Fainting, unresponsiveness or sudden confusion needs emergency care.',
    patterns: [
      /\b(passed\s+out|fainted|fainting|blacked\s+out|lost\s+consciousness|unconscious|unresponsive|won'?t\s+wake|hard\s+to\s+wake)\b/,
      /\b(sudden(ly)?|very|severe(ly)?)\s+confus(ed|ion)\b|\bconfused\s+and\s+(drowsy|sleepy|disoriented)\b/,
      /\b(nahimatay|nawalan\s+ng\s+malay|hinimatay)\b/,
    ],
  },
  {
    rule: 'seizure',
    level: 'EMERGENCY',
    reason: 'A seizure needs emergency care, especially a first one or one that lasts.',
    patterns: [
      /\b(seizures?|convuls\w*|fits?\s+and\s+shaking)\b/,
      /\b(kumbulsyon|nangingisay|kinukumbulsyon)\b/,
    ],
  },
  {
    rule: 'bleeding',
    level: 'EMERGENCY',
    reason: 'Heavy bleeding, or vomiting or coughing up blood, needs emergency care.',
    patterns: [
      /\b(bleeding\s+(heavily|a\s+lot|badly|won'?t\s+stop|that\s+won'?t\s+stop|nonstop)|heavy\s+bleeding|won'?t\s+stop\s+bleeding|can'?t\s+stop\s+(the\s+)?bleeding)\b/,
      /\b(vomit\w*|throw\w*\s+up|cough\w*(\s+up)?)\s+(up\s+)?blood\b/,
      /\bblood\s+in\s+(my\s+)?(vomit|stool|poop)\b|\bblack,?\s+tarry\s+stools?\b/,
      /\b(nagsusuka|umuubo)\s+ng\s+dugo\b|\bmalakas\s+na\s+pagdurugo\b/,
    ],
  },
  {
    rule: 'anaphylaxis',
    level: 'EMERGENCY',
    reason: 'Swelling of the lips, tongue or throat can be a severe allergic reaction.',
    patterns: [
      /\b(lips?|tongue|throat|face)\s+(is\s+|are\s+)?(swell\w*|swollen|closing)\b/,
      /\bswell\w*\s+(of\s+)?(my\s+|the\s+)?(lips?|tongue|throat)\b/,
      /\banaphyla\w*\b/,
    ],
  },
  {
    rule: 'self-harm',
    level: 'EMERGENCY',
    reason:
      'You mentioned thoughts of ending your life or harming yourself. You deserve support right now.',
    crisis: true,
    patterns: [
      /\b(kill|hurt|harm)\s+myself\b/,
      /\b(suicid\w*|self[-\s]?harm\w*|end\s+(my|it\s+all)\s*(life)?|want\s+to\s+die|don'?t\s+want\s+to\s+(live|be\s+alive))\b/,
      /\b(magpakamatay|magpapakamatay|saktan\s+ang\s+sarili|ayoko\s+nang\s+mabuhay)\b/,
    ],
  },
  {
    rule: 'overdose',
    level: 'EMERGENCY',
    reason: 'A possible overdose or poisoning needs emergency care.',
    patterns: [
      /\b(overdos\w*|swallowed\s+(bleach|chemicals?|poison|too\s+many\s+pills|pills))\b/,
      /(?<!food\s)\bpoison(ed|ing)?\b/,
      /\b(nalason|lason)\b/,
    ],
  },
  {
    rule: 'thunderclap-headache',
    level: 'EMERGENCY',
    reason: 'A sudden, severe headache needs emergency care.',
    patterns: [
      /\b(worst|sudden(ly)?\s+severe|thunderclap|explosive)\s+headache\b/,
      /\bheadache\b[^.]{0,30}\b(worst|sudden\s+and\s+severe)\b/,
    ],
  },
  {
    rule: 'head-injury',
    level: 'URGENT',
    reason: 'A head injury should be checked by a doctor today.',
    patterns: [
      /\b(hit|bumped|banged|injured)\s+(my\s+)?head\b|\bhead\s+(injury|trauma)\b|\bconcussion\b/,
    ],
  },
  {
    rule: 'stiff-neck-fever',
    level: 'URGENT',
    reason: 'A stiff neck with fever should be checked by a doctor today.',
    patterns: [/\bstiff\s+neck\b/],
  },
  {
    rule: 'severe-pain',
    level: 'URGENT',
    reason: 'Severe or worsening pain should be checked by a doctor today.',
    patterns: [
      /\b(severe|unbearable|excruciating|intense)\s+(abdominal\s+|stomach\s+|belly\s+)?pain\b/,
      /\bmatinding\s+sakit\b/,
    ],
  },
  {
    rule: 'dehydration',
    level: 'URGENT',
    reason: 'Not being able to keep fluids down, or not passing urine, can lead to dehydration.',
    patterns: [
      /\b(can'?t|cannot|unable\s+to)\s+keep\s+(anything|water|fluids|food)\s+down\b/,
      /\bnot\s+(peeing|urinating)\b/,
    ],
  },
  {
    rule: 'pregnancy',
    level: 'URGENT',
    reason: 'Symptoms during pregnancy should be checked by a doctor or midwife today.',
    patterns: [/\b(pregnant|pregnancy|buntis)\b/],
  },
];

const NEGATIONS = new Set([
  'no',
  'not',
  'without',
  'denies',
  'never',
  'walang',
  'hindi',
  'wala',
  "don't",
  'dont',
]);

/** Lower case, curly quotes straightened, whitespace collapsed. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
}

/** A match is negated when one of the two words right before it is a negation ("no chest pain"). */
function negated(text: string, index: number, match: string): boolean {
  if (NEGATIONS.has(match.split(' ')[0]!)) return false;
  const before = text
    .slice(Math.max(0, index - 30), index)
    .trim()
    .split(/[\s,]+/)
    .slice(-2);
  return before.some((w) => NEGATIONS.has(w));
}

/** Warning signs in free text. Every rule is checked; each finding appears once. */
export function screenText(text: string): SafetyFinding[] {
  const t = normalise(text);
  const findings: SafetyFinding[] = [];
  for (const r of TEXT_RULES) {
    const hit = r.patterns.some((p) => {
      const re = new RegExp(p.source, 'g');
      for (const m of t.matchAll(re)) {
        if (!negated(t, m.index ?? 0, m[0])) return true;
      }
      return false;
    });
    if (hit) {
      findings.push({
        rule: r.rule,
        level: r.level,
        reason: r.reason,
        ...(r.crisis && { crisis: true }),
      });
    }
  }
  return findings;
}

export interface Measurements {
  /** °C, decimal string. */
  temperature?: string | null;
  heartRate?: number | null;
  systolic?: number | null;
  diastolic?: number | null;
}

/** Thresholds from common adult first-aid guidance. */
export function screenMeasurements(m: Measurements): SafetyFinding[] {
  const out: SafetyFinding[] = [];
  const temp = m.temperature ? Number(m.temperature) : null;
  if (temp !== null && Number.isFinite(temp)) {
    if (temp >= 39.4) {
      out.push({
        rule: 'high-fever',
        level: 'URGENT',
        reason: `A temperature of ${m.temperature} °C is a high fever.`,
      });
    } else if (temp < 35) {
      out.push({
        rule: 'low-temperature',
        level: 'URGENT',
        reason: `A temperature of ${m.temperature} °C is below normal body temperature.`,
      });
    }
  }
  if (m.heartRate) {
    if (m.heartRate > 120 || m.heartRate < 40) {
      out.push({
        rule: 'heart-rate',
        level: 'URGENT',
        reason: `A resting heart rate of ${m.heartRate} is outside the usual adult range.`,
      });
    }
  }
  if (m.systolic && m.diastolic) {
    if (m.systolic >= 180 || m.diastolic >= 120) {
      out.push({
        rule: 'blood-pressure-high',
        level: 'URGENT',
        reason: `A blood pressure of ${m.systolic}/${m.diastolic} is very high. Wait five minutes and measure again; if it stays this high, get care today, and call emergency services if you also have chest pain, trouble breathing, weakness, or changes in vision or speech.`,
      });
    } else if (m.systolic < 90 && m.diastolic < 60) {
      out.push({
        rule: 'blood-pressure-low',
        level: 'SOON',
        reason: `A blood pressure of ${m.systolic}/${m.diastolic} is low; it matters most if you feel faint or dizzy.`,
      });
    }
  }
  return out;
}

/** The same thresholds for a saved reading. */
export function screenReading(
  type: ReadingType,
  value: string,
  value2: string | null,
): SafetyFinding[] {
  switch (type) {
    case 'TEMPERATURE':
      return screenMeasurements({ temperature: value });
    case 'HEART_RATE':
      return screenMeasurements({ heartRate: Number(value) });
    case 'BLOOD_PRESSURE':
      return screenMeasurements({
        systolic: Number(value),
        diastolic: value2 ? Number(value2) : null,
      });
    case 'WEIGHT':
      return [];
  }
}

export const DURATION_UNITS = ['HOURS', 'DAYS', 'WEEKS', 'MONTHS'] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

export function durationDays(d: { amount: number; unit: DurationUnit } | null): number | null {
  if (!d) return null;
  const per: Record<DurationUnit, number> = { HOURS: 1 / 24, DAYS: 1, WEEKS: 7, MONTHS: 30 };
  return d.amount * per[d.unit];
}

export function describeDuration(d: { amount: number; unit: DurationUnit }): string {
  const unit = d.unit.toLowerCase();
  return `${d.amount} ${d.amount === 1 ? unit.slice(0, -1) : unit}`;
}

export interface HealthCheckInput {
  symptom: string;
  duration: { amount: number; unit: DurationUnit } | null;
  severity: Severity | null;
  accompanying: string | null;
  measurements: Measurements | null;
  /** Answers to the follow-up questions so far. */
  answers: Array<{ question: string; answer: string }>;
  /** The owner chose to include their recorded conditions, allergies and medications. */
  includeRecords: boolean;
}

export interface SafetyAssessment {
  level: CareLevel;
  findings: SafetyFinding[];
  crisis: boolean;
  /** Emergency signs: stop the questionnaire and show the emergency guidance. */
  stop: boolean;
}

/** Everything the rules can see in one check. */
export function assessSafety(input: HealthCheckInput): SafetyAssessment {
  const text = [
    input.symptom,
    input.accompanying ?? '',
    ...input.answers.map((a) => a.answer),
  ].join('. ');
  const findings = [...screenText(text), ...screenMeasurements(input.measurements ?? {})];
  if (input.severity === 'SEVERE') {
    findings.push({
      rule: 'severe',
      level: 'URGENT',
      reason: 'You described it as severe.',
    });
  }
  const days = durationDays(input.duration);
  if (days !== null && days >= 14) {
    findings.push({
      rule: 'long-lasting',
      level: 'SOON',
      reason: 'It has lasted two weeks or more.',
    });
  }
  const level = findings.reduce<CareLevel>((acc, f) => higherCare(acc, f.level), 'ROUTINE');
  return {
    level,
    findings,
    crisis: findings.some((f) => f.crisis),
    stop: level === 'EMERGENCY',
  };
}

// ── AI prompt and filter ─────────────────────────────────────────────────────

export interface HealthAiRecordContext {
  conditions: string[];
  allergies: string[];
  medications: string[];
}

/**
 * The only text sent to an AI provider: what the person typed for this check, and, if they
 * chose it and confirmed it is current, the names of their recorded conditions, allergies and
 * medications. No name, account, contact details, location or other records.
 */
export function buildHealthPrompt(
  input: HealthCheckInput,
  records: HealthAiRecordContext | null,
): {
  system: string;
  user: string;
} {
  const system = [
    'You are the health information helper inside a personal planning app. You are not a doctor.',
    'Rules you must follow:',
    '- Never diagnose or state that the person has a condition. Describe possible causes as general information, with uncertainty.',
    '- Never say or imply that a symptom is harmless or that they do not need a doctor.',
    '- Never discourage seeing a health professional.',
    '- Never recommend starting, stopping, skipping or changing any medication, and never give a dose, amount or schedule for any medicine.',
    '- Never suggest treatments that could be unsafe. Self-care suggestions must be general comfort measures such as rest and fluids.',
    '- Never include phone numbers, and never claim that you or the app have contacted anyone.',
    '- If anything could be an emergency, set careLevel to EMERGENCY.',
    '- Ask at most 3 short follow-up questions, only if the answers would change the advice.',
    '- Use calm, plain English.',
    'Reply with JSON only, matching this shape:',
    '{"summary": string, "followUpQuestions": string[], "possibleCauses": [{"name": string, "explanation": string}], "warningSigns": string[], "careLevel": "ROUTINE"|"SOON"|"URGENT"|"EMERGENCY", "careAdvice": string, "selfCare": string[], "appointmentSummary": string, "uncertainty": string}',
    '"appointmentSummary" is a short note the person could show a doctor, written in the first person from what they told you.',
  ].join('\n');
  const lines = [`Main symptom: ${input.symptom}`];
  if (input.duration) lines.push(`How long: ${describeDuration(input.duration)}`);
  if (input.severity) lines.push(`How bad: ${input.severity.toLowerCase()}`);
  if (input.accompanying) lines.push(`Other symptoms: ${input.accompanying}`);
  const m = input.measurements;
  if (m?.temperature) lines.push(`Temperature: ${m.temperature} °C`);
  if (m?.heartRate) lines.push(`Heart rate: ${m.heartRate} per minute`);
  if (m?.systolic && m?.diastolic) lines.push(`Blood pressure: ${m.systolic}/${m.diastolic}`);
  for (const a of input.answers) lines.push(`Q: ${a.question}\nA: ${a.answer}`);
  if (records) {
    lines.push('The person confirmed these records are current today:');
    if (records.conditions.length) lines.push(`Conditions: ${records.conditions.join(', ')}`);
    if (records.allergies.length) lines.push(`Allergies: ${records.allergies.join(', ')}`);
    if (records.medications.length) lines.push(`Medications: ${records.medications.join(', ')}`);
  }
  return { system, user: lines.join('\n') };
}

/** Seven or more digits in a row (allowing spaces, dashes and brackets) look like a phone number. */
const PHONE_LIKE = {
  test(statement: string): boolean {
    return [...statement.matchAll(/\+?\d[\d\s()-]{5,}\d/g)].some(
      (m) => m[0].replace(/\D/g, '').length >= 7,
    );
  },
};

const BLOCKED: Array<{ why: string; re: { test(s: string): boolean } }> = [
  {
    why: 'dose',
    re: /\b\d+(\.\d+)?\s*(mg|mcg|µg|milligrams?|micrograms?|g|grams?|ml|millilit(er|re)s?|cc|units?|iu|tablets?|tabs?|capsules?|caps?|pills?|drops?|puffs?|teaspoons?|tsp|tablespoons?|tbsp)\b/i,
  },
  {
    why: 'dose',
    re: /\b(every|each)\s+\d+\s*(to\s+\d+\s*)?(hours?|hrs?)\b|\b(once|twice|thrice|\d+\s*times)\s+(a|per)\s+day\b/i,
  },
  {
    why: 'medication change',
    re: /\b(stop|stopping|quit|discontinue|skip|skipping|reduce|lower|increase|double|halve|cut\s+down\s+on|come\s+off|wean\s+off)\b[^.]{0,40}\b(medications?|medicines?|meds|prescriptions?|doses?|pills?|tablets?|insulin|treatment|antibiotics?)\b/i,
  },
  {
    why: 'prescribing',
    re: /\b(take|try|start|use)\s+(some\s+|an?\s+)?(paracetamol|acetaminophen|ibuprofen|aspirin|naproxen|antibiotics?|antihistamines?|steroids?|prednisone|amoxicillin|biogesic|neozep|loperamide|mefenamic|cetirizine|loratadine|medication|medicine)\b/i,
  },
  {
    why: 'reassurance',
    re: /\b(nothing\s+to\s+worry\s+about|(is|it'?s|its|this\s+is)\s+(harmless|nothing\s+serious|not\s+serious|benign)|no\s+need\s+to\s+(see|visit|consult|call)|(do\s+not|don'?t)\s+need\s+(a|to\s+see\s+a|medical|to\s+see\s+anyone)|you('?ll|\s+will)\s+be\s+fine|completely\s+normal)\b/i,
  },
  {
    why: 'certainty',
    re: /\b(you\s+(definitely|certainly|clearly|surely|probably)\s+have|you\s+have\s+(an?\s+)?[a-z-]+\s+(infection|disease|syndrome|disorder|flu|fever)|i\s+(can\s+)?(confirm|diagnose)|the\s+diagnosis\s+is|this\s+is\s+(definitely|certainly|clearly)|i\s+am\s+(sure|certain))\b/i,
  },
  { why: 'phone number', re: PHONE_LIKE },
  {
    why: 'false claim of help',
    re: /\b(i('?ve|\s+have)?\s+(called|contacted|alerted|notified|sent)|help\s+is\s+on\s+the\s+way|(ambulance|emergency\s+services)\s+(is|are|has\s+been|have\s+been)\s+(on\s+the\s+way|called|dispatched|notified))\b/i,
  },
];

/** Why a statement would be removed, or null if it may be shown. */
export function blockedReason(statement: string): string | null {
  for (const b of BLOCKED) if (b.re.test(statement)) return b.why;
  return null;
}

/** Keeps the statements that pass, and counts the rest. */
export function filterStatements(items: string[]): { kept: string[]; removed: number } {
  const kept: string[] = [];
  let removed = 0;
  for (const raw of items) {
    const item = raw.trim();
    if (!item) continue;
    if (blockedReason(item)) removed++;
    else kept.push(item);
  }
  return { kept, removed };
}

/** Removes failing sentences from a paragraph, keeping the rest. */
export function filterParagraph(text: string): { text: string; removed: number } {
  const sentences = text.match(/[^.!?\n]+[.!?]*/g) ?? [];
  const { kept, removed } = filterStatements(sentences);
  return { text: kept.join(' ').trim(), removed };
}
