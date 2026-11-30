// Se remonta en cada navegación: el CSS de .tgg-page escalona la entrada de las secciones y filas.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="tgg-page">{children}</div>;
}
