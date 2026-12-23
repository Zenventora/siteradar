import express from 'express'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import rateLimit from 'express-rate-limit'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { crawlWebsite } from './crawler.js'

const prisma = new PrismaClient()
const app = express()
const PORT = Number(process.env.PORT || 4000)
const isProd = process.env.NODE_ENV === 'production'
const COMMON_URL = (process.env.COMMON_SUPABASE_URL || '').replace(/\/$/, '')
const COMMON_KEY = process.env.COMMON_SUPABASE_PUBLISHABLE_KEY || ''
const cookieOptions = { httpOnly: true, secure: isProd, sameSite: 'lax' as const, path: '/' }

app.set('trust proxy', 1)
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }))
app.use(express.json({ limit: '32kb' }))
app.use(express.urlencoded({ extended: false, limit: '32kb' }))
app.use(cookieParser())
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }))
app.use(express.static('dist/client', { index: false, maxAge: isProd ? '1h' : 0 }))

type CommonUser = { id: string; email: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown>; email_confirmed_at?: string | null; confirmed_at?: string | null }
async function verifyAccessToken(token: string): Promise<CommonUser> {
  if (!COMMON_URL || !COMMON_KEY) throw new Error('SiteRadar authentication is not configured yet.')
  const response = await fetch(COMMON_URL + '/auth/v1/user', { headers: { apikey: COMMON_KEY, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('Your ZenVentora session has expired. Please sign in again.')
  const user = await response.json() as CommonUser
  if (!user.id || !user.email || (!user.email_confirmed_at && !user.confirmed_at && user.user_metadata?.email_verified !== true)) throw new Error('Verify your ZenVentora email before using SiteRadar.')
  return user
}
async function refreshSession(refreshToken: string) {
  const response = await fetch(COMMON_URL + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: COMMON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken }), signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('Your ZenVentora session has expired. Please sign in again.')
  const session = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number }
  const accessToken = session.access_token
  const rotatedRefreshToken = session.refresh_token
  if (!accessToken || !rotatedRefreshToken) throw new Error('Could not refresh your ZenVentora session.')
  return { access_token: accessToken, refresh_token: rotatedRefreshToken, expires_in: session.expires_in }
}
async function authFromRequest(req: express.Request, res: express.Response, required = true) {
  let access = req.cookies.siteradar_access_token as string | undefined
  let refresh = req.cookies.siteradar_refresh_token as string | undefined
  if (!access && !refresh) { if (required) throw new Error('Authentication required.'); return null }
  try { return await verifyAccessToken(access || '') }
  catch {
    if (!refresh) { res.clearCookie('siteradar_access_token', cookieOptions); res.clearCookie('siteradar_refresh_token', cookieOptions); if (required) throw new Error('Your ZenVentora session has expired. Please sign in again.'); return null }
    const next = await refreshSession(refresh)
    const user = await verifyAccessToken(next.access_token)
    res.cookie('siteradar_access_token', next.access_token, { ...cookieOptions, maxAge: Math.max(60, next.expires_in || 3600) * 1000 })
    res.cookie('siteradar_refresh_token', next.refresh_token, { ...cookieOptions, maxAge: 30 * 24 * 60 * 60 * 1000 })
    return user
  }
}
function userProfile(user: CommonUser) {
  const meta = user.user_metadata || {}
  return { id: user.id, email: user.email, name: String(meta.full_name || meta.name || user.email.split('@')[0]), avatar: typeof meta.avatar_url === 'string' ? meta.avatar_url : null }
}
async function requireWorkspace(userId: string) {
  let membership = await prisma.workspaceMember.findFirst({ where: { userId }, include: { workspace: true } })
  if (membership?.workspace.plan === 'STANDARD' && membership.workspace.trialEndsAt && membership.workspace.trialEndsAt < new Date()) {
    await prisma.workspace.update({ where: { id: membership.workspaceId }, data: { plan: 'FREE', trialEndsAt: null } })
    membership = await prisma.workspaceMember.findFirst({ where: { userId }, include: { workspace: true } })
  }
  return membership
}
const sendError = (res: express.Response, error: unknown, status = 400) => res.status(status).json({ message: error instanceof Error ? error.message : 'Request failed.' })

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'siteradar', version: '1.0.0' }))
app.post('/api/auth/common/session', async (req, res) => {
  try {
    // Common Accounts uses a top-level form POST for existing-user sign-in;
    // the SiteRadar client uses a same-origin fetch for the signup handoff.
    // Reject cross-site session planting while allowing both trusted entry points.
    const requestOrigin = req.get('origin')
    const trustedOrigins = new Set([
      'https://accounts.zenventora.in',
      'https://siteradar.zenventora.in',
      ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:4000', 'http://localhost:5173'])
    ])
    if (!requestOrigin || !trustedOrigins.has(requestOrigin)) {
      return res.status(403).json({ message: 'This account handoff origin is not trusted.' })
    }
    const accessToken = String(req.body?.accessToken || '')
    const refreshToken = String(req.body?.refreshToken || '')
    if (!accessToken || !refreshToken || accessToken.length > 12000 || refreshToken.length > 2048) return res.status(400).json({ message: 'A complete ZenVentora account session is required.' })
    let activeAccess = accessToken, activeRefresh = refreshToken, user: CommonUser
    try { user = await verifyAccessToken(activeAccess) }
    catch { const refreshed = await refreshSession(activeRefresh); activeAccess = refreshed.access_token; activeRefresh = refreshed.refresh_token; user = await verifyAccessToken(activeAccess) }
    res.setHeader('Cache-Control', 'no-store')
    res.cookie('siteradar_access_token', activeAccess, { ...cookieOptions, maxAge: 60 * 60 * 1000 })
    res.cookie('siteradar_refresh_token', activeRefresh, { ...cookieOptions, maxAge: 30 * 24 * 60 * 60 * 1000 })
    res.setHeader('Cache-Control', 'no-store')
    if (req.body?.handoffMode === 'navigation') return res.redirect(303, '/')
    res.json({ connected: true, user: userProfile(user) })
  } catch (error) { sendError(res, error, 401) }
})
app.get('/api/auth/me', async (req, res) => {
  try {
    const user = await authFromRequest(req, res)
    const membership = await requireWorkspace(user!.id)
    res.setHeader('Cache-Control', 'no-store')
    res.json({ user: userProfile(user!), hasWorkspace: Boolean(membership) })
  } catch (error) { sendError(res, error, 401) }
})
app.post('/api/auth/logout', async (req, res) => {
  const token = req.cookies.siteradar_access_token as string | undefined
  if (token && COMMON_URL && COMMON_KEY) {
    await fetch(COMMON_URL + '/auth/v1/logout', { method: 'POST', headers: { apikey: COMMON_KEY, Authorization: 'Bearer ' + token } }).catch(() => {})
  }
  res.clearCookie('siteradar_access_token', cookieOptions); res.clearCookie('siteradar_refresh_token', cookieOptions)
  res.status(204).end()
})

const onboardingSchema = z.object({ company: z.string().trim().min(2).max(120), industry: z.string().trim().max(80), siteName: z.string().trim().min(2).max(100), siteUrl: z.string().url().max(2048), plan: z.enum(['FREE','STANDARD']) })
function normalizeSiteUrl(value: string) {
  const url = new URL(value)
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('Enter a public website URL starting with https:// or http://.')
  url.hash = ''; url.search = ''
  return url.toString().replace(/\/$/, '')
}
app.post('/api/onboarding', async (req, res) => {
  try {
    const user = await authFromRequest(req, res)
    const data = onboardingSchema.parse(req.body)
    const existing = await requireWorkspace(user!.id)
    if (existing) return res.status(409).json({ message: 'A workspace already exists for this account. Open your dashboard.' })
    const url = normalizeSiteUrl(data.siteUrl)
    const result = await prisma.$transaction(async tx => {
      const workspace = await tx.workspace.create({ data: { name: data.company, industry: data.industry || 'Other', plan: data.plan, trialEndsAt: data.plan === 'STANDARD' ? new Date(Date.now() + 30 * 86400000) : null } })
      await tx.workspaceMember.create({ data: { workspaceId: workspace.id, userId: user!.id, role: 'OWNER' } })
      const site = await tx.site.create({ data: { workspaceId: workspace.id, name: data.siteName, url, scheduleEnabled: false, nextScheduledAt: null } })
      return { workspace, site }
    })
    res.status(201).json({ workspaceId: result.workspace.id, siteId: result.site.id })
  } catch (error) { sendError(res, error) }
})
app.get('/api/dashboard', async (req, res) => {
  try {
    const user = await authFromRequest(req, res)
    const membership = await requireWorkspace(user!.id)
    if (!membership) return res.status(409).json({ message: 'No workspace exists for this account yet.' })
    const workspaceId = membership.workspaceId
    const requestedSiteId = typeof req.query.siteId === 'string' ? z.string().uuid().parse(req.query.siteId) : undefined
    if (requestedSiteId) {
      const ownedSite = await prisma.site.findFirst({ where: { id: requestedSiteId, workspaceId }, select: { id: true } })
      if (!ownedSite) return res.status(404).json({ message: 'Website not found in this workspace.' })
    }
    const siteScope = requestedSiteId ? { siteId: requestedSiteId } : {}
    const [sites, audits, issues, latest] = await Promise.all([
      prisma.site.findMany({ where: { workspaceId }, include: { _count: { select: { audits: true } } }, orderBy: { createdAt: 'asc' } }),
      prisma.auditRun.findMany({ where: { workspaceId, ...siteScope }, include: { site: { select: { name: true, url: true } } }, orderBy: { startedAt: 'desc' }, take: 30 }),
      prisma.auditIssue.findMany({ where: { workspaceId, ...siteScope, status: 'OPEN' }, orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }], take: 100 }),
      prisma.auditRun.findFirst({ where: { workspaceId, ...siteScope, status: 'COMPLETED' }, orderBy: { completedAt: 'desc' } })
    ])
    const stats = latest ? await prisma.auditIssue.groupBy({ by: ['severity'], where: { workspaceId, ...siteScope, auditRunId: latest.id, status: 'OPEN' }, _count: { _all: true } }) : []
    const critical = stats.find(x => x.severity === 'CRITICAL')?._count._all || 0
    const warnings = stats.find(x => x.severity === 'WARNING')?._count._all || 0
    const pages = latest ? await prisma.crawledPage.count({ where: { auditRunId: latest.id, workspaceId, ...siteScope } }) : 0
    res.setHeader('Cache-Control', 'no-store')
    res.json({ workspace: membership.workspace, selectedSiteId: requestedSiteId || null, sites, audits, issues, stats: { healthScore: latest?.score ?? -1, totalPages: pages, critical, warnings } })
  } catch (error) { sendError(res, error, 401) }
})
const auditSettingsSchema = z.object({
  mustInAssets: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
  stagingHosts: z.array(z.string().trim().min(1).max(255)).max(100).default([]),
  translationPatterns: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
  spellGlossary: z.array(z.string().trim().min(1).max(80)).max(500).default([]),
  restrictedFiles: z.array(z.string().trim().min(1).max(500)).max(200).default([]),
  ctaSelectors: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  pricingPages: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
  pricingCurrency: z.string().trim().max(8).default(''),
  sitemapUrl: z.union([z.string().url(), z.literal('')]).default(''),
  folderUrl: z.union([z.string().url(), z.literal('')]).default('')
})
const emptyAuditSettings = { mustInAssets: [], stagingHosts: [], translationPatterns: [], spellGlossary: [], restrictedFiles: [], ctaSelectors: [], pricingPages: [], pricingCurrency: '', sitemapUrl: '', folderUrl: '' }
app.get('/api/sites/:id/settings', async (req, res) => {
  try {
    const user = await authFromRequest(req, res)
    const membership = await requireWorkspace(user!.id)
    if (!membership) return res.status(409).json({ message: 'Workspace not found.' })
    const id = z.string().uuid().parse(req.params.id)
    const site = await prisma.site.findFirst({ where: { id, workspaceId: membership.workspaceId }, select: { auditSettings: true } })
    if (!site) return res.status(404).json({ message: 'Website not found in this workspace.' })
    res.setHeader('Cache-Control', 'no-store')
    res.json(site.auditSettings || emptyAuditSettings)
  } catch (error) { sendError(res, error, 401) }
})
app.put('/api/sites/:id/settings', async (req, res) => {
  try {
    const user = await authFromRequest(req, res)
    const membership = await requireWorkspace(user!.id)
    if (!membership) return res.status(409).json({ message: 'Workspace not found.' })
    const id = z.string().uuid().parse(req.params.id)
    const settings = auditSettingsSchema.parse(req.body)
    const owned = await prisma.site.findFirst({ where: { id, workspaceId: membership.workspaceId }, select: { id: true } })
    if (!owned) return res.status(404).json({ message: 'Website not found in this workspace.' })
    await prisma.site.update({ where: { id }, data: { auditSettings: settings } })
    res.json({ saved: true, settings })
  } catch (error) { sendError(res, error) }
})
app.get('/api/sites', async (req, res) => {
  try { const user = await authFromRequest(req,res); const m = await requireWorkspace(user!.id); if (!m) return res.json([]); res.json(await prisma.site.findMany({ where: { workspaceId: m.workspaceId }, orderBy: { createdAt: 'asc' } })) } catch (e) { sendError(res,e,401) }
})
app.post('/api/sites', async (req,res) => {
  try {
    const user = await authFromRequest(req,res); const m = await requireWorkspace(user!.id); if (!m) return res.status(409).json({message:'Complete workspace setup first.'})
    const name = z.string().trim().min(2).max(100).parse(req.body.name); const url = normalizeSiteUrl(z.string().url().parse(req.body.url))
    const count = await prisma.site.count({where:{workspaceId:m.workspaceId}})
    const maxSites = m.workspace.plan === 'STANDARD' ? 10 : 1
    if (count >= maxSites) return res.status(403).json({message:`Your ${m.workspace.plan} plan allows ${maxSites} website(s). Upgrade to add another site.`})
    res.status(201).json(await prisma.site.create({data:{workspaceId:m.workspaceId,name,url,scheduleEnabled:false,nextScheduledAt:null}}))
  } catch(e) { sendError(res,e) }
})
app.post('/api/audits', async (req,res) => {
  try {
    const user = await authFromRequest(req,res); const m = await requireWorkspace(user!.id); if (!m) return res.status(409).json({message:'Complete workspace setup first.'})
    const siteId = z.string().uuid().parse(req.body.siteId)
    const mode = z.enum(['PAGE','LINK']).default('LINK').parse(req.body.mode)
    const site = await prisma.site.findFirst({where:{id:siteId,workspaceId:m.workspaceId}})
    if (!site) return res.status(404).json({message:'Website not found in this workspace.'})
    const targetUrl = req.body.url ? z.string().url().parse(req.body.url) : site.url
    const contentDocument = req.body.contentDocument === undefined ? null : z.string().max(100000).parse(req.body.contentDocument)
    if (new URL(targetUrl).origin !== new URL(site.url).origin) return res.status(400).json({message:'Page Audit URLs must belong to the selected website.'})
    const active = await prisma.auditRun.count({where:{workspaceId:m.workspaceId,status:{in:['QUEUED','RUNNING']}}})
    if (active) return res.status(429).json({message:'An audit is already running for this workspace. Please wait for it to finish.'})
    const run = await prisma.auditRun.create({data:{workspaceId:m.workspaceId,siteId,mode,targetUrl:mode==='PAGE'?targetUrl:null,contentDocument,status:'QUEUED'}})
    res.status(202).json({auditId:run.id,status:run.status})
  } catch(e) { sendError(res,e) }
})
async function executeAudit(auditId:string, site:{id:string;url:string;auditSettings?:unknown}, workspaceId:string, pageLimit:number, mode:'PAGE'|'LINK'='LINK', targetUrl?:string|null, contentDocument?:string|null) {
  try {
    await prisma.auditRun.update({where:{id:auditId},data:{status:'RUNNING'}})
    const settings = site.auditSettings && typeof site.auditSettings === 'object' && !Array.isArray(site.auditSettings) ? site.auditSettings as Record<string, unknown> : {}
    const result = await crawlWebsite(site.url,mode==='PAGE'?1:pageLimit,settings,mode==='PAGE'?(targetUrl||site.url):undefined,contentDocument||undefined)
    const pages = result.pages
    const uniqueIssues = new Map<string, typeof result.issues[number]>()
    for (const issue of result.issues) uniqueIssues.set(issue.code+'|'+issue.url,issue)
    const issues = [...uniqueIssues.values()]
    const critical = issues.filter(x=>x.severity==='CRITICAL').length
    const warning = issues.filter(x=>x.severity==='WARNING').length
    const score = result.report.summary.qualityScore
    await prisma.$transaction(async tx=>{
      if(pages.length) await tx.crawledPage.createMany({data:pages.map(p=>({workspaceId,auditRunId:auditId,siteId:site.id,url:p.url,statusCode:p.statusCode,title:p.title,description:p.description,h1Count:p.h1Count,canonical:p.canonical,wordCount:p.wordCount,internalLinks:p.internalLinks,imagesMissingAlt:p.imagesMissingAlt}))})
      if(issues.length) await tx.auditIssue.createMany({data:issues.map(i=>({workspaceId,auditRunId:auditId,siteId:site.id,code:i.code,title:i.title,severity:i.severity,url:i.url,recommendation:i.recommendation}))})
      await tx.auditRun.update({where:{id:auditId},data:{status:'COMPLETED',score,pagesScanned:pages.length,issuesCount:issues.length,report:result.report as any,completedAt:new Date()}})
    })
  } catch(error) {
    await prisma.auditRun.update({where:{id:auditId},data:{status:'FAILED',errorMessage:error instanceof Error?error.message:'Audit failed.',completedAt:new Date()}}).catch(()=>{})
  }
}
app.patch('/api/sites/:id/schedule', (_req,res) => {
  res.status(409).json({message:'Scheduled audits are not available yet. Run an on-demand audit instead.'})
})
app.patch('/api/issues/:id', async (req,res) => {
  try {
    const user=await authFromRequest(req,res); const m=await requireWorkspace(user!.id); if(!m)return res.status(409).json({message:'Workspace not found.'})
    const status=z.enum(['OPEN','RESOLVED','IGNORED']).parse(req.body.status)
    const id=z.string().uuid().parse(req.params.id)
    const issue=await prisma.auditIssue.updateMany({where:{id,workspaceId:m.workspaceId},data:{status}})
    if(!issue.count)return res.status(404).json({message:'Issue not found.'})
    res.json({updated:true})
  } catch(e){sendError(res,e)}
})
app.get('/api/audits/:id', async (req,res) => {
  try { const user=await authFromRequest(req,res); const m=await requireWorkspace(user!.id); if(!m)return res.status(409).json({message:'Workspace not found.'}); const id=z.string().uuid().parse(req.params.id); const audit=await prisma.auditRun.findFirst({where:{id,workspaceId:m.workspaceId},include:{pages:true,issues:true,site:true}}); if(!audit)return res.status(404).json({message:'Audit not found.'}); res.json(audit) } catch(e){sendError(res,e)}
})
app.get('/api/*', (_req,res)=>res.status(404).json({message:'API route not found.'}))
app.get('*', (_req,res)=>res.sendFile('index.html',{root:'dist/client'}))
// Durable Postgres-backed queue: queued audits survive a process restart.
let queueBusy = false
async function processAuditQueue() {
  if (queueBusy) return
  queueBusy = true
  try {
    const staleBefore = new Date(Date.now() - 30 * 60 * 1000)
    await prisma.auditRun.updateMany({ where: { status: 'RUNNING', startedAt: { lt: staleBefore } }, data: { status: 'QUEUED' } })
    const candidates = await prisma.auditRun.findMany({ where: { status: 'QUEUED' }, orderBy: { startedAt: 'asc' }, take: 2 })
    for (const candidate of candidates) {
      const claimed = await prisma.auditRun.updateMany({ where: { id: candidate.id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date() } })
      if (!claimed.count) continue
      const run = await prisma.auditRun.findUnique({ where: { id: candidate.id }, include: { site: true, workspace: true } })
      if (run) {
        const expired = run.workspace.plan === 'STANDARD' && run.workspace.trialEndsAt && run.workspace.trialEndsAt < new Date()
        if (expired) await prisma.workspace.update({ where: { id: run.workspaceId }, data: { plan: 'FREE', trialEndsAt: null } })
        await executeAudit(run.id, run.site, run.workspaceId, run.workspace.plan === 'STANDARD' && !expired ? 50 : 15, run.mode, run.targetUrl, run.contentDocument)
      }
    }
  } catch (error) { console.error('Audit queue worker error:', error) }
  finally { queueBusy = false }
}
async function enqueueScheduledAudits() {
  const now = new Date()
  const due = await prisma.site.findMany({ where: { scheduleEnabled: true, nextScheduledAt: { lte: now } }, take: 20, orderBy: { nextScheduledAt: 'asc' } })
  for (const site of due) {
    await prisma.$transaction(async tx => {
      const claimed = await tx.site.updateMany({ where: { id: site.id, scheduleEnabled: true, nextScheduledAt: { lte: now } }, data: { nextScheduledAt: new Date(now.getTime() + 24 * 60 * 60 * 1000) } })
      if (claimed.count) await tx.auditRun.create({ data: { workspaceId: site.workspaceId, siteId: site.id, status: 'QUEUED' } })
    })
  }
}
if (process.env.DATABASE_URL) {
  setInterval(() => { void processAuditQueue() }, 4000)
  if (process.env.ENABLE_SCHEDULED_AUDITS === 'true') {
    setInterval(() => { void enqueueScheduledAudits().catch(error => console.error('Scheduled audit enqueue failed:', error)); void processAuditQueue() }, 60_000)
  }
  void processAuditQueue()
} else {
  console.warn('DATABASE_URL is not configured; database-backed features will start after it is added.')
}
app.listen(PORT,()=>console.log('SiteRadar listening on '+PORT))

