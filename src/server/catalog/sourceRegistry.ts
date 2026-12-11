import { isValidOptionalCredential } from '../integrationsStatus.ts';
import type { OfficialSourceRegistryEntry, SourceProbeStatus } from './types.ts';

export const PROHIBITED_SCRAPE_HOST_PATTERNS: RegExp[] = [
  /(^|\.)myscheme\.gov\.in$/i,
  /(^|\.)myscheme\.in$/i,
];

export function isScrapingProhibitedHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return PROHIBITED_SCRAPE_HOST_PATTERNS.some((rx) => rx.test(parsed.hostname));
  } catch {
    return true;
  }
}

export function isOfficialCatalogUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return false;
    }
    return (
      /\.(gov|nic)\.in$/i.test(host) ||
      host === 'sfacindia.com' ||
      host.endsWith('.sfacindia.com') ||
      host === 'ncdc.in' ||
      host.endsWith('.ncdc.in')
    );
  } catch {
    return false;
  }
}

export function parseRobotsTxtBlocksRootOrPath(robotsTxt: string, targetPath = '/'): boolean {
  if (!robotsTxt || !robotsTxt.trim()) return false;
  const lines = robotsTxt.split(/\r?\n/);
  let inWildcardAgent = false;
  let hasDisallowRoot = false;
  let hasExplicitAllow = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const uaMatch = line.match(/^user-agent\s*:\s*(.+)$/i);
    if (uaMatch) {
      const ua = uaMatch[1].trim();
      inWildcardAgent = ua === '*';
      continue;
    }
    if (!inWildcardAgent) continue;

    const disallowMatch = line.match(/^disallow\s*:\s*(.*)$/i);
    if (disallowMatch) {
      const rule = disallowMatch[1].trim();
      if (rule === '/' || (targetPath !== '/' && rule && targetPath.startsWith(rule))) {
        hasDisallowRoot = true;
      }
      continue;
    }
    const allowMatch = line.match(/^allow\s*:\s*(.*)$/i);
    if (allowMatch) {
      const rule = allowMatch[1].trim();
      if (rule === '/' || (targetPath !== '/' && rule && targetPath.startsWith(rule))) {
        hasExplicitAllow = true;
      }
    }
  }

  return hasDisallowRoot && !hasExplicitAllow;
}

export function getDefaultOfficialSourceRegistry(
  env: Record<string, string | undefined> = process.env,
): OfficialSourceRegistryEntry[] {
  const dataGovKeyConfigured = isValidOptionalCredential(env.DATA_GOV_IN_API_KEY);

  return [
    // 1. data.gov.in (OGD Platform India)
    {
      id: 'ogd-data-gov-in',
      name: 'Open Government Data (OGD) Platform India — data.gov.in',
      departmentOrMinistry: 'Ministry of Electronics and Information Technology (NIC / OGD)',
      sourceClass: 'data_gov_in',
      sourceType: 'dataset',
      baseUrl: 'https://data.gov.in/',
      collectionUrls: ['https://api.data.gov.in/resource/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'requires_free_api_key',
      accessMethod: 'ogd_api_or_manual_upload',
      importPermissionStatus: 'api_key_optional_manual_upload',
      licenseOrTerms: 'Government Open Data License - India (GODL); optional DATA_GOV_IN_API_KEY or manual CSV/JSON upload.',
      robotsPolicy: 'Open API & GODL dataset exports; optional live API is disabled when no key is configured.',
      enabledForFreeCollection: dataGovKeyConfigured,
      requiresEnvKey: 'DATA_GOV_IN_API_KEY',
      lastProbeStatus: dataGovKeyConfigured ? 'unchecked' : 'permission_required',
      lastProbeMessage: dataGovKeyConfigured
        ? 'Optional API key configured; ready to query approved resource IDs.'
        : 'Optional data.gov.in API disabled (key not configured); manual GODL CSV/JSON dataset upload remains active.',
    },
    // 2. igod.gov.in
    {
      id: 'igod-directory',
      name: 'Integrated Government Online Directory (IGOD) — igod.gov.in',
      departmentOrMinistry: 'National Informatics Centre (NIC)',
      sourceClass: 'igod_directory',
      sourceType: 'directory',
      baseUrl: 'https://igod.gov.in/',
      collectionUrls: ['https://igod.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_directory_html',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'NIC Government of India Web Directory; attribution required.',
      robotsPolicy: 'Public directory; verifies TLS strictly without bypassing certificate checks.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    // 3. india.gov.in
    {
      id: 'india-gov-portal',
      name: 'National Portal of India — india.gov.in',
      departmentOrMinistry: 'Ministry of Electronics and Information Technology (NIC)',
      sourceClass: 'india_gov_in',
      sourceType: 'directory',
      baseUrl: 'https://www.india.gov.in/',
      collectionUrls: ['https://www.india.gov.in/my-government/schemes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_directory_html',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'National Portal of India Copyright Policy; accurate reproduction with attribution.',
      robotsPolicy: 'National directory portal; outbound scheme entries may redirect to myScheme.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    // 4. NDAP (NITI Aayog)
    {
      id: 'ndap-niti-aayog',
      name: 'National Data and Analytics Platform (NDAP) — ndap.niti.gov.in',
      departmentOrMinistry: 'NITI Aayog, Government of India',
      sourceClass: 'data_gov_in',
      sourceType: 'dataset',
      baseUrl: 'https://ndap.niti.gov.in/',
      collectionUrls: ['https://ndap.niti.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_dataset_catalog',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'NITI Aayog NDAP open analytics & ministry reference datasets; attribution required.',
      robotsPolicy: 'Respects robots.txt and public catalog endpoints.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    // 5. PIB India & Akashvani Official RSS
    {
      id: 'pib-national-rss',
      name: 'Press Information Bureau (PIB) — National & Ministry RSS',
      departmentOrMinistry: 'Ministry of Information and Broadcasting (PIB)',
      sourceClass: 'pib_notifications',
      sourceType: 'rss',
      baseUrl: 'https://pib.gov.in/',
      collectionUrls: [
        'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=3',
        'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=1',
        'https://pib.gov.in/RssMain.aspx?ModId=8&Lang=1&Reg=3',
      ],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'permitted_rss',
      accessMethod: 'rss_xml',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'PIB Official Government Press Releases & Scheme Notifications; public factual attribution.',
      robotsPolicy: 'Permitted official RSS 2.0 endpoints.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'newsonair-gov-rss',
      name: 'Prasar Bharati / Akashvani News — Official Policy RSS',
      departmentOrMinistry: 'Prasar Bharati / Ministry of Information and Broadcasting',
      sourceClass: 'pib_notifications',
      sourceType: 'rss',
      baseUrl: 'https://www.newsonair.gov.in/',
      collectionUrls: ['https://www.newsonair.gov.in/rss-feeds/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'permitted_rss',
      accessMethod: 'rss_xml',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'Prasar Bharati public broadcaster official policy feed.',
      robotsPolicy: 'robots.txt Disallow is empty; official RSS/sitemap permitted.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    // 6. Central Ministries & Statutory Portals (Agriculture Priority + Multi-Sector Coverage)
    {
      id: 'sfac-agri-fpo',
      name: "Small Farmers' Agri-Business Consortium (SFAC) — Ministry of Agriculture",
      departmentOrMinistry: 'Ministry of Agriculture and Farmers Welfare',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://sfacindia.com/',
      collectionUrls: ['https://sfacindia.com/sitemap.xml'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_sitemap',
      accessMethod: 'sitemap_xml',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'SFAC (Dept of Agriculture & Farmers Welfare) public scheme pages, FPO & Venture Capital Assistance docs.',
      robotsPolicy: 'robots.txt allows all pages except /cgi-bin/; publishes official sitemap.xml.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'ncdc-cooperative-schemes',
      name: 'National Cooperative Development Corporation (NCDC) — Ministry of Cooperation',
      departmentOrMinistry: 'Ministry of Cooperation',
      sourceClass: 'central_ministry',
      sourceType: 'pdf',
      baseUrl: 'https://www.ncdc.in/',
      collectionUrls: ['https://www.ncdc.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'NCDC statutory corporation under Ministry of Cooperation; public scheme circulars & PDF guidelines.',
      robotsPolicy: 'Publicly accessible scheme guidelines & PDF circulars (dairy, fisheries, FPOs, cooperatives).',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'nhb-horticulture',
      name: 'National Horticulture Board (NHB) — Ministry of Agriculture',
      departmentOrMinistry: 'Ministry of Agriculture and Farmers Welfare',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://nhb.gov.in/',
      collectionUrls: ['https://nhb.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'NHB public horticulture scheme guidelines, cold storage & commercial horticulture norms.',
      robotsPolicy: 'Public HTML portal and open scheme PDFViewer links.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'agrimachinery-smam',
      name: 'Sub-Mission on Agricultural Mechanization (SMAM) — agrimachinery.nic.in',
      departmentOrMinistry: 'Department of Agriculture and Farmers Welfare',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://agrimachinery.nic.in/',
      collectionUrls: ['https://agrimachinery.nic.in/', 'https://agrimachinery.nic.in/Index/AboutUs'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'Dept of Agriculture & Farmers Welfare official SMAM & FARMS guidelines and FAQs.',
      robotsPolicy: 'Public portal & downloadable PDF guidelines/FAQs.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'agriwelfare-portal',
      name: 'Department of Agriculture & Farmers Welfare — agriwelfare.gov.in',
      departmentOrMinistry: 'Ministry of Agriculture and Farmers Welfare',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://agriwelfare.gov.in/',
      collectionUrls: ['https://agriwelfare.gov.in/en/Major', 'https://agriwelfare.gov.in/en/Programmes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'requires_written_permission',
      accessMethod: 'waf_protected_portal',
      importPermissionStatus: 'requires_written_permission',
      licenseOrTerms: 'Ministry of Agriculture & Farmers Welfare; WAF currently blocks automated requests (HTTP 403).',
      robotsPolicy: 'HTTP 403 Forbidden on automated fetch; do not bypass WAF.',
      enabledForFreeCollection: false,
      lastProbeStatus: 'waf_blocked',
      lastProbeHttpStatus: 403,
      lastProbeMessage: 'Returns HTTP 403 Forbidden to automated client requests.',
    },
    {
      id: 'dahd-livestock',
      name: 'Dept of Animal Husbandry & Dairying (DAHD) — dahd.gov.in',
      departmentOrMinistry: 'Ministry of Fisheries, Animal Husbandry and Dairying',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://dahd.gov.in/',
      collectionUrls: ['https://dahd.gov.in/schemes-programmes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of Fisheries, Animal Husbandry & Dairying; robots.txt Allow: /.',
      robotsPolicy: 'robots.txt Allow: / (may use client-side Next.js shell).',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'dof-fisheries',
      name: 'Department of Fisheries (DoF) — dof.gov.in',
      departmentOrMinistry: 'Ministry of Fisheries, Animal Husbandry and Dairying',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://dof.gov.in/',
      collectionUrls: ['https://dof.gov.in/schemes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Dept of Fisheries official portal; robots.txt Allow: /.',
      robotsPolicy: 'robots.txt Allow: / (may use client-side Next.js shell).',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'dbt-bharat-directory',
      name: 'Direct Benefit Transfer (DBT) Mission — dbtbharat.gov.in',
      departmentOrMinistry: 'Cabinet Secretariat, DBT Mission',
      sourceClass: 'central_ministry',
      sourceType: 'directory',
      baseUrl: 'https://dbtbharat.gov.in/',
      collectionUrls: ['https://dbtbharat.gov.in/central-scheme/list'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'requires_written_permission',
      accessMethod: 'manual_referral_only',
      importPermissionStatus: 'requires_written_permission',
      licenseOrTerms: 'Copyright Policy requires due permission for content reproduction; Hyperlinking Policy allows outbound referral with attribution.',
      robotsPolicy: 'Copyright Policy prohibits bulk text reproduction without written DBT Mission permission.',
      enabledForFreeCollection: false,
      lastProbeStatus: 'permission_required',
      lastProbeHttpStatus: 200,
      lastProbeMessage: 'Copyright Policy prohibits reproducing content partially or fully without due permission from DBT Mission, Cabinet Secretariat.',
    },
    {
      id: 'rural-dev-ministry',
      name: 'Ministry of Rural Development — rural.gov.in',
      departmentOrMinistry: 'Ministry of Rural Development',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://rural.gov.in/',
      collectionUrls: ['https://rural.gov.in/en/schemes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Employment',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'Ministry of Rural Development; robots.txt Allow: /.',
      robotsPolicy: 'robots.txt Allow: /.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'education-ministry',
      name: 'Ministry of Education — education.gov.in',
      departmentOrMinistry: 'Ministry of Education',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://www.education.gov.in/',
      collectionUrls: ['https://www.education.gov.in/en/schemes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Education',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'Ministry of Education; robots.txt Allow: /.',
      robotsPolicy: 'robots.txt Allow: /.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'scholarships-gov-nsp',
      name: 'National Scholarship Portal (NSP) — scholarships.gov.in',
      departmentOrMinistry: 'Ministry of Electronics and Information Technology / Education',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://scholarships.gov.in/',
      collectionUrls: ['https://scholarships.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Education',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'National Scholarship Portal official Central & State scholarship directory.',
      robotsPolicy: 'Public informational pages; transactional login/applicant data excluded.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'msde-ministry',
      name: 'Ministry of Skill Development & Entrepreneurship — msde.gov.in',
      departmentOrMinistry: 'Ministry of Skill Development and Entrepreneurship',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://www.msde.gov.in/',
      collectionUrls: ['https://www.msde.gov.in/en/schemes-initiatives'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Skill Development',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'MSDE official portal; robots.txt Allow: /.',
      robotsPolicy: 'robots.txt Allow: /.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'mohfw-ministry',
      name: 'Ministry of Health & Family Welfare — mohfw.gov.in',
      departmentOrMinistry: 'Ministry of Health and Family Welfare',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://www.mohfw.gov.in/',
      collectionUrls: ['https://www.mohfw.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Healthcare',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'MoHFW official portal; robots.txt Allow: /.',
      robotsPolicy: 'robots.txt Allow: /.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'wcd-ministry',
      name: 'Ministry of Women and Child Development — wcd.gov.in',
      departmentOrMinistry: 'Ministry of Women and Child Development',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://wcd.gov.in/',
      collectionUrls: ['https://wcd.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Women and Child Development',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of Women and Child Development public scheme documentation.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'socialjustice-ministry',
      name: 'Ministry of Social Justice and Empowerment — socialjustice.gov.in',
      departmentOrMinistry: 'Ministry of Social Justice and Empowerment',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://socialjustice.gov.in/',
      collectionUrls: ['https://socialjustice.gov.in/scheme-cat'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Financial Assistance',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of Social Justice & Empowerment public SC/OBC/Senior Citizen welfare schemes.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'depwd-disability-dept',
      name: 'Dept of Empowerment of Persons with Disabilities (DEPwD) — depwd.gov.in',
      departmentOrMinistry: 'Ministry of Social Justice and Empowerment (DEPwD)',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://depwd.gov.in/',
      collectionUrls: ['https://depwd.gov.in/schemes/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Financial Assistance',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'DEPwD official public Divyangjan welfare schemes and scholarship listings.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'tribal-affairs-ministry',
      name: 'Ministry of Tribal Affairs — tribal.nic.in',
      departmentOrMinistry: 'Ministry of Tribal Affairs',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://tribal.nic.in/',
      collectionUrls: ['https://tribal.nic.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Financial Assistance',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of Tribal Affairs public ST scholarship and livelihood schemes.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'minority-affairs-ministry',
      name: 'Ministry of Minority Affairs — minorityaffairs.gov.in',
      departmentOrMinistry: 'Ministry of Minority Affairs',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://www.minorityaffairs.gov.in/',
      collectionUrls: ['https://www.minorityaffairs.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Financial Assistance',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of Minority Affairs public scholarship and skill schemes.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'mohua-housing-ministry',
      name: 'Ministry of Housing and Urban Affairs — mohua.gov.in',
      departmentOrMinistry: 'Ministry of Housing and Urban Affairs',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://mohua.gov.in/',
      collectionUrls: ['https://mohua.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Housing',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'MoHUA public urban housing, PMAY-U & PM SVANidhi scheme information.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'msme-ministry',
      name: 'Ministry of Micro, Small and Medium Enterprises — msme.gov.in',
      departmentOrMinistry: 'Ministry of Micro, Small and Medium Enterprises',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://msme.gov.in/',
      collectionUrls: ['https://msme.gov.in/all-schemes'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Business',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of MSME public PMEGP, CGTMSE & entrepreneurship schemes.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'labour-employment-ministry',
      name: 'Ministry of Labour and Employment — labour.gov.in',
      departmentOrMinistry: 'Ministry of Labour and Employment',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://labour.gov.in/',
      collectionUrls: ['https://labour.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Employment',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Ministry of Labour & Employment public social security and e-Shram schemes.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'dfs-jansuraksha-portal',
      name: 'Department of Financial Services / JanSuraksha — jansuraksha.gov.in',
      departmentOrMinistry: 'Ministry of Finance (Dept of Financial Services)',
      sourceClass: 'central_ministry',
      sourceType: 'portal',
      baseUrl: 'https://jansuraksha.gov.in/',
      collectionUrls: ['https://jansuraksha.gov.in/'],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Pension',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'DFS public PMJJBY, PMSBY & APY social security scheme information.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    // 7. Official State & UT Government Scheme Directories / Portals
    {
      id: 'kerala-agriculture-portal',
      name: 'Department of Agriculture Development & Farmers Welfare, Kerala',
      departmentOrMinistry: 'Department of Agriculture, Government of Kerala',
      sourceClass: 'state_ut_portal',
      sourceType: 'rss',
      baseUrl: 'https://keralaagriculture.gov.in/',
      collectionUrls: ['https://keralaagriculture.gov.in/sitemap.rss'],
      stateScope: 'State',
      state: 'Kerala',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_rss',
      accessMethod: 'rss_xml',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'Govt of Kerala Dept of Agriculture public schemes, circulars, and notifications.',
      robotsPolicy: 'robots.txt explicitly publishes Sitemap: /sitemap.xml and Sitemap: /sitemap.rss.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'mahadbt-maharashtra',
      name: 'MahaDBT Portal — Government of Maharashtra',
      departmentOrMinistry: 'MahaIT, Government of Maharashtra',
      sourceClass: 'state_ut_portal',
      sourceType: 'portal',
      baseUrl: 'https://mahadbt.maharashtra.gov.in/',
      collectionUrls: ['https://mahadbt.maharashtra.gov.in/Farmer'],
      stateScope: 'State',
      state: 'Maharashtra',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'requires_written_permission',
      accessMethod: 'transactional_portal_restricted',
      importPermissionStatus: 'requires_written_permission',
      licenseOrTerms: 'MahaIT / Govt of Maharashtra; automated bulk querying prohibited without authorization.',
      robotsPolicy: 'Restricted transactional portal; curator dataset export only.',
      enabledForFreeCollection: false,
      lastProbeStatus: 'permission_required',
    },
    {
      id: 'sevasindhu-karnataka',
      name: 'Seva Sindhu — Government of Karnataka',
      departmentOrMinistry: 'Department of Personnel & Administrative Reforms (e-Governance), Karnataka',
      sourceClass: 'state_ut_portal',
      sourceType: 'portal',
      baseUrl: 'https://sevasindhu.karnataka.gov.in/',
      collectionUrls: ['https://sevasindhu.karnataka.gov.in/'],
      stateScope: 'State',
      state: 'Karnataka',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'requires_written_permission',
      accessMethod: 'transactional_portal_restricted',
      importPermissionStatus: 'requires_written_permission',
      licenseOrTerms: 'e-District Karnataka; transactional APIs restricted to authorized CSC/state channels.',
      robotsPolicy: 'Restricted portal; manual curator import or API Setu required.',
      enabledForFreeCollection: false,
      lastProbeStatus: 'permission_required',
    },
    {
      id: 'tamilnadu-schemes-portal',
      name: 'Government of Tamil Nadu Schemes Directory — tn.gov.in',
      departmentOrMinistry: 'Government of Tamil Nadu',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://www.tn.gov.in/',
      collectionUrls: ['https://www.tn.gov.in/scheme'],
      stateScope: 'State',
      state: 'Tamil Nadu',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Tamil Nadu official public schemes directory.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'rajasthan-jansoochna',
      name: 'Jan Soochna Portal — Government of Rajasthan',
      departmentOrMinistry: 'Department of IT & Communication, Government of Rajasthan',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://jansoochna.rajasthan.gov.in/',
      collectionUrls: ['https://jansoochna.rajasthan.gov.in/'],
      stateScope: 'State',
      state: 'Rajasthan',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Rajasthan public RTI / scheme transparency portal.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'odisha-agri-portal',
      name: 'Department of Agriculture & Farmers Empowerment, Odisha — agri.odisha.gov.in',
      departmentOrMinistry: 'Department of Agriculture & Farmers Empowerment, Odisha',
      sourceClass: 'state_ut_portal',
      sourceType: 'portal',
      baseUrl: 'https://agri.odisha.gov.in/',
      collectionUrls: ['https://agri.odisha.gov.in/'],
      stateScope: 'State',
      state: 'Odisha',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_pdf',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Odisha public farmer welfare and KALIA/CM-KISAN scheme info.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'gujarat-ikhedut-portal',
      name: 'i-Khedut Portal — Government of Gujarat',
      departmentOrMinistry: 'Agriculture, Farmers Welfare & Co-operation Department, Gujarat',
      sourceClass: 'state_ut_portal',
      sourceType: 'portal',
      baseUrl: 'https://ikhedut.gujarat.gov.in/',
      collectionUrls: ['https://ikhedut.gujarat.gov.in/'],
      stateScope: 'State',
      state: 'Gujarat',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Gujarat public agricultural & allied schemes directory.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'up-state-portal',
      name: 'Government of Uttar Pradesh Official Portal — up.gov.in',
      departmentOrMinistry: 'Government of Uttar Pradesh',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://up.gov.in/',
      collectionUrls: ['https://up.gov.in/en'],
      stateScope: 'State',
      state: 'Uttar Pradesh',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Uttar Pradesh public portal.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'mp-state-portal',
      name: 'Government of Madhya Pradesh Official Portal — mp.gov.in',
      departmentOrMinistry: 'Government of Madhya Pradesh',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://mp.gov.in/',
      collectionUrls: ['https://mp.gov.in/'],
      stateScope: 'State',
      state: 'Madhya Pradesh',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Madhya Pradesh public portal.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'wb-state-portal',
      name: 'Government of West Bengal Official Portal — wb.gov.in',
      departmentOrMinistry: 'Government of West Bengal',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://wb.gov.in/',
      collectionUrls: ['https://wb.gov.in/'],
      stateScope: 'State',
      state: 'West Bengal',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of West Bengal public schemes and departments directory.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'assam-state-portal',
      name: 'Government of Assam Official Portal — assam.gov.in',
      departmentOrMinistry: 'Government of Assam',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://assam.gov.in/',
      collectionUrls: ['https://assam.gov.in/'],
      stateScope: 'State',
      state: 'Assam',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Assam public citizen services and schemes portal.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'bihar-state-portal',
      name: 'Government of Bihar Official Portal — state.bihar.gov.in',
      departmentOrMinistry: 'Government of Bihar',
      sourceClass: 'state_ut_portal',
      sourceType: 'directory',
      baseUrl: 'https://state.bihar.gov.in/',
      collectionUrls: ['https://state.bihar.gov.in/'],
      stateScope: 'State',
      state: 'Bihar',
      sectorFocus: 'All Sectors',
      agriculturePriority: false,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'public_html_directory',
      importPermissionStatus: 'permitted_with_attribution',
      licenseOrTerms: 'Government of Bihar public departments and welfare schemes directory.',
      robotsPolicy: 'Respects robots.txt rules strictly.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    // 8. Official Department Documents / Explicitly Blocked Portals
    {
      id: 'official-gov-guideline-pdfs',
      name: 'Official Ministry Scheme Guideline PDFs (.gov.in / .nic.in)',
      departmentOrMinistry: 'Ministry of Agriculture / Ministry of Cooperation',
      sourceClass: 'department_documents',
      sourceType: 'pdf',
      baseUrl: 'https://agrimachinery.nic.in/',
      collectionUrls: [
        'https://agrimachinery.nic.in/Files/FAQFMDBT.pdf',
        'https://agrimachinery.nic.in/Files/Guidelines/SMAM_2026.pdf',
        'https://www.ncdc.in/documents/notice-circular/3414100724Extension-of-FIDF---Circular-&-Guidelines.pdf',
        'https://www.ncdc.in/documents/notice-circular/0816010320Government-Order-on-FPO-Scheme.pdf',
      ],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'Agriculture',
      agriculturePriority: true,
      accessPolicy: 'permitted_public_docs',
      accessMethod: 'direct_official_pdf',
      importPermissionStatus: 'permitted_for_staging',
      licenseOrTerms: 'Publicly hosted official ministry guidelines and scheme circulars.',
      robotsPolicy: 'Direct official PDF document links.',
      enabledForFreeCollection: true,
      lastProbeStatus: 'unchecked',
    },
    {
      id: 'myscheme-prohibited',
      name: 'myScheme National Platform (Scraping Prohibited)',
      departmentOrMinistry: 'National e-Governance Division (NeGD), MeitY',
      sourceClass: 'restricted_portal',
      sourceType: 'portal',
      baseUrl: 'https://www.myscheme.gov.in/',
      collectionUrls: [],
      stateScope: 'Central',
      state: 'All India',
      sectorFocus: 'All Sectors',
      agriculturePriority: true,
      accessPolicy: 'blocked_scraping_prohibited',
      accessMethod: 'blocked_scraping_prohibited',
      importPermissionStatus: 'prohibited',
      licenseOrTerms: 'Terms of Use prohibit bots, scraper tools, or automated copying without written myScheme/NeGD authorization.',
      robotsPolicy: 'Strictly blocked from automated collection; requires official API Setu partner approval.',
      enabledForFreeCollection: false,
      lastProbeStatus: 'prohibited',
      lastProbeMessage: 'Scraping blocked by policy compliance guard (requires approved API Setu credentials).',
    },
  ];
}

export async function probeOfficialSourceEntry(
  entry: OfficialSourceRegistryEntry,
  fetchImpl: typeof fetch = fetch,
): Promise<OfficialSourceRegistryEntry> {
  const nowIso = new Date().toISOString();

  if (entry.accessPolicy === 'blocked_scraping_prohibited' || isScrapingProhibitedHost(entry.baseUrl)) {
    return {
      ...entry,
      enabledForFreeCollection: false,
      lastProbeStatus: 'prohibited',
      lastProbeMessage: 'Blocked by compliance guard: Terms of Use prohibit automated scraping.',
      lastProbedAt: nowIso,
    };
  }

  if (entry.accessPolicy === 'requires_written_permission') {
    return {
      ...entry,
      enabledForFreeCollection: false,
      lastProbeStatus: 'permission_required',
      lastProbeMessage: entry.licenseOrTerms,
      lastProbedAt: nowIso,
    };
  }

  if (entry.accessPolicy === 'requires_free_api_key' && !entry.enabledForFreeCollection) {
    return {
      ...entry,
      enabledForFreeCollection: false,
      lastProbeStatus: 'permission_required',
      lastProbeMessage:
        entry.lastProbeMessage ||
        'Optional API integration disabled when credentials are unavailable; manual dataset upload remains active.',
      lastProbedAt: nowIso,
    };
  }

  const probeUrl = new URL('/robots.txt', entry.baseUrl).toString();
  let status: SourceProbeStatus = 'unchecked';
  let httpStatus: number | null = null;
  let message: string | null = null;
  let enabled = entry.enabledForFreeCollection;

  try {
    const res = await fetchImpl(probeUrl, {
      method: 'GET',
      headers: { 'User-Agent': 'JanSathiAI-OfficialCatalogCompliance/1.0' },
      signal: AbortSignal.timeout(6500),
    });
    httpStatus = res.status;
    if (res.status === 403) {
      status = 'waf_blocked';
      enabled = false;
      message = 'HTTP 403 Forbidden (WAF/access restriction).';
    } else if (res.status === 503) {
      status = 'waf_blocked';
      enabled = false;
      message = 'HTTP 503 Service Unavailable.';
    } else if (res.ok || res.status === 404) {
      const targetCheck = entry.collectionUrls[0] || entry.baseUrl;
      const targetPath = new URL(targetCheck).pathname || '/';

      if (res.ok) {
        const robotsBody = await res.text();
        if (parseRobotsTxtBlocksRootOrPath(robotsBody, targetPath)) {
          return {
            ...entry,
            enabledForFreeCollection: false,
            lastProbeStatus: 'permission_required',
            lastProbeHttpStatus: res.status,
            lastProbeMessage: `robots.txt disallows automated access for ${targetPath}.`,
            lastProbedAt: nowIso,
          };
        }
      }

      const targetRes = await fetchImpl(targetCheck, {
        method: 'GET',
        headers: { 'User-Agent': 'JanSathiAI-OfficialCatalogCompliance/1.0' },
        signal: AbortSignal.timeout(6500),
      });
      httpStatus = targetRes.status;
      if (targetRes.ok) {
        status = 'accessible';
        enabled = true;
        message = `Accessible (HTTP ${targetRes.status})`;
      } else if (targetRes.status === 403 || targetRes.status === 401) {
        status = 'waf_blocked';
        enabled = false;
        message = `Target returned HTTP ${targetRes.status} (access restricted)`;
      } else {
        status = 'timeout';
        enabled = false;
        message = `Target returned HTTP ${targetRes.status}`;
      }
    } else {
      status = 'timeout';
      enabled = false;
      message = `robots.txt returned HTTP ${res.status}`;
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Network error';
    enabled = false;
    if (/certificate|ssl|tls/i.test(raw)) {
      status = 'tls_error';
      message = `TLS verification error: ${raw.slice(0, 120)}`;
    } else if (/abort|timeout/i.test(raw)) {
      status = 'timeout';
      message = 'Request timed out.';
    } else {
      status = 'timeout';
      message = raw.slice(0, 120);
    }
  }

  return {
    ...entry,
    enabledForFreeCollection: enabled,
    lastProbeStatus: status,
    lastProbeHttpStatus: httpStatus,
    lastProbeMessage: message,
    lastProbedAt: nowIso,
  };
}
