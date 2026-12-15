'use client';

import { FormEvent, useEffect, useState } from 'react';
import { administrationGeographyApi } from '@/lib/api';

type Option = { id: string; code: string; name: string; countryId?: string; provinceId?: string; districtId?: string };
type School = { id: string; name: string; registrationNumber?: string | null; emisNumber?: string | null; province?: string | null; district?: string | null; administrativeAssignments?: Array<{ district: { name: string; province: { name: string } }; zone?: { name: string } | null }> };

const blank = { code: '', name: '' };

export default function GeographyRegistryPage() {
  const [countries, setCountries] = useState<Option[]>([]);
  const [provinces, setProvinces] = useState<Option[]>([]);
  const [districts, setDistricts] = useState<Option[]>([]);
  const [zones, setZones] = useState<Option[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [selectedCountry, setSelectedCountry] = useState('');
  const [selectedProvince, setSelectedProvince] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [countryForm, setCountryForm] = useState(blank);
  const [provinceForm, setProvinceForm] = useState(blank);
  const [districtForm, setDistrictForm] = useState(blank);
  const [zoneForm, setZoneForm] = useState(blank);
  const [status, setStatus] = useState('');
  const [busyAction, setBusyAction] = useState('');

  async function load() {
    const [countryResponse, schoolResponse] = await Promise.all([
      administrationGeographyApi.countries(),
      administrationGeographyApi.schools({ page: 1, pageSize: 100 }),
    ]);
    setCountries(countryResponse.data || []);
    setSchools(schoolResponse.data?.data || []);
  }

  useEffect(() => { load().catch((error) => setStatus(error?.message || 'Unable to load geography registry')); }, []);

  useEffect(() => {
    setSelectedProvince('');
    setSelectedDistrict('');
    setZoneId('');
    if (selectedCountry) administrationGeographyApi.provinces(selectedCountry).then((response) => setProvinces(response.data || []));
    else setProvinces([]);
  }, [selectedCountry]);

  useEffect(() => {
    setSelectedDistrict('');
    setZoneId('');
    if (selectedProvince) administrationGeographyApi.districts(selectedProvince).then((response) => setDistricts(response.data || []));
    else setDistricts([]);
  }, [selectedProvince]);

  useEffect(() => {
    if (selectedDistrict) administrationGeographyApi.zones(selectedDistrict).then((response) => setZones(response.data || []));
    else setZones([]);
  }, [selectedDistrict]);

  async function submit(event: FormEvent, kind: 'country' | 'province' | 'district' | 'zone') {
    event.preventDefault();
    setBusyAction(kind);
    setStatus('Saving...');
    try {
      if (kind === 'country') await administrationGeographyApi.createCountry(countryForm);
      if (kind === 'province') await administrationGeographyApi.createProvince({ ...provinceForm, countryId: selectedCountry });
      if (kind === 'district') await administrationGeographyApi.createDistrict({ ...districtForm, provinceId: selectedProvince });
      if (kind === 'zone') await administrationGeographyApi.createZone({ ...zoneForm, districtId: selectedDistrict });
      await load();
      setStatus('Saved.');
    } catch (error: any) {
      setStatus(error?.response?.data?.message || error?.message || 'Save failed');
    } finally {
      setBusyAction('');
    }
  }

  async function assignSchool(event: FormEvent) {
    event.preventDefault();
    if (!schoolId || !selectedDistrict) return setStatus('Select a school and district first.');
    setBusyAction('assignment');
    setStatus('Assigning...');
    try {
      await administrationGeographyApi.assignSchool(schoolId, { districtId: selectedDistrict, zoneId: zoneId || undefined });
      await load();
      setStatus('School assignment recorded.');
    } catch (error: any) {
      setStatus(error?.response?.data?.message || error?.message || 'Assignment failed');
    } finally {
      setBusyAction('');
    }
  }

  const actionLabel = (kind: string, label: string) => busyAction === kind ? <><span className="ui-action-spinner" aria-hidden="true" /> Saving...</> : label;

  const field = (value: typeof blank, setValue: (next: typeof blank) => void, kind: 'country' | 'province' | 'district' | 'zone') => (
    <div className="grid gap-2 sm:grid-cols-2">
      <div>
        <input className="w-full rounded-lg border px-3 py-2 uppercase" placeholder={kind === 'country' ? 'ISO code, e.g. ZM' : 'Official/stable code'} value={value.code} onChange={(event) => setValue({ ...value, code: event.target.value.toUpperCase().trim() })} required />
        <p className="mt-1 text-xs text-slate-500">{kind === 'country' ? 'Use ISO 3166-1 alpha-2 or alpha-3, such as ZM or ZMB.' : `Use the authority's stable ${kind} identifier; do not repeat the country code.`}</p>
      </div>
      <input className="rounded-lg border px-3 py-2" placeholder="Name" value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} required />
    </div>
  );

  return (
    <main className="space-y-6 p-4 md:p-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">Phase 1 foundation</p>
        <h1 className="text-3xl font-bold text-slate-900">Geography and School Registry</h1>
        <p className="mt-2 max-w-3xl text-slate-600">Configure verified geography and historical school assignments. Existing school profile geography is shown for reconciliation and is not silently overwritten.</p>
      </header>
      {status && <div className={`ui-feedback ${status.includes('failed') || status.includes('Unable') ? 'error' : status === 'Saved.' || status.includes('recorded') ? 'success' : 'pending'}`} role="status">{busyAction && <span className="ui-action-spinner" aria-hidden="true" />}{!busyAction && (status === 'Saved.' || status.includes('recorded')) && <span aria-hidden="true">✓</span>}{status}</div>}

      <section className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={(event) => submit(event, 'country')} className="rounded-xl border bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold">Add country</h2>{field(countryForm, setCountryForm, 'country')}<button disabled={Boolean(busyAction)} className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-white">{actionLabel('country', 'Save country')}</button>
          </form>
        <form onSubmit={(event) => submit(event, 'province')} className="rounded-xl border bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold">Add province</h2><select className="mb-3 w-full rounded-lg border px-3 py-2" value={selectedCountry} onChange={(event) => setSelectedCountry(event.target.value)} required><option value="">Select country</option>{countries.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{field(provinceForm, setProvinceForm, 'province')}<button disabled={Boolean(busyAction)} className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-white">{actionLabel('province', 'Save province')}</button>
        </form>
        <form onSubmit={(event) => submit(event, 'district')} className="rounded-xl border bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold">Add district</h2><select className="mb-3 w-full rounded-lg border px-3 py-2" value={selectedProvince} onChange={(event) => setSelectedProvince(event.target.value)} required><option value="">Select province</option>{provinces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{field(districtForm, setDistrictForm, 'district')}<button disabled={Boolean(busyAction)} className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-white">{actionLabel('district', 'Save district')}</button>
        </form>
        <form onSubmit={(event) => submit(event, 'zone')} className="rounded-xl border bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold">Add zone (optional)</h2><select className="mb-3 w-full rounded-lg border px-3 py-2" value={selectedDistrict} onChange={(event) => setSelectedDistrict(event.target.value)} required><option value="">Select district</option>{districts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{field(zoneForm, setZoneForm, 'zone')}<button disabled={Boolean(busyAction)} className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-white">{actionLabel('zone', 'Save zone')}</button>
        </form>
      </section>

      <section className="rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold">Assign existing school</h2>
        <form onSubmit={assignSchool} className="mt-3 grid gap-3 md:grid-cols-4">
          <select className="rounded-lg border px-3 py-2 md:col-span-2" value={schoolId} onChange={(event) => setSchoolId(event.target.value)} required><option value="">Select school</option>{schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}</select>
          <select className="rounded-lg border px-3 py-2" value={selectedDistrict} onChange={(event) => setSelectedDistrict(event.target.value)} required><option value="">Select district</option>{districts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <select className="rounded-lg border px-3 py-2" value={zoneId} onChange={(event) => setZoneId(event.target.value)}><option value="">No zone</option>{zones.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <button disabled={Boolean(busyAction)} className="rounded-lg bg-teal-700 px-4 py-2 text-white md:col-span-4">{actionLabel('assignment', 'Record assignment')}</button>
        </form>
      </section>

      <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b p-5"><h2 className="text-lg font-semibold">Registry preview</h2><p className="text-sm text-slate-500">Current administrative assignments are separate from legacy school text fields.</p></div>
        <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50"><tr><th className="px-5 py-3">School</th><th className="px-5 py-3">Official codes</th><th className="px-5 py-3">Administrative assignment</th><th className="px-5 py-3">Legacy fields</th></tr></thead><tbody>{schools.map((school) => { const assignment = school.administrativeAssignments?.[0]; return <tr key={school.id} className="border-t"><td className="px-5 py-3 font-medium">{school.name}</td><td className="px-5 py-3">{school.emisNumber || school.registrationNumber || 'Not supplied'}</td><td className="px-5 py-3">{assignment ? `${assignment.district.province.name} / ${assignment.district.name}${assignment.zone ? ` / ${assignment.zone.name}` : ''}` : 'Unassigned'}</td><td className="px-5 py-3 text-slate-500">{school.province || 'n/a'} / {school.district || 'n/a'}</td></tr>; })}</tbody></table></div>
      </section>
    </main>
  );
}
