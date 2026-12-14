export default async function run(page) {
  const payload = btoa(JSON.stringify({ sub: 'qa-admin', platformRoles: ['DISTRICT_OFFICER'], roles: ['User'], schoolId: null }));
  const token = `eyJhbGciOiJub25lIn0.${payload}.qa`;
  await page.addInitScript(({ token }) => {
    localStorage.setItem('auth_token', token);
    localStorage.setItem('user', JSON.stringify({ id: 'qa-admin', firstName: 'Grace', lastName: 'Mwansa', email: 'grace@example.org', roles: ['User'], platformRoles: ['DISTRICT_OFFICER'], schoolId: null }));
    document.cookie = `auth_token=${token};path=/`;
  }, { token });
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    let data = {};
    if (url.includes('/administration/scope/me')) data = { assignments: [{ id: 'assignment-1', title: 'District Education Officer', assignmentType: 'PRIMARY', effectiveFrom: '2026-01-01', office: { name: 'Central Province DEBS Office', officeType: 'DEBS', organisation: { name: 'Central District Education Administration', kind: 'DISTRICT', province: { id: 'province-1', name: 'Central', code: 'CENTRAL' }, district: { id: 'district-1', name: 'Kabwe', code: 'KAB' } } }, desk: { name: 'Data and Planning Desk', code: 'DATA' }, permissions: [{ permission: 'REPORT_REQUEST_READ' }] }], delegations: [] };
    if (url.includes('/administration/registry/schools')) data = { data: [{ id: 'school-1', name: 'Kabwe Primary School', emisNumber: 'EMIS-001', province: { name: 'Central', code: 'CENTRAL' }, district: { name: 'Kabwe', code: 'KAB' }, administrativeAssignments: [{ district: { name: 'Kabwe', code: 'KAB', province: { name: 'Central', code: 'CENTRAL' } } }] }], pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 } };
    if (url.includes('/administration/report-requests')) data = [];
    if (url.includes('/administration/templates/reports')) data = [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  await page.goto('http://127.0.0.1:3010/administration');
  await page.waitForSelector('.admin-app-shell');
  const desktop = await page.locator('.admin-app-shell').innerText();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:3010/administration/settings');
  await page.waitForSelector('.admin-theme-grid');
  await page.screenshot({ path: 'C:/Users/ziwam/AppData/Local/Temp/opencode/administration-mobile.png', fullPage: true });
  return { title: await page.title(), desktopHasGuide: desktop.includes('First visit guide'), desktopHasNavigation: desktop.includes('Report library') && desktop.includes('School registry'), mobileHasThemes: (await page.locator('.admin-theme-option').count()) === 4, bodyChars: (await page.locator('body').innerText()).length };
}
