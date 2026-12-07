import { links } from './links';
import { publications } from './publications';

const SITE = 'https://10matcho27.github.io/';
const PERSON_ID = `${SITE}#person`;

/** schema.org description of the site's owner, for search engines. */
export function personLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': PERSON_ID,
    name: 'Ryo Takamatsu',
    url: SITE,
    jobTitle: 'SRAM Design Engineer',
    worksFor: { '@type': 'Organization', name: 'TSMC Design Technology Japan' },
    alumniOf: { '@type': 'CollegeOrUniversity', name: 'Kobe University' },
    sameAs: Object.values(links),
  };
}

/** The publication list as schema.org articles. */
export function publicationsLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: publications.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'ScholarlyArticle',
        headline: p.title,
        name: p.title,
        datePublished: String(p.year),
        author: p.authors.map((name) =>
          name === 'Ryo Takamatsu' ? { '@type': 'Person', '@id': PERSON_ID, name } : { '@type': 'Person', name },
        ),
        isPartOf: { '@type': 'PublicationIssue', name: p.venue },
        identifier: { '@type': 'PropertyValue', propertyID: 'DOI', value: p.doi },
        sameAs: `https://doi.org/${p.doi}`,
      },
    })),
  };
}
