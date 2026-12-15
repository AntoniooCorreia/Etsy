/** Aparece logo ao clicar num separador, enquanto o servidor prepara a página. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="A carregar">
      <div className="sk sk-title" />
      <div className="sk sk-sub" />
      <div className="kpis">
        {[0, 1, 2, 3].map((i) => <div key={i} className="sk sk-kpi" />)}
      </div>
      <div className="grid-eq">
        <div className="sk sk-panel" />
        <div className="sk sk-panel" />
      </div>
    </div>
  )
}
