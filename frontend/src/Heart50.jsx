// Feature 50: the favorite heart on listing cards: a filled heart when saved, an outline when not (one icon for rails, grid and similar items).
export function HeartIcon({ on, size = 18 }) {
  return (
    <svg className="watch-heart" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20.5s-7.5-4.6-9.4-9.2C1.3 8.1 3.1 4.8 6.4 4.8c2 0 3.4 1.1 4.2 2.4l1.4 2 1.4-2c.8-1.3 2.2-2.4 4.2-2.4 3.3 0 5.1 3.3 3.8 6.5-1.9 4.6-9.4 9.2-9.4 9.2z" />
    </svg>
  )
}
