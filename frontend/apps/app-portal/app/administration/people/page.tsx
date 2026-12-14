'use client';

import { Users, UserRoundCheck } from 'lucide-react';

export default function AdministrationPeoplePage() {
  return <div><div className="admin-page-heading"><div><span className="admin-kicker">Controlled administration</span><h2>People and desks</h2><p>Officer assignments, acting arrangements and functional desks are controlled by authorized system administrators. This workspace will show your assigned desk and the people allowed to act within it.</p></div></div><section className="admin-card admin-empty-state"><div className="admin-empty-icon"><Users size={25} /></div><h3>Desk management is intentionally restricted</h3><p>Creating or changing officer assignments is a high-impact administrative action. It remains available to SuperAdmin users until official organization and desk governance is approved for this deployment.</p><div className="admin-help-callout"><UserRoundCheck size={16} /><span>For a scope correction, contact your platform administrator with your office code and effective date.</span></div></section></div>;
}
