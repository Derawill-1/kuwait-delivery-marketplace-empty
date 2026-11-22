export function M3Chevron({ open = false }: { open?: boolean }) {
  return (
    <span className={`m3-chevron${open ? ' is-open' : ''}`} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M7 10l5 5 5-5z" /></svg>
    </span>
  );
}
