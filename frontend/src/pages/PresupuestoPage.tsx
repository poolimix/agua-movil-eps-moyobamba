import Layout from '../components/Layout';
import PresupuestoManager from '../components/presupuesto/PresupuestoManager';

export default function PresupuestoPage() {
  return (
    <Layout>
      <div className="module-container" style={{ padding: '0 4px' }}>
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 26 }}>💰</span>
            <div>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 900, color: '#0f172a' }}>
                Presupuesto y Matriz PNSU
              </h1>
              <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Cronograma, partidas, volúmenes y datos del Convenio
              </p>
            </div>
          </div>
        </div>

        <PresupuestoManager />
      </div>
    </Layout>
  );
}
