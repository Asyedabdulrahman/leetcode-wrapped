export interface Peak {
  label: string;
  count: number;
}

export interface Wrapped {
  username: string;
  realName: string | null;
  avatar: string | null;
  year: number;
  generatedAt: number;
  solved: { total: number; easy: number; medium: number; hard: number };
  yearStats: {
    submissions: number;
    activeDays: number;
    longestStreak: number;
    bestMonth: Peak | null;
    bestWeekday: Peak | null;
    bestDay: Peak | null;
    monthly: number[];
    weekdays: number[];
    daily: number[];
    levels: number[];
    firstWeekday: number;
  };
  languages: { name: string; solved: number; percent: number }[];
  topics: { name: string; solved: number }[];
  ranking: number | null;
  contest: {
    rating: number;
    globalRanking: number | null;
    topPercentage: number | null;
    attended: number;
    contestsThisYear: number;
    bestRatingThisYear: number | null;
    ratingChangeThisYear: number | null;
    history: { t: number; rating: number }[];
  } | null;
  powerLevel: { title: string; tagline: string };
  activeYears: number[];
}

export interface BucketCount {
  name: string;
  count: number;
}

export interface WindowStats {
  total: number;
  countries: BucketCount[];
  sources: BucketCount[];
  devices: BucketCount[];
}

export interface VisitEvent {
  ts: number;
  country: string;
  source: string;
  device: string;
  action: string;
}

export interface TelemetrySnapshot {
  live: WindowStats;
  today: WindowStats;
  week: WindowStats;
  month: WindowStats;
  feed: VisitEvent[];
}

export interface SiteStats {
  activeNow: number;
  totalWrapped: number;
  recent: { username: string; avatar: string | null; country?: string | null; wrappedAt?: number }[];
  telemetry?: TelemetrySnapshot;
}
