export const EXPORT_HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Which days can you attend?',
  'Which tiers will you accept?',
  'Full or half table?',
  'Rank the sections',
  'Business name',
  'What do you sell?',
];

export const RESPONSES = {
  nadia:
    '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,2099-08-01,Gold,full,"Garden, Main Hall",Ember Ceramics,Pottery',
  theo: '2026/05/02 11:40:22,theo@thistle.test,Theo Marchetti,2099-08-08,Silver,half,"Main Hall, Garden",Thorn & Thistle,Dried flowers',
  nadiaMoved:
    '2026/05/03 10:02:17,nadia@ember.test,Nadia Okonkwo,2099-08-08,Gold,full,"Garden, Main Hall",Ember Ceramics,Pottery',
  ines: '2026/05/04 16:05:51,ines@loom.test,Ines Albrecht,2099-08-01,Gold,full,"Main Hall, Garden",Loom & Weft,Woven goods',
};

export function exportOf(...rows: string[]): string {
  return [EXPORT_HEADERS.join(','), ...rows].join('\n');
}

export const EXPORT_MAPPING: Record<string, string> = {
  'Full Legal Name': 'essential_full_name',
  'Which days can you attend?': 'essential_available_dates',
  'Which tiers will you accept?': 'essential_tier_preference',
  'Full or half table?': 'essential_table_choice',
  'Rank the sections': 'essential_section_ranking',
  'Business name': 'business_name',
  'What do you sell?': 'product_type',
};
