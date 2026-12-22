import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Activity, AlertCircle, ArrowRight, ArrowUpRight, Bell, Check, ChevronDown, CircleHelp, ExternalLink, Globe2, LayoutDashboard, LifeBuoy, ListChecks, LoaderCircle, LogOut, Menu, Plus, Search, Settings2, ShieldCheck, Sparkles, TrendingUp, X } from 'lucide-react'

type User = { id: string; email: string; name: string; avatar?: string | null }
type Site = { id: string; name: string; url: string; createdAt: string; scheduleEnabled: boolean; nextScheduledAt?: string | null; _count?: { audits: number } }
type Audit = { id: string; mode?: string; targetUrl?: string | null; status: string; score: number | null; pagesScanned: number; issuesCount: number; startedAt: string; completedAt?: string | null; site: { name: string; url: string } }
type AuditDetail = Audit & { report?: Record<string, any> | null; pages: Array<{url:string;statusCode:number;title:string;description:string;h1Count:number;wordCount:number;imagesMissingAlt:number}>; issues: Issue[] }
type Issue = { id: string; code: string; title: string; severity: string; status: string; url: string; recommendation: string }
type Dashboard = { workspace: { id: string; name: string; plan: string; trialEndsAt?: string | null }; sites: Site[]; audits: Audit[]; issues: Issue[]; stats: { healthScore: number; totalPages: number; critical: number; warnings: number } }
const API = '/api'
const ACCOUNT = 'https://accounts.zenventora.in'
const PRODUCT = 'https://siteradar.zenventora.in'
const authUrl = (flow: 'signin' | 'signup' = 'signin') => {
  const url = new URL(flow === 'signup' ? ACCOUNT + '/signup' : ACCOUNT + '/login')
  url.searchParams.set('returnTo', PRODUCT + '/')
  url.searchParams.set('product', 'siteradar')
  if (flow === 'signup') url.searchParams.set('productFlow', 'signup')
  return url.toString()
}
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, { ...init, credentials: 'include', headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.message || 'Something went wrong. Please try again.')
  return payload as T
}
function consumeHandoff() {
  const fragment = new URLSearchParams(window.location.hash.slice(1))
  const accessToken = fragment.get('access_token')
  const refreshToken = fragment.get('refresh_token')
  if (!accessToken || !refreshToken || fragment.get('type') !== 'account_handoff' || fragment.get('product') !== 'siteradar') return Promise.resolve(false)
  const productFlow = fragment.get('productFlow') === 'signup' ? 'signup' : 'signin'
  window.history.replaceState({}, document.title, window.location.pathname + window.location.search)
  return api('/auth/common/session', { method: 'POST', body: JSON.stringify({ accessToken, refreshToken, productFlow }) }).then(() => true)
}
function Brand() { return <a className="brand" href="/"><span className="brand-mark"><Activity size={20}/></span><span>site<span>radar</span></span></a> }
function Button({ children, onClick, kind = 'primary', disabled = false }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'soft' | 'ghost'; disabled?: boolean }) { return <button className={'button ' + kind} onClick={onClick} disabled={disabled}>{children}</button> }
function Metric({ label, value, note, icon: Icon, tone = 'mint' }: any) { return <div className="metric-card"><div className={'metric-icon ' + tone}><Icon size={18}/></div><span className="metric-label">{label}</span><strong>{value}</strong><small>{note}</small></div> }
function Empty({ title, note, action }: { title: string; note: string; action?: React.ReactNode }) { return <div className="empty-state"><span className="empty-icon"><Globe2 size={23}/></span><h3>{title}</h3><p>{note}</p>{action}</div> }

function MarketingPage() {
  const features = [
    { icon: Search, title: 'Technical SEO checks', text: 'Find missing metadata, heading problems, canonical issues and other search-readiness gaps.' },
    { icon: Activity, title: 'Website health overview', text: 'Turn audit findings into a clear health score and a practical picture of what needs attention.' },
    { icon: ShieldCheck, title: 'Link and page audits', text: 'Check individual pages or explore links across your website from one workspace.' },
    { icon: ListChecks, title: 'Actionable issue reports', text: 'Review issues by severity, understand why they matter and keep track of what has been resolved.' },
    { icon: Globe2, title: 'Product-level workspace', text: 'Keep websites, audit history and settings organised for your team.' },
    { icon: TrendingUp, title: 'Progress you can revisit', text: 'Compare each new audit with your previous checks and focus on continuous improvement.' }
  ]
  return <main className="marketing-page">
    <header className="marketing-nav"><Brand/><nav><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#pricing">Pricing</a></nav><div className="marketing-nav-actions"><a className="marketing-signin" href={authUrl('signin')}>Sign in</a><a className="button primary" href={authUrl('signup')}>Get started <ArrowRight size={16}/></a></div></header>
    <section className="marketing-hero"><div className="hero-copy"><span className="hero-kicker"><span/> WEBSITE INTELLIGENCE, MADE CLEAR</span><h1>Know what your website needs <em>next.</em></h1><p>SiteRadar helps you understand website health, uncover technical SEO issues and find the improvements that matter — all from one focused workspace.</p><div className="hero-actions"><a className="button primary hero-button" href={authUrl('signup')}>Start with SiteRadar <ArrowRight size={17}/></a><a className="hero-secondary" href="#features">Explore features <ArrowUpRight size={16}/></a></div><div className="hero-proof"><span><Check size={14}/> Clear audit reports</span><span><Check size={14}/> Page and link checks</span><span><Check size={14}/> Secure workspace</span></div></div><div className="hero-visual"><div className="visual-glow"/><div className="audit-window"><div className="window-top"><span/><span/><span/><b>Site overview</b><i>LIVE PREVIEW</i></div><div className="window-site"><span className="window-site-icon"><Globe2 size={17}/></span><div><b>yourwebsite.com</b><small>Latest website audit</small></div><span className="window-status"><Check size={12}/> Checked</span></div><div className="score-area"><div className="score-ring"><strong>86</strong><small>/100</small></div><div><b>Website health</b><p>A strong foundation, with room to improve.</p><span className="score-trend"><TrendingUp size={13}/> Audit insights at a glance</span></div></div><div className="visual-stats"><div><small>Pages checked</small><b>24</b></div><div><small>Critical issues</small><b className="stat-alert">02</b></div><div><small>Warnings</small><b>07</b></div></div><div className="visual-issue"><span className="issue-indicator high"/><div><b>Missing meta descriptions</b><small>Improve how pages appear in search</small></div><span>Review</span></div><div className="visual-issue"><span className="issue-indicator medium"/><div><b>Broken internal links</b><small>Keep visitors moving through your site</small></div><span>Review</span></div><div className="visual-footer"><span><ShieldCheck size={14}/> Your workspace. Your insights.</span><span>SiteRadar</span></div></div><div className="floating-note"><span><Sparkles size={15}/></span><div><b>Find what matters</b><small>Clear findings. Practical next steps.</small></div></div></div></section>
    <section className="marketing-trust"><span>BUILT FOR TEAMS THAT CARE ABOUT THEIR WEBSITE</span><div><b>Understand</b><i/><b>Prioritise</b><i/><b>Improve</b><i/><b>Recheck</b></div></section>
    <section className="marketing-section features-section" id="features"><div className="section-intro"><span className="eyebrow">WHAT YOU CAN DO</span><h2>Everything you need to see your website more clearly.</h2><p>From a quick page check to a broader website review, SiteRadar brings useful signals together without burying you in noise.</p></div><div className="feature-grid">{features.map((feature,index)=><article className="feature-card" key={feature.title}><span className="feature-icon"><feature.icon size={20}/></span><small>0{index+1}</small><h3>{feature.title}</h3><p>{feature.text}</p></article>)}</div></section>
    <section className="how-section" id="how-it-works"><div className="how-inner"><div className="section-intro"><span className="eyebrow">HOW SIT RADAR WORKS</span><h2>From website URL to a clearer action plan.</h2><p>Get started in a few simple steps. Your audit history and findings stay together in your workspace.</p></div><div className="how-steps"><article><span>01</span><div><h3>Add your website</h3><p>Create your workspace and add the website you want to understand better.</p></div></article><article><span>02</span><div><h3>Run an audit</h3><p>Choose a page audit or a link audit to check your website and discover issues.</p></div></article><article><span>03</span><div><h3>Review and improve</h3><p>Explore the report, prioritise findings and run another audit as you make improvements.</p></div></article></div></div></section>
    <section className="pricing-section" id="pricing"><div className="pricing-copy"><span className="eyebrow">SIMPLE MONTHLY ACCESS</span><h2>Start free. Keep improving.</h2><p>Explore SiteRadar with five free audits each month. When you need more, unlock unlimited audits for the rest of that month.</p><a href={authUrl('signup')} className="button primary">Create your account <ArrowRight size={16}/></a></div><div className="pricing-card"><div className="pricing-card-top"><span>MONTHLY ACCESS</span><span className="pricing-tag">No long-term commitment</span></div><div className="pricing-plan"><div><small>Free</small><strong>₹0</strong><p>5 audits every month</p></div><div className="pricing-or">THEN</div><div><small>Monthly unlimited</small><strong>₹49<span>/month</span></strong><p>Unlimited audits until month end</p></div></div><div className="pricing-includes"><span><Check size={15}/> Page and link audits</span><span><Check size={15}/> Audit reports and issue tracking</span><span><Check size={15}/> Secure account access</span></div><small className="pricing-footnote">The ₹49 unlock applies to the current calendar month after your five free audits are used.</small></div></section>
    <section className="marketing-cta"><div><span className="eyebrow">YOUR NEXT IMPROVEMENT STARTS HERE</span><h2>Make your website easier to understand.</h2><p>Bring your website checks, findings and progress into one clear workspace.</p></div><a className="button primary" href={authUrl('signup')}>Get started with SiteRadar <ArrowRight size={16}/></a></section>
    <footer className="marketing-footer"><Brand/><span>Website intelligence by ZenVentora.</span><div><a href="https://zenventora.in/privacy-policy.html">Privacy</a><a href="https://zenventora.in/terms-and-conditions.html">Terms</a><a href="https://zenventora.in/contact.html">Contact</a></div><small>© {new Date().getFullYear()} ZenVentora. All rights reserved.</small></footer>
  </main>
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [view, setView] = useState<'loading' | 'marketing' | 'onboarding' | 'dashboard' | 'error'>('loading')
  const [section, setSection] = useState<'overview' | 'sites' | 'audits' | 'issues' | 'settings' | 'report' | 'pageAudit'>('overview')
  const [auditDetail, setAuditDetail] = useState<AuditDetail | null>(null)
  const [siteSettings, setSiteSettings] = useState<Record<string,string>>({ mustInAssets: '', stagingHosts: '', translationPatterns: '', spellGlossary: '', restrictedFiles: '', ctaSelectors: '', pricingPages: '', pricingCurrency: '', sitemapUrl: '', folderUrl: '' })
  const [settingsBusy, setSettingsBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [company, setCompany] = useState('')
  const [siteName, setSiteName] = useState('')
  const [siteUrl, setSiteUrl] = useState('')
  const [industry, setIndustry] = useState('Other')
  const [plan, setPlan] = useState<'FREE' | 'STANDARD'>('FREE')
  const [addingSite, setAddingSite] = useState(false)
  const [newSiteName, setNewSiteName] = useState('')
  const [newSiteUrl, setNewSiteUrl] = useState('')
  const [selectedSite, setSelectedSite] = useState('')
  const [pageAuditUrl, setPageAuditUrl] = useState('')
  const [contentDocument, setContentDocument] = useState('')

  const loadDashboard = useCallback(async (siteId?: string) => {
    let scopeSiteId = siteId || selectedSite
    let result: Dashboard
    if (!scopeSiteId) {
      const products = await api<Site[]>('/sites')
      scopeSiteId = products[0]?.id || ''
      if (scopeSiteId) {
        setSelectedSite(scopeSiteId)
        result = await api<Dashboard>('/dashboard?siteId=' + encodeURIComponent(scopeSiteId))
      } else result = await api<Dashboard>('/dashboard')
    } else {
      result = await api<Dashboard>('/dashboard?siteId=' + encodeURIComponent(scopeSiteId))
    }
    setDashboard(result)
    setView('dashboard')
  }, [selectedSite])

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        await consumeHandoff()
        const session = await api<{ user: User; hasWorkspace: boolean }>('/auth/me')
        if (!active) return
        setUser(session.user)
        if (session.hasWorkspace) await loadDashboard()
        else setView('onboarding')
      } catch (error) {
        if (!active) return
        const message = error instanceof Error ? error.message : ''
        if (message.includes('workspace')) setView('onboarding')
        else if (message.includes('session') || message.includes('Authentication')) setView('marketing')
        else { setNotice(message); setView('error') }
      }
    })()
    return () => { active = false }
  }, [loadDashboard])

  const runAudit = async (siteId: string) => {
    setBusy(true); setNotice('')
    try { await api('/audits', { method: 'POST', body: JSON.stringify({ siteId }) }); await loadDashboard(); setSection('audits'); setNotice('Audit started. Results will appear here as the crawl completes.') }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Could not start the audit.') }
    finally { setBusy(false) }
  }
  const runPageAudit = async (event: FormEvent) => {
    event.preventDefault()
    if (!currentSite) return
    setBusy(true); setNotice('')
    try {
      await api('/audits', { method: 'POST', body: JSON.stringify({ siteId: currentSite.id, mode: 'PAGE', url: pageAuditUrl || currentSite.url, contentDocument: contentDocument || undefined }) })
      await loadDashboard(currentSite.id)
      setSection('audits')
      setNotice('Page Audit started. Open the report when the run completes.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not start Page Audit.') }
    finally { setBusy(false) }
  }
  const completeOnboarding = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setNotice('')
    try {
      await api('/onboarding', { method: 'POST', body: JSON.stringify({ company, industry, siteName, siteUrl, plan }) })
      await loadDashboard()
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not create your workspace.') }
    finally { setBusy(false) }
  }
  const addSite = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true)
    try { const created = await api<Site>('/sites', { method: 'POST', body: JSON.stringify({ name: newSiteName, url: newSiteUrl }) }); setAddingSite(false); setNewSiteName(''); setNewSiteUrl(''); setSelectedSite(created.id); await loadDashboard(created.id) }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Could not add this website.') }
    finally { setBusy(false) }
  }
  const openAudit = async (id: string) => {
    try { const detail = await api<AuditDetail>('/audits/' + id); setAuditDetail(detail); setSection('report') }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Could not open this audit report.') }
  }
  const updateIssue = async (id: string, status: string) => {
    try { await api('/issues/' + id, { method: 'PATCH', body: JSON.stringify({ status }) }); await loadDashboard() }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Could not update issue.') }
  }
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }) } finally { window.location.assign(ACCOUNT + '/?signout=1&postLogoutTo=' + encodeURIComponent('https://zenventora.in/siteradar')) } }

  useEffect(() => {
    if (view !== 'dashboard' || !selectedSite) return
    void loadDashboard(selectedSite).catch(error => setNotice(error instanceof Error ? error.message : 'Could not load this website.'))
  }, [view, selectedSite, loadDashboard])

  useEffect(() => {
    if (view !== 'dashboard') return
    const timer = window.setInterval(() => { void loadDashboard(selectedSite || undefined).catch(() => {}) }, 30000)
    return () => window.clearInterval(timer)
  }, [view, selectedSite, loadDashboard])

  useEffect(() => {
    if (section !== 'settings' || !selectedSite) return
    void api<{mustInAssets:string[];stagingHosts:string[];translationPatterns:string[];spellGlossary:string[];restrictedFiles:string[];ctaSelectors:string[];pricingPages:string[];pricingCurrency:string;sitemapUrl:string;folderUrl:string}>('/sites/' + selectedSite + '/settings').then(value => {
      setSiteSettings({
        mustInAssets: (value.mustInAssets || []).join('\n'),
        stagingHosts: (value.stagingHosts || []).join('\n'),
        translationPatterns: (value.translationPatterns || []).join('\n'),
        spellGlossary: (value.spellGlossary || []).join('\n'),
        restrictedFiles: (value.restrictedFiles || []).join('\n'),
        ctaSelectors: (value.ctaSelectors || []).join('\n'),
        pricingPages: (value.pricingPages || []).join('\n'),
        pricingCurrency: value.pricingCurrency || '',
        sitemapUrl: value.sitemapUrl || '',
        folderUrl: value.folderUrl || ''
      })
    }).catch(error => setNotice(error instanceof Error ? error.message : 'Could not load website settings.'))
  }, [section, selectedSite])
  const saveSiteSettings = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedSite) return
    setSettingsBusy(true)
    const toList = (value: string) => value.split(/\r?\n|,/).map(item => item.trim()).filter(Boolean)
    try {
      await api('/sites/' + selectedSite + '/settings', { method: 'PUT', body: JSON.stringify({
        mustInAssets: toList(siteSettings.mustInAssets), stagingHosts: toList(siteSettings.stagingHosts),
        translationPatterns: toList(siteSettings.translationPatterns), spellGlossary: toList(siteSettings.spellGlossary),
        restrictedFiles: toList(siteSettings.restrictedFiles), ctaSelectors: toList(siteSettings.ctaSelectors),
        pricingPages: toList(siteSettings.pricingPages), pricingCurrency: siteSettings.pricingCurrency,
        sitemapUrl: siteSettings.sitemapUrl, folderUrl: siteSettings.folderUrl
      }) })
      setNotice('Website audit settings saved.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save website settings.') }
    finally { setSettingsBusy(false) }
  }
  const nav = [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'sites', label: 'Products', icon: Globe2 }, { id: 'pageAudit', label: 'Page Audit', icon: Search }, { id: 'audits', label: 'Audit history', icon: ListChecks }, { id: 'issues', label: 'Issues', icon: AlertCircle }, { id: 'settings', label: 'Workspace settings', icon: Settings2 }] as const
  const currentSite = useMemo(() => dashboard?.sites.find(s => s.id === selectedSite) || dashboard?.sites[0], [dashboard, selectedSite])

  if (view === 'loading') return <div className="loading-screen"><Brand/><div><LoaderCircle className="spin" size={28}/><p>Securely checking your SiteRadar session…</p></div></div>
  if (view === 'marketing') return <MarketingPage/>\n  if (view === 'error') return <div className="loading-screen"><Brand/><Empty title="We couldn't open your workspace" note={notice || 'Please refresh and try again.'}/><a className="text-link" href={authUrl('signin')}>Return to ZenVentora Accounts <ArrowRight size={15}/></a></div>
  if (view === 'onboarding') return <main className="onboarding-page"><div className="onboarding-top"><Brand/><span>Secure workspace setup</span></div><div className="onboarding-card"><div className="step-label"><span>01</span> YOUR WORKSPACE</div><h1>Let’s get your website in shape.</h1><p className="lead">Set up your workspace and add the first website. Your audits and reports stay private to your account.</p>{notice && <div className="notice"><AlertCircle size={16}/>{notice}</div>}<form onSubmit={completeOnboarding} className="onboarding-form"><label>Company or workspace name<input required value={company} onChange={e=>setCompany(e.target.value)} placeholder="e.g. Acme Studio"/></label><div className="form-grid"><label>Industry<select value={industry} onChange={e=>setIndustry(e.target.value)}>{['Other','Professional services','Retail & commerce','Hospitality','Healthcare','Education','Technology','Media'].map(x=><option key={x}>{x}</option>)}</select></label><label>Product name<input required value={siteName} onChange={e=>setSiteName(e.target.value)} placeholder="Main website"/></label></div><label>Product website URL<input required type="url" value={siteUrl} onChange={e=>setSiteUrl(e.target.value)} placeholder="https://example.com"/></label><div className="plan-picker"><button type="button" className={plan==='FREE'?'plan-choice selected':'plan-choice'} onClick={()=>setPlan('FREE')}><span>Free</span><strong>₹0</strong><small>Usage limits will be confirmed before public launch</small></button><button type="button" className={plan==='STANDARD'?'plan-choice selected':'plan-choice'} onClick={()=>setPlan('STANDARD')}><span>Standard trial</span><strong>30 days free</strong><small>30-day trial · usage limits to be confirmed</small></button></div><p className="fine-print">No payment details are required for the 30-day Standard trial. Paid billing is not enabled; plan limits are being finalised.</p><Button disabled={busy}>{busy ? <><LoaderCircle className="spin" size={16}/> Creating workspace…</> : <>Create workspace <ArrowRight size={16}/></>}</Button></form></div></main>

  if (!dashboard || !user) return null
  return <div className="app-shell">
    <aside className={'sidebar ' + (mobileOpen ? 'open' : '')}><div className="sidebar-brand"><Brand/><button className="close-nav" onClick={()=>setMobileOpen(false)}><X size={18}/></button></div><div className="workspace-switch"><span className="workspace-avatar">{dashboard.workspace.name.slice(0,1).toUpperCase()}</span><span><b>{dashboard.workspace.name}</b><small>{dashboard.workspace.plan === 'STANDARD' ? 'Standard plan' : 'Free plan'}</small></span><ChevronDown size={15}/></div><div className="nav-caption">WORKSPACE</div><nav>{nav.map(item=><button key={item.id} className={section===item.id?'nav-item active':'nav-item'} onClick={()=>{setSection(item.id);setMobileOpen(false)}}><item.icon size={18}/>{item.label}{item.id==='issues'&&dashboard.issues.length>0?<span className="nav-count">{dashboard.issues.length}</span>:null}</button>)}</nav><div className="sidebar-bottom"><div className="help-card"><span><LifeBuoy size={17}/></span><b>Need a hand?</b><small>We're here to help you get more from your website.</small><a href="https://zenventora.in/contact.html">Contact support <ArrowUpRight size={13}/></a></div><button className="nav-item" onClick={logout}><LogOut size={18}/>Sign out</button></div></aside>
    {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setMobileOpen(false)}/>}
    <main className="main-area"><header className="topbar"><button className="mobile-menu" onClick={()=>setMobileOpen(true)}><Menu size={20}/></button><div className="crumb">Workspace <span>/</span> {nav.find(n=>n.id===section)?.label}</div><div className="top-actions"><span className="secure-label"><ShieldCheck size={15}/> Secure workspace</span><button className="icon-button" aria-label="Help"><CircleHelp size={18}/></button><button className="user-menu" onClick={()=>setSection('settings')}><span className="user-avatar">{(user.name||user.email).slice(0,1).toUpperCase()}</span><span>{user.name || user.email}</span><ChevronDown size={14}/></button></div></header>
      <div className="content">
        {notice && <div className="notice"><AlertCircle size={16}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
        {section==='overview' && <><div className="page-heading"><div><span className="eyebrow">WEBSITE INTELLIGENCE</span><h1>Good to see you, {user.name.split(' ')[0] || 'there'}.</h1><p>Here’s the latest picture of your product health.</p></div><div className="heading-actions"><select value={currentSite?.id||''} onChange={e=>{setSelectedSite(e.target.value);void loadDashboard(e.target.value)}}>{dashboard.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><Button onClick={()=>currentSite&&runAudit(currentSite.id)} disabled={busy || !currentSite}>{busy?<LoaderCircle className="spin" size={16}/>:<Sparkles size={16}/>} Run Link Audit</Button></div></div><div className="metric-grid"><Metric label="Site health score" value={dashboard.stats.healthScore===-1?'—':dashboard.stats.healthScore+'/100'} note="Based on your latest completed audit" icon={TrendingUp}/><Metric label="Pages checked" value={dashboard.stats.totalPages} note="Across your latest audits" icon={Globe2} tone="blue"/><Metric label="Critical issues" value={dashboard.stats.critical} note="Needs your attention" icon={AlertCircle} tone="coral"/><Metric label="Warnings" value={dashboard.stats.warnings} note="Recommended improvements" icon={Bell} tone="amber"/></div><div className="dashboard-grid"><section className="panel audit-panel"><div className="panel-heading"><div><h2>Recent audit activity</h2><p>Private to your workspace</p></div><button className="inline-link" onClick={()=>setSection('audits')}>View history <ArrowRight size={14}/></button></div>{dashboard.audits.length?<div className="audit-list">{dashboard.audits.slice(0,5).map(a=><div className="audit-row" key={a.id}><span className="audit-site-icon"><Globe2 size={17}/></span><span className="audit-main"><b>{a.site.name}</b><small>{new Date(a.startedAt).toLocaleString()}</small></span><span className={'status-pill '+a.status.toLowerCase()}>{a.status}</span><strong className="audit-score">{a.score===null?'—':a.score}</strong><button className="inline-link" onClick={()=>openAudit(a.id)}>View report <ArrowRight size={14}/></button></div>)}</div>:<Empty title="Your first audit starts here" note="Run an audit to discover technical SEO issues, broken pages and opportunities to improve." action={<Button onClick={()=>currentSite&&runAudit(currentSite.id)} disabled={busy}>Run first audit <ArrowRight size={15}/></Button>}/>}</section><section className="panel quick-panel"><div className="panel-heading"><div><h2>Your products</h2><p>{dashboard.sites.length} connected</p></div><button className="icon-button" onClick={()=>setSection('sites')}><ArrowUpRight size={17}/></button></div>{dashboard.sites.map(s=><div className="site-mini" key={s.id}><span className="site-favicon"><Globe2 size={16}/></span><span><b>{s.name}</b><small>{s.url.replace(/^https?:\/\//,'')}</small></span><span className="site-status-dot"/></div>)}<button className="add-site-link" onClick={()=>{setSection('sites');setAddingSite(true)}}><Plus size={15}/> Add a product</button></section></div><section className="panel issues-preview"><div className="panel-heading"><div><h2>Priority issues</h2><p>Fix the things that matter most first.</p></div><button className="inline-link" onClick={()=>setSection('issues')}>All issues <ArrowRight size={14}/></button></div>{dashboard.issues.length?<div className="issue-table">{dashboard.issues.slice(0,4).map(i=><div className="issue-row" key={i.id}><span className={'severity-dot '+i.severity.toLowerCase()}/><span className="issue-title"><b>{i.title}</b><small>{i.url}</small></span><span className={'severity-label '+i.severity.toLowerCase()}>{i.severity}</span><button className="resolve-button" onClick={()=>updateIssue(i.id,'RESOLVED')}><Check size={15}/> Resolve</button></div>)}</div>:<Empty title="No issues yet" note="Once an audit completes, the most important findings will show up here."/>}</section></>}
        {section==='sites' && <><div className="page-heading"><div><span className="eyebrow">YOUR PROPERTIES</span><h1>Products</h1><p>Manage the products that belong to this workspace.</p></div><Button onClick={()=>setAddingSite(true)}><Plus size={16}/> Add product</Button></div>{addingSite&&<form className="panel add-site-form" onSubmit={addSite}><div className="form-grid"><label>Website name<input required value={newSiteName} onChange={e=>setNewSiteName(e.target.value)} placeholder="Main website"/></label><label>Website URL<input required type="url" value={newSiteUrl} onChange={e=>setNewSiteUrl(e.target.value)} placeholder="https://example.com"/></label></div><div className="form-actions"><Button disabled={busy}>Save website</Button><Button kind="soft" onClick={()=>setAddingSite(false)}>Cancel</Button></div></form>}<div className="site-grid">{dashboard.sites.map(s=><article className="panel site-card" key={s.id}><span className="site-favicon large"><Globe2 size={19}/></span><h3>{s.name}</h3><a href={s.url} target="_blank" rel="noreferrer">{s.url} <ExternalLink size={13}/></a><div className="site-card-foot"><span>{s._count?.audits||0} audits</span><Button onClick={()=>runAudit(s.id)} disabled={busy}>Run Link Audit <ArrowRight size={14}/></Button></div><div className="site-schedule"><span><i/>Manual audits only</span><small>Scheduled audits are planned for a later release.</small></div></article>)}</div></>}
        {section==='pageAudit' && <><div className="page-heading"><div><span className="eyebrow">SINGLE PAGE QUALITY CHECK</span><h1>Page Audit</h1><p>Run a focused technical audit on one URL belonging to the selected website.</p></div></div><section className="panel add-site-form"><form className="onboarding-form" onSubmit={runPageAudit}><label>Website URL<input type="url" required value={pageAuditUrl || currentSite?.url || ''} onChange={e=>setPageAuditUrl(e.target.value)} placeholder="https://example.com/page"/></label><small className="fine-print">The URL must use the selected website's domain. This run checks one page; use the Run Link Audit action for sitemap-based website crawling.</small><label>Reference content (optional)<textarea rows={5} value={contentDocument} onChange={e=>setContentDocument(e.target.value)} placeholder="Paste approved page copy to compare coverage…"/></label><Button disabled={busy || !currentSite}>{busy?'Starting…':'Run Page Audit'}</Button></form></section></>}
        {section==='audits' && <><div className="page-heading"><div><span className="eyebrow">HISTORICAL RECORD</span><h1>Audit history</h1><p>Every run is stored privately for this workspace.</p></div>{currentSite&&<Button onClick={()=>runAudit(currentSite.id)} disabled={busy}><Sparkles size={16}/> Run audit</Button>}</div><section className="panel">{dashboard.audits.length?<div className="audit-list">{dashboard.audits.map(a=><div className="audit-row" key={a.id}><span className="audit-site-icon"><Globe2 size={17}/></span><span className="audit-main"><b>{a.site.name}</b><small>{new Date(a.startedAt).toLocaleString()} · {a.pagesScanned} pages · {a.issuesCount} issues</small></span><span className={'status-pill '+a.status.toLowerCase()}>{a.status}</span><strong className="audit-score">{a.score===null?'—':a.score}</strong><button className="inline-link" onClick={()=>openAudit(a.id)}>View report <ArrowRight size={14}/></button></div>)}</div>:<Empty title="No audits yet" note="Your audit history will appear here after your first run."/>}</section></>}
        {section==='report' && auditDetail && <><div className="page-heading"><div><span className="eyebrow">AUDIT REPORT</span><h1>{auditDetail.site.name}</h1><p>{auditDetail.site.url} · {new Date(auditDetail.startedAt).toLocaleString()}</p></div><Button kind="soft" onClick={()=>setSection('audits')}>Back to history</Button></div><div className="metric-grid"><Metric label="Quality score" value={auditDetail.score===null?'—':auditDetail.score+'/100'} note="Only checks actually run contribute" icon={TrendingUp}/><Metric label="Pages scanned" value={auditDetail.pagesScanned} note="Within this audit" icon={Globe2}/><Metric label="Findings" value={auditDetail.issuesCount} note="Recorded findings" icon={AlertCircle}/><Metric label="Release blockers" value={auditDetail.report?.summary?.releaseBlockers ?? '—'} note="Critical findings" icon={ShieldCheck}/></div><section className="panel"><div className="panel-heading"><div><h2>Audit checks</h2><p>Checks marked Not run are not counted as passed.</p></div></div><div className="report-check-grid">{Object.entries(auditDetail.report || {}).filter(([key])=>key!=='summary'&&key!=='source').map(([key,value]:[string,any])=><article className="report-check" key={key}><div><b>{key.replace(/([A-Z])/g,' $1').replace(/^./,x=>x.toUpperCase())}</b><span className={'status-pill '+String(value?.status||'partial').replace('_','-')}>{String(value?.status||'details')}</span></div><small>{value?.reason || value?.note || (typeof value?.count==='number'?value.count+' finding(s)':'Details available in this report.')}</small></article>)}</div></section><section className="panel"><div className="panel-heading"><div><h2>Pages checked</h2><p>Page-level technical details from this run.</p></div></div><div className="report-pages">{auditDetail.pages.map(page=><div className="report-page" key={page.url}><b>{page.title || 'Untitled page'}</b><small>{page.url}</small><span>HTTP {page.statusCode} · {page.wordCount} words · {page.h1Count} H1 · {page.imagesMissingAlt} images missing alt</span></div>)}</div></section><section className="panel"><div className="panel-heading"><div><h2>Findings</h2><p>Recommendations generated by this audit.</p></div></div>{auditDetail.issues.length?<div className="issue-table">{auditDetail.issues.map(item=><div className="issue-row" key={item.id}><span className={'severity-dot '+item.severity.toLowerCase()}/><span className="issue-title"><b>{item.title}</b><small>{item.url}</small><small>{item.recommendation}</small></span><span className={'severity-label '+item.severity.toLowerCase()}>{item.severity}</span></div>)}</div>:<Empty title="No findings in this run" note="No issues were recorded by the checks that ran."/>}</section></>}
        {section==='issues' && <><div className="page-heading"><div><span className="eyebrow">ACTION CENTRE</span><h1>Issues</h1><p>Review, resolve or reopen findings from your audits.</p></div></div><section className="panel">{dashboard.issues.length?<div className="issue-table">{dashboard.issues.map(i=><div className="issue-row" key={i.id}><span className={'severity-dot '+i.severity.toLowerCase()}/><span className="issue-title"><b>{i.title}</b><small>{i.url}</small><small>{i.recommendation}</small></span><span className={'severity-label '+i.severity.toLowerCase()}>{i.severity}</span><select value={i.status} onChange={e=>updateIssue(i.id,e.target.value)}><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option><option value="IGNORED">Ignored</option></select></div>)}</div>:<Empty title="Nothing to fix right now" note="New issues from your audits will be listed here."/>}</section></>}
        {section==='settings' && <><div className="page-heading"><div><span className="eyebrow">PREFERENCES</span><h1>Workspace settings</h1><p>Manage the workspace and plan attached to your ZenVentora account.</p></div></div><section className="panel settings-card"><div><span className="eyebrow">WORKSPACE</span><h2>{dashboard.workspace.name}</h2><p>Plan: {dashboard.workspace.plan==='STANDARD'?'Standard':'Free'}{dashboard.workspace.trialEndsAt?' · Trial ends '+new Date(dashboard.workspace.trialEndsAt).toLocaleDateString():''}</p></div><div className="settings-detail"><span>Signed in as</span><b>{user.email}</b></div><div className="settings-detail"><span>Authentication</span><b>ZenVentora Accounts · Verified session</b></div><a className="text-link" href={ACCOUNT + '/'}>Manage your ZenVentora account <ArrowUpRight size={15}/></a></section><section className="panel settings-card"><div><span className="eyebrow">WEBSITE AUDIT RULES</span><h2>{currentSite?.name || 'Select a website'}</h2><p>These settings apply only to the selected website.</p></div><form className="site-settings-form" onSubmit={saveSiteSettings}><div className="site-settings-grid"><label>Must-in assets<small>URL fragments every page should request.</small><textarea rows={3} value={siteSettings.mustInAssets} onChange={e=>setSiteSettings(v=>({...v,mustInAssets:e.target.value}))}/></label><label>Staging hosts<small>One host or wildcard per line.</small><textarea rows={3} value={siteSettings.stagingHosts} onChange={e=>setSiteSettings(v=>({...v,stagingHosts:e.target.value}))}/></label><label>Translation file patterns<small>File path patterns for release preparation.</small><textarea rows={3} value={siteSettings.translationPatterns} onChange={e=>setSiteSettings(v=>({...v,translationPatterns:e.target.value}))}/></label><label>Product glossary<small>Brand names, acronyms and approved words.</small><textarea rows={3} value={siteSettings.spellGlossary} onChange={e=>setSiteSettings(v=>({...v,spellGlossary:e.target.value}))}/></label><label>Restricted files<small>Shared or vendor files excluded from code recommendations.</small><textarea rows={3} value={siteSettings.restrictedFiles} onChange={e=>setSiteSettings(v=>({...v,restrictedFiles:e.target.value}))}/></label><label>Signup CTA selectors<small>CSS selectors to inspect for signup calls-to-action.</small><textarea rows={3} value={siteSettings.ctaSelectors} onChange={e=>setSiteSettings(v=>({...v,ctaSelectors:e.target.value}))}/></label><label>Pricing page URL fragments<small>One path or URL fragment per line for price extraction.</small><textarea rows={3} value={siteSettings.pricingPages} onChange={e=>setSiteSettings(v=>({...v,pricingPages:e.target.value}))}/></label><label>Pricing currency<small>Optional expected currency code, e.g. INR, USD, EUR.</small><input value={siteSettings.pricingCurrency} onChange={e=>setSiteSettings(v=>({...v,pricingCurrency:e.target.value}))} placeholder="INR"/></label><label>Product sitemap URL<small>Use the product-specific sitemap when available.</small><input type="url" value={siteSettings.sitemapUrl} onChange={e=>setSiteSettings(v=>({...v,sitemapUrl:e.target.value}))} placeholder="https://example.com/product-sitemap.xml"/></label><label>Product folder URL<small>Limit the product crawl to this path or folder URL.</small><input type="url" value={siteSettings.folderUrl} onChange={e=>setSiteSettings(v=>({...v,folderUrl:e.target.value}))} placeholder="https://example.com/product/"/></label></div><Button disabled={settingsBusy || !currentSite}>{settingsBusy?'Saving…':'Save website settings'}</Button></form></section></>}
      </div>
    </main>
  </div>
}