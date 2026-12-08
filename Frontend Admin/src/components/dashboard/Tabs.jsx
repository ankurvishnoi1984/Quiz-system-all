function Tabs({ items, active, onChange }) {
  return (
    <div className="inline-flex rounded-2xl border border-blue-200/70 bg-white/70 p-1 shadow-sm shadow-blue-900/5 backdrop-blur">
      {items.map((item) => {
        const id = typeof item === 'string' ? item : item.id
        const label = typeof item === 'string' ? item : item.label
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={`rounded-xl px-3 py-2 text-sm font-semibold transition ${
              active === id
                ? 'bg-linear-to-r from-navy-900 via-navy-700 to-navy-600 text-white shadow'
                : 'text-slate-600 hover:bg-blue-50'
            }`}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

export default Tabs
