import type { ProjectId } from '../i18n/types';

export const projects: { id: ProjectId; name: string; image: string; url?: string }[] = [
  { id: 'shugo', name: 'ShuGo', image: '/projects/shugo.jpg', url: 'https://meetshugo.app' },
  { id: 'shiba-biyori', name: 'Shiba Biyori', image: '/projects/shiba-biyori.jpg' },
  { id: 'netbloom', name: 'netbloom', image: '/projects/netbloom.jpg' },
  { id: 'mx4-halo', name: 'MX4-Halo', image: '/projects/mx4-halo.jpg' },
];
