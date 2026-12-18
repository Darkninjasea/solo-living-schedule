/**
 * Turns the safety rules' verdict and an optional AI answer into what the Health Checker shows.
 * Shared by both editions so they behave the same.
 */
import {
  CARE_LEVEL_TEXT,
  describeDuration,
  filterParagraph,
  filterStatements,
  blockedReason,
  higherCare,
  type CareLevel,
  type EmergencyGuidance,
  type HealthCheckInput,
  type SafetyAssessment,
  type SafetyFinding,
} from './health-safety.js';
import type { HealthConsentDTO } from './health.js';

/** The shape an AI provider's answer has once validated. */
export interface HealthAiAnswer {
  summary: string;
  followUpQuestions: string[];
  possibleCauses: Array<{ name: string; explanation: string }>;
  warningSigns: string[];
  careLevel: CareLevel;
  careAdvice: string;
  selfCare: string[];
  appointmentSummary: string;
  uncertainty: string;
}

/**
 * - USED: the AI answered and its answer passed validation.
 * - NOT_CONFIGURED: no AI provider is set up.
 * - NO_CONSENT: the owner has not agreed to send checks to the AI provider.
 * - FAILED: the provider did not answer, or its answer was unusable.
 * - STOPPED_FOR_SAFETY: emergency signs; nothing was sent to any AI.
 * - UNAVAILABLE: the provider refused (for example, turned off for this account).
 */
export type HealthAiStatus =
  'USED' | 'NOT_CONFIGURED' | 'NO_CONSENT' | 'FAILED' | 'STOPPED_FOR_SAFETY' | 'UNAVAILABLE';

export const HEALTH_AI_STATUS_TEXT: Record<Exclude<HealthAiStatus, 'USED'>, string> = {
  NOT_CONFIGURED: 'No AI is set up, so this result comes from the safety rules alone.',
  NO_CONSENT:
    'You have not agreed to send checks to the AI, so this result comes from the safety rules alone.',
  FAILED: "The AI didn't give a usable answer, so this result comes from the safety rules alone.",
  STOPPED_FOR_SAFETY: 'Because of the warning signs, nothing was sent to the AI.',
  UNAVAILABLE:
    "The AI isn't available right now, so this result comes from the safety rules alone.",
};

/** The most follow-up answers one check collects before it stops asking. */
export const MAX_FOLLOW_UP_ANSWERS = 6;

export interface HealthCheckResultDTO {
  id: string;
  conversationId: string;
  createdAt: string;
  /** RULES: from the fixed safety rules only. AI: the AI's filtered answer, never below the rules. */
  source: 'RULES' | 'AI';
  aiStatus: HealthAiStatus;
  careLevel: CareLevel;
  care: { title: string; body: string };
  findings: SafetyFinding[];
  emergency: (EmergencyGuidance & { crisis: boolean }) | null;
  followUpQuestions: string[];
  summary: string | null;
  possibleCauses: Array<{ name: string; explanation: string }>;
  careAdvice: string | null;
  warningSigns: string[];
  selfCare: string[];
  appointmentSummary: string;
  uncertainty: string;
  /** AI statements the app removed because they broke its safety rules. */
  removedStatements: number;
  usedRecords: boolean;
}

export interface HealthConversationDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastCareLevel: CareLevel | null;
}

export type HealthMessageDTO =
  | { id: string; role: 'USER'; createdAt: string; input: HealthCheckInput }
  | { id: string; role: 'ASSISTANT'; createdAt: string; result: HealthCheckResultDTO };

export interface HealthConversationDetailDTO {
  conversation: HealthConversationDTO;
  messages: HealthMessageDTO[];
}

export interface HealthAiStatusDTO {
  /** Where checks would go: an Anthropic API key on the server, or Claude itself. */
  provider: 'none' | 'anthropic' | 'claude';
  consent: HealthConsentDTO;
  emergency: EmergencyGuidance;
}

/** A first-person note from what the person entered, for when there is no AI answer. */
export function checkSummaryText(input: HealthCheckInput): string {
  const what = input.symptom.trim().replace(/[.\s]+$/, '');
  const parts = [
    `${what.charAt(0).toUpperCase()}${what.slice(1)}${input.duration ? `, for ${describeDuration(input.duration)}` : ''}.`,
  ];
  if (input.severity) parts.push(`It feels ${input.severity.toLowerCase()}.`);
  if (input.accompanying) parts.push(`I also have: ${input.accompanying.replace(/[.\s]+$/, '')}.`);
  const m = input.measurements;
  const measured = [
    m?.temperature && `temperature ${m.temperature} °C`,
    m?.heartRate && `heart rate ${m.heartRate}`,
    m?.systolic && m?.diastolic && `blood pressure ${m.systolic}/${m.diastolic}`,
  ].filter(Boolean);
  if (measured.length) parts.push(`Measured: ${measured.join(', ')}.`);
  for (const a of input.answers) if (a.answer) parts.push(`${a.question} ${a.answer}`);
  return parts.join(' ');
}

export function composeHealthResult(args: {
  id: string;
  conversationId: string;
  now: Date;
  input: HealthCheckInput;
  safety: SafetyAssessment;
  ai: HealthAiAnswer | null;
  aiStatus: HealthAiStatus;
  emergency: EmergencyGuidance;
  usedRecords: boolean;
}): HealthCheckResultDTO {
  const { safety, input } = args;
  const ai = args.aiStatus === 'USED' ? args.ai : null;
  const careLevel = ai ? higherCare(safety.level, ai.careLevel) : safety.level;
  const emergency =
    careLevel === 'EMERGENCY'
      ? {
          ...args.emergency,
          crisis: safety.crisis,
          crisisLine: safety.crisis ? args.emergency.crisisLine : null,
        }
      : null;
  const base = {
    id: args.id,
    conversationId: args.conversationId,
    createdAt: args.now.toISOString(),
    aiStatus: args.aiStatus,
    careLevel,
    care: CARE_LEVEL_TEXT[careLevel],
    findings: safety.findings,
    emergency,
    usedRecords: args.usedRecords,
  };
  if (!ai) {
    return {
      ...base,
      source: 'RULES',
      followUpQuestions: [],
      summary: null,
      possibleCauses: [],
      careAdvice: null,
      warningSigns: [],
      selfCare: [],
      appointmentSummary: checkSummaryText(input),
      uncertainty:
        'This result comes from fixed safety rules only. They look for warning signs; they cannot tell what is causing your symptoms.',
      removedStatements: 0,
    };
  }
  let removed = 0;
  const para = (text: string) => {
    const f = filterParagraph(text);
    removed += f.removed;
    return f.text;
  };
  const list = (items: string[]) => {
    const f = filterStatements(items);
    removed += f.removed;
    return f.kept;
  };
  const causes = ai.possibleCauses.filter((c) => {
    const ok = !blockedReason(c.name) && !blockedReason(c.explanation);
    if (!ok) removed++;
    return ok;
  });
  const stopAsking = emergency !== null || input.answers.length >= MAX_FOLLOW_UP_ANSWERS;
  const questions = list(ai.followUpQuestions).slice(0, 3);
  const appointment = para(ai.appointmentSummary);
  return {
    ...base,
    source: 'AI',
    followUpQuestions: stopAsking ? [] : questions,
    summary: para(ai.summary) || null,
    possibleCauses: causes,
    careAdvice: para(ai.careAdvice) || null,
    warningSigns: list(ai.warningSigns),
    selfCare: list(ai.selfCare),
    appointmentSummary: appointment || checkSummaryText(input),
    uncertainty:
      para(ai.uncertainty) ||
      'This is general information from an AI. It can be wrong, and it cannot examine you.',
    removedStatements: removed,
  };
}

/** Parses the first JSON object in a reply, for providers that wrap it in text. */
export function extractJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in the reply');
  return JSON.parse(text.slice(start, end + 1));
}
