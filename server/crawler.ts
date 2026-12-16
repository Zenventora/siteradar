import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import * as cheerio from 'cheerio'

const PAGE_TIMEOUT_MS = 12000
const MAX_BYTES = 2_000_000
const MAX_REDIRECTS = 5

function blockedIp(ip: string) {
  if (ip.includes(':')) {
    const value = ip.toLowerCase()
    return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:') || value.startsWith('::ffff:127.') || value.startsWith('::ffff:10.')
  }
  const p = ip.split('.').map(Number)
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
    (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
}
async function assertPublicHost(host: string) {
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('Local and private network addresses cannot be audited.')
  const direct = isIP(host)
  const addresses = direct ? [{ address: host }] : await lookup(host, { all: true, verbatim: true })
  if (!addresses.length || addresses.some(entry => blockedIp(entry.address))) throw new Error('This website resolves to a private or restricted network address.')
}
async function safeGet(input: string, originHost: string) {
  let current = new URL(input)
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!['http:', 'https:'].includes(current.protocol) || current.username || current.password) throw new Error('Only public HTTP or HTTPS website URLs are supported.')
    await assertPublicHost(current.hostname)
    const response = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(PAGE_TIMEOUT_MS), headers: { 'User-Agent': 'SiteRadarBot/1.0 (+https://zenventora.in/siteradar)', Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.7' } })
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location')
      if (!location) return response
      const next = new URL(location, current)
      if (next.hostname !== originHost) throw new Error('The website redirected outside its own domain.')
      current = next
      continue
    }
    return response
  }
  throw new Error('The website exceeded the redirect limit.')
}
async function readLimited(response: Response, maxBytes: number) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const part = await reader.read()
    if (part.done) break
    total += part.value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error('The response is larger than the SiteRadar audit limit.')
    }
    chunks.push(part.value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}
export type Finding = { code: string; title: string; severity: 'CRITICAL' | 'WARNING' | 'INFO'; recommendation: string; url: string }
export type PageResult = { url: string; statusCode: number; title: string; description: string; h1Count: number; canonical: string; wordCount: number; internalLinks: number; imagesMissingAlt: number; findings: Finding[] }\nexport type AuditReport = Record<string, unknown> & { summary: { qualityScore: number; releaseBlockers: number; warnings: number; passed: number; notRun: number; pagesScanned: number } }

export async function crawlWebsite(siteUrl: string, pageLimit: number): Promise<{ pages: PageResult[]; issues: Finding[]; report: AuditReport }> {
  const root = new URL(siteUrl)
  await assertPublicHost(root.hostname)
  const origin = root.origin
  const host = root.hostname
  const queue = [new URL('/', origin).toString()]
  const disallowed: string[] = []
  const sitemapUrls: string[] = []
  try {
    const robots = await safeGet(new URL('/robots.txt', origin).toString(), host)
    if (robots.ok) {
      const text = (await readLimited(robots, 100_000)).slice(0, 100_000)
      let active = false
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/#.*$/, '').trim()
        if (/^user-agent:/i.test(line)) active = line.split(':').slice(1).join(':').trim() === '*'
        else if (active && /^disallow:/i.test(line)) {
          const path = line.split(':').slice(1).join(':').trim()
          if (path) disallowed.push(path)
        } else if (/^sitemap:/i.test(line)) {
          const sitemap = line.split(':').slice(1).join(':').trim()
          try { if (new URL(sitemap).hostname === host) sitemapUrls.push(sitemap) } catch {}
        }
      }
    }
  } catch {}
  for (const sitemap of sitemapUrls.slice(0, 5)) {
    try {
      const response = await safeGet(sitemap, host)
      if (!response.ok) continue
      const xml = await readLimited(response, 1_000_000)
      for (const match of xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)) {
        try {
          const url = new URL(match[1].trim())
          if (url.hostname === host && ['http:', 'https:'].includes(url.protocol) && !disallowed.some(path => url.pathname.startsWith(path))) {
            url.hash = ''; url.search = ''
            queue.push(url.toString())
          }
        } catch {}
        if (queue.length >= pageLimit * 4) break
      }
    } catch {}
  }
  const seen = new Set<string>()
  const pages: PageResult[] = []
  const issues: Finding[] = []
  while (queue.length && pages.length < pageLimit) {
    const url = queue.shift()!
    const normalized = new URL(url); normalized.hash = ''; normalized.search = ''
    const canonicalUrl = normalized.toString()
    if (seen.has(canonicalUrl) || disallowed.some(path => normalized.pathname.startsWith(path))) continue
    seen.add(canonicalUrl)
    try {
      const response = await safeGet(canonicalUrl, host)
      const type = response.headers.get('content-type') || ''
      if (!type.includes('text/html') && !type.includes('application/xhtml+xml')) continue
      const html = await readLimited(response, MAX_BYTES)
      const $ = cheerio.load(html)
      const title = $('title').first().text().trim()
      const description = ($('meta[name="description"]').attr('content') || '').trim()
      const h1Count = $('h1').length
      const canonical = $('link[rel="canonical"]').attr('href') || ''
      const robots = ($('meta[name="robots"]').attr('content') || '').toLowerCase()
      const viewport = $('meta[name="viewport"]').attr('content')
      const imagesMissingAlt = $('img').filter((_, el) => !($(el).attr('alt') ?? '').trim()).length
      const internalLinks = new Set<string>()
      $('a[href]').each((_, el) => {
        try {
          const link = new URL($(el).attr('href')!, canonicalUrl)
          if (link.hostname === host && ['http:', 'https:'].includes(link.protocol) && !disallowed.some(path => link.pathname.startsWith(path))) {
            link.hash = ''; link.search = ''
            const path = link.toString()
            if (!seen.has(path)) internalLinks.add(path)
          }
        } catch {}
      })
      const findings: Finding[] = []
      const add = (code: string, name: string, severity: Finding['severity'], recommendation: string) => findings.push({ code, title: name, severity, recommendation, url: canonicalUrl })
      if (response.status >= 400) add('HTTP_ERROR', 'Page returns an HTTP error', 'CRITICAL', 'Fix the server response or redirect visitors to a valid page.')
      if (!title) add('MISSING_TITLE', 'Missing page title', 'CRITICAL', 'Add a unique, descriptive title that explains this page.')
      else if (title.length < 15 || title.length > 60) add('TITLE_LENGTH', 'Title length needs attention', 'WARNING', 'Aim for a clear title of roughly 15–60 characters.')
      if (!description) add('MISSING_DESCRIPTION', 'Missing meta description', 'WARNING', 'Write a useful summary for search results and social previews.')
      else if (description.length < 70 || description.length > 170) add('DESCRIPTION_LENGTH', 'Meta description length needs attention', 'INFO', 'Keep the description concise and useful, around 70–170 characters.')
      if (!h1Count) add('MISSING_H1', 'Missing main heading', 'WARNING', 'Add one clear H1 that describes the main topic of the page.')
      if (h1Count > 1) add('MULTIPLE_H1', 'Multiple H1 headings', 'INFO', 'Use a clear heading hierarchy and keep one primary H1 where practical.')
      if (!canonical) add('MISSING_CANONICAL', 'Missing canonical URL', 'INFO', 'Add a canonical link to the preferred version of this page.')
      if (robots.includes('noindex')) add('NOINDEX', 'Page is blocked from indexing', 'WARNING', 'Confirm that this page should stay out of search results.')
      if (!viewport) add('MISSING_VIEWPORT', 'Missing mobile viewport', 'WARNING', 'Add a responsive viewport meta tag for mobile browsers.')
      if (imagesMissingAlt) add('IMAGE_ALT', 'Images missing alternative text', 'WARNING', String(imagesMissingAlt) + ' image(s) need useful alt text or an empty alt attribute if decorative.')
      pages.push({ url: canonicalUrl, statusCode: response.status, title, description, h1Count, canonical, wordCount: $('body').text().trim().split(/\s+/).filter(Boolean).length, internalLinks: internalLinks.size, imagesMissingAlt, findings })
      issues.push(...findings)
      for (const link of internalLinks) if (queue.length + seen.size < pageLimit * 4) queue.push(link)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not fetch this page.'
      issues.push({ code: 'FETCH_ERROR', title: 'Page could not be checked', severity: 'CRITICAL', recommendation: message, url: canonicalUrl })
    }
  }
  const titleCounts = new Map<string, number>()
  for (const page of pages) if (page.title) titleCounts.set(page.title.toLowerCase(), (titleCounts.get(page.title.toLowerCase()) || 0) + 1)
  for (const page of pages) if (page.title && (titleCounts.get(page.title.toLowerCase()) || 0) > 1) {
    issues.push({ code: 'DUPLICATE_TITLE', title: 'Duplicate page title', severity: 'WARNING', recommendation: 'Give this page a distinct title that reflects its own content.', url: page.url })
  }
  const rootResponse = await safeGet(origin + '/', host).catch(() => null)
  const rootHtml = pages[0] ? null : null
  const rootHeaders = rootResponse?.headers
  const allFindings = issues
  const criticalCount = allFindings.filter(x => x.severity === 'CRITICAL').length
  const warningCount = allFindings.filter(x => x.severity === 'WARNING').length
  const infoCount = allFindings.filter(x => x.severity === 'INFO').length
  const passedCount = Math.max(0, pages.length * 5 - allFindings.length)
  const qualityScore = Math.max(0, Math.min(100, Math.round(100 - criticalCount * 8 - warningCount * 3 - infoCount)))
  const findingsFor = (codes: string[]) => allFindings.filter(item => codes.includes(item.code))
  const check = (items: Finding[], notRun = false) => ({
    status: notRun ? 'not_run' : items.some(x => x.severity === 'CRITICAL') ? 'fail' : items.length ? 'needs_attention' : 'pass',
    count: items.length,
    findings: items
  })
  const metadataCodes = ['MISSING_TITLE','TITLE_LENGTH','MISSING_DESCRIPTION','DESCRIPTION_LENGTH','MISSING_CANONICAL','MULTIPLE_H1','MISSING_H1','MISSING_VIEWPORT','DUPLICATE_TITLE']
  const imageCodes = ['IMAGE_ALT']
  const robotsCodes = ['NOINDEX']
  const report: AuditReport = {
    summary: { qualityScore, releaseBlockers: criticalCount, warnings: warningCount, passed: passedCount, notRun: 8, pagesScanned: pages.length },
    overview: { qualityScore, releaseBlockers: criticalCount, warnings: warningCount, passed: passedCount, explanation: 'The quality score uses checks SiteRadar actually ran. Browser-only and external-service checks are clearly marked Not run; they are never treated as passing.' },
    content: {
      spellCheck: { status: 'not_run', reason: 'A language-aware dictionary and product glossary are not configured yet; no spelling pass is claimed.' },
      contentAudit: { status: 'completed', pages: pages.map(p => ({ url: p.url, wordCount: p.wordCount, title: p.title, description: p.description, h1Count: p.h1Count })) },
      contentMatch: { status: 'not_run', reason: 'No reference content document was supplied.' }
    },
    metadata: check(findingsFor(metadataCodes)),
    robots: check(findingsFor(robotsCodes)),
    pageLinks: { status: 'partial', pages: pages.map(p => ({ url: p.url, internalLinksDiscovered: p.internalLinks })), note: 'Internal links are discovered for crawling. Per-link HTTP verification and redirect classification are not yet enabled.' },
    images: check(findingsFor(imageCodes)),
    accessibility: { status: 'not_run', reason: 'Requires a real browser and axe-core; static HTML checks are not represented as a WCAG pass.' },
    performance: { status: 'not_run', reason: 'Lighthouse/PageSpeed Insights is not configured. No estimated performance score is fabricated.' },
    performanceMobile: { status: 'not_run', reason: 'Mobile browser performance testing is not configured.' },
    consoleErrorsIntel: { status: 'not_run', reason: 'JavaScript console capture requires browser execution.' },
    responsive: { status: 'not_run', reason: 'Responsive screenshots and viewport overflow checks require browser execution.' },
    codeQuality: { status: 'not_run', reason: 'Unused CSS/JavaScript and runtime deprecation analysis require browser instrumentation.' },
    codeIntel: { status: 'not_run', reason: 'Device-profile coverage and restricted-file ownership rules are not configured.' },
    privacyRegions: { status: 'not_run', reason: 'True geographic/IP testing and consent-banner checks are not configured.' },
    signupCta: { status: 'not_run', reason: 'CTA selectors and click-through tests are not configured for this website.' },
    screenContent: { status: 'not_run', reason: 'OCR screenshot analysis requires browser screenshots and an OCR engine.' },
    deepChecks: {
      status: rootHeaders ? 'partial' : 'not_run',
      securityHeaders: rootHeaders ? {
        strictTransportSecurity: rootHeaders.has('strict-transport-security'),
        contentSecurityPolicy: rootHeaders.has('content-security-policy'),
        xFrameOptions: rootHeaders.has('x-frame-options') || /frame-ancestors/i.test(rootHeaders.get('content-security-policy') || ''),
        xContentTypeOptions: rootHeaders.has('x-content-type-options'),
        referrerPolicy: rootHeaders.has('referrer-policy'),
        permissionsPolicy: rootHeaders.has('permissions-policy')
      } : null,
      note: 'Header presence is a static signal only; cookie flags, CSP directive quality and exploitability are not assessed.'
    },
    seoDepth: {
      status: 'partial',
      pages: pages.map(p => ({ url: p.url, title: p.title, description: p.description, canonical: p.canonical, h1Count: p.h1Count })),
      checks: ['title and description presence/length', 'canonical presence', 'H1 count', 'viewport presence', 'duplicate titles'],
      notChecked: ['hreflang reciprocity', 'JSON-LD schema validity', 'Open Graph image reachability', 'Markdown twins', 'sitemap membership']
    },
    thirdParty: { status: 'not_run', reason: 'Network request attribution requires browser instrumentation.' },
    liveAssets: { status: 'not_run', reason: 'Prepare-for-live destination comparison is not configured.' },
    prepareForLive: { status: 'not_run', items: [], reason: 'Asset extraction and pre/live host verification are not implemented yet.' },
    linkAudit: { status: 'partial', pagesScanned: pages.length, pageLimit, issues: findingsFor(['FETCH_ERROR']), note: 'Sitemap discovery and same-origin crawling are enabled; external URL verification, media inventory and link-run history are pending.' },
    pricingAudit: { status: 'not_run', reason: 'A pricing page and currency/region configuration are not set for this website.' },
    landingPage: { status: 'not_run', reason: 'No lp/ landing-page profile or form test configuration is set.' },
    settingsApplied: { status: 'not_run', reason: 'Per-product glossary, restricted files, must-in assets, staging hosts and translation patterns are not yet configurable.' },
    source: { crawler: 'SiteRadar static HTTP/HTML crawler', browserRendering: false, performanceProvider: 'not_configured' }
  }
  return { pages, issues, report }
}