/** Types des réponses du laboratoire IA (/lab/*). */

export type XY = { x: number; y: number };

export type Metrics = {
  auc: number;
  prAuc: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  brierScore: number;
  threshold: number;
  thresholdRule?: string;
  baselines?: Record<string, number>;
  positiveRate?: { test: number; train: number };
  precisionAtK?: Record<string, number>;
};

export type Drift = {
  psi: Record<string, number>;
  aucRecent: number | null;
  aucTraining: number | null;
  alert: boolean;
  samples: number;
  checkedAt: string;
  history: { checkedAt: string; maxPsi: number | null; aucRecent: number | null; samples: number }[];
  rule: string;
  note: string | null;
};

export type ModelSummary = {
  id: string;
  name: string;
  type: string;
  trainedAt: string;
  datasetLabel: string;
  synthetic: boolean;
  trainRows: number;
  testRows: number;
  isActive: boolean;
  metrics: Metrics;
  cv: { mean: number; std: number; folds: number[] };
  drift: Drift | null;
};

export type ModelsRes = {
  models: ModelSummary[];
  rulesReference: { name: string; type: string; note: string };
};

export type FairnessGroup = { attribute: string; value: string; count: number; selectionRate: number; truePositiveRate: number | null };
export type Fairness = {
  alert: boolean;
  threshold?: number;
  groups: FairnessGroup[];
  equalOpportunityGap?: number;
  demographicParityGap?: number;
} & Record<string, unknown>;

export type ModelDetail = ModelSummary & {
  curves: {
    roc?: XY[];
    pr?: XY[];
    gain?: { contacted: number; responses: number }[];
    calibration?: { predicted: number; observed: number; count: number }[];
    confusion?: { tp: number; fp: number; tn: number; fn: number };
    importance?: { feature: string; label: string; importance: number }[];
    dataset?: { rows: number; label: string; split: string; missing: number; features: number; synthetic: boolean; classBalance: Record<string, number> };
  };
  fairness: Fairness | null;
  features: string[];
};

export type CompareRes = {
  models: {
    id: string;
    name: string;
    type: string;
    auc: number;
    prAuc: number;
    precision: number;
    recall: number;
    f1: number;
    accuracy: number;
    brierScore: number;
    precisionAt20: number | null;
    precisionAt50: number | null;
    cvMean: number;
    cvStd: number;
    roc: XY[] | null;
    pr: XY[] | null;
  }[];
  baselines: Record<string, number> | null;
};

export type ThresholdView = {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  confusion: { tp: number; fp: number; tn: number; fn: number };
};

export type Contribution = { feature: string; label: string; impact: number; value?: number | string; explanation?: string };
export type ScoreDetail = {
  value: number;
  tier: string;
  method?: string;
  modelVersion?: string;
  probability: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  baseValue: number;
  contributions: Contribution[];
};
export type ExplainRes = {
  accountId: string;
  name: string;
  rules: ScoreDetail;
  ml: ScoreDetail | null;
  counterfactuals: {
    method: string;
    currentScore: number;
    hotThreshold: number;
    suggestions: { changes: string[]; newScore: number; gain: number; becomesHot: boolean }[];
    note: string;
  };
  howToRead: string;
};
export type ExplainCompareRes = {
  method: "ml" | "rules";
  a: { id: string; score: number };
  b: { id: string; score: number };
  differences: { feature: string; label: string; a: number; b: number; difference: number }[];
  summary: string;
};

export type ClassifierQuality = {
  corrections: number;
  agreementRate: number | null;
  kappa: number | null;
  confusion: Record<string, Record<string, number>>;
  perClass: Record<string, { precision: number | null; recall: number | null; f1: number | null; support: number }>;
  macroF1: number | null;
  note: string;
};

export type MessageQuality = {
  count: number;
  histogram: { from: number; to: number; count: number }[];
  averages: Record<string, number | null>;
  flags: Record<string, number>;
  outcomes: { sentAsIs: number; sentEdited: number; rejected: number; pending: number };
  judgeVsHuman: { pairs: { judge: number; human: number }[]; correlation: { spearman: number; pValue: number; n: number } | null };
  byMethod: Record<string, number>;
};

export type LlmUsage = {
  periodDays: number;
  providerConfigured: boolean;
  tasks: {
    task: string;
    calls: number;
    errors: number;
    cached: number;
    fallback: number;
    tokensIn: number;
    tokensOut: number;
    avgLatencyMs: number | null;
    cost: number;
  }[];
  daily: { day: string; calls: number }[];
  totals: { calls: number; errors: number; costEstimate: number };
  note: string;
};

export const BASELINE_LABELS: Record<string, string> = {
  hasard: "Hasard",
  "scoring par règles": "Scoring par règles",
  "ancienneté du contact": "Ancienneté du contact",
};
