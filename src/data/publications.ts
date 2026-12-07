import type { PubId } from '../i18n/types';

export interface Publication {
  id: PubId;
  title: string;
  venue: string;
  place?: string;
  year: number;
  authors: string[];
  doi: string;
  first: boolean;
  highlight?: boolean;
}

export const publications: Publication[] = [
  {
    id: 'vlsi2026',
    title:
      'A 2nm 37.4 Mbit/mm² Dual-Rail SRAM with Row-Access Aware Read Tracking and Write Assist Circuits Enabling 2.28 pJ/Access Energy Efficient Operation',
    venue: '2026 IEEE/JSAP Symposium on VLSI Technology and Circuits',
    place: 'Honolulu, HI, USA',
    year: 2026,
    authors: [
      'Ryo Takamatsu', 'Makoto Yabuuchi', 'Masaya Hamada', 'Tomotaka Tanaka', 'Shu-Huan Hsu', 'Yao-Yi Liu',
      'Yuichiro Ishii', 'Koji Nii', 'Isabel Wang', 'Hong-Chen Cheng', 'Hung-Jen Liao', 'Tsung-Yung Jonathan Chang',
    ],
    doi: '10.1109/VLSITechnologyandCir65830.2026.11577506',
    first: true,
    highlight: true,
  },
  {
    id: 'icce2024',
    title: 'Wearable Perspiration Characteristic Sensor Using Bi-Directional Driver Circuit',
    venue: '2024 IEEE International Conference on Consumer Electronics (ICCE)',
    place: 'Las Vegas, NV, USA',
    year: 2024,
    authors: ['Ryo Takamatsu', 'Shintaro Izumi', 'Hiroshi Kawaguchi'],
    doi: '10.1109/ICCE59016.2024.10444269',
    first: true,
  },
  {
    id: 'lsens2023',
    title: 'Increasing the Sensitivity of Piezoelectric Pulse Wave Sensors for Pulse Wave Propagation Measurement',
    venue: 'IEEE Sensors Letters, Vol. 7, Issue 9',
    year: 2023,
    authors: [
      'Masaki Ishibashi', 'Shintaro Izumi', 'Ryo Takamatsu', 'Shusuke Yoshimoto', 'Yuki Noda', 'Teppei Araki',
      'Takafumi Uemura', 'Tsuyoshi Sekitani', 'Hiroshi Kawaguchi',
    ],
    doi: '10.1109/LSENS.2023.3308120',
    first: false,
  },
  {
    id: 'sensors2022',
    title: 'Wearable Perspiration Volume Sensor Using Dual-Frequency Impedance Measurement',
    venue: '2022 IEEE Sensors',
    place: 'Dallas, TX, USA',
    year: 2022,
    authors: [
      'Ryo Takamatsu', 'Shogo Amano', 'Shintaro Izumi', 'Hiroshi Ohta', 'Toshikazu Nezu', 'Yuki Noda',
      'Teppei Araki', 'Takafumi Uemura', 'Tsuyoshi Sekitani', 'Hiroshi Kawaguchi',
    ],
    doi: '10.1109/SENSORS52175.2022.9967003',
    first: true,
  },
  {
    id: 'eucap2022',
    title: 'Development of MMIC for the Three Dimensional Phased Array Antenna as Student Project',
    venue: '2022 16th European Conference on Antennas and Propagation (EuCAP)',
    place: 'Madrid, Spain',
    year: 2022,
    authors: ['Takuya Nakata', 'Ryo Takamatsu', 'Keisuke Yoshimi', 'Nobuyuki Kaya'],
    doi: '10.23919/EuCAP53622.2022.9769317',
    first: false,
  },
];
