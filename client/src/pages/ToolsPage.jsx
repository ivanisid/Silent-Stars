import { useState } from 'react';
import { PageHeader, PageShell } from '../components/kit.jsx';
import GmMapSection from './GmMapSection.jsx';
import GmCitySection from './GmCitySection.jsx';

// TOOLS: генератори мап континентів і мап міст, доступні всім користувачам.
// Збережені мапи особисті — таблиця user_maps (міграція 20261222_user_maps.sql).

export default function ToolsPage() {
  const [section, setSection] = useState('maps');
  return (
    <PageShell>
      <PageHeader section="SILENT STARS" title="TOOLS" />
      <div className="ss-seg sm" style={{ alignSelf: 'flex-start' }}>
        <button type="button" className={section === 'maps' ? 'on' : ''} onClick={() => setSection('maps')}>МАПИ</button>
        <button type="button" className={section === 'cities' ? 'on' : ''} onClick={() => setSection('cities')}>МІСТА</button>
      </div>
      {section === 'maps' ? <GmMapSection /> : <GmCitySection />}
    </PageShell>
  );
}
