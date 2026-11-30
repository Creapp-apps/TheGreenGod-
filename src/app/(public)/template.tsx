// Se remonta en cada navegación: aplica la animación de entrada (fade + slide lateral).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="tgg-page">{children}</div>;
}
