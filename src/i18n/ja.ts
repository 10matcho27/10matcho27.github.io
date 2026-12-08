import type { Copy } from './types';

export const ja: Copy = {
  nav: { publications: '論文', experience: '経歴', projects: '個人開発', contact: '連絡先' },
  home: {
    eyebrow: 'SRAM Design Engineer / TSMC Design Technology Japan',
    lead: '先端ノード向け SRAM の回路設計',
    facts: ['VLSI 2026 Highlight Paper 筆頭著者', '特許出願中 2件', 'ICCE 2024 Best Student Poster Award'],
    work: {
      title: ['SRAM の', '回路設計・検証・レイアウト'],
      lead: ['TSMC Design Technology Japan（横浜）', '2024年4月〜'],
    },
    paper: { eyebrow: 'VLSI 2026 Highlight Paper', lead: '筆頭著者の Dual-Rail SRAM Paper' },
    research: {
      title: ['IEEE 論文 5本（筆頭 3本）'],
      lead: ['学生時代はウェアラブル発汗センサと', 'RF/MMIC の研究'],
    },
    more: '詳しく見る →',
  },
  contact: { title: '連絡先', note: 'LinkedIn から' },
  role: { first: '筆頭著者', co: '共著' },
  pubSummary: {
    vlsi2026:
      'Demonstrated a 2nm dual-rail SRAM achieving 37.4 Mbit/mm² density and 2.28 pJ/access energy efficiency, enabled by row-access-aware read tracking and write assist circuits.',
  },
  patents: '特許出願中 2件',
  awardsTitle: '受賞',
  awards: [
    '研究科長表彰 · 神戸大学 · 2024年3月',
    'Best Student Poster Award · IEEE ICCE 2024 · 2024年1月',
    '成績上位10名（120名中） · 神戸大学',
    '走幅跳 優勝（7.43 m） · 関西学生陸上競技対校選手権大会（関西インカレ） · 2019年5月',
  ],
  experience: {
    jobsTitle: '職歴',
    educationTitle: '学歴',
    skillsTitle: 'スキル',
    languagesTitle: '言語',
    jobs: [
      {
        period: '2024年4月〜',
        title: 'TSMC Design Technology Japan',
        detail: 'Engineer · 先端ノード向け SRAM の回路設計・検証・レイアウト · 横浜',
      },
      {
        period: '2022年8月〜9月',
        title: 'TSMC Design Technology Japan',
        detail: 'Summer Internship · SRAM 設計 · 横浜 · 16営業日',
      },
      {
        period: '2022年8月',
        title: 'Sony',
        detail: 'Summer Internship · MMIC 部門で RF スイッチの評価 · 神奈川',
      },
    ],
    education: [
      {
        period: '2022年4月〜2024年3月',
        title: '神戸大学大学院 修士課程',
        detail: 'ウェアラブル発汗センサ、RF/MMIC · 研究科長表彰',
      },
      {
        period: '2018年4月〜2022年3月',
        title: '神戸大学 学部',
        detail: 'GPA 3.98 / 4.3 · 陸上競技部 関西インカレ 走幅跳 優勝（7.43 m）',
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
    languages: '日本語（母語）、英語',
  },
  projects: {
    shugo: 'メンバーの現在地と移動手段から集合場所を計算するアプリ',
    'shiba-biyori': '天気と時間帯で様子が変わる柴犬のウィジェットアプリ',
    netbloom: 'コンピュータウイルスを題材にしたブラウザゲーム',
    'mx4-halo': 'Logitech MX Master 4 を Ubuntu で設定するツール',
  },
  meta: {
    home: { title: 'SRAM Design Engineer | Ryo Takamatsu', description: 'SRAM 回路設計エンジニア Ryo Takamatsu の論文、経歴、個人開発' },
    publications: { title: '論文 | Ryo Takamatsu', description: 'IEEE 論文 5本（筆頭 3本）の一覧' },
    experience: { title: '経歴 | Ryo Takamatsu', description: '職歴、学歴、受賞、スキル' },
    projects: { title: '個人開発 | Ryo Takamatsu', description: 'ShuGo、Shiba Biyori、netbloom、MX4-Halo' },
  },
};
