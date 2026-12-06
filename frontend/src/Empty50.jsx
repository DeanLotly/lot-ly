import { EmptyState } from './HearthHome.jsx'

// Feature 50: first-run empty states: say what goes here, then offer the one obvious next step.

/** One call to action under an empty state. */
export const EmptyAction = ({ label, onClick, secondary }) => (
  <button type="button" className={'empty-cta' + (secondary ? ' is-secondary' : '')} onClick={onClick}>{label}</button>
)

/** An empty page for a signed-in member: say what goes here, then offer the one obvious next step (and at most one more). */
export function AccountEmpty({ title, body, primary, secondary }) {
  return (
    <div className="account-empty">
      <EmptyState title={title} body={body} action={(primary || secondary) ? (
        <div className="empty-actions">
          {primary ? <EmptyAction label={primary.label} onClick={primary.onClick} /> : null}
          {secondary ? <EmptyAction secondary label={secondary.label} onClick={secondary.onClick} /> : null}
        </div>
      ) : null} />
    </div>
  )
}

/** The first thing a brand-new member sees on their Account overview: three small steps, each one tap. Goes away once they have any activity. */
export function FirstRun({ name, onBrowse, onAddress, onSell }) {
  const first = String(name || '').trim().split(/\s+/)[0]
  const step = (n, title, body, label, onClick) => (
    <li className="firstrun-step">
      <span className="firstrun-n" aria-hidden="true">{n}</span>
      <span className="firstrun-copy"><b>{title}</b><span>{body}</span></span>
      <button type="button" className="firstrun-go" onClick={onClick}>{label}</button>
    </li>
  )
  return (
    <section className="firstrun" aria-labelledby="firstrun-h">
      <h2 id="firstrun-h">{first ? `Welcome, ${first}` : 'Welcome to Lot-ly'}</h2>
      <p>Nothing here yet, so here is a quick way to start.</p>
      <ol>
        {step(1, 'Find something you like', 'Tap the heart to save it, or make an offer.', 'Browse', onBrowse)}
        {step(2, 'Add a shipping address', 'Checkout is faster when it is ready.', 'Add address', onAddress)}
        {step(3, 'Sell something you don\u2019t use', 'Listing takes a couple of minutes.', 'Sell an item', onSell)}
      </ol>
    </section>
  )
}
