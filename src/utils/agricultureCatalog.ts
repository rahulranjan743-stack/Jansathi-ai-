import { INDIAN_STATES, SCHEME_CATEGORIES } from '../data/constants.ts';
import type { SchemeCategory } from '../types/index.ts';

export const AGRICULTURE_SUBCATEGORIES = [
  'Farmer Income Support',
  'Crop Insurance',
  'Agricultural Loans',
  'Fertilizer & Seed Assistance',
  'Irrigation & Water Conservation',
  'Farm Machinery Subsidies',
  'Organic & Natural Farming',
  'Horticulture',
  'Fisheries',
  'Dairy & Livestock',
  'Farmer Producer Organizations (FPOs)',
  'Agricultural Infrastructure',
  'Agricultural Training & Extension',
  'Agricultural Entrepreneurship',
] as const;

export type AgricultureSubcategory = (typeof AGRICULTURE_SUBCATEGORIES)[number];

export const BENEFICIARY_GROUPS = [
  'Farmers',
  'Students',
  'Women',
  'Youth & Jobseekers',
  'Senior Citizens',
  'SC / ST / OBC',
  'Persons with Disabilities',
  'Entrepreneurs / MSMEs',
  'BPL / EWS Households',
  'Fishers & Livestock Rearers',
] as const;

export type BeneficiaryGroup = (typeof BENEFICIARY_GROUPS)[number];

export type CatalogEvidenceStatus = 'complete' | 'incomplete' | 'inaccessible';

export type CatalogLifecycleStatus = 'active' | 'expired' | 'inactive' | 'discontinued' | 'unknown';

export type CatalogScope = 'Central' | 'State' | 'UT';

export const HISTORICAL_SCHEME_CATEGORIES = [
  'Education and Scholarships',
  'Agriculture and Farmers',
  'Employment and Government Jobs',
  'Skill Development and Training',
  'Business and Entrepreneurship',
  'Women and Child Welfare',
  'Healthcare',
  'Housing',
  'Pension and Social Security',
  'Financial Assistance',
  'Rural Development',
  'Minority Welfare',
  'SC/ST/OBC Welfare',
  'Disability Welfare',
] as const;

export type HistoricalSchemeCategory = (typeof HISTORICAL_SCHEME_CATEGORIES)[number];

export const CATALOG_RECORD_TYPES = [
  'Scheme',
  'Programme',
  'Mission',
  'Government service',
  'Portal',
  'Job or recruitment opportunity',
  'Announcement',
  'Dataset/reference',
] as const;

export type CatalogRecordType = (typeof CATALOG_RECORD_TYPES)[number];

export interface CatalogCandidateRecord {
  candidateId: string;
  canonicalSlug: string;
  aliases: string[];
  title: string;
  department: string;
  stateScope: CatalogScope;
  state: string;
  topicalCategory: SchemeCategory;
  historicalCategory?: HistoricalSchemeCategory;
  recordType?: CatalogRecordType;
  isCitizenBenefitOpportunity?: boolean;
  classificationReason?: string | null;
  subcategory: string | null;
  beneficiaryGroups: BeneficiaryGroup[];
  description: string | null;
  benefits: string[];
  eligibility: string | null;
  applicationProcess: string[];
  applicationUrl: string | null;
  officialSourceUrl: string;
  sourceName: string;
  sourceId: string;
  sourcePublicationDate: string | null;
  lastCheckedAt: string;
  applicationDeadline: string | null;
  verificationStatus: 'pending';
  lifecycleStatus: CatalogLifecycleStatus;
  originalDocumentRef: {
    url: string;
    mimeType: string;
    documentTitle: string | null;
    contentSha256: string | null;
  };
  evidenceStatus: CatalogEvidenceStatus;
  missingFields: string[];
  duplicateStatus: 'unique' | 'duplicate_in_catalog' | 'duplicate_in_batch';
  duplicateMatchId: string | null;
  duplicateMatchReason: string | null;
}

const AGRI_SUBCATEGORY_RULES: Array<{
  subcategory: AgricultureSubcategory;
  phrases: string[];
}> = [
  {
    subcategory: 'Farmer Income Support',
    phrases: [
      'income support',
      'kisan samman',
      'pm-kisan',
      'pm kisan',
      'kalia',
      'rythu bandhu',
      'krishak bandhu',
      'direct income',
      'minimum support price',
      'msp',
      'price deficiency',
      'bhavantar',
    ],
  },
  {
    subcategory: 'Crop Insurance',
    phrases: [
      'crop insurance',
      'fasal bima',
      'pmfby',
      'weather based crop',
      'rwbcis',
      'crop loss',
      'premium subsidy',
    ],
  },
  {
    subcategory: 'Agricultural Loans',
    phrases: [
      'kisan credit card',
      'kcc',
      'interest subvention',
      'crop loan',
      'agricultural loan',
      'agri credit',
      'kisan loan',
      'farm credit',
      'nabard refinance',
    ],
  },
  {
    subcategory: 'Fertilizer & Seed Assistance',
    phrases: [
      'seed',
      'seeds',
      'fertilizer',
      'fertiliser',
      'urea',
      'soil health card',
      'nutrient',
      'nano urea',
      'certified seed',
      'seed village',
      'sub-mission on seed',
    ],
  },
  {
    subcategory: 'Irrigation & Water Conservation',
    phrases: [
      'irrigation',
      'micro irrigation',
      'drip',
      'sprinkler',
      'per drop more crop',
      'pmksy',
      'krishi sinchayee',
      'watershed',
      'water conservation',
      'kusum',
      'solar pump',
      'borewell',
    ],
  },
  {
    subcategory: 'Farm Machinery Subsidies',
    phrases: [
      'farm machinery',
      'agricultural mechanization',
      'mechanisation',
      'smam',
      'custom hiring centre',
      'tractor',
      'harvester',
      'kisan drone',
      'drone didi',
      'implement',
    ],
  },
  {
    subcategory: 'Organic & Natural Farming',
    phrases: [
      'organic farming',
      'natural farming',
      'paramparagat krishi',
      'pkvy',
      'zero budget',
      'bio-fertilizer',
      'biofertilizer',
      'vermicompost',
      'bhartiya prakritik',
      'movcdner',
    ],
  },
  {
    subcategory: 'Horticulture',
    phrases: [
      'horticulture',
      'nhb',
      'midh',
      'orchard',
      'floriculture',
      'spices',
      'coconut',
      'copra',
      'fruit',
      'vegetable',
      'polyhouse',
      'greenhouse',
      'protected cultivation',
      'bee keeping',
      'beekeeping',
      'honey mission',
    ],
  },
  {
    subcategory: 'Fisheries',
    phrases: [
      'fisheries',
      'fishery',
      'matsya',
      'pmmsy',
      'aquaculture',
      'fishermen',
      'fisher',
      'marine fisheries',
      'inland fisheries',
      'fidf',
      'mariculture',
      'shrimp',
    ],
  },
  {
    subcategory: 'Dairy & Livestock',
    phrases: [
      'dairy',
      'livestock',
      'animal husbandry',
      'pashu',
      'gokul mission',
      'nandini sahakar',
      'cattle',
      'poultry',
      'goat',
      'sheep',
      'fodder',
      'milk',
      'veterinary',
      'nadcp',
      'nlm',
    ],
  },
  {
    subcategory: 'Farmer Producer Organizations (FPOs)',
    phrases: [
      'farmer producer organization',
      'farmer producer organisation',
      'fpo',
      'fpos',
      'ffpo',
      'sfac',
      'equity grant',
      'credit guarantee fund',
      'cooperative society',
      'pacs',
    ],
  },
  {
    subcategory: 'Agricultural Infrastructure',
    phrases: [
      'agriculture infrastructure fund',
      'agri infra',
      'aif',
      'cold storage',
      'warehouse',
      'godown',
      'e-nam',
      'enam',
      'mandi',
      'post-harvest',
      'post harvest',
      'rkvy',
      'supply chain',
      'agro processing',
      'food processing',
    ],
  },
  {
    subcategory: 'Agricultural Training & Extension',
    phrases: [
      'atma',
      'krishi vigyan',
      'kvk',
      'extension functionaries',
      'farmer training',
      'agricultural training',
      'skill training',
      'icar',
      'agromet',
      'advisory',
    ],
  },
  {
    subcategory: 'Agricultural Entrepreneurship',
    phrases: [
      'agri clinic',
      'agri-clinic',
      'acabc',
      'agri business',
      'agribusiness',
      'venture capital assistance',
      'vca',
      'agri startup',
      'agri-startup',
      'agro-entrepreneur',
      'rural entrepreneurship',
    ],
  },
];

const KNOWN_ACRONYM_MAP: Record<string, string> = {
  'pm-kisan': 'pradhan mantri kisan samman nidhi',
  pmkisan: 'pradhan mantri kisan samman nidhi',
  pmfby: 'pradhan mantri fasal bima yojana',
  pmksy: 'pradhan mantri krishi sinchayee yojana',
  smam: 'sub mission on agricultural mechanization',
  pkvy: 'paramparagat krishi vikas yojana',
  midh: 'mission for integrated development of horticulture',
  pmmsy: 'pradhan mantri matsya sampada yojana',
  kcc: 'kisan credit card',
  rkvy: 'rashtriya krishi vikas yojana',
  aif: 'agriculture infrastructure fund',
  nlm: 'national livestock mission',
  rgm: 'rashtriya gokul mission',
  fidf: 'fisheries and aquaculture infrastructure development fund',
  atma: 'agriculture technology management agency',
  acabc: 'agri clinics and agri business centres',
  vca: 'venture capital assistance',
  sfac: 'small farmers agri business consortium',
  nhb: 'national horticulture board',
  ncdc: 'national cooperative development corporation',
  pmjdy: 'pradhan mantri jan dhan yojana',
  pmjay: 'pradhan mantri jan arogya yojana',
  pmsby: 'pradhan mantri suraksha bima yojana',
  pmjjby: 'pradhan mantri jeevan jyoti bima yojana',
  apy: 'atal pension yojana',
  mgnrega: 'mahatma gandhi national rural employment guarantee',
  nrlm: 'national rural livelihoods mission',
  pmegp: 'prime minister employment generation programme',
  pmkvy: 'pradhan mantri kaushal vikas yojana',
};

const STOPWORDS = new Set([
  'the',
  'of',
  'and',
  'for',
  'to',
  'in',
  'on',
  'a',
  'an',
  'under',
  'scheme',
  'schemes',
  'yojana',
  'programme',
  'program',
  'mission',
  'central',
  'sector',
  'centrally',
  'sponsored',
  'government',
  'india',
  'ministry',
  'department',
]);

const BENEFICIARY_PATTERNS: Array<{ group: BeneficiaryGroup; pattern: RegExp }> = [
  { group: 'Farmers', pattern: /\b(farmer|farmers|kisan|krishi|cultivator|sharecropper|landholder|agriculturist)\b/i },
  { group: 'Fishers & Livestock Rearers', pattern: /\b(fishermen|fisherman|fisher|aquaculture|dairy farmer|livestock|poultry|cattle|goatery)\b/i },
  { group: 'Students', pattern: /\b(student|students|scholar|fellowship|tuition|matric|undergraduate|postgraduate)\b/i },
  { group: 'Women', pattern: /\b(women|woman|girl|mahila|widow|maternity|pregnant|shg|self help group|lakhpati didi)\b/i },
  { group: 'Youth & Jobseekers', pattern: /\b(youth|apprentice|internship|jobseeker|unemployed|placement|skill training|trainee)\b/i },
  { group: 'Senior Citizens', pattern: /\b(senior citizen|elderly|old age|aged 60|pensioner)\b/i },
  { group: 'SC / ST / OBC', pattern: /\b(scheduled caste|scheduled tribe|sc\/st|obc|tribal|minority|backward class|safai karamchari)\b/i },
  { group: 'Persons with Disabilities', pattern: /\b(divyang|disability|disabilities|handicapped|pwd)\b/i },
  { group: 'Entrepreneurs / MSMEs', pattern: /\b(entrepreneur|msme|startup|venture capital|fpo|agri-business|agribusiness|cooperative|artisan|vendor)\b/i },
  { group: 'BPL / EWS Households', pattern: /\b(bpl|below poverty line|ews|economically weaker|low income|antodaya|antyodaya|ration card)\b/i },
];

const UNION_TERRITORIES = [
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
] as const;

export function inferJurisdictionFromText(
  text: string,
  hintState?: string,
  hintScope?: CatalogScope,
): { stateScope: CatalogScope; state: string } {
  if (hintScope === 'Central') {
    return { stateScope: 'Central', state: 'All India' };
  }
  if (hintState && hintState !== 'All India') {
    const isUt = UNION_TERRITORIES.some(
      (ut) => ut.toLowerCase() === hintState.trim().toLowerCase(),
    );
    return {
      stateScope: hintScope || (isUt ? 'UT' : 'State'),
      state: hintState.trim(),
    };
  }

  const lower = text.toLowerCase();
  for (const ut of UNION_TERRITORIES) {
    if (lower.includes(ut.toLowerCase())) {
      return { stateScope: 'UT', state: ut };
    }
  }
  if (/\b(j&k|jammu\s*&\s*kashmir)\b/i.test(lower)) {
    return { stateScope: 'UT', state: 'Jammu and Kashmir' };
  }
  if (/\bkeralam\b/i.test(lower)) {
    return { stateScope: 'State', state: 'Kerala' };
  }
  if (/\b(up govt|u\.p\. govt|uttar pradesh)\b/i.test(lower)) {
    return { stateScope: 'State', state: 'Uttar Pradesh' };
  }
  if (/\b(tn govt|tamil nadu)\b/i.test(lower)) {
    return { stateScope: 'State', state: 'Tamil Nadu' };
  }
  if (/\b(mp govt|madhya pradesh)\b/i.test(lower)) {
    return { stateScope: 'State', state: 'Madhya Pradesh' };
  }
  if (/\b(wb govt|west bengal)\b/i.test(lower)) {
    return { stateScope: 'State', state: 'West Bengal' };
  }
  for (const st of INDIAN_STATES) {
    if (lower.includes(st.toLowerCase())) {
      const isUt = UNION_TERRITORIES.some((u) => u.toLowerCase() === st.toLowerCase());
      return { stateScope: isUt ? 'UT' : 'State', state: st };
    }
  }
  return { stateScope: hintScope || 'Central', state: 'All India' };
}

export function extractBeneficiaryGroups(text: string): BeneficiaryGroup[] {
  const matched: BeneficiaryGroup[] = [];
  for (const entry of BENEFICIARY_PATTERNS) {
    if (entry.pattern.test(text) && !matched.includes(entry.group)) {
      matched.push(entry.group);
    }
  }
  return matched;
}

export function classifyAgricultureSubcategory(text: string): AgricultureSubcategory | null {
  let bestSub: AgricultureSubcategory | null = null;
  let bestScore = 0;

  for (const rule of AGRI_SUBCATEGORY_RULES) {
    let score = 0;
    for (const phrase of rule.phrases) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(`\\b${escaped}\\b`, 'i');
      if (rx.test(text)) {
        score += phrase.includes(' ') ? 3 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestSub = rule.subcategory;
    }
  }

  return bestSub;
}

export function classifyCatalogTopicalCategory(
  text: string,
  hintCategory?: SchemeCategory,
): { topicalCategory: SchemeCategory; agricultureSubcategory: AgricultureSubcategory | null } {
  const lower = text.toLowerCase();
  const hasExplicitAgriSignal =
    /\b(agriculture|agricultural|kisan|krishi|farmer|farmers|farming|horticulture|fisheries|aquaculture|animal husbandry|dairy|livestock|crop insurance|fasal bima|mandi|fertilizer|fertiliser|soil health|irrigation|fpo|farmer producer|nabard|agribusiness|agri-business|agri-clinic|agri-clinics|acabc|smam)\b/i.test(
      lower,
    );

  if (hasExplicitAgriSignal) {
    const agriSub = classifyAgricultureSubcategory(text);
    return {
      topicalCategory: 'Agriculture',
      agricultureSubcategory: agriSub || 'Agricultural Infrastructure',
    };
  }

  if (hintCategory && SCHEME_CATEGORIES.includes(hintCategory)) {
    return { topicalCategory: hintCategory, agricultureSubcategory: null };
  }

  if (/\b(housing|awas|awaas|rooftop solar|shelter|home loan)\b/i.test(lower)) {
    return { topicalCategory: 'Housing', agricultureSubcategory: null };
  }
  if (/\b(women|mahila|girl child|matru|anganwadi|beti|poshan|kamal yojana)\b/i.test(lower)) {
    return { topicalCategory: 'Women and Child Development', agricultureSubcategory: null };
  }
  if (/\b(scholarship|fellowship|tuition|student|university|education|school)\b/i.test(lower)) {
    return { topicalCategory: 'Education', agricultureSubcategory: null };
  }
  if (/\b(skill|apprentice|vocational|internship|certification|training)\b/i.test(lower)) {
    return { topicalCategory: 'Skill Development', agricultureSubcategory: null };
  }
  if (/\b(health|hospital|ayushman|medical|maternal|nutrition|sanitation|disease)\b/i.test(lower)) {
    return { topicalCategory: 'Healthcare', agricultureSubcategory: null };
  }
  if (/\b(pension|old age|senior citizen|atal pension|maan-dhan)\b/i.test(lower)) {
    return { topicalCategory: 'Pension', agricultureSubcategory: null };
  }
  if (/\b(employment|recruitment|vacancy|placement|mgnrega|livelihood)\b/i.test(lower)) {
    return { topicalCategory: 'Employment', agricultureSubcategory: null };
  }
  if (/\b(msme|startup|business|udyam|enterprise|mudra|entrepreneur)\b/i.test(lower)) {
    return { topicalCategory: 'Business', agricultureSubcategory: null };
  }

  return { topicalCategory: 'Financial Assistance', agricultureSubcategory: null };
}

export function classifyHistoricalSchemeCategory(
  text: string,
  topicalCategory: SchemeCategory,
  department = '',
): HistoricalSchemeCategory {
  const combined = `${text} ${department}`.toLowerCase();

  if (/\b(divyang|divyangjan|disability|disabilities|handicapped|depwd|wheelchair|assistive device|udid)\b/i.test(combined)) {
    return 'Disability Welfare';
  }
  if (/\b(minority|minorities|maulana azad|begum hazrat|seekho aur kamao|usttad|nai manzil|madrasa|waqf)\b/i.test(combined)) {
    return 'Minority Welfare';
  }
  if (/\b(scheduled caste|scheduled tribe|sc\/st|\bsc\b|\bst\b|\bobc\b|tribal|adivasi|vanbandhu|eklavya|post-matric.*sc|pre-matric.*st|backward class|safai karamchari)\b/i.test(combined)) {
    return 'SC/ST/OBC Welfare';
  }
  if (/\b(rural development|gramin|mgnrega|panchayat|nrlm|lakhpati didi|pmgsy|ddu-gky|rural livelihood|aajeevika|swa-jal|gram sadak)\b/i.test(combined)) {
    return 'Rural Development';
  }

  switch (topicalCategory) {
    case 'Education':
      return 'Education and Scholarships';
    case 'Agriculture':
      return 'Agriculture and Farmers';
    case 'Employment':
      return 'Employment and Government Jobs';
    case 'Skill Development':
      return 'Skill Development and Training';
    case 'Business':
      return 'Business and Entrepreneurship';
    case 'Women and Child Development':
      return 'Women and Child Welfare';
    case 'Healthcare':
      return 'Healthcare';
    case 'Housing':
      return 'Housing';
    case 'Pension':
      return 'Pension and Social Security';
    default:
      return 'Financial Assistance';
  }
}

export function classifyCatalogRecordType(input: {
  title: string;
  description?: string | null;
  url?: string;
  mimeType?: string;
}): {
  recordType: CatalogRecordType;
  isCitizenBenefitOpportunity: boolean;
  classificationReason: string;
} {
  const title = (input.title || '').trim();
  const desc = (input.description || '').trim();
  const url = (input.url || '').toLowerCase();
  const combined = `${title} ${desc}`.toLowerCase();

  // Explicit dataset / statistical reference documents
  if (
    /\b(statistics|statistical yearbook|annual report|compendium|monthly bulletin|dashboard dataset|open data table|handbook of statistics|economic survey|data catalog|ndap dataset|statewise list|list of fpo)\b/i.test(
      title,
    ) ||
    /\.(csv|xlsx)$/i.test(url)
  ) {
    return {
      recordType: 'Dataset/reference',
      isCitizenBenefitOpportunity: false,
      classificationReason: 'Reference dataset, statistics file, or statistical summary rather than a citizen scheme.',
    };
  }

  // Non-scheme government press announcements, speeches, meetings, treaties, ceremonial & internal notices
  const hasExplicitBenefitKeyword =
    /\b(yojana|scheme|schemes|samman nidhi|income support|direct benefit|scholarship|fellowship|stipend|subsidy|subvention|bima|insurance|pension|awas|awaas|credit card|loan waiver|credit guarantee|financing|fund|apprenticeship|recruitment|vacancy|vacancies|mission|programme|program|abhiyan|grant|assistance|benefit|portal)\b/i.test(
      combined,
    );
  const looksLikeNonSchemePressNotice =
    /\b(mou signed|memorandum of understanding|bilateral talks|state visit|calls on|addresses the|inaugurates conference|stakeholder conference|year-end review|rotation of staff|supervision & control|newly recruited office|induction training programme|congratulates|condoles|pays tribute|presents dividend|dividend cheque|flags off|parliament reply|unstarred question|starred question|meeting chaired|review meeting|cabinet approves hike|commemorative coin|postage stamp|rainfall forecast|weather warning|tender notice|corrigendum|transfer order|curtain raiser)\b/i.test(
      title,
    ) ||
    (/\b(signed with|delegation from|summit|ceremony|workshop concludes|seminar held|valedictory)\b/i.test(title) &&
      !/\b(yojana|scheme|scholarship|pension|subsidy|bima|grant|recruitment)\b/i.test(title));

  if (looksLikeNonSchemePressNotice || !hasExplicitBenefitKeyword) {
    return {
      recordType: 'Announcement',
      isCitizenBenefitOpportunity: false,
      classificationReason: looksLikeNonSchemePressNotice
        ? 'Government press notice, bilateral MoU, conference, internal admin circular, or ceremony.'
        : 'Lacks concrete citizen-benefit scheme, programme, job, or service indicators.',
    };
  }

  if (
    /\b(recruitment|vacancy|vacancies|walk-in|job fair|rozgar mela|apprentice|apprenticeship|applications invited for post|upsc|ssc|ibps)\b/i.test(
      title,
    )
  ) {
    return {
      recordType: 'Job or recruitment opportunity',
      isCitizenBenefitOpportunity: true,
      classificationReason: 'Matched official recruitment, vacancy, or apprenticeship notification.',
    };
  }

  if (/\b(mission|rashtriya .* mission|national .* mission)\b/i.test(title)) {
    return {
      recordType: 'Mission',
      isCitizenBenefitOpportunity: true,
      classificationReason: 'Matched national or state public welfare mission.',
    };
  }

  if (/\b(programme|program|abhiyan)\b/i.test(title) && !/\b(yojana|scheme)\b/i.test(title)) {
    return {
      recordType: 'Programme',
      isCitizenBenefitOpportunity: true,
      classificationReason: 'Matched public welfare or development programme.',
    };
  }

  if (
    /\b(portal|online directory|e-nam|seva sindhu|jan soochna|national scholarship portal|e-shram|udyam registration|track your application|your scheme applications)\b/i.test(
      title,
    ) ||
    /trackyourapplication/i.test(url)
  ) {
    return {
      recordType: 'Portal',
      isCitizenBenefitOpportunity: true,
      classificationReason: 'Matched official citizen-facing government benefits/services portal.',
    };
  }

  if (/\b(e-service|citizen service|certificate|soil health card|kisan call centre|helpline|ration card service|grievance redressal)\b/i.test(title)) {
    return {
      recordType: 'Government service',
      isCitizenBenefitOpportunity: true,
      classificationReason: 'Matched public citizen service or certification.',
    };
  }

  return {
    recordType: 'Scheme',
    isCitizenBenefitOpportunity: true,
    classificationReason: 'Matched genuine government scheme, subsidy, scholarship, pension, or financial assistance.',
  };
}

export function normalizeSchemeTitleForDedup(rawTitle: string): string {
  let cleaned = rawTitle
    .toLowerCase()
    .replace(/&amp;|&/g, ' and ')
    .replace(/['’"`]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [abbr, expanded] of Object.entries(KNOWN_ACRONYM_MAP)) {
    const regex = new RegExp(`\\b${abbr.replace(/-/g, '[-\\s]?')}\\b`, 'gi');
    cleaned = cleaned.replace(regex, expanded);
  }

  return cleaned.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

export function buildCanonicalSlug(title: string, scope: CatalogScope, state: string): string {
  const norm = normalizeSchemeTitleForDedup(title);
  const stateToken = scope === 'Central' ? 'central' : state.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const slugBase = norm
    .replace(/[^a-z0-9\s]+/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10)
    .join('-');
  if (!slugBase) {
    return `${stateToken}-unicode-${deterministicCandidateUuid(norm || title).slice(0, 12)}`.slice(0, 120);
  }
  return `${stateToken}-${slugBase}`.slice(0, 120);
}

export function extractSchemeAliases(title: string): string[] {
  const aliases = new Set<string>();
  const parens = [...title.matchAll(/\(([^()]{2,30})\)/g)].map((m) => m[1].trim());
  for (const p of parens) {
    if (p.length >= 2) aliases.add(p);
  }
  for (const [abbr, expanded] of Object.entries(KNOWN_ACRONYM_MAP)) {
    const lowerTitle = title.toLowerCase();
    if (lowerTitle.includes(abbr) || lowerTitle.includes(expanded)) {
      aliases.add(abbr.toUpperCase());
    }
  }
  return [...aliases];
}

export function tokenJaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(
    normalizeSchemeTitleForDedup(a)
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t)),
  );
  const tokensB = new Set(
    normalizeSchemeTitleForDedup(b)
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t)),
  );
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function deterministicCandidateUuid(seed: string): string {
  // Deterministic RFC-4122-shaped v4 UUID from FNV-1a multi-pass hash (pure & cross-platform)
  const hashHex = (input: string, init: number): string => {
    let h = init >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  const clean = seed.trim().toLowerCase();
  const raw =
    hashHex(`a:${clean}`, 0x811c9dc5) +
    hashHex(`b:${clean}`, 0x9e3779b9) +
    hashHex(`c:${clean}`, 0x85ebca6b) +
    hashHex(`d:${clean}`, 0xc2b2ae35);
  const chars = raw.slice(0, 32).split('');
  chars[12] = '4';
  chars[16] = ((parseInt(chars[16], 16) & 0x3) | 0x8).toString(16);
  const hex = chars.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function assessCandidateEvidence(record: {
  title: string;
  department: string;
  description: string | null;
  benefits: string[];
  eligibility: string | null;
  applicationProcess: string[];
  officialSourceUrl: string;
  applicationUrl: string | null;
}): { evidenceStatus: CatalogEvidenceStatus; missingFields: string[] } {
  const missing: string[] = [];
  if (!record.title || record.title.trim().length < 5) missing.push('title');
  if (!record.department || record.department.trim().length < 3) missing.push('department');
  if (!record.officialSourceUrl) missing.push('official_source_url');
  if (!record.description || record.description.trim().length < 30) missing.push('description');
  if (!record.benefits || record.benefits.length === 0) missing.push('benefits');
  if (!record.eligibility || record.eligibility.trim().length < 15) missing.push('eligibility');
  if (!record.applicationProcess || record.applicationProcess.length === 0) {
    missing.push('application_process');
  }
  if (!record.applicationUrl) missing.push('application_url');

  // Complete official evidence requires core provenance + description + at least one of benefits/eligibility/application
  const hasCore =
    Boolean(record.title) &&
    Boolean(record.officialSourceUrl) &&
    Boolean(record.description && record.description.trim().length >= 30) &&
    (record.benefits.length > 0 || Boolean(record.eligibility) || record.applicationProcess.length > 0);

  return {
    evidenceStatus: hasCore && missing.length <= 2 ? 'complete' : 'incomplete',
    missingFields: missing,
  };
}

export interface ExistingCatalogFingerprint {
  id: string;
  title: string;
  state_scope?: string | null;
  state?: string | null;
  application_url?: string | null;
  original_source_url?: string | null;
}

export function detectCandidateDuplicates(
  candidates: CatalogCandidateRecord[],
  existingCatalog: ExistingCatalogFingerprint[],
): CatalogCandidateRecord[] {
  const normalizeUrl = (u?: string | null) =>
    (u || '').trim().toLowerCase().replace(/#.*$/, '').replace(/\/+$/, '');

  const catalogByUrl = new Map<string, ExistingCatalogFingerprint>();
  const catalogByNormTitleScope = new Map<string, ExistingCatalogFingerprint>();

  for (const row of existingCatalog) {
    const u1 = normalizeUrl(row.application_url);
    const u2 = normalizeUrl(row.original_source_url);
    if (u1) catalogByUrl.set(u1, row);
    if (u2) catalogByUrl.set(u2, row);

    const scopeKey =
      (row.state_scope || '').toLowerCase() === 'state' || (row.state_scope || '').toLowerCase() === 'ut'
        ? (row.state || 'state').toLowerCase()
        : 'central';
    const titleKey = `${scopeKey}::${normalizeSchemeTitleForDedup(row.title)}`;
    catalogByNormTitleScope.set(titleKey, row);
  }

  const seenBatchUrls = new Map<string, CatalogCandidateRecord>();
  const seenBatchSlugs = new Map<string, CatalogCandidateRecord>();
  const seenBatchTitles: Array<{ record: CatalogCandidateRecord; scopeKey: string }> = [];

  return candidates.map((c) => {
    const scopeKey = c.stateScope === 'Central' ? 'central' : c.state.toLowerCase();
    const srcUrl = normalizeUrl(c.officialSourceUrl);
    const appUrl = normalizeUrl(c.applicationUrl);
    const normTitleKey = `${scopeKey}::${normalizeSchemeTitleForDedup(c.title)}`;

    // 1. Check against existing Supabase catalog (URL, exact normalized title+scope, or >= 0.85 alias/Jaccard in same scope)
    const urlMatch = (srcUrl && catalogByUrl.get(srcUrl)) || (appUrl && catalogByUrl.get(appUrl));
    if (urlMatch) {
      return {
        ...c,
        duplicateStatus: 'duplicate_in_catalog',
        duplicateMatchId: urlMatch.id,
        duplicateMatchReason: 'Matched existing Supabase URL',
      };
    }

    const exactTitleMatch = catalogByNormTitleScope.get(normTitleKey);
    if (exactTitleMatch) {
      return {
        ...c,
        duplicateStatus: 'duplicate_in_catalog',
        duplicateMatchId: exactTitleMatch.id,
        duplicateMatchReason: 'Matched normalized title & jurisdiction in Supabase',
      };
    }

    for (const row of existingCatalog) {
      const rowScope =
        (row.state_scope || '').toLowerCase() === 'state' || (row.state_scope || '').toLowerCase() === 'ut'
          ? (row.state || 'state').toLowerCase()
          : 'central';
      if (rowScope !== scopeKey) continue;
      if (tokenJaccardSimilarity(c.title, row.title) >= 0.85) {
        return {
          ...c,
          duplicateStatus: 'duplicate_in_catalog',
          duplicateMatchId: row.id,
          duplicateMatchReason: `Fuzzy alias match with "${row.title.slice(0, 60)}"`,
        };
      }
    }

    // 2. Check within current acquisition batch
    const batchUrlDup = (srcUrl && seenBatchUrls.get(srcUrl)) || (appUrl && seenBatchUrls.get(appUrl));
    if (batchUrlDup) {
      return {
        ...c,
        duplicateStatus: 'duplicate_in_batch',
        duplicateMatchId: batchUrlDup.candidateId,
        duplicateMatchReason: 'Duplicate source/application URL within batch',
      };
    }

    const slugDup = seenBatchSlugs.get(c.canonicalSlug);
    if (slugDup) {
      return {
        ...c,
        duplicateStatus: 'duplicate_in_batch',
        duplicateMatchId: slugDup.candidateId,
        duplicateMatchReason: 'Duplicate canonical slug & scope within batch',
      };
    }

    for (const prev of seenBatchTitles) {
      if (prev.scopeKey === scopeKey && tokenJaccardSimilarity(c.title, prev.record.title) >= 0.86) {
        return {
          ...c,
          duplicateStatus: 'duplicate_in_batch',
          duplicateMatchId: prev.record.candidateId,
          duplicateMatchReason: `Near-duplicate alias of "${prev.record.title.slice(0, 60)}"`,
        };
      }
    }

    if (srcUrl) seenBatchUrls.set(srcUrl, c);
    if (appUrl) seenBatchUrls.set(appUrl, c);
    seenBatchSlugs.set(c.canonicalSlug, c);
    seenBatchTitles.push({ record: c, scopeKey });

    return {
      ...c,
      duplicateStatus: 'unique',
      duplicateMatchId: null,
      duplicateMatchReason: null,
    };
  });
}

function escapeCsvCell(raw: string): string {
  // Guard against spreadsheet formula injection (=, +, -, @) while keeping valid URLs/text intact
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function serializeCandidatesToCsv(candidates: CatalogCandidateRecord[]): string {
  const headers = [
    'candidate_id',
    'canonical_slug',
    'record_type',
    'is_citizen_benefit_opportunity',
    'title',
    'aliases',
    'department',
    'state_scope',
    'state',
    'historical_category',
    'topical_category',
    'subcategory',
    'beneficiary_groups',
    'description',
    'benefits',
    'eligibility',
    'application_process',
    'application_url',
    'official_source_url',
    'source_name',
    'source_publication_date',
    'last_checked_at',
    'application_deadline',
    'verification_status',
    'lifecycle_status',
    'evidence_status',
    'missing_fields',
    'duplicate_status',
    'duplicate_match_id',
    'duplicate_match_reason',
    'document_mime_type',
    'document_sha256',
  ];

  const rows = candidates.map((c) =>
    [
      c.candidateId,
      c.canonicalSlug,
      c.recordType || 'Scheme',
      c.isCitizenBenefitOpportunity === false ? 'false' : 'true',
      c.title,
      c.aliases.join('; '),
      c.department,
      c.stateScope,
      c.state,
      c.historicalCategory || c.topicalCategory,
      c.topicalCategory,
      c.subcategory || '',
      c.beneficiaryGroups.join('; '),
      c.description || '',
      c.benefits.join(' | '),
      c.eligibility || '',
      c.applicationProcess.join(' | '),
      c.applicationUrl || '',
      c.officialSourceUrl,
      c.sourceName,
      c.sourcePublicationDate || '',
      c.lastCheckedAt,
      c.applicationDeadline || '',
      c.verificationStatus,
      c.lifecycleStatus,
      c.evidenceStatus,
      c.missingFields.join('; '),
      c.duplicateStatus,
      c.duplicateMatchId || '',
      c.duplicateMatchReason || '',
      c.originalDocumentRef.mimeType,
      c.originalDocumentRef.contentSha256 || '',
    ]
      .map((cell) => escapeCsvCell(String(cell)))
      .join(','),
  );

  return [headers.join(','), ...rows].join('\n');
}
