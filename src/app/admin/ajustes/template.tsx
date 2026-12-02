// Se remonta en cada cambio de sección de Ajustes (el menú lateral queda fijo):
// el CSS de .tgg-pane desliza el contenido nuevo desde la derecha, escalonado.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="tgg-pane">{children}</div>;
}
