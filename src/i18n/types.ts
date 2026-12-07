export type Lang = 'ja' | 'en';
export type PageId = 'home' | 'publications' | 'experience' | 'projects';
export type Lines = string[]; // 1要素 = 1行
export type PubId = 'vlsi2026' | 'icce2024' | 'lsens2023' | 'sensors2022' | 'eucap2022';
export type ProjectId = 'shugo' | 'shiba-biyori' | 'netbloom' | 'mx4-halo';

export interface Copy {
  nav: { publications: string; experience: string; projects: string; contact: string };
  home: {
    eyebrow: string;
    lead: string;
    facts: string[];
    work: { title: Lines; lead: Lines };
    paper: { eyebrow: string; lead: string };
    research: { title: Lines; lead: Lines };
    more: string;
  };
  contact: { title: string; note: string };
  role: { first: string; co: string };
  pubSummary: Partial<Record<PubId, string>>;
  patents: string;
  awardsTitle: string;
  awards: string[];
  experience: {
    jobsTitle: string;
    educationTitle: string;
    skillsTitle: string;
    languagesTitle: string;
    jobs: { period: string; title: string; detail: string }[];
    education: { period: string; title: string; detail: string }[];
    skills: string[];
    languages: string;
  };
  projects: Record<ProjectId, string>;
  meta: Record<PageId, { title: string; description: string }>;
}
