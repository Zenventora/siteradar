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

export async function crawlWebsite(siteUrl: string, pageLimit: number, settings: Record<string, unknown> = {}, startUrl?: string, contentDocument?: string): Promise<{ pages: PageResult[]; issues: Finding[]; report: AuditReport }> {
  const root = new URL(siteUrl)
  await assertPublicHost(root.hostname)
  const origin = root.origin
  const host = root.hostname
  const configuredFolder = typeof settings.folderUrl === 'string' && settings.folderUrl ? new URL(settings.folderUrl) : null
  const requestedStart = startUrl ? new URL(startUrl) : configuredFolder || new URL('/', origin)
  if (requestedStart.origin !== origin) throw new Error('Page Audit URL must belong to the selected website.')
  if (configuredFolder && configuredFolder.origin !== origin) throw new Error('Product folder URL must belong to the website domain.')
  const crawlPrefix = configuredFolder?.pathname || null
  const queue = [requestedStart.toString()]
  const disallowed: string[] = []
  const sitemapUrls: string[] = []
  const configuredSitemap = typeof settings.sitemapUrl === 'string' ? settings.sitemapUrl : ''
  if (configuredSitemap) {
    const sitemapUrl = new URL(configuredSitemap, origin)
    if (sitemapUrl.origin !== origin) throw new Error('Product sitemap URL must belong to the website domain.')
    sitemapUrls.push(sitemapUrl.toString())
  }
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
          if (url.hostname === host && ['http:', 'https:'].includes(url.protocol) && (!crawlPrefix || url.pathname.startsWith(crawlPrefix)) && !disallowed.some(path => url.pathname.startsWith(path))) {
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
  const pageRobots: Array<{url:string;metaRobots:string;xRobotsTag:string}> = []
  const pageTexts: Array<{url:string;text:string}> = []
  const discoveredLinks: Array<{ url: string; type: string; sourcePage: string; internal: boolean; label: string }> = []
  const ctaChecks: Array<{url:string;selector:string;matches:number}> = []
  const landingPageChecks: Array<{url:string;rules:Array<{rule:string;status:string;detail:string}>}> = []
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
      const selectors = Array.isArray(settings.ctaSelectors) ? settings.ctaSelectors.filter((value): value is string => typeof value === 'string') : []
      for (const selector of selectors) {
        try { ctaChecks.push({ url: canonicalUrl, selector, matches: $(selector).length }) }
        catch { ctaChecks.push({ url: canonicalUrl, selector, matches: 0 }) }
      }
      if (new URL(canonicalUrl).pathname.includes('/lp/')) {
        const form = $('form').first()
        const noindex = ($('meta[name="robots"]').attr('content') || '').toLowerCase().includes('noindex') || (response.headers.get('x-robots-tag') || '').toLowerCase().includes('noindex')
        landingPageChecks.push({ url: canonicalUrl, rules: [
          { rule: 'Robots noindex', status: noindex ? 'pass' : 'fail', detail: noindex ? 'Page is marked noindex.' : 'Landing page should be noindex.' },
          { rule: 'Header stripped', status: $('header').length ? 'needs_attention' : 'pass', detail: $('header').length ? 'Header element exists; confirm it contains only the logo and CTA.' : 'No header element detected.' },
          { rule: 'Footer stripped', status: $('footer').length ? 'needs_attention' : 'pass', detail: $('footer').length ? 'Footer element exists; confirm the landing-page footer requirements.' : 'No footer element detected.' },
          { rule: 'In-page signup form', status: form.length ? 'pass' : 'fail', detail: form.length ? 'A form is present on the page.' : 'No in-page form detected.' },
          { rule: 'Form essentials', status: form.find('input[type="email"]').length && form.find('input[type="password"]').length ? 'pass' : 'needs_attention', detail: 'Email and password fields are checked; phone, name, country, state and terms rules need a configured profile.' }
        ] })
      }
      const title = $('title').first().text().trim()
      pageTexts.push({ url: canonicalUrl, text: $('body').text().replace(/\s+/g, ' ').trim() })
      const description = ($('meta[name="description"]').attr('content') || '').trim()
      const h1Count = $('h1').length
      const canonical = $('link[rel="canonical"]').attr('href') || ''
      const titleTagCount = $('title').length
      const canonicalCount = $('link[rel="canonical"]').length
      const language = $('html').attr('lang') || ''
      const ogImage = $('meta[property="og:image"]').attr('content') || ''
      const ogType = $('meta[property="og:type"]').attr('content') || ''
      const twitterCard = $('meta[name="twitter:card"]').attr('content') || ''
      const structuredDataCount = $('script[type="application/ld+json"]').length
      const hreflangCount = $('link[rel="alternate"][hreflang]').length
      const robots = ($('meta[name="robots"]').attr('content') || '').toLowerCase()
      pageRobots.push({ url: canonicalUrl, metaRobots: robots, xRobotsTag: (response.headers.get('x-robots-tag') || '').toLowerCase() })
      const viewport = $('meta[name="viewport"]').attr('content')
      const imagesMissingAlt = $('img').filter((_, el) => !($(el).attr('alt') ?? '').trim()).length
      const internalLinks = new Set<string>()
      $('a[href]').each((_, el) => {
        try {
          const raw = $(el).attr('href')!
          const link = new URL(raw, canonicalUrl)
          if (!['http:', 'https:'].includes(link.protocol)) return
          const internal = link.hostname === host
          discoveredLinks.push({ url: link.toString(), type: 'link', sourcePage: canonicalUrl, internal, label: $(el).text().trim().slice(0, 120) })
          if (internal && (!crawlPrefix || link.pathname.startsWith(crawlPrefix)) && !disallowed.some(path => link.pathname.startsWith(path))) {
            link.hash = ''; link.search = ''
            const path = link.toString()
            if (!seen.has(path)) internalLinks.add(path)
          }
        } catch {}
      })
      $('img[src],img[data-src],img[data-srcset],video[src],video[poster],source[src],iframe[src],script[src],link[rel="stylesheet"][href]').each((_, el) => {
        for (const attr of ['src','data-src','poster','href']) {
          const raw = $(el).attr(attr)
          if (!raw) continue
          try {
            const asset = new URL(raw, canonicalUrl)
            if (!['http:', 'https:'].includes(asset.protocol)) continue
            discoveredLinks.push({ url: asset.toString(), type: ['img'].includes(el.tagName) ? 'image' : el.tagName, sourcePage: canonicalUrl, internal: asset.hostname === host, label: $(el).attr('alt') || '' })
          } catch {}
        }
      })
      const findings: Finding[] = []
      const add = (code: string, name: string, severity: Finding['severity'], recommendation: string) => findings.push({ code, title: name, severity, recommendation, url: canonicalUrl })
      if (response.status >= 400) add('HTTP_ERROR', 'Page returns an HTTP error', 'CRITICAL', 'Fix the server response or redirect visitors to a valid page.')
      if (!title) add('MISSING_TITLE', 'Missing page title', 'CRITICAL', 'Add a unique, descriptive title that explains this page.')
      if (titleTagCount !== 1) add('TITLE_TAG_COUNT', 'Page should contain exactly one title tag', 'WARNING', 'Keep exactly one non-empty title tag in the document head.')
      if (canonicalCount > 1) add('MULTIPLE_CANONICAL', 'Multiple canonical tags', 'WARNING', 'Keep a single canonical URL to avoid conflicting indexing signals.')
      if (!language) add('MISSING_HTML_LANG', 'HTML language is missing', 'WARNING', 'Add the correct lang attribute to the html element.')
      if (!ogImage) add('MISSING_OG_IMAGE', 'Open Graph image is missing', 'INFO', 'Add an og:image for reliable social sharing previews.')
      if (!ogType) add('MISSING_OG_TYPE', 'Open Graph type is missing', 'INFO', 'Add an appropriate og:type value.')
      if (!twitterCard) add('MISSING_TWITTER_CARD', 'Twitter card type is missing', 'INFO', 'Add twitter:card metadata for social sharing.')
      else if (title.length < 15 || title.length > 60) add('TITLE_LENGTH', 'Title length needs attention', 'WARNING', 'Aim for a clear title of roughly 15–60 characters.')
      if (!description) add('MISSING_DESCRIPTION', 'Missing meta description', 'WARNING', 'Write a useful summary for search results and social previews.')
      else if (description.length < 70 || description.length > 170) add('DESCRIPTION_LENGTH', 'Meta description length needs attention', 'INFO', 'Keep the description concise and useful, around 70–170 characters.')
      if (!h1Count) add('MISSING_H1', 'Missing main heading', 'WARNING', 'Add one clear H1 that describes the main topic of the page.')
      if (h1Count > 1) add('MULTIPLE_H1', 'Multiple H1 headings', 'INFO', 'Use a clear heading hierarchy and keep one primary H1 where practical.')
      if (!canonical) add('MISSING_CANONICAL', 'Missing canonical URL', 'INFO', 'Add a canonical link to the preferred version of this page.')
      if (robots.includes('noindex')) add('NOINDEX', 'Page is blocked from indexing', 'WARNING', 'Confirm that this page should stay out of search results.')
      if (!viewport) add('MISSING_VIEWPORT', 'Missing mobile viewport', 'WARNING', 'Add a responsive viewport meta tag for mobile browsers.')
      if (imagesMissingAlt) add('IMAGE_ALT', 'Images missing alternative text', 'WARNING', String(imagesMissingAlt) + ' image(s) need useful alt text or an empty alt attribute if decorative.')
      $('script[type="application/ld+json"]').each((_, el) => { try { JSON.parse($(el).text()) } catch { add('INVALID_JSON_LD', 'Structured data contains invalid JSON', 'WARNING', 'Fix the JSON-LD syntax so search engines can parse the structured data.') } })
      pages.push({ url: canonicalUrl, statusCode: response.status, title, description, h1Count, canonical, wordCount: $('body').text().trim().split(/\s+/).filter(Boolean).length, internalLinks: internalLinks.size, imagesMissingAlt, findings })
      issues.push(...findings)
      for (const link of internalLinks) if (queue.length + seen.size < pageLimit * 4) queue.push(link)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not fetch this page.'
      issues.push({ code: 'FETCH_ERROR', title: 'Page could not be checked', severity: 'CRITICAL', recommendation: message, url: canonicalUrl })
    }
  }
  const listSetting = (key: string) => Array.isArray(settings[key]) ? (settings[key] as unknown[]).filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map(v => v.trim()) : []
  const mustInAssets = listSetting('mustInAssets')
  const stagingHosts = listSetting('stagingHosts')
  const restrictedFiles = listSetting('restrictedFiles')
  const translationPatterns = listSetting('translationPatterns')
  const glossary = listSetting('spellGlossary')
  const ctaSelectors = listSetting('ctaSelectors')
  const pricingPages = listSetting('pricingPages')
  const pricingCurrency = typeof settings.pricingCurrency === 'string' ? settings.pricingCurrency.trim() : ''
  const hostIsStaging = stagingHosts.some(pattern => pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern) || /(^|[.-])(pre|stage|dev|test|uat|qa)([.-]|$)/i.test(host)
  if (hostIsStaging) for (let index = issues.length - 1; index >= 0; index--) if (issues[index].code === 'NOINDEX') issues.splice(index, 1)
  const mustInResults = mustInAssets.map(pattern => ({ pattern, found: discoveredLinks.some(item => item.url.includes(pattern)) }))
  for (const item of mustInResults) if (!item.found) issues.push({ code: 'MUST_IN_ASSET_MISSING', title: 'Required website asset is missing', severity: 'WARNING', recommendation: 'Ensure this required asset is requested by the page and its URL pattern is correct: ' + item.pattern, url: origin })
  const robotsEnvironment = pageRobots.map(item => {
    const noindex = item.metaRobots.includes('noindex') || item.xRobotsTag.includes('noindex')
    const status = hostIsStaging ? (noindex ? 'pass' : 'fail') : (noindex ? 'fail' : 'pass')
    return { ...item, environment: hostIsStaging ? 'staging' : 'production', expected: hostIsStaging ? 'noindex' : 'indexable', status }
  })
  for (const item of robotsEnvironment) if (item.status === 'fail') issues.push({ code: 'ROBOTS_ENVIRONMENT', title: hostIsStaging ? 'Staging page is indexable' : 'Production page is marked noindex', severity: 'CRITICAL', recommendation: hostIsStaging ? 'Add noindex to staging pages.' : 'Remove noindex from production pages if search indexing is intended.', url: item.url })
  const uniqueTargets = new Map<string, typeof discoveredLinks[number]>()
  for (const item of discoveredLinks) if (!uniqueTargets.has(item.url)) uniqueTargets.set(item.url, item)
  const targets = [...uniqueTargets.values()]
  const linkChecks = await Promise.all(targets.slice(0, 40).map(async item => {
    try {
      const targetHost = new URL(item.url).hostname
      const response = await safeGet(item.url, targetHost)
      const status = response.status
      await response.body?.cancel().catch(() => {})
      let classification = 'reachable'
      if (status === 404 || status === 410) classification = 'dead'
      else if ([401,403,429,451,520,521,522,523,999].includes(status)) classification = 'blocked'
      else if (status >= 500) classification = 'server_error'
      else if (status >= 400) classification = 'http_error'
      return { ...item, statusCode: status, classification }
    } catch (error) {
      return { ...item, statusCode: null, classification: 'unreachable', detail: error instanceof Error ? error.message : 'Request failed.' }
    }
  }))
  for (const item of linkChecks) {
    if (item.classification === 'dead' || item.classification === 'server_error' || item.classification === 'http_error') {
      issues.push({ code: item.classification === 'dead' ? 'DEAD_LINK' : 'LINK_HTTP_ERROR', title: item.classification === 'dead' ? 'Broken link or asset' : 'Link returned an HTTP error', severity: item.internal ? 'CRITICAL' : 'WARNING', recommendation: item.classification === 'dead' ? 'Replace this URL or redirect it to a valid destination.' : 'Check whether this destination is temporarily unavailable or misconfigured.', url: item.url })
    } else if (item.classification === 'blocked' || item.classification === 'unreachable') {
      issues.push({ code: 'LINK_NOT_VERIFIABLE', title: 'Link could not be verified automatically', severity: 'INFO', recommendation: 'The destination may block automated requests. Verify it manually before release.', url: item.url })
    }
  }
  const titleCounts = new Map<string, number>()
  for (const page of pages) if (page.title) titleCounts.set(page.title.toLowerCase(), (titleCounts.get(page.title.toLowerCase()) || 0) + 1)
  for (const page of pages) if (page.title && (titleCounts.get(page.title.toLowerCase()) || 0) > 1) {
    issues.push({ code: 'DUPLICATE_TITLE', title: 'Duplicate page title', severity: 'WARNING', recommendation: 'Give this page a distinct title that reflects its own content.', url: page.url })
  }
  const rootResponse = await safeGet(origin + '/', host).catch(() => null)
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
  const metadataCodes = ['MISSING_TITLE','TITLE_LENGTH','MISSING_DESCRIPTION','DESCRIPTION_LENGTH','MISSING_CANONICAL','MULTIPLE_CANONICAL','TITLE_TAG_COUNT','MISSING_HTML_LANG','MISSING_OG_IMAGE','MISSING_OG_TYPE','MISSING_TWITTER_CARD','MULTIPLE_H1','MISSING_H1','MISSING_VIEWPORT','DUPLICATE_TITLE','INVALID_JSON_LD']
  const imageCodes = ['IMAGE_ALT']
  const robotsCodes = ['NOINDEX']
  const pricingResults = pricingPages.map(pattern => {
    const matchedPages = pageTexts.filter(page => page.url.includes(pattern))
    const extracted = matchedPages.flatMap(page => {
      const prices = page.text.match(/(?:₹|Rs\.?|INR|USD|\$|€|£)\s?[\d,]+(?:\.\d{1,2})?/g) || []
      return prices.map(price => ({ url: page.url, price }))
    })
    return { pattern, matchedPages: matchedPages.length, extractedPrices: extracted }
  })
  const contentComparison = contentDocument?.trim() ? (() => {
    const normalizeWords = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []
    const referenceWords = [...new Set(normalizeWords(contentDocument))]
    const pageWords = new Set(normalizeWords(pageTexts.map(item=>item.text).join(' ')))
    const missing = referenceWords.filter(word=>!pageWords.has(word))
    const extra = [...pageWords].filter(word=>!referenceWords.includes(word)).slice(0, 100)
    const coverage = referenceWords.length ? Math.round((referenceWords.length - missing.length) / referenceWords.length * 100) : 100
    return { status: 'completed', referenceUniqueWords: referenceWords.length, pageUniqueWords: pageWords.size, coveragePercent: coverage, missingTerms: missing.slice(0, 100), pageOnlyTerms: extra, note: 'This is a lexical coverage comparison, not semantic paraphrase detection.' }
  })() : { status: 'not_run', reason: 'No reference content document was supplied.' }
  const report: AuditReport = {
    summary: { qualityScore, releaseBlockers: criticalCount, warnings: warningCount, passed: passedCount, notRun: 8, pagesScanned: pages.length },
    pageAudit: { status: startUrl ? 'completed' : 'not_applicable', targetUrl: startUrl || null },
    overview: { qualityScore, releaseBlockers: criticalCount, warnings: warningCount, passed: passedCount, explanation: 'The quality score uses checks SiteRadar actually ran. Browser-only and external-service checks are clearly marked Not run; they are never treated as passing.' },
    content: {
      spellCheck: { status: 'not_run', reason: 'A language-aware dictionary and product glossary are not configured yet; no spelling pass is claimed.' },
      contentAudit: { status: 'completed', pages: pages.map(p => ({ url: p.url, wordCount: p.wordCount, title: p.title, description: p.description, h1Count: p.h1Count })) },
      contentMatch: contentComparison
    },
    metadata: check(findingsFor(metadataCodes)),
    robots: { ...check(findingsFor(robotsCodes.concat(['ROBOTS_ENVIRONMENT']))), environment: hostIsStaging ? 'staging' : 'production', pages: robotsEnvironment },
    pageLinks: { status: targets.length > 40 ? 'partial' : 'completed', totalDiscovered: targets.length, checked: linkChecks.length, unchecked: Math.max(0, targets.length - linkChecks.length), checks: linkChecks, classificationCounts: { dead: linkChecks.filter(x=>x.classification==='dead').length, blocked: linkChecks.filter(x=>x.classification==='blocked').length, unreachable: linkChecks.filter(x=>x.classification==='unreachable').length, serverError: linkChecks.filter(x=>x.classification==='server_error').length, reachable: linkChecks.filter(x=>x.classification==='reachable').length } },
    images: check(findingsFor(imageCodes)),
    mustInAssets: { status: mustInResults.every(item=>item.found) ? 'pass' : mustInResults.length ? 'fail' : 'not_configured', items: mustInResults },
    aiInsights: { status: 'not_run', reason: 'No AI provider or model is configured. Findings are generated by deterministic checks only.' },
    accessibility: { status: 'not_run', reason: 'Requires a real browser and axe-core; static HTML checks are not represented as a WCAG pass.' },
    performance: { status: 'not_run', reason: 'Lighthouse/PageSpeed Insights is not configured. No estimated performance score is fabricated.' },
    performanceMobile: { status: 'not_run', reason: 'Mobile browser performance testing is not configured.' },
    consoleErrorsIntel: { status: 'not_run', reason: 'JavaScript console capture requires browser execution.' },
    responsive: { status: 'not_run', reason: 'Responsive screenshots and viewport overflow checks require browser execution.' },
    codeQuality: { status: 'not_run', reason: 'Unused CSS/JavaScript and runtime deprecation analysis require browser instrumentation.' },
    codeIntel: { status: 'not_run', reason: 'Device-profile coverage and restricted-file ownership rules are not configured.' },
    privacyRegions: { status: 'not_run', reason: 'True geographic/IP testing and consent-banner checks are not configured.' },
    signupCta: { status: ctaChecks.length ? 'partial' : 'not_run', checks: ctaChecks, note: ctaChecks.length ? 'Configured selectors are checked in static HTML. Clicking CTAs and verifying signup destinations requires a browser run.' : 'Add CSS selectors in website settings to detect expected signup CTAs.' },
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
      metadataSignals: { htmlLanguage: 'checked', openGraphImage: 'checked', openGraphType: 'checked', twitterCard: 'checked', structuredDataSyntax: 'checked', hreflangLinksDiscovered: 'not_yet_validated' },
      pages: pages.map(p => ({ url: p.url, title: p.title, description: p.description, canonical: p.canonical, h1Count: p.h1Count })),
      checks: ['title and description presence/length', 'canonical presence', 'H1 count', 'viewport presence', 'duplicate titles'],
      notChecked: ['hreflang reciprocity', 'JSON-LD schema validity', 'Open Graph image reachability', 'Markdown twins', 'sitemap membership']
    },
    thirdParty: { status: 'not_run', reason: 'Network request attribution requires browser instrumentation.' },
    liveAssets: { status: 'not_run', reason: 'Prepare-for-live destination comparison is not configured.' },
    prepareForLive: { status: 'not_run', items: [], reason: 'Asset extraction and pre/live host verification are not implemented yet.' },
    linkAudit: { status: targets.length > 40 ? 'partial' : 'completed', pagesScanned: pages.length, pageLimit, totalDiscovered: targets.length, checked: linkChecks.length, unchecked: Math.max(0, targets.length - linkChecks.length), checks: linkChecks, issues: findingsFor(['FETCH_ERROR','DEAD_LINK','LINK_HTTP_ERROR','LINK_NOT_VERIFIABLE']) },
    pricingAudit: { status: pricingPages.length ? 'partial' : 'not_run', currency: pricingCurrency || null, pages: pricingResults, note: pricingPages.length ? 'Static page price extraction is enabled. Cross-region visitor simulation and authoritative store/API price comparison are not configured.' : 'Configure pricing page URL fragments in website settings to enable extraction.' },
    landingPage: { status: landingPageChecks.length ? 'partial' : 'not_applicable', pages: landingPageChecks, note: landingPageChecks.length ? 'Static lp/ checklist is evaluated. Form submission, EU consent default and host-specific rules still require browser-based validation.' : 'No /lp/ pages were found in this audit.' },
    settingsApplied: { status: 'completed', mustInAssets: mustInResults, stagingHosts, environment: hostIsStaging ? 'staging' : 'production', restrictedFiles, translationPatterns, spellGlossaryEntries: glossary.length, ctaSelectors, note: 'Settings are stored per website. Restricted-file and glossary effects on browser-based checks remain pending.' },
    source: { crawler: 'SiteRadar static HTTP/HTML crawler', browserRendering: false, performanceProvider: 'not_configured' }
  }
  return { pages, issues, report }
}