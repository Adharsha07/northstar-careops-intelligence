import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BedDouble, BookOpen,
  Bookmark, Check, ChevronDown, CircleHelp, Clock3, Command, Download,
  FileText, Gauge, HeartPulse, LayoutDashboard, Lightbulb, Minus,
  Search, Send, ShieldCheck, Sparkles, Users, X,
} from 'lucide-react'
import { departments, hospitalSnapshot, operationalSources, recentTrend } from './data/operations'
import type { WorkflowResult } from './engine/result'
import { BriefRequestError, requestBrief, type BriefRequest, type BriefResult } from './briefClient'
import { OperatingTeamsDashboard, StatusTeamDashboard } from './components/TeamDashboards'
import './components/MobileDashboardNav.css'

type IconType = typeof Activity

const navigation: { label: string; icon: IconType }[] = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Operating teams', icon: Users },
  { label: 'Status team', icon: Activity },
  { label: 'Capacity planning', icon: BedDouble },
  { label: 'Compliance', icon: ShieldCheck },
  { label: 'Reports', icon: FileText },
]

const suggestionsByMode = {
  synthetic: [
    'What is the next-day bed occupancy forecast?',
    'Which unit has the lowest scheduled nurse coverage?',
    'What is occupancy in Cardiology?',
  ],
  public: [
    'What is median annual bed utilization in California?',
    'Compare bed utilization in New York and Texas',
    'What is median annual payroll FTE in West Virginia?',
  ],
}

type ReviewerStatus = 'Draft' | 'In review' | 'Reviewed'
type SavedWork = {
  id: string
  kind: 'analysis' | 'brief' | 'recommendation'
  title: string
  question: string
  content: string
  sourceLabel: string
  dataMode: 'synthetic' | 'public'
  reportingPeriod: string
  savedAt: string
  reviewerStatus: ReviewerStatus
  evidence: BriefRequest['evidence']
  model?: string
  reviewQuestion?: BriefResult['reviewQuestion']
}

const SAVED_WORK_KEY = 'northstar-careops-saved-work-v1'

function readSavedWork(): SavedWork[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(SAVED_WORK_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is SavedWork => {
      if (!item || typeof item !== 'object') return false
      const row = item as Partial<SavedWork>
      if (typeof row.id !== 'string' || !row.id || !['analysis', 'brief', 'recommendation'].includes(row.kind ?? '')) return false
      if (typeof row.title !== 'string' || typeof row.question !== 'string' || typeof row.content !== 'string') return false
      if (typeof row.sourceLabel !== 'string' || !['synthetic', 'public'].includes(row.dataMode ?? '')) return false
      if (typeof row.reportingPeriod !== 'string' || typeof row.savedAt !== 'string') return false
      if (!['Draft', 'In review', 'Reviewed'].includes(row.reviewerStatus ?? '') || !Array.isArray(row.evidence)) return false
      const validEvidence = row.evidence.every((citation) => citation && typeof citation.id === 'string' && typeof citation.title === 'string' && typeof citation.value === 'string' && typeof citation.context === 'string' && typeof citation.sourceName === 'string')
      const validReviewQuestion = !row.reviewQuestion || (typeof row.reviewQuestion.text === 'string' && typeof row.reviewQuestion.evidenceId === 'string')
      return validEvidence && validReviewQuestion
    })
  } catch {
    return []
  }
}

type BriefUiState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; result: BriefResult }
  | { status: 'error'; code: string; message: string }
  | { status: 'stale'; message: string }

const weightedOccupancy = Math.round((hospitalSnapshot.totalOccupiedBeds / hospitalSnapshot.totalStaffedBeds) * 100)
const reportingOr = departments.filter((department) => department.orUtilizationPct > 0)
const averageOrUtilization = Math.round(reportingOr.reduce((sum, department) => sum + department.orUtilizationPct, 0) / reportingOr.length)
const lastTrend = recentTrend[recentTrend.length - 1]
const firstTrend = recentTrend[0]
const metricData = [
  { label: 'Bed occupancy', value: `${weightedOccupancy}%`, change: `${lastTrend.occupancy - firstTrend.occupancy >= 0 ? '+' : ''}${lastTrend.occupancy - firstTrend.occupancy} pts`, note: 'over the last 7 days', icon: BedDouble, trend: lastTrend.occupancy >= firstTrend.occupancy ? 'up' : 'down', color: 'blue', series: recentTrend.map((point) => point.occupancy) },
  { label: 'ED median wait', value: `${hospitalSnapshot.medianEdWaitMinutes} min`, change: `${lastTrend.edWait - firstTrend.edWait >= 0 ? '+' : ''}${lastTrend.edWait - firstTrend.edWait} min`, note: 'over the last 7 days', icon: Clock3, trend: lastTrend.edWait >= firstTrend.edWait ? 'up' : 'down', color: 'teal', series: recentTrend.map((point) => point.edWait) },
  { label: 'OR utilization', value: `${averageOrUtilization}%`, change: 'Snapshot', note: 'scheduled across services', icon: Activity, trend: 'neutral', color: 'violet', series: [] },
  { label: 'Staffing coverage', value: `${hospitalSnapshot.nurseCoveragePct}%`, change: 'Snapshot', note: 'scheduled nurse coverage', icon: Users, trend: 'neutral', color: 'amber', series: [] },
]

const units = departments.map((department) => ({
  name: department.name,
  sub: department.id.toUpperCase(),
  occupancy: department.occupancyRate,
  status: department.occupancyRate >= 94 ? 'High pressure' : department.occupancyRate >= 90 ? 'Elevated' : 'Within range',
  tone: department.occupancyRate >= 94 ? 'risk' : department.occupancyRate >= 90 ? 'warn' : 'good',
  wait: department.id === 'emergency' ? `${department.medianEdWaitMinutes} min` : '—',
  beds: `${department.staffedBeds - department.occupiedBeds} unoccupied`,
}))
const highestOccupancyUnit = [...departments].sort((a, b) => b.occupancyRate - a.occupancyRate)[0]
const lowestCoverageUnit = [...departments].sort((a, b) => a.nurseCoveragePct - b.nurseCoveragePct)[0]
const remainingDischarges = hospitalSnapshot.expectedDischarges - hospitalSnapshot.completedDischarges
const operationalSignals = [
  { title: `Highest occupancy: ${highestOccupancyUnit.name}`, detail: `${highestOccupancyUnit.occupancyRate}% of staffed beds occupied`, severity: 'High', tone: 'high', icon: Gauge, question: `Summarize current capacity in ${highestOccupancyUnit.name}` },
  { title: 'Expected discharges remaining', detail: `${remainingDischarges} expected today; ${hospitalSnapshot.completedDischarges} completed`, severity: 'Review', tone: 'medium', icon: Clock3, question: 'What do expected and completed discharges suggest about hospital flow?' },
  { title: `Lowest scheduled coverage: ${lowestCoverageUnit.name}`, detail: `${lowestCoverageUnit.nurseCoveragePct}% scheduled nurse coverage`, severity: 'Review', tone: 'medium', icon: Users, question: `Review scheduled coverage for ${lowestCoverageUnit.name}` },
]

function App() {
  const [activeNav, setActiveNav] = useState('Overview')
  const [question, setQuestion] = useState('')
  const [analysis, setAnalysis] = useState<WorkflowResult | null>(null)
  const [running, setRunning] = useState(false)
  const [showSources, setShowSources] = useState(false)
  const [notice, setNotice] = useState('')
  const [dataMode, setDataMode] = useState<'synthetic' | 'public'>('synthetic')
  const [overview, setOverview] = useState<WorkflowResult | null>(null)
  const [briefState, setBriefState] = useState<BriefUiState>({ status: 'idle' })
  const [savedWork, setSavedWork] = useState<SavedWork[]>(readSavedWork)
  const analysisRunRef = useRef(0)
  const briefRequestRef = useRef(0)
  const briefControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    import('./engine/workflow').then(({ runWorkflow }) => runWorkflow('Give me an overview of today’s hospital operations')).then(setOverview).catch(() => undefined)
  }, [])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        document.getElementById('ask-input')?.focus()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  function invalidateBrief(message?: string) {
    briefRequestRef.current += 1
    briefControllerRef.current?.abort()
    briefControllerRef.current = null
    if (message) setBriefState({ status: 'stale', message })
    else setBriefState({ status: 'idle' })
  }

  function changeDataMode(mode: 'synthetic' | 'public') {
    if (mode === dataMode) return
    analysisRunRef.current += 1
    invalidateBrief()
    setRunning(false)
    setAnalysis(null)
    setShowSources(false)
    setDataMode(mode)
  }

  async function runAnalysis(value = question, mode: 'synthetic' | 'public' = dataMode) {
    const normalized = value.trim()
    if (!normalized) return
    const requestId = ++analysisRunRef.current
    invalidateBrief()
    if (mode !== dataMode) setDataMode(mode)
    setQuestion(value)
    setRunning(true)
    setAnalysis(null)
    setShowSources(false)
    try {
      const result = mode === 'public'
        ? await import('./engine/public-benchmarks').then(({ runPublicWorkflow }) => runPublicWorkflow(normalized))
        : await import('./engine/workflow').then(({ runWorkflow }) => runWorkflow(normalized))
      if (requestId === analysisRunRef.current) setAnalysis(result)
    } catch {
      if (requestId === analysisRunRef.current) notify('Analysis could not be completed. Please try again.')
    } finally {
      if (requestId === analysisRunRef.current) setRunning(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    runAnalysis()
  }

  function notify(message: string) {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 2600)
  }

  function evidenceInput(result: WorkflowResult, onlyIds?: string[]): BriefRequest['evidence'] {
    return result.evidence.filter((item) => !onlyIds || onlyIds.includes(item.id)).map((item) => ({
      id: item.id,
      title: item.title,
      value: item.value,
      context: item.context,
      sourceName: item.sourceName ?? operationalSources.find((source) => source.id === item.sourceId)?.name ?? result.sourceLabel,
      ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      ...(item.reportingPeriod ? { reportingPeriod: item.reportingPeriod } : {}),
    }))
  }

  async function draftAiBrief() {
    if (!analysis || analysis.evidence.length === 0 || (analysis.status ?? 'answered') !== 'answered' || question.trim() !== analysis.question || dataMode !== analysis.dataMode) return
    const currentAnalysis = analysis
    const currentQuestion = question.trim()
    const currentMode = dataMode
    const requestId = ++briefRequestRef.current
    briefControllerRef.current?.abort()
    const controller = new AbortController()
    briefControllerRef.current = controller
    setBriefState({ status: 'loading' })
    try {
      const result = await requestBrief({
        question: currentAnalysis.question,
        sourceLabel: currentAnalysis.sourceLabel,
        reportingPeriod: currentAnalysis.reportingPeriod,
        evidence: evidenceInput(currentAnalysis),
        recommendations: currentAnalysis.recommendations.map(({ id, title }) => ({ id, title })),
      }, controller.signal)
      if (requestId !== briefRequestRef.current || dataMode !== currentMode || question.trim() !== currentQuestion) return
      setBriefState({ status: 'ready', result })
    } catch (error) {
      if (controller.signal.aborted || requestId !== briefRequestRef.current || dataMode !== currentMode || question.trim() !== currentQuestion) return
      if (error instanceof BriefRequestError) setBriefState({ status: 'error', code: error.code, message: error.message })
      else setBriefState({ status: 'error', code: 'BRIEF_ERROR', message: 'The AI brief could not be created. Deterministic analysis remains available.' })
    }
  }

  function storeSavedWork(item: Omit<SavedWork, 'savedAt' | 'reviewerStatus'>) {
    const existing = savedWork.find((saved) => saved.id === item.id)
    const nextItem: SavedWork = { ...item, savedAt: new Date().toISOString(), reviewerStatus: existing?.reviewerStatus ?? 'Draft' }
    const next = [nextItem, ...savedWork.filter((saved) => saved.id !== item.id)].slice(0, 40)
    try {
      window.localStorage.setItem(SAVED_WORK_KEY, JSON.stringify(next))
      setSavedWork(next)
      notify('Saved in this browser only.')
    } catch {
      notify('Browser storage is unavailable. This item was not saved.')
    }
  }

  function saveAnalysis() {
    if (!analysis || (analysis.status ?? 'answered') !== 'answered') return
    storeSavedWork({
      id: `${analysis.id}-analysis`, kind: 'analysis', title: 'Operations analysis', question: analysis.question,
      content: analysis.answer, sourceLabel: analysis.sourceLabel, dataMode: analysis.dataMode,
      reportingPeriod: analysis.reportingPeriod, evidence: evidenceInput(analysis),
    })
  }

  function saveRecommendation(recommendationId: string) {
    if (!analysis || (analysis.status ?? 'answered') !== 'answered') return
    const recommendation = analysis.recommendations.find((item) => item.id === recommendationId)
    if (!recommendation) return
    storeSavedWork({
      id: `${analysis.id}-${recommendation.id}`, kind: 'recommendation', title: recommendation.title,
      question: analysis.question, content: recommendation.rationale, sourceLabel: analysis.sourceLabel,
      dataMode: analysis.dataMode, reportingPeriod: analysis.reportingPeriod,
      evidence: evidenceInput(analysis, recommendation.evidenceIds),
    })
  }

  function saveAiBrief(result: BriefResult) {
    if (!analysis) return
    storeSavedWork({
      id: `${analysis.id}-brief`, kind: 'brief', title: 'AI-assisted draft brief', question: analysis.question,
      content: result.briefing, sourceLabel: analysis.sourceLabel, dataMode: analysis.dataMode,
      reportingPeriod: analysis.reportingPeriod, evidence: result.evidence, model: result.model,
      reviewQuestion: result.reviewQuestion,
    })
  }

  function updateReviewerStatus(id: string, reviewerStatus: ReviewerStatus) {
    const next = savedWork.map((item) => item.id === id ? { ...item, reviewerStatus } : item)
    try { window.localStorage.setItem(SAVED_WORK_KEY, JSON.stringify(next)); setSavedWork(next); notify('Browser-only reviewer status updated.') } catch { notify('Could not update browser-only review status.') }
  }

  function removeSavedWork(id: string) {
    const next = savedWork.filter((item) => item.id !== id)
    try { window.localStorage.setItem(SAVED_WORK_KEY, JSON.stringify(next)); setSavedWork(next); notify('Saved item removed from this browser.') } catch { notify('Could not update browser-only saved work.') }
  }

  function clearSavedWork() {
    try { window.localStorage.removeItem(SAVED_WORK_KEY); setSavedWork([]); notify('Browser-only saved work cleared.') } catch { notify('Could not clear browser storage.') }
  }

  function exportReport() {
    const result = analysis ?? (dataMode === 'synthetic' ? overview : null)
    const lines = [
      '# Northstar CareOps Intelligence report',
      '',
      `Generated: ${new Date().toLocaleString()}`,
      `Data source: ${result?.sourceLabel ?? (dataMode === 'public' ? 'CMS public data' : 'Synthetic demo snapshot')}`,
      `Reporting period: ${result?.reportingPeriod || (dataMode === 'public' ? 'No public query has been run' : hospitalSnapshot.asOf)}`,
      '',
    ]
    if (result) {
      lines.push(`## ${result.status === 'answered' ? 'Question' : 'Workflow status'}`, '', result.question, '', '## Deterministic finding', '', result.answer, '')
      if (result.recommendations.length) lines.push('## Draft operational review prompts (human review required)', '', ...result.recommendations.map((item) => `- **${item.title}** (${item.priority}; ${item.owner}): ${item.rationale}`), '')
      lines.push('## Evidence', '', ...result.evidence.map((item) => {
        const source = item.sourceName ?? operationalSources.find((entry) => entry.id === item.sourceId)?.name ?? item.sourceId
        return `- **${item.title}: ${item.value}** — ${item.context} Source: ${source}${item.sourceUrl ? ` (${item.sourceUrl})` : ''}. Period: ${item.reportingPeriod ?? result.reportingPeriod}.`
      }), '', '## Workflow', '', ...result.steps.map((step) => `- ${step.agent} (${step.status}): ${step.detail}`), '', '## Caveats', '', ...result.caveats.map((item) => `- ${item}`), '')
      if (briefState.status === 'ready' && result.id === analysis?.id) {
        lines.push('## Opt-in AI-assisted draft for review', '', `Provider/model: ${briefState.result.provider} / ${briefState.result.model}`, '', briefState.result.briefing, '', `Suggested review question: ${briefState.result.reviewQuestion.text}`, `Question evidence: ${briefState.result.reviewQuestion.evidenceId}`, `Question provenance: ${briefState.result.reviewQuestion.method ?? 'Model-selected evidence with a server-validated template'}`, '', 'Sources selected for the brief:', ...briefState.result.evidence.map((item) => `- [${item.id}] ${item.title} — ${item.sourceName}${item.reportingPeriod ? `, ${item.reportingPeriod}` : ''}${item.sourceUrl ? ` (${item.sourceUrl})` : ''}`), '', 'This brief is an unreviewed draft.', '')
      }
    } else if (dataMode === 'public') {
      lines.push('## No public benchmark query yet', '', 'Run a question in Public CMS data mode before exporting a public-data report. No synthetic operational result was substituted.', '')
    } else {
      lines.push('## Synthetic operational snapshot', '', `Occupancy: ${weightedOccupancy}%`, `ED median wait: ${hospitalSnapshot.medianEdWaitMinutes} minutes`, `Scheduled nurse coverage: ${hospitalSnapshot.nurseCoveragePct}%`, `Scheduled OR utilization average: ${averageOrUtilization}%`, '', 'This dashboard snapshot uses synthetic aggregate data.', '')
    }
    lines.push('For operational decision support. Validate recommendations with local policy and authorized human reviewers.')
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `northstar-careops-${new Date().toISOString().slice(0, 10)}.md`
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    notify('Markdown report downloaded.')
  }

  function navigate(label: string) {
    setActiveNav(label)
    if (label === 'Reports') { exportReport(); return }
    if (label === 'Operating teams' || label === 'Status team') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const target = label === 'Saved work' ? 'saved-work' : label === 'Capacity planning' ? 'capacity-outlook' : label === 'Compliance' ? 'review-guidance' : 'page-top'
    window.requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  function focusQuestionComposer() {
    setActiveNav('Overview')
    window.requestAnimationFrame(() => {
      document.getElementById('ask-input')?.focus()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    })
  }

  function askFromTeam(questionText: string) {
    setActiveNav('Overview')
    void runAnalysis(questionText, 'synthetic')
  }

  function openSavedWork() {
    setActiveNav('Overview')
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      document.getElementById('saved-work')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }))
  }

  const forecastPoint = overview?.forecast[1]
  const canDraftBrief = Boolean(analysis && analysis.evidence.length > 0 && (analysis.status ?? 'answered') === 'answered' && question.trim() === analysis.question && dataMode === analysis.dataMode)
  const analysisIsAnswered = Boolean(analysis && (analysis.status ?? 'answered') === 'answered')
  const capacityValues = [...recentTrend.map((point) => point.occupancy), forecastPoint?.occupancy ?? lastTrend.occupancy]
  const chartY = (value: number) => 132 - ((value - 40) / 60) * 122
  const chartPath = recentTrend.map((point, index) => `${index === 0 ? 'M' : 'L'}${(index / (recentTrend.length - 1)) * (6 / 7 * 640)},${chartY(point.occupancy)}`).join(' ')
  const confidenceRange = forecastPoint?.lowerBound !== undefined && forecastPoint.upperBound !== undefined
    ? { y1: chartY(forecastPoint.upperBound), y2: chartY(forecastPoint.lowerBound) }
    : null

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark"><HeartPulse size={19} strokeWidth={2.5} /></div>
          <div><div className="brand-name">northstar</div><div className="brand-sub">CAREOPS INTELLIGENCE</div></div>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-icon">NH</div>
          <span className="workspace-copy"><strong>Northstar Health</strong><small>Enterprise workspace</small></span>
        </div>

        <div className="nav-label">TEAM DASHBOARDS</div>
        <nav className="primary-nav" aria-label="Team dashboards">
          {navigation.slice(0, 3).map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${activeNav === label ? 'active' : ''}`} onClick={() => navigate(label)}><Icon size={17} /><span>{label}</span></button>)}
        </nav>

        <div className="nav-label second-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Workspace tools">
          {navigation.slice(3).map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${activeNav === label ? 'active' : ''}`} onClick={() => navigate(label)}><Icon size={17} /><span>{label}</span></button>)}
        </nav>

        <div className="nav-label second-label">YOUR WORK</div>
        <nav className="primary-nav" aria-label="Your work">
          <button className={`nav-item ${activeNav === 'Saved work' ? 'active' : ''}`} onClick={() => navigate('Saved work')}><BookOpen size={17} /><span>Saved analyses &amp; drafts</span></button>
        </nav>

        <div className="sidebar-spacer" />
        <div className="side-help-card">
          <div className="help-icon"><CircleHelp size={17} /></div>
          <strong>Need a hand?</strong>
          <p>Explore the platform guide and learn how insights are generated.</p>
          <button onClick={() => navigate('Compliance')}>Review guidance <ArrowRight size={13} /></button>
        </div>
        <div className="profile-row">
          <div className="avatar">SP</div><div className="profile-copy"><strong>Dr. Samira Patel</strong><small>Operations administrator</small></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark"><HeartPulse size={18} /></div><b>northstar</b></div>
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <div className="environment-pill"><span className="status-dot" /> Local demo</div>
            <button className="icon-button search-button" aria-label="Focus question input" onClick={focusQuestionComposer}><Search size={17} /><span>Ask</span><kbd>⌘ K</kbd></button>
            <div className="top-avatar">SP</div>
          </div>
        </header>

        <nav className="mobile-dashboard-nav" aria-label="Team dashboards">
          {navigation.slice(0, 3).map(({ label, icon: Icon }) => <button key={label} type="button" className={`mobile-dashboard-nav__item ${activeNav === label ? 'active' : ''}`} aria-current={activeNav === label ? 'page' : undefined} onClick={() => navigate(label)}><Icon size={15} /><span>{label}</span></button>)}
        </nav>

        <div className="page-content">
          {activeNav === 'Operating teams' ? <OperatingTeamsDashboard onAsk={askFromTeam} /> : activeNav === 'Status team' ? <StatusTeamDashboard analysis={analysis} running={running} briefStatus={briefState.status} dataMode={dataMode} savedWork={savedWork} onOpenSavedWork={openSavedWork} /> : <>
          <div id="page-top" className="demo-banner"><Sparkles size={14} /><span><strong>Interactive demo</strong> · Dashboard snapshot uses synthetic aggregate data. Query source: {dataMode === 'synthetic' ? 'synthetic demo' : 'public CMS annual provider benchmarks; not live operations'}.</span><button onClick={() => navigate('Compliance')}>About this demo <ArrowRight size={13} /></button></div>

          <div className="page-heading">
            <div><div className="eyebrow">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase()} <span className="heading-dot">•</span> {hospitalSnapshot.asOf}</div><h1>Good morning, Samira <span className="wave">✳</span></h1><p>{dataMode === 'synthetic' ? 'Here’s your synthetic operational snapshot for Northstar Health.' : 'Ask questions of annual public CMS benchmarks. The dashboard snapshot remains synthetic.'}</p></div>
            <div className="heading-actions"><button className="button button-secondary" onClick={exportReport}><Download size={15} /> Export report</button><button className="button button-primary" onClick={focusQuestionComposer}><Sparkles size={15} /> Ask Northstar</button></div>
          </div>

          <section className="metric-grid" aria-label="Key operational metrics">
            {metricData.map(({ label, value, change, note, icon: Icon, trend, color, series }) => <article className="metric-card" key={label}>
              <div className="metric-top"><div className={`metric-icon ${color}`}><Icon size={17} /></div><span className="metric-snapshot-label">Synthetic</span></div>
              <div className="metric-label">{label}</div><div className="metric-value">{value}</div>
              <div className="metric-bottom"><span className={`metric-change ${trend}`}><span className="change-icon">{trend === 'up' ? <ArrowUpRight size={13} /> : trend === 'down' ? <ArrowDownRight size={13} /> : null}</span>{change}</span><span className="metric-note">{note}</span><div className={`sparkline ${color}`}>{series.map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div>
            </article>)}
          </section>

          <section className="ask-card">
            <div className="ask-heading"><div className="ask-spark"><Sparkles size={17} /></div><div><h2>What would you like to understand?</h2><p>{dataMode === 'synthetic' ? 'Ask about aggregate operational metrics and transparent trend estimates.' : 'Ask about annual public hospital benchmarks; these are not live operations data.'}</p></div><div className="query-controls"><label htmlFor="data-mode">Data source</label><select id="data-mode" value={dataMode} onChange={(event) => changeDataMode(event.target.value as 'synthetic' | 'public')}><option value="synthetic">Synthetic demo</option><option value="public">Public CMS data</option></select><div className="powered-by"><span className="powered-dot" /> Multi-agent analysis</div></div></div>
            <form className="ask-form" onSubmit={handleSubmit}><textarea id="ask-input" value={question} onChange={(event) => { const nextQuestion = event.target.value; setQuestion(nextQuestion); if (briefState.status !== 'idle' && analysis && nextQuestion.trim() !== analysis.question) invalidateBrief('Question changed. Run the analysis again before drafting a brief.') }} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); runAnalysis() } }} placeholder={dataMode === 'synthetic' ? 'Ask about occupancy, staffing coverage, patient flow, or OR utilization…' : 'Ask about annual CMS bed use, workforce, or financial benchmarks…'} rows={1} aria-label="Ask a healthcare operations question" /><button className="send-button" type="submit" disabled={!question.trim() || running} aria-label="Run analysis">{running ? <span className="mini-spinner" /> : <Send size={17} />}</button></form>
            <div className="ask-footer"><span><Command size={12} /> Enter to run <span className="keyboard-divider">·</span> Shift + Enter for a new line</span><div className="suggestions"><span>Try:</span>{suggestionsByMode[dataMode].map((item) => <button key={item} onClick={() => void runAnalysis(item)}>{item}</button>)}</div></div>
          </section>

          {running && <section className="analysis-running"><div className="running-spinner"><Sparkles size={17} /></div><div className="running-copy"><strong>Coordinating your analysis</strong><span>Northstar is gathering operational context and checking supporting evidence…</span></div><div className="running-agents"><span>Planner</span><span>Data analyst</span><span>Evidence review</span></div></section>}

          {analysis && !running && <section className={`analysis-result ${analysis.status !== 'answered' ? 'result-status-panel' : ''}`}>
            <div className="result-header"><div className="result-title"><div className="result-icon"><Sparkles size={16} /></div><div><strong>{analysis.status === 'unavailable' ? 'Source unavailable' : analysis.status === 'unsupported' ? 'Outside this workflow’s scope' : 'Analysis ready'}</strong><span>{analysis.steps.filter((step) => step.status === 'complete').length} steps complete · {analysis.sourceLabel} · {analysis.reportingPeriod}</span></div></div><div className="result-actions">{analysisIsAnswered && <button className="button button-secondary compact-button" onClick={saveAnalysis}><Bookmark size={13} /> Save analysis</button>}<button className="icon-button" onClick={() => { invalidateBrief(); setAnalysis(null) }} aria-label="Dismiss analysis"><X size={17} /></button></div></div>
            <div className="result-question">“{analysis.question}” <span className="result-source">{analysis.dataMode === 'public' ? 'Public data' : 'Synthetic demo'}</span></div>
            <div className={`result-summary ${analysisIsAnswered ? '' : 'status-summary'}`}><span className="result-kicker">{analysisIsAnswered ? `DETERMINISTIC FINDING · ${analysis.intent.replace('-', ' ').toUpperCase()}` : 'WORKFLOW STATUS'}</span><p>{analysis.answer}</p>{analysisIsAnswered && <div className="result-evidence"><span><Check size={13} /> {analysis.evidence.length} aggregate evidence points checked</span><span><Check size={13} /> {analysis.steps.filter((step) => step.status === 'complete').length} workflow steps completed</span></div>}</div>
            <div className="workflow-steps">{analysis.steps.map((step, index) => <div className={`workflow-step ${step.status === 'complete' ? 'complete' : 'skipped'}`} key={step.id}><span className="workflow-step-index">{step.status === 'complete' ? <Check size={11} /> : <Minus size={11} />}</span><span><strong>{step.agent} <small className="step-status">{step.status === 'complete' ? 'Complete' : 'Skipped'}</small></strong><small>{step.detail}</small></span>{index < analysis.steps.length - 1 && <i />}</div>)}</div>
            {analysisIsAnswered && analysis.recommendations.length > 0 && <><div className="recommendation-heading"><div><Lightbulb size={15} /><strong>Operational review prompts</strong></div><span>Draft · human review required</span></div>
              <div className="recommendation-list">{analysis.recommendations.map((recommendation) => <div className="recommendation-card" key={recommendation.id}><div className="recommendation-top"><strong>{recommendation.title}</strong><span className={`priority-chip ${recommendation.priority.toLowerCase()}`}>{recommendation.priority}</span></div><p>{recommendation.rationale}</p><div className="recommendation-meta"><span>Suggested owner: {recommendation.owner}</span><span>{recommendation.expectedImpact}</span><button onClick={() => saveRecommendation(recommendation.id)}>Save review draft <Bookmark size={12} /></button></div></div>)}</div></>}
            {analysisIsAnswered && <section className="ai-brief-panel" aria-label="Optional AI brief"><div className="ai-brief-heading"><div><Sparkles size={15} /><strong>Optional AI-assisted brief</strong><span>Uses only cited evidence above · does not replace the deterministic finding</span></div><button className="button button-primary compact-button" disabled={!canDraftBrief || briefState.status === 'loading'} onClick={() => void draftAiBrief()}>{briefState.status === 'loading' ? <span className="mini-spinner" /> : <Sparkles size={13} />}{briefState.status === 'loading' ? 'Drafting…' : briefState.status === 'error' ? 'Retry brief' : 'Draft AI brief'}</button></div>
              {!canDraftBrief && <p className="brief-status muted">{analysis.evidence.length === 0 ? 'No evidence is available, so an AI brief is disabled.' : 'Run the current question again after changing the prompt or source to draft a brief.'}</p>}
              {briefState.status === 'stale' && <p className="brief-status muted">{briefState.message}</p>}
              {briefState.status === 'loading' && <p className="brief-status"><span className="mini-spinner" /> Asking the local model to rank cited evidence. The deterministic result remains available.</p>}
              {briefState.status === 'error' && <div className="brief-error"><div><strong>AI brief unavailable</strong><span>{briefState.code}</span></div><p>{briefState.message}</p><button className="text-action" disabled={!canDraftBrief} onClick={() => void draftAiBrief()}>Retry <ArrowRight size={13} /></button></div>}
              {briefState.status === 'ready' && <div className="brief-result"><div className="brief-model"><span className="brief-model-dot" />{briefState.result.provider} · {briefState.result.model}<span>Draft for human review</span></div><p>{briefState.result.briefing}</p><div className="review-question"><span className="result-kicker">SUGGESTED REVIEW QUESTION</span><strong>{briefState.result.reviewQuestion.text}</strong><small>Grounded in evidence: {briefState.result.reviewQuestion.evidenceId}{briefState.result.reviewQuestion.method ? ` · ${briefState.result.reviewQuestion.method}` : ''}</small></div><div className="brief-citations"><strong>Selected citations</strong>{briefState.result.evidence.map((item) => <div key={item.id}><span className="citation-id">[{item.id}]</span><span><b>{item.title}: {item.value}</b><small>{item.sourceName}{item.reportingPeriod ? ` · ${item.reportingPeriod}` : ''}</small></span>{item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer">Source</a>}</div>)}</div>{briefState.result.recommendations.length > 0 && <div className="brief-selected-prompts"><strong>Selected operational prompts</strong>{briefState.result.recommendations.map((item) => <span key={item.id}><Check size={11} /> {item.title}</span>)}</div>}<button className="button button-secondary compact-button save-brief-button" onClick={() => saveAiBrief(briefState.result)}><Bookmark size={13} /> Save brief draft</button></div>}
            </section>}
            <button className="sources-toggle" onClick={() => setShowSources(!showSources)}><FileText size={14} /> Evidence &amp; sources <span className="source-count">{analysis.evidence.length}</span><ChevronDown className={showSources ? 'rotated' : ''} size={15} /></button>
            {showSources && <div className="source-list">{analysis.evidence.map((item) => { const source = operationalSources.find((entry) => entry.id === item.sourceId); return <div key={item.id}><span className="source-file"><FileText size={14} /></span><span><strong>{item.title}: {item.value}</strong><small>{item.context} · {item.sourceName ?? source?.name ?? item.sourceId} · {item.reportingPeriod ?? `Updated ${item.refreshedAt}`}</small></span>{item.sourceUrl ? <a className="source-match source-link" href={item.sourceUrl} target="_blank" rel="noreferrer">Open source</a> : <span className="source-match">Aggregate</span>}</div> })}</div>}
            <div className="analysis-caveats">{analysis.caveats.map((caveat) => <span key={caveat}><ShieldCheck size={12} /> {caveat}</span>)}</div>
+          </section>}

          <div className="lower-grid">
            <section className="panel capacity-panel" id="capacity-outlook">
              <div className="panel-heading"><div><h2>Capacity outlook</h2><p>Seven-day aggregate trend · {hospitalSnapshot.asOf}</p></div><span className="select-button">Current snapshot</span></div>
              <div className="capacity-summary"><div><span>Organization-wide</span><strong>{weightedOccupancy}%</strong></div><div className="capacity-range"><span>Reference band</span><strong>75–85%*</strong></div><div className="capacity-forecast"><span>Next-period estimate</span><strong>{overview?.forecast[1] ? `${overview.forecast[1].occupancy}%` : "Loading"} <small>{overview?.forecast[1]?.direction ?? ""}</small></strong></div></div>
              <div className="chart-wrap"><div className="chart-axis"><span>100%</span><span>80%</span><span>60%</span><span>40%</span></div><div className="chart-area"><div className="chart-gridline g1"/><div className="chart-gridline g2"/><div className="chart-gridline g3"/><div className="target-band"/><svg viewBox="0 0 640 142" preserveAspectRatio="none" role="img" aria-label="Seven-day occupancy trend and next-period estimate"><defs><linearGradient id="fillBlue" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#5479e9" stopOpacity=".18"/><stop offset="100%" stopColor="#5479e9" stopOpacity="0"/></linearGradient></defs><path d={`${chartPath} L640,142 L0,142 Z`} fill="url(#fillBlue)"/><path d={chartPath} fill="none" stroke="#5479e9" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/><path d={`M${(6 / 7) * 640},${chartY(lastTrend.occupancy)} L640,${chartY(capacityValues[7])}`} fill="none" stroke="#5479e9" strokeWidth="2.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke"/><circle cx={640} cy={chartY(capacityValues[7])} r="4.5" fill="#fff" stroke="#5479e9" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>{confidenceRange && <line x1="634" x2="634" y1={confidenceRange.y1} y2={confidenceRange.y2} stroke="#7b91df" strokeWidth="5" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>}</svg><div className="chart-now">TODAY</div><div className="chart-hours">{recentTrend.map((point) => <span key={point.label}>{point.label}</span>)}<span>Next</span></div></div></div>
              <div className="chart-legend"><span><i className="legend-current"/> Observed</span><span><i className="legend-forecast"/> One-step estimate</span><span><i className="legend-target"/> Illustrative reference band</span></div><div className="forecast-note">*Reference band is illustrative. Forecast uses a simple aggregate trend, includes uncertainty, and is not a validated capacity plan.</div>
            </section>

            <section className="panel signals-panel" id="operational-signals">
              <div className="panel-heading"><div><h2>Operational signals</h2><p>Aggregate conditions drawn from the synthetic snapshot</p></div></div>
              <div className="signal-list">{operationalSignals.map((signal) => { const SignalIcon = signal.icon; return <button className="signal-item" key={signal.title} onClick={() => void runAnalysis(signal.question, 'synthetic')}><span className={`signal-icon ${signal.tone === 'high' ? 'red' : 'orange'}`}><SignalIcon size={15} /></span><span className="signal-copy"><strong>{signal.title}</strong><small>{signal.detail}</small></span><span className={`signal-severity ${signal.tone}`}>{signal.severity}</span><ArrowRight size={14} className="signal-arrow" /></button> })}</div>
              <div className="signal-footnote">Review signals with current unit context and local operating policy.</div>
            </section>
          </div>

          <section className="panel unit-panel">
            <div className="panel-heading"><div><h2>Unit status</h2><p>Snapshot across key care areas</p></div></div>
            <div className="unit-table-wrap"><table className="unit-table"><thead><tr><th>CARE AREA</th><th>OCCUPANCY</th><th>STATUS</th><th>ED WAIT</th><th>UNOCCUPIED STAFFED BEDS</th><th></th></tr></thead><tbody>{units.map((unit) => <tr key={unit.name}><td><div className="unit-name"><span className="unit-abbr">{unit.sub === 'MED-SURG' ? 'M' : unit.sub === 'W&C' ? 'W' : unit.sub.slice(0, 1)}</span><span><strong>{unit.name}</strong><small>{unit.sub}</small></span></div></td><td><div className="occupancy-cell"><strong>{unit.occupancy}%</strong><div className="occupancy-track"><i className={unit.tone} style={{ width: `${unit.occupancy}%` }} /></div></div></td><td><span className={`status-chip ${unit.tone}`}><i />{unit.status}</span></td><td>{unit.wait}</td><td>{unit.beds}</td><td><button className="icon-button row-more" aria-label={`More about ${unit.name}`} onClick={() => void runAnalysis(`Give me an operational summary of ${unit.name}`, 'synthetic')}><ArrowRight size={15} /></button></td></tr>)}</tbody></table></div>
          </section>

          <section className="panel saved-work-panel" id="saved-work">
            <div className="panel-heading"><div><h2>Saved analyses &amp; drafts</h2><p>Stored in this browser only · no account sync or server persistence</p></div><button className="clear-saved" disabled={savedWork.length === 0} onClick={clearSavedWork}>Clear local saved work</button></div>
            {savedWork.length === 0 ? <div className="empty-saved"><Bookmark size={17} /><span>Nothing saved yet. Save a deterministic analysis, an AI brief, or an operational review prompt to keep it here.</span></div> : <div className="saved-list">{savedWork.map((item) => <article className="saved-item" key={item.id}><div className="saved-item-main"><div className={`saved-kind ${item.kind}`}>{item.kind === 'brief' ? <Sparkles size={13} /> : item.kind === 'recommendation' ? <Lightbulb size={13} /> : <FileText size={13} />}</div><div className="saved-item-content"><div className="saved-title-row"><strong>{item.title}</strong><span className="saved-source">{item.sourceLabel} · {item.reportingPeriod}</span></div><p>{item.question}</p><div className="saved-excerpt">{item.content}</div>{item.reviewQuestion && <div className="saved-review-question"><strong>Suggested review question</strong><span>{item.reviewQuestion.text}</span><small>Evidence: {item.reviewQuestion.evidenceId}{item.reviewQuestion.method ? ` · ${item.reviewQuestion.method}` : ''}</small></div>}{item.model && <small className="saved-model">AI draft · {item.model}</small>}<div className="saved-citations">{item.evidence.map((citation) => <span key={citation.id}>[{citation.id}] {citation.title}: {citation.value}{citation.sourceUrl && <> · <a href={citation.sourceUrl} target="_blank" rel="noreferrer">source</a></>}</span>)}</div></div></div><div className="saved-item-actions"><label>Reviewer status <select value={item.reviewerStatus} onChange={(event) => updateReviewerStatus(item.id, event.target.value as ReviewerStatus)}><option>Draft</option><option>In review</option><option>Reviewed</option></select></label><small>Saved {new Date(item.savedAt).toLocaleString()}</small><button className="remove-saved" aria-label={`Remove ${item.title}`} onClick={() => removeSavedWork(item.id)}>Remove</button></div></article>)}</div>}
          </section>

          <footer className="page-footer" id="review-guidance"><span><ShieldCheck size={13} /> AI briefs and operational prompts are drafts. Review cited evidence, source period, and local policy before use.</span><span>Demo data · Saved work stays in this browser</span></footer>
          </>}
        </div>
      </main>
      {notice && <div className="toast"><Check size={15} />{notice}</div>}
    </div>
  )
}

export default App
