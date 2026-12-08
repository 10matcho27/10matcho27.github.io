import type { Copy } from './types';

export const en: Copy = {
  nav: { publications: 'Publications', experience: 'Experience', projects: 'Personal projects', contact: 'Contact' },
  home: {
    eyebrow: 'SRAM Design Engineer / TSMC Design Technology Japan',
    lead: 'SRAM circuit design for advanced nodes',
    facts: ['First author, VLSI 2026 Highlight Paper', '2 patents pending', 'ICCE 2024 Best Student Poster Award'],
    work: {
      title: ['SRAM circuit design,', 'verification and layout'],
      lead: ['TSMC Design Technology Japan, Yokohama', 'Since April 2024'],
    },
    paper: { eyebrow: 'VLSI 2026 Highlight Paper', lead: 'First-author paper on dual-rail SRAM' },
    research: {
      title: ['5 IEEE papers', '3 as first author'],
      lead: ['Wearable perspiration sensors and RF/MMIC', 'Student research at Kobe University'],
    },
    more: 'More →',
  },
  contact: { title: 'Contact', note: 'Via LinkedIn' },
  role: { first: 'First author', co: 'Co-author' },
  pubSummary: {
    vlsi2026:
      'Demonstrated a 2nm dual-rail SRAM achieving 37.4 Mbit/mm² density and 2.28 pJ/access energy efficiency, enabled by row-access-aware read tracking and write assist circuits.',
  },
  patents: '2 patents pending',
  awardsTitle: 'Awards',
  awards: [
    "Dean's Award · Kobe University · Mar 2024",
    'Best Student Poster Award · IEEE ICCE 2024 · Jan 2024',
    'Top 10 of 120 students in academic ranking · Kobe University',
    '1st place, long jump (7.43 m) · Kansai Inter-University Track and Field Championships · May 2019',
  ],
  experience: {
    jobsTitle: 'Employment',
    educationTitle: 'Education',
    skillsTitle: 'Skills',
    languagesTitle: 'Languages',
    jobs: [
      {
        period: 'Apr 2024 – present',
        title: 'TSMC Design Technology Japan',
        detail: 'Engineer · SRAM circuit design, verification and layout for advanced nodes · Yokohama',
      },
      {
        period: 'Aug – Sep 2022',
        title: 'TSMC Design Technology Japan',
        detail: 'Summer Intern · SRAM design · Yokohama · 16 business days',
      },
      {
        period: 'Aug 2022',
        title: 'Sony',
        detail: 'Summer Intern · RF switch evaluation in the MMIC division · Kanagawa',
      },
    ],
    education: [
      {
        period: 'Apr 2022 – Mar 2024',
        title: "Master's in Computer Science, Kobe University",
        detail: "Wearable perspiration sensors, RF/MMIC · Dean's Award",
      },
      {
        period: 'Apr 2018 – Mar 2022',
        title: "Bachelor's in Computer Science, Kobe University",
        detail:
          'GPA 3.98 / 4.3 · Track and field team · Kansai Inter-University Championships, long jump 1st place (7.43 m)',
      },
    ],
    skills: [
      'SRAM Circuit Design',
      'Memory Design & Layout',
      'Cadence Virtuoso',
      'Analog / Digital Circuit Design',
      'Energy-Efficient Design',
      'RF / MMIC Design',
    ],
    languages: 'Japanese (native), English',
  },
  projects: {
    shugo: "App that finds a meeting point from each member's location and mode of transport",
    'shiba-biyori': 'Widget app with a Shiba Inu that changes with the weather and time of day',
    netbloom: 'Browser game themed around computer viruses',
    'mx4-halo': 'Configuration tool for the Logitech MX Master 4 on Ubuntu',
  },
  meta: {
    home: { title: 'SRAM Design Engineer | Ryo Takamatsu', description: 'Publications, experience and personal projects of Ryo Takamatsu, SRAM circuit design engineer' },
    publications: { title: 'Publications | Ryo Takamatsu', description: '5 IEEE papers, 3 as first author' },
    experience: { title: 'Experience | Ryo Takamatsu', description: 'Employment, education, awards, skills' },
    projects: { title: 'Personal projects | Ryo Takamatsu', description: 'ShuGo, Shiba Biyori, netbloom, MX4-Halo' },
  },
};
