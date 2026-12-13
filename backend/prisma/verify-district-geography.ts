import { PrismaClient } from '@prisma/client';

if (process.argv.includes('--session-pooler') && process.env.DATABASE_URL) {
  const sessionUrl = new URL(process.env.DATABASE_URL);
  sessionUrl.port = '5432';
  process.env.DATABASE_URL = sessionUrl.toString();
  process.env.DIRECT_URL = sessionUrl.toString();
}

const prisma = new PrismaClient();

async function main() {
  const country = await prisma.country.findUnique({
    where: { code: 'ZM' },
    include: { provinces: { include: { districts: true } } },
  });
  if (!country) throw new Error('Zambia geography seed is missing');

  const provinces = country.provinces.filter((province) => province.isActive);
  const districts = provinces.flatMap((province) => province.districts.filter((district) => district.isActive));
  const orphanDistricts = districts.filter((district) => !district.provinceId);
  const [assignmentCount, auditEventCount, organisationCount, officeCount] = await Promise.all([
    prisma.schoolAdministrativeAssignment.count(),
    prisma.administrativeAuditEvent.count(),
    prisma.administrativeOrganisation.count({ where: { countryId: country.id, isActive: true } }),
    prisma.administrativeOffice.count({ where: { organisation: { countryId: country.id }, isActive: true } }),
  ]);

  console.log(JSON.stringify({
    country: country.code,
    provinces: provinces.length,
    districts: districts.length,
    orphanDistricts: orphanDistricts.length,
    schoolAssignments: assignmentCount,
    administrativeAuditEvents: auditEventCount,
    organisations: organisationCount,
    offices: officeCount,
  }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
