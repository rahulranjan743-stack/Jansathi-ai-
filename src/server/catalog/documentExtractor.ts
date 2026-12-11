import crypto from 'node:crypto';
import zlib from 'node:zlib';

export interface ExtractedDocumentContent {
  title: string | null;
  description: string | null;
  benefits: string[];
  eligibility: string | null;
  applicationProcess: string[];
  applicationUrl: string | null;
  publicationDate: string | null;
  rawText: string;
  mimeType: string;
  contentSha256: string;
}

export function sha256Hex(bufferOrText: Buffer | string): string {
  return crypto.createHash('sha256').update(bufferOrText).digest('hex');
}

function decodeXmlAndHtml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*38;/g, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d{1,5});/g, (_m, n) => {
      const code = Number(n);
      return Number.isInteger(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSitemapXmlUrls(xml: string): Array<{ url: string; lastmod: string | null }> {
  const results: Array<{ url: string; lastmod: string | null }> = [];
  const urlBlocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)];
  for (const block of urlBlocks) {
    const locMatch = block[1].match(/<loc>([\s\S]*?)<\/loc>/i);
    if (!locMatch) continue;
    const url = decodeXmlAndHtml(locMatch[1]).trim();
    if (!url) continue;
    const modMatch = block[1].match(/<lastmod>([\s\S]*?)<\/lastmod>/i);
    results.push({
      url,
      lastmod: modMatch ? decodeXmlAndHtml(modMatch[1]).slice(0, 10) : null,
    });
  }
  if (results.length > 0) return results;

  // Fallback for <loc> list without <url> wrapper
  const locs = [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)];
  for (const m of locs) {
    const url = decodeXmlAndHtml(m[1]).trim();
    if (url) results.push({ url, lastmod: null });
  }
  return results;
}

export function parseRssOrAtomFeedItems(xml: string): Array<{
  title: string;
  link: string;
  description: string;
  publicationDate: string | null;
}> {
  const items: Array<{
    title: string;
    link: string;
    description: string;
    publicationDate: string | null;
  }> = [];

  const rssBlocks = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  for (const b of rssBlocks) {
    const raw = b[1];
    const title = decodeXmlAndHtml(raw.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link = decodeXmlAndHtml(raw.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
    const desc = decodeXmlAndHtml(
      (
        raw.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i)?.[1] ||
        raw.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ||
        ''
      ).replace(/<[^>]+>/g, ' '),
    );
    const pubRaw = decodeXmlAndHtml(
      raw.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ||
        raw.match(/<dc:date>([\s\S]*?)<\/dc:date>/i)?.[1] ||
        '',
    );
    const parsedDate = parseIsoDateOrNull(pubRaw);
    if (title && link) {
      items.push({ title, link, description: desc, publicationDate: parsedDate });
    }
  }
  return items;
}

export function parseIsoDateOrNull(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const iso = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

export function extractTextFromPdfBuffer(pdfBuffer: Buffer): string {
  // Lightweight pure-Node PDF stream text extractor (supports FlateDecode + uncompressed text operators)
  const latin1 = pdfBuffer.toString('latin1');
  const chunks: string[] = [];

  const extractPdfTextOperators = (streamText: string) => {
    // Match (text) Tj and [(a) -10 (b)] TJ
    for (const m of streamText.matchAll(/\(([^()\\]{2,260}(?:\\.[^()\\]{0,200})*)\)\s*Tj/g)) {
      chunks.push(
        m[1]
          .replace(/\\n/g, ' ')
          .replace(/\\r/g, ' ')
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\'),
      );
    }
    for (const arr of streamText.matchAll(/\[([^\]]{4,800})\]\s*TJ/g)) {
      const inner = [...arr[1].matchAll(/\(([^()\\]{1,180}(?:\\.[^()\\]{0,120})*)\)/g)]
        .map((p) =>
          p[1]
            .replace(/\\\(/g, '(')
            .replace(/\\\)/g, ')')
            .replace(/\\\\/g, '\\'),
        )
        .join('');
      if (inner.trim().length > 1) chunks.push(inner);
    }
  };

  let cursor = 0;
  let streamCount = 0;
  while (cursor < latin1.length && streamCount < 80) {
    const streamStart = latin1.indexOf('stream', cursor);
    if (streamStart === -1) break;
    const lineEnd =
      latin1[streamStart + 6] === '\r' && latin1[streamStart + 7] === '\n'
        ? streamStart + 8
        : latin1[streamStart + 6] === '\n' || latin1[streamStart + 6] === '\r'
          ? streamStart + 7
          : -1;
    if (lineEnd === -1) {
      cursor = streamStart + 6;
      continue;
    }
    const streamEnd = latin1.indexOf('endstream', lineEnd);
    if (streamEnd === -1) break;
    streamCount++;

    const dictWindow = latin1.slice(Math.max(0, streamStart - 220), streamStart);
    const rawSlice = pdfBuffer.subarray(lineEnd, streamEnd);
    try {
      if (/\/FlateDecode/i.test(dictWindow)) {
        const inflated = zlib.inflateSync(rawSlice).toString('latin1');
        extractPdfTextOperators(inflated);
      } else {
        extractPdfTextOperators(rawSlice.toString('latin1'));
      }
    } catch {
      // Skip malformed/non-standard compressed stream without failing entire PDF
    }
    cursor = streamEnd + 9;
  }

  return chunks
    .join(' ')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12000);
}

function extractLabeledSections(text: string): {
  benefits: string[];
  eligibility: string | null;
  applicationProcess: string[];
} {
  const benefits: string[] = [];
  const applicationProcess: string[] = [];
  let eligibility: string | null = null;

  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 380);

  for (const s of sentences) {
    if (
      benefits.length < 4 &&
      /\b(subsidy|assistance of|grant of|financial assistance|rs\.?\s*\d|inr\s*\d|₹\s*\d|up to \d+%|interest subvention|credit guarantee|insurance cover|stipend|scholarship of)\b/i.test(
        s,
      )
    ) {
      if (!benefits.includes(s)) benefits.push(s);
    }

    if (
      !eligibility &&
      /\b(eligible|eligibility|beneficiaries|applicants must|farmers holding|small and marginal|farmer producer|cooperative societies|fpos|age limit|annual income)\b/i.test(
        s,
      )
    ) {
      eligibility = s;
    }

    if (
      applicationProcess.length < 4 &&
      /\b(apply online|how to apply|application form|submit application|through the portal|register on|nodal agency|implementing agency|csc|state department|district agriculture)\b/i.test(
        s,
      )
    ) {
      if (!applicationProcess.includes(s)) applicationProcess.push(s);
    }
  }

  return { benefits, eligibility, applicationProcess };
}

export function extractSchemeFromHtmlDocument(
  rawHtml: string,
  pageUrl: string,
): ExtractedDocumentContent {
  const hash = sha256Hex(rawHtml);

  const titleTag = decodeXmlAndHtml(rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const h1Tag = decodeXmlAndHtml(
    (rawHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '').replace(/<[^>]+>/g, ' '),
  );
  const metaDesc = decodeXmlAndHtml(
    rawHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      rawHtml.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i)?.[1] ||
      '',
  );
  const pubMeta = parseIsoDateOrNull(
    rawHtml.match(/<meta[^>]+(?:article:published_time|dcterms\.issued|date)["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      null,
  );

  // Clean body text
  const stripped = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const rawText = decodeXmlAndHtml(stripped).slice(0, 12000);

  // Extract official .gov.in / .nic.in application portal URL if linked in content
  let applicationUrl: string | null = null;
  const links = [...rawHtml.matchAll(/href=["'](https?:\/\/[a-z0-9.-]+\.(?:gov|nic)\.in[^"']*)["']/gi)]
    .map((m) => m[1])
    .filter((u) => !/\.(css|js|png|jpg|jpeg|svg|ico)(\?|$)/i.test(u));
  const applyLink = links.find((u) => /apply|portal|login|register|applicant|mis|dbt/i.test(u));
  if (applyLink) applicationUrl = applyLink;
  else if (/\.(gov|nic)\.in/i.test(pageUrl)) applicationUrl = pageUrl;

  const chosenTitle =
    h1Tag && h1Tag.length >= 6 && h1Tag.length <= 180
      ? h1Tag
      : titleTag && titleTag.length >= 6
        ? titleTag.split('|')[0].split(' - ')[0].trim()
        : null;

  const bodyLead = rawText.length >= 40 ? rawText.slice(0, 650).trim() : null;
  const description = metaDesc.length >= 30 ? metaDesc : bodyLead;
  const sections = extractLabeledSections(rawText);

  return {
    title: chosenTitle,
    description,
    benefits: sections.benefits,
    eligibility: sections.eligibility,
    applicationProcess: sections.applicationProcess,
    applicationUrl,
    publicationDate: pubMeta,
    rawText,
    mimeType: 'text/html',
    contentSha256: hash,
  };
}

export function extractSchemeFromPdfBuffer(
  pdfBuffer: Buffer,
  pdfUrl: string,
  linkLabel?: string,
): ExtractedDocumentContent {
  const hash = sha256Hex(pdfBuffer);
  const rawText = extractTextFromPdfBuffer(pdfBuffer);
  const cleanLabel = (linkLabel || '').replace(/\s+/g, ' ').trim();
  const titleFromUrl = decodeURIComponent(pdfUrl.split('/').pop() || '')
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/^\d+/, '')
    .trim();

  const title = cleanLabel.length >= 6 ? cleanLabel : titleFromUrl.length >= 6 ? titleFromUrl : null;
  const description = rawText.length >= 40 ? rawText.slice(0, 650).trim() : null;
  const sections = extractLabeledSections(rawText);

  return {
    title,
    description,
    benefits: sections.benefits,
    eligibility: sections.eligibility,
    applicationProcess: sections.applicationProcess,
    applicationUrl: /\.(gov|nic)\.in/i.test(pdfUrl) ? pdfUrl : null,
    publicationDate: null,
    rawText,
    mimeType: 'application/pdf',
    contentSha256: hash,
  };
}

export function parseCsvRecords(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let curField = '';
  let curRow: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        curField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        curField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      curRow.push(curField);
      curField = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i++;
      curRow.push(curField);
      if (curRow.some((cell) => cell.trim().length > 0)) {
        rows.push(curRow);
      }
      curRow = [];
      curField = '';
    } else {
      curField += ch;
    }
  }
  if (curField.length > 0 || curRow.length > 0) {
    curRow.push(curField);
    if (curRow.some((cell) => cell.trim().length > 0)) rows.push(curRow);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const out: Array<Record<string, string>> = [];
  for (let r = 1; r < rows.length; r++) {
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = (rows[r][c] || '').trim();
    }
    out.push(obj);
  }
  return out;
}
