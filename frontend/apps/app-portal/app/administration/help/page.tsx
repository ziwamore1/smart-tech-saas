'use client';

import Link from 'next/link';
import { BookOpen, CheckCircle2, CircleHelp, FileCheck2, LockKeyhole, MapPinned } from 'lucide-react';

const guides = [
  ['Confirm your scope', 'Open Office scope to see the active province, district, office and permission grants attached to this account.', MapPinned],
  ['Read before issuing', 'Use the Report library to understand the starter format family. A request should only use a published, authority-approved version.', FileCheck2],
  ['Protect source data', 'Use the School registry as a read-only operational view. Existing school geography remains the canonical school record.', LockKeyhole],
  ['Close the loop', 'When the submission workflow is enabled, review returned versions with notes and accept only the version you have verified.', CheckCircle2],
] as const;

export default function AdministrationHelpPage() {
  return <div><div className="admin-page-heading"><div><span className="admin-kicker">Orientation</span><h2>Guided help</h2><p>This short guide explains how the District Platform is meant to be used by senior offices. It favors traceability over shortcuts and makes the authority boundary visible at every step.</p></div><div className="admin-help-badge"><CircleHelp size={18} /> Built for first-time users</div></div><div className="admin-help-grid">{guides.map(([title, description, Icon]) => <article className="admin-card admin-help-card" key={title}><span><Icon size={18} /></span><h3>{title}</h3><p>{description}</p></article>)}</div><section className="admin-card admin-operating-principles"><div><BookOpen size={21} /><div><span className="admin-kicker">Operating principles</span><h3>Three questions before every action</h3></div></div><ol><li><strong>Am I in the right scope?</strong><span>Check the assignment, province and district before viewing or acting on data.</span></li><li><strong>Is the source authoritative?</strong><span>Do not treat a blank catalogue or an unverified starter format as a Ministry instruction.</span></li><li><strong>Can someone audit this later?</strong><span>Use clear references, deadlines, notes and versioned submissions so another officer can understand the decision.</span></li></ol><div className="admin-help-links"><Link href="/administration/scope">Review my scope →</Link><Link href="/administration/reports">Open report library →</Link></div></section></div>;
}
