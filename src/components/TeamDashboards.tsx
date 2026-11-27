import {
  Activity, ArrowRight, BedDouble, Check, Clock3, FileText, Gauge,
  HeartPulse, Lightbulb, Minus, ShieldCheck, Sparkles, Users,
} from 'lucide-react'
import { departments, hospitalSnapshot } from '../data/operations'
import type { WorkflowResult } from '../engine/result'
import './TeamDashboards.css'

type ReviewerStatus = 'Draft' | 'In review' | 'Reviewed'
type BriefStatus = 'idle' | 'loading' | 'ready' | 'error' | 'stale'

export type TeamDashboardSavedItem = {
  id: string
  title: string
  kind: 'analysis' | 'brief' | 'recommendation'
  reviewerStatus: ReviewerStatus
}

type OperatingTeamsDashboardProps = {
  onAsk: (question: string) => void
}

type StatusTeamDashboardProps = {
  analysis: WorkflowResult | null
  running: boolean
  briefStatus: BriefStatus
  dataMode: 'synthetic' | 'public'
  savedWork: TeamDashboardSavedItem[]
  onOpenSavedWork: () => void
}

const weightedOccupancy = Math.round(hospitalSnapshot.totalOccupiedBeds / hospitalSnapshot.totalStaffedBeds * 100)
const lowestCoverageUnit = [...departments].sort((a, b) => a.nurseCoveragePct - b.nurseCoveragePct)[0]
const highestOccupancyUnit = [...departments].sort((a, b) => b.occupancyRate - a.occupancyRate)[0]
const perioperativeUnits = departments.filter((unit) => unit.orUtilizationPct > 0)
const averageOrUtilization = Math.round(perioperativeUnits.reduce((sum, unit) => sum + unit.orUtilizationPct, 0) / perioperativeUnits.length)
const highestOrUnit = [...perioperativeUnits].sort((a, b) => b.orUtilizationPct - a.orUtilizationPct)[0]
const remainingDischarges = Math.max(0, hospitalSnapshot.expectedDischarges - hospitalSnapshot.completedDischarges)
const availableStaffedBeds = hospitalSnapshot.totalStaffedBeds - hospitalSnapshot.totalOccupiedBeds

const operatingTeams = [
  {
    id: 'bed-management',
    title: 'Bed management',
    remit: 'Capacity coordination',
    icon: BedDouble,
    tone: highestOccupancyUnit.occupancyRate >= 94 ? 'high' : 'review',
    status: highestOccupancyUnit.occupancyRate >= 94 ? 'High pressure' : 'Review',
    signal: `${highestOccupancyUnit.name} · ${highestOccupancyUnit.occupancyRate}% occupied`,
    detail: `${availableStaffedBeds} staffed beds are unoccupied across the synthetic snapshot. Confirm current deployable capacity with unit teams.`,
    owner: 'Bed management lead',
    prompt: 'Summarize current capacity and occupancy across the hospital',
  },
  {
    id: 'ed-flow',
    title: 'ED flow',
    remit: 'Emergency department coordination',
    icon: Clock3,
    tone: hospitalSnapshot.medianEdWaitMinutes >= 50 || hospitalSnapshot.totalEdBoarders >= 15 ? 'high' : 'review',
    status: hospitalSnapshot.medianEdWaitMinutes >= 50 || hospitalSnapshot.totalEdBoarders >= 15 ? 'Review' : 'Within range',
    signal: `${hospitalSnapshot.totalEdBoarders} boarders · ${hospitalSnapshot.medianEdWaitMinutes}-minute median wait`,
    detail: `${remainingDischarges} of today's expected discharges remain in the demo snapshot. Reconcile flow context with inpatient teams.`,
    owner: 'Emergency operations lead',
    prompt: 'What do ED boarders and median wait suggest about hospital flow?',
  },
  {
    id: 'nursing-operations',
    title: 'Nursing operations',
    remit: 'Scheduled coverage review',
    icon: Users,
    tone: lowestCoverageUnit.nurseCoveragePct < 90 ? 'review' : 'steady',
    status: lowestCoverageUnit.nurseCoveragePct < 90 ? 'Review' : 'Within range',
    signal: `${lowestCoverageUnit.name} · ${lowestCoverageUnit.nurseCoveragePct}% scheduled coverage`,
    detail: `${hospitalSnapshot.nurseCoveragePct}% is the synthetic hospital-wide scheduled coverage figure. Validate shift-level context in local staffing systems.`,
    owner: 'Nursing operations lead',
    prompt: 'Which unit has the lowest scheduled nurse coverage?',
  },
  {
    id: 'perioperative',
    title: 'Perioperative services',
    remit: 'Surgical schedule coordination',
    icon: Activity,
    tone: averageOrUtilization >= 85 ? 'review' : 'steady',
    status: averageOrUtilization >= 85 ? 'Review' : 'Within range',
    signal: `${averageOrUtilization}% average scheduled OR use`,
    detail: `${highestOrUnit.name} is highest at ${highestOrUnit.orUtilizationPct}%. Scheduled use does not describe clinical priority or realized utilization.`,
    owner: 'Perioperative operations lead',
    prompt: 'Summarize scheduled operating-room utilization across services',
  },
]

export function OperatingTeamsDashboard({ onAsk }: OperatingTeamsDashboardProps) {
  return (
    <section className="team-dashboard" aria-labelledby="operating-teams-title">
      <header className="team-dashboard__heading">
        <div>
          <div className="team-dashboard__eyebrow"><span className="team-dashboard__eyebrow-dot" /> OPERATIONS WORKSPACE · SYNTHETIC SNAPSHOT</div>
          <h1 id="operating-teams-title">Operating teams</h1>
          <p>Shared daily context for the teams coordinating capacity, flow, coverage, and surgical schedules.</p>
        </div>
        <div className="team-dashboard__snapshot"><span>Snapshot time</span><strong>{hospitalSnapshot.asOf}</strong></div>
      </header>

      <div className="team-dashboard__metrics" aria-label="Synthetic hospital operations summary">
        <article className="team-dashboard__metric">
          <span className="team-dashboard__metric-icon team-dashboard__metric-icon--blue"><Gauge size={17} /></span>
          <span className="team-dashboard__metric-label">Staffed bed occupancy</span>
          <strong>{weightedOccupancy}%</strong>
          <small>{hospitalSnapshot.totalOccupiedBeds} of {hospitalSnapshot.totalStaffedBeds} staffed beds</small>
        </article>
        <article className="team-dashboard__metric">
          <span className="team-dashboard__metric-icon team-dashboard__metric-icon--amber"><Clock3 size={17} /></span>
          <span className="team-dashboard__metric-label">ED median wait</span>
          <strong>{hospitalSnapshot.medianEdWaitMinutes} <small>min</small></strong>
          <small>{hospitalSnapshot.totalEdBoarders} boarders in the snapshot</small>
        </article>
        <article className="team-dashboard__metric">
          <span className="team-dashboard__metric-icon team-dashboard__metric-icon--teal"><Users size={17} /></span>
          <span className="team-dashboard__metric-label">Scheduled nurse coverage</span>
          <strong>{hospitalSnapshot.nurseCoveragePct}%</strong>
          <small>Aggregate planning indicator</small>
        </article>
        <article className="team-dashboard__metric">
          <span className="team-dashboard__metric-icon team-dashboard__metric-icon--violet"><Activity size={17} /></span>
          <span className="team-dashboard__metric-label">Expected discharges remaining</span>
          <strong>{remainingDischarges}</strong>
          <small>Expected today in demo data</small>
        </article>
      </div>

      <div className="team-dashboard__section-heading">
        <div><span className="team-dashboard__section-kicker">TEAM WORKSPACE</span><h2>Today’s operating teams</h2></div>
        <span className="team-dashboard__snapshot-tag"><ShieldCheck size={13} /> Simulated, aggregate data</span>
      </div>

      <div className="team-dashboard__teams">
        {operatingTeams.map(({ id, title, remit, icon: Icon, tone, status, signal, detail, owner, prompt }) => (
          <article className="team-dashboard__team-card" key={id}>
            <header className="team-dashboard__team-header">
              <span className={`team-dashboard__team-icon team-dashboard__team-icon--${tone}`}><Icon size={17} /></span>
              <div className="team-dashboard__team-title"><h3>{title}</h3><span>{remit}</span></div>
              <span className={`team-dashboard__status team-dashboard__status--${tone}`}>{status}</span>
            </header>
            <div className="team-dashboard__signal">
              <span className="team-dashboard__signal-label">FOCUS SIGNAL</span>
              <strong>{signal}</strong>
              <p>{detail}</p>
            </div>
            <div className="team-dashboard__team-footer">
              <span><small>Suggested owner</small><strong>{owner}</strong></span>
              <button type="button" onClick={() => onAsk(prompt)}>Review context <ArrowRight size={14} /></button>
            </div>
          </article>
        ))}
      </div>

      <footer className="team-dashboard__notice">
        <HeartPulse size={15} />
        <span>This workspace contains fictional hospital aggregates. Confirm current conditions, staffing, and local policy with authorized operating teams before using a prompt.</span>
      </footer>
    </section>
  )
}

function workflowStatus(analysis: WorkflowResult | null, running: boolean): { label: string; tone: string; detail: string } {
  if (running) return { label: 'In progress', tone: 'review', detail: 'The current request is running; its trace will appear when it completes.' }
  if (!analysis) return { label: 'Awaiting a workflow', tone: 'neutral', detail: 'Run a question from Operating teams to populate the latest trace.' }
  if (analysis.status === 'answered') return { label: 'Completed', tone: 'steady', detail: `${analysis.steps.filter((step) => step.status === 'complete').length} of ${analysis.steps.length} workflow steps completed.` }
  if (analysis.status === 'unsupported') return { label: 'Outside workflow scope', tone: 'review', detail: 'The latest request stopped at the scope check.' }
  return { label: 'Source unavailable', tone: 'review', detail: 'The latest request did not have usable source data.' }
}

function briefState(status: BriefStatus): { label: string; detail: string; tone: string } {
  if (status === 'loading') return { label: 'Drafting', detail: 'An optional AI brief is being prepared from the current cited evidence.', tone: 'review' }
  if (status === 'ready') return { label: 'Draft ready', detail: 'A brief was returned for the latest analysis. Keep it marked as a draft until reviewed.', tone: 'steady' }
  if (status === 'error') return { label: 'Last request unavailable', detail: 'The deterministic analysis remains available; the optional AI request failed.', tone: 'review' }
  if (status === 'stale') return { label: 'Needs refresh', detail: 'The question or source changed after the last brief request.', tone: 'review' }
  return { label: 'Not requested', detail: 'No AI brief has been requested for the latest analysis.', tone: 'neutral' }
}

export function StatusTeamDashboard({ analysis, running, briefStatus: currentBriefStatus, dataMode, savedWork, onOpenSavedWork }: StatusTeamDashboardProps) {
  const workflow = workflowStatus(analysis, running)
  const ai = briefState(currentBriefStatus)
  const reviewCounts = {
    draft: savedWork.filter((item) => item.reviewerStatus === 'Draft').length,
    inReview: savedWork.filter((item) => item.reviewerStatus === 'In review').length,
    reviewed: savedWork.filter((item) => item.reviewerStatus === 'Reviewed').length,
  }
  const completeSteps = analysis?.steps.filter((step) => step.status === 'complete').length ?? 0
  const source = analysis?.sourceLabel ?? (dataMode === 'public' ? 'CMS Hospital Provider Cost Report' : 'Northstar synthetic operations snapshot')
  const period = analysis?.reportingPeriod || (analysis ? 'No reporting period available' : 'No workflow period yet')

  return (
    <section className="team-dashboard team-dashboard--status" aria-labelledby="status-team-title">
      <header className="team-dashboard__heading">
        <div>
          <div className="team-dashboard__eyebrow"><span className="team-dashboard__eyebrow-dot team-dashboard__eyebrow-dot--slate" /> COORDINATION WORKSPACE</div>
          <h1 id="status-team-title">Status team</h1>
          <p>Latest workflow trace, review queue, and brief state for this browser session.</p>
        </div>
        <span className="team-dashboard__local-label"><FileText size={14} /> Browser-local review queue</span>
      </header>

      <div className="team-dashboard__status-overview">
        <article className="team-dashboard__status-card">
          <span className="team-dashboard__status-card-label"><Activity size={15} /> LATEST WORKFLOW</span>
          <strong className={`team-dashboard__status-value team-dashboard__status-value--${workflow.tone}`}>{workflow.label}</strong>
          <p>{workflow.detail}</p>
        </article>
        <article className="team-dashboard__status-card team-dashboard__status-card--source">
          <span className="team-dashboard__status-card-label"><FileText size={15} /> SOURCE &amp; PERIOD</span>
          <strong>{source}</strong>
          <p>{period}</p>
        </article>
        <article className="team-dashboard__status-card team-dashboard__status-card--ai">
          <span className="team-dashboard__status-card-label"><Sparkles size={15} /> OPTIONAL AI BRIEF</span>
          <strong className={`team-dashboard__status-value team-dashboard__status-value--${ai.tone}`}>{ai.label}</strong>
          <p>{ai.detail}</p>
        </article>
      </div>

      <div className="team-dashboard__status-grid">
        <section className="team-dashboard__status-panel" aria-labelledby="workflow-trace-heading">
          <header className="team-dashboard__panel-heading">
            <div><span className="team-dashboard__section-kicker">MOST RECENT RUN</span><h2 id="workflow-trace-heading">Workflow trace</h2></div>
            {analysis && <span className={`team-dashboard__run-status team-dashboard__run-status--${workflow.tone}`}>{workflow.label}</span>}
          </header>
          {analysis ? <>
            <div className="team-dashboard__trace-question"><small>QUESTION</small><strong>{analysis.question}</strong></div>
            <ol className="team-dashboard__trace-list">
              {analysis.steps.map((step, index) => (
                <li className={`team-dashboard__trace-step ${step.status === 'complete' ? 'is-complete' : 'is-skipped'}`} key={`${step.id}-${index}`}>
                  <span className="team-dashboard__trace-icon">{step.status === 'complete' ? <Check size={13} /> : <Minus size={13} />}</span>
                  <span className="team-dashboard__trace-copy"><strong>{step.agent}<small>{step.status === 'complete' ? 'Complete' : 'Not run'}</small></strong><span>{step.detail}</span></span>
                </li>
              ))}
            </ol>
            <footer className="team-dashboard__trace-footer">{completeSteps} of {analysis.steps.length} steps complete · {analysis.generatedAt ? new Date(analysis.generatedAt).toLocaleString() : 'Time unavailable'}</footer>
          </> : <div className="team-dashboard__empty-trace"><span className="team-dashboard__empty-icon"><Activity size={18} /></span><strong>{running ? 'Workflow is running' : 'No workflow trace yet'}</strong><p>{running ? 'The latest trace will show here when the request completes.' : 'Start a question in Operating teams to see its steps and source scope.'}</p></div>}
        </section>

        <section className="team-dashboard__status-panel" aria-labelledby="review-queue-heading">
          <header className="team-dashboard__panel-heading">
            <div><span className="team-dashboard__section-kicker">REVIEW WORK</span><h2 id="review-queue-heading">Saved review queue</h2></div>
            <button className="team-dashboard__queue-action" type="button" onClick={onOpenSavedWork}>Open saved work <ArrowRight size={13} /></button>
          </header>
          <p className="team-dashboard__queue-description">Review labels and saved items live in this browser only.</p>
          <div className="team-dashboard__review-counts" aria-label="Saved work counts by reviewer status">
            <div className="team-dashboard__review-count team-dashboard__review-count--draft"><span>Draft</span><strong>{reviewCounts.draft}</strong><small>Awaiting review</small></div>
            <div className="team-dashboard__review-count team-dashboard__review-count--in-review"><span>In review</span><strong>{reviewCounts.inReview}</strong><small>Under review</small></div>
            <div className="team-dashboard__review-count team-dashboard__review-count--reviewed"><span>Reviewed</span><strong>{reviewCounts.reviewed}</strong><small>Marked reviewed</small></div>
          </div>
          <div className="team-dashboard__queue-total"><span><Lightbulb size={14} /> {savedWork.length} saved item{savedWork.length === 1 ? '' : 's'}</span><span>Source: {savedWork.length ? 'local browser storage' : 'none saved yet'}</span></div>
          {savedWork.length ? <div className="team-dashboard__queue-items" aria-label="Recent saved work">
            {savedWork.slice(0, 3).map((item) => (
              <article className="team-dashboard__queue-item" key={item.id}>
                <span className={`team-dashboard__queue-item-icon team-dashboard__queue-item-icon--${item.kind}`}>
                  {item.kind === 'brief' ? <Sparkles size={13} /> : item.kind === 'recommendation' ? <Lightbulb size={13} /> : <FileText size={13} />}
                </span>
                <span className="team-dashboard__queue-item-copy"><strong>{item.title}</strong><small>{item.kind === 'brief' ? 'AI brief draft' : item.kind === 'recommendation' ? 'Operational review prompt' : 'Deterministic analysis'}</small></span>
                <span className={`team-dashboard__queue-item-status team-dashboard__queue-item-status--${item.reviewerStatus.toLowerCase().replace(' ', '-')}`}>{item.reviewerStatus}</span>
              </article>
            ))}
          </div> : <div className="team-dashboard__queue-empty"><FileText size={15} /><span>No review items yet. Save an analysis or draft to start this queue.</span></div>}
        </section>
      </div>

      <footer className="team-dashboard__notice team-dashboard__notice--status">
        <ShieldCheck size={15} />
        <span>This page reports only the latest workflow in this browser and its saved review labels. It does not monitor hospital systems or provide a service-health check.</span>
      </footer>
    </section>
  )
}
