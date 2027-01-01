import App from '@/App';
import { loadServerPublicOverview } from '@/lib/server/publicMedia';

// Logo/branding must reflect the latest save on every load; client
// version polling then keeps an open page current (see lib/sync/realtime).
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const initialPublicData = await loadServerPublicOverview();
  return <App initialPublicData={initialPublicData} />;
}
