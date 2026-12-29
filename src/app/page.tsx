import App from '@/App';
import { loadServerPublicOverview } from '@/lib/server/publicMedia';

export const revalidate = 30;

export default async function HomePage() {
  const initialPublicData = await loadServerPublicOverview();
  return <App initialPublicData={initialPublicData} />;
}
