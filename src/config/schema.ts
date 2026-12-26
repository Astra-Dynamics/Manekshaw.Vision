/**
 * Schema.org Structured Data Generator for Manekshaw.Vision
 * Built by Team Astra Dynamics
 */

import { SITE_CONFIG, getActiveSocialLinks } from './site';

export const FAQ_DATA = [
  {
    question: 'What is Manekshaw.Vision (ManVis)?',
    answer:
      'Manekshaw.Vision is an open-source, sovereign situational awareness and defense intelligence platform designed to aggregate, analyze, and visualize geopolitical events, military postures, active conflict zones, and strategic natural events in real time.'
  },
  {
    question: 'Who created Manekshaw.Vision?',
    answer:
      'Manekshaw.Vision was engineered by Team Astra Dynamics (ADYN), an engineering team with prior experience in preparations for the World Robot Olympiad (WRO). The platform is dedicated to Field Marshal Sam Hormusji Framji Jamshedji Manekshaw, MC (1914–2008).'
  },
  {
    question: 'What live telemetry and intelligence data sources are used?',
    answer:
      'Live feeds come from USGS earthquake sensors, NASA EONET volcanic and wildfire events, NOAA / US NWS severe weather alerts, and ingested open-source news dispatches. Strategic layers such as fortified frontlines, military bases, nuclear sites, chokepoints, and the Oct 2024 Middle East strikes layer are curated static or historical reference datasets.'
  },
  {
    question: 'How often is the situational intelligence feed updated?',
    answer:
      'The automated news ingestion pipeline is scheduled roughly every 30 minutes via GitHub Actions, while live seismic, environmental, and weather overlays poll upstream public APIs directly from the browser. Static reference and archive layers are updated manually when the repository changes.'
  },
  {
    question: 'Is Manekshaw.Vision affiliated with any government or defense agency?',
    answer:
      'No. Manekshaw.Vision is an independent, non-commercial open-source research initiative. It is not affiliated with, endorsed by, or operated on behalf of any government, armed forces, or defense agency.'
  }
];

export const getSiteJsonLd = () => {
  const activeSocialUrls = getActiveSocialLinks().map((s) => s.url);
  const teamSameAs = Array.from(new Set(['https://github.com/Astra-Dynamics', ...activeSocialUrls]));

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_CONFIG.siteUrl}/#website`,
        'url': SITE_CONFIG.siteUrl,
        'name': SITE_CONFIG.name,
        'alternateName': SITE_CONFIG.shortName,
        'description': SITE_CONFIG.description,
        'inLanguage': 'en-US',
        'publisher': {
          '@id': `${SITE_CONFIG.siteUrl}/#organization`
        }
      },
      {
        '@type': 'Organization',
        '@id': `${SITE_CONFIG.siteUrl}/#organization`,
        'name': SITE_CONFIG.name,
        'url': SITE_CONFIG.siteUrl,
        'logo': `${SITE_CONFIG.siteUrl}/logo.jpg`,
        'description': 'Sovereign defense intelligence and geopolitical monitoring initiative.',
        'creator': {
          '@id': `${SITE_CONFIG.siteUrl}/#team`
        },
        'publisher': {
          '@id': `${SITE_CONFIG.siteUrl}/#team`
        },
        ...(activeSocialUrls.length > 0 ? { 'sameAs': activeSocialUrls } : {})
      },
      {
        '@type': 'Organization',
        '@id': `${SITE_CONFIG.siteUrl}/#team`,
        'name': SITE_CONFIG.team.name,
        'url': `${SITE_CONFIG.siteUrl}/about`,
        'description': SITE_CONFIG.team.description,
        'sameAs': teamSameAs
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE_CONFIG.siteUrl}/#webapp`,
        'name': `${SITE_CONFIG.name} Dashboard`,
        'url': `${SITE_CONFIG.siteUrl}/dashboard`,
        'applicationCategory': 'SecurityApplication',
        'operatingSystem': 'Web',
        'offers': {
          '@type': 'Offer',
          'price': '0',
          'priceCurrency': 'USD'
        },
        'author': {
          '@id': `${SITE_CONFIG.siteUrl}/#team`
        }
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_CONFIG.siteUrl}/#faq`,
        'mainEntity': FAQ_DATA.map((item) => ({
          '@type': 'Question',
          'name': item.question,
          'acceptedAnswer': {
            '@type': 'Answer',
            'text': item.answer
          }
        }))
      }
    ]
  };
};
