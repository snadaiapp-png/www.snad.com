export default function DashboardLoading() {
  return (
    <div className="card" role="status" aria-busy="true" aria-label="Loading">
      <div className="p-6">
        <div className="skeleton mb-4 h-8 w-56" />
        <div className="skeleton mb-2 h-4 w-72" />
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}
        </div>
        <div className="skeleton mt-6 h-64" />
      </div>
    </div>
  );
}
