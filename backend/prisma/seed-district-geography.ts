import { PrismaClient } from '@prisma/client';
import { ZAMBIA_GEOGRAPHY_SEEDS } from '../src/premium/staff-records-service/institutional-returns.registry';

if (process.argv.includes('--session-pooler') && process.env.DATABASE_URL) {
  const sessionUrl = new URL(process.env.DATABASE_URL);
  sessionUrl.port = '5432';
  process.env.DATABASE_URL = sessionUrl.toString();
  process.env.DIRECT_URL = sessionUrl.toString();
}

const prisma = new PrismaClient();

async function main() {
  const country = await prisma.country.upsert({
    where: { code: 'ZM' },
    update: { name: 'Zambia', isActive: true },
    create: { code: 'ZM', name: 'Zambia' },
  });

  const provinceSeeds = ZAMBIA_GEOGRAPHY_SEEDS.filter((seed) => seed.category === 'PROVINCE');
  const districtSeeds = ZAMBIA_GEOGRAPHY_SEEDS.filter((seed) => seed.category === 'DISTRICT');
  const provinceIds = new Map<string, string>();

  for (const seed of provinceSeeds) {
    const province = await prisma.province.upsert({
      where: { countryId_code: { countryId: country.id, code: seed.code } },
      update: { name: seed.label, isActive: true },
      create: { countryId: country.id, code: seed.code, name: seed.label },
    });
    provinceIds.set(seed.code, province.id);
  }

  const legacyChirundu = await prisma.district.findFirst({ where: { code: 'CHIRUNDU' } });
  const lusakaProvinceId = provinceIds.get('LUSAKA');
  if (legacyChirundu && lusakaProvinceId && legacyChirundu.provinceId !== lusakaProvinceId) {
    const assignmentCount = await prisma.schoolAdministrativeAssignment.count({ where: { districtId: legacyChirundu.id } });
    if (assignmentCount > 0) throw new Error('Cannot reparent Chirundu while school assignments exist; reconcile assignments first');
    await prisma.district.update({ where: { id: legacyChirundu.id }, data: { provinceId: lusakaProvinceId } });
  }

  for (const seed of districtSeeds) {
    const provinceId = provinceIds.get(seed.parentCode || '');
    if (!provinceId) throw new Error(`Province seed missing for district ${seed.label}`);
    await prisma.district.upsert({
      where: { provinceId_code: { provinceId, code: seed.code } },
      update: { name: seed.label, isActive: true },
      create: { provinceId, code: seed.code, name: seed.label },
    });
  }

  const provinceRecords = await prisma.province.findMany({ where: { countryId: country.id, isActive: true }, select: { id: true, code: true, name: true } });
  const districtRecords = await prisma.district.findMany({ where: { province: { countryId: country.id }, isActive: true }, include: { province: { select: { code: true, name: true } } } });

  for (const province of provinceRecords) {
    const organisation = await prisma.administrativeOrganisation.upsert({
      where: { code: `ZM-PROVINCE-${province.code}` },
      update: { name: `${province.name} Provincial Education Administration`, kind: 'PROVINCIAL', countryId: country.id, provinceId: province.id, isActive: true },
      create: { code: `ZM-PROVINCE-${province.code}`, name: `${province.name} Provincial Education Administration`, kind: 'PROVINCIAL', countryId: country.id, provinceId: province.id },
    });
    await prisma.administrativeOffice.upsert({
      where: { organisationId_code: { organisationId: organisation.id, code: `PEO-${province.code}` } },
      update: { name: `${province.name} Provincial Education Office`, officeType: 'PEO', isActive: true },
      create: { organisationId: organisation.id, code: `PEO-${province.code}`, name: `${province.name} Provincial Education Office`, officeType: 'PEO' },
    });
  }

  for (const district of districtRecords) {
    const organisationCode = `ZM-DISTRICT-${district.province.code}-${district.code}`;
    const legacyOrganisationCode = `ZM-DISTRICT-${district.code}`;
    const officeCode = `DEBS-${district.province.code}-${district.code}`;
    const legacyOfficeCode = `DEBS-${district.code}`;
    const existingOrganisations = await prisma.administrativeOrganisation.findMany({
      where: { kind: 'DISTRICT', OR: [{ districtId: district.id }, { code: organisationCode }, { code: legacyOrganisationCode }] },
      orderBy: { createdAt: 'asc' },
    });
    const organisation = existingOrganisations.find((row) => row.code === organisationCode)
      || existingOrganisations.find((row) => row.code === legacyOrganisationCode)
      || existingOrganisations[0];
    const organisationCodeConflict = organisation
      ? await prisma.administrativeOrganisation.findFirst({ where: { code: organisationCode, NOT: { id: organisation.id } } })
      : null;
    const resolvedOrganisation = organisation
      ? await prisma.administrativeOrganisation.update({
        where: { id: organisation.id },
        data: { code: organisationCodeConflict ? organisation.code : organisationCode, name: `${district.name} District Education Administration`, kind: 'DISTRICT', countryId: country.id, provinceId: district.provinceId, districtId: district.id, isActive: true },
      })
      : await prisma.administrativeOrganisation.create({
        data: { code: organisationCode, name: `${district.name} District Education Administration`, kind: 'DISTRICT', countryId: country.id, provinceId: district.provinceId, districtId: district.id },
      });
    const existingOffices = await prisma.administrativeOffice.findMany({
      where: { organisationId: resolvedOrganisation.id, officeType: 'DEBS' },
      orderBy: { createdAt: 'asc' },
    });
    const office = existingOffices.find((row) => row.code === officeCode)
      || existingOffices.find((row) => row.code === legacyOfficeCode)
      || existingOffices[0];
    const officeCodeConflict = office
      ? await prisma.administrativeOffice.findFirst({ where: { organisationId: resolvedOrganisation.id, code: officeCode, NOT: { id: office.id } } })
      : null;
    if (office) {
      await prisma.administrativeOffice.update({
        where: { id: office.id },
        data: { code: officeCodeConflict ? office.code : officeCode, name: `${district.name} District Education Board Secretary Office`, officeType: 'DEBS', isActive: true },
      });
    } else {
      await prisma.administrativeOffice.create({
        data: { organisationId: resolvedOrganisation.id, code: officeCode, name: `${district.name} District Education Board Secretary Office`, officeType: 'DEBS' },
      });
    }
  }

  const [provinceCount, districtCount, organisationCount, officeCount] = await Promise.all([
    prisma.province.count({ where: { countryId: country.id, isActive: true } }),
    prisma.district.count({ where: { province: { countryId: country.id }, isActive: true } }),
    prisma.administrativeOrganisation.count({ where: { countryId: country.id, isActive: true } }),
    prisma.administrativeOffice.count({ where: { organisation: { countryId: country.id }, isActive: true } }),
  ]);

  console.log(JSON.stringify({ country: country.code, provinces: provinceCount, districts: districtCount, organisations: organisationCount, offices: officeCount }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
