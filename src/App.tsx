import { useEffect, useState } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  Clapperboard,
  Film,
  FolderKanban,
  GraduationCap,
  Images,
  Megaphone,
  PenTool,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { OverlayHosts } from '@/components/ui/overlays';
import { seedIfNeeded } from '@/storage/seed';
import ProjectsPage from '@/pages/projects/ProjectsPage';
import StudioPage from '@/pages/studio/StudioPage';
import CharactersPage from '@/pages/characters/CharactersPage';
import AssetsPage from '@/pages/assets/AssetsPage';
import StoryboardsPage from '@/pages/storyboards/StoryboardsPage';
import ProductionsPage from '@/pages/productions/ProductionsPage';
import AcademyPage from '@/pages/academy/AcademyPage';
import MarketingPage from '@/pages/marketing/MarketingPage';
import SettingsPage from '@/pages/settings/SettingsPage';

const NAV: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/studio', label: 'Animation Studio', icon: PenTool },
  { to: '/characters', label: 'Characters', icon: Users },
  { to: '/assets', label: 'Asset Library', icon: Images },
  { to: '/storyboards', label: 'Storyboards', icon: Clapperboard },
  { to: '/productions', label: 'Productions', icon: Film },
  { to: '/academy', label: 'Academy', icon: GraduationCap },
  { to: '/marketing', label: 'Marketing', icon: Megaphone },
];

function Rail() {
  return (
    <nav className="rail" aria-label="Main">
      <div className="rail-logo" data-tip="Rippey Studios">
        RS
      </div>
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} data-tip={label} aria-label={label}>
          <Icon size={19} />
        </NavLink>
      ))}
      <div className="spacer" />
      <NavLink to="/settings" data-tip="Settings" aria-label="Settings">
        <Settings size={19} />
      </NavLink>
    </nav>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    seedIfNeeded()
      .catch((e) => console.error('Seed failed', e))
      .finally(() => setReady(true));
    // Ask the browser to keep our data (no prompt in Chromium; best effort).
    navigator.storage?.persist?.().catch(() => undefined);
  }, []);
  return (
    <HashRouter>
      <div className="shell">
        <Rail />
        <main className="main">
          {ready && (
            <Routes>
              <Route path="/" element={<Navigate to="/projects" replace />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/studio" element={<StudioPage />} />
              <Route path="/studio/:projectId" element={<StudioPage />} />
              <Route path="/characters" element={<CharactersPage />} />
              <Route path="/characters/:characterId" element={<CharactersPage />} />
              <Route path="/assets" element={<AssetsPage />} />
              <Route path="/storyboards" element={<StoryboardsPage />} />
              <Route path="/storyboards/:storyboardId" element={<StoryboardsPage />} />
              <Route path="/productions" element={<ProductionsPage />} />
              <Route path="/productions/:name" element={<ProductionsPage />} />
              <Route path="/academy" element={<AcademyPage />} />
              <Route path="/academy/:topicId" element={<AcademyPage />} />
              <Route path="/marketing" element={<MarketingPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/projects" replace />} />
            </Routes>
          )}
        </main>
      </div>
      <OverlayHosts />
    </HashRouter>
  );
}
