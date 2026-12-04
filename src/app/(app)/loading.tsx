export default function WorkspaceLoading() {
  return (
    <div className="space-y-4 motion-safe:animate-pulse" role="status" aria-label="Loading page">
      <div className="h-7 w-40 rounded bg-surface-3" aria-hidden="true" />
      <div className="h-4 w-64 max-w-full rounded bg-surface-3" aria-hidden="true" />
      <div className="space-y-4 rounded-xl border border-line bg-surface p-5" aria-hidden="true">
        {[75, 60, 80].map((width) => (
          <div key={width} className="h-4 rounded bg-surface-3" style={{ width: `${width}%` }} />
        ))}
      </div>
    </div>
  );
}
