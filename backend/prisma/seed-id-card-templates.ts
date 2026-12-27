import { PrismaClient, Prisma } from '@prisma/client';
import { STARTER_TEMPLATES } from '../src/id-cards/starter-templates';

const prisma = new PrismaClient();

async function main() {
  const schools = await prisma.school.findMany({ include: { users: { take: 1, select: { id: true } } } });
  if (schools.length === 0) throw new Error('Create a school before seeding ID card templates');
  let created = 0;
  for (const school of schools) {
    const userId = school.users[0]?.id ?? null;
    const existing = await prisma.idCardTemplate.findMany({ where: { schoolId: school.id }, select: { name: true, isDefault: true } });
    const names = new Set(existing.map((item) => item.name));
    let hasDefault = existing.some((item) => item.isDefault);
    for (const starter of STARTER_TEMPLATES) {
      if (names.has(starter.name)) continue;
      const makeDefault = starter.isDefault && !hasDefault;
      const design = starter.designJson as Prisma.InputJsonValue;
      await prisma.idCardTemplate.create({
        data: {
          name: starter.name,
          description: starter.description,
          schoolId: school.id,
          orientation: starter.orientation,
          widthMm: starter.designJson.card.widthMm,
          heightMm: starter.designJson.card.heightMm,
          isDefault: makeDefault,
          status: 'ACTIVE',
          starterVersion: starter.starterVersion,
          designJson: design,
          createdById: userId,
          versions: { create: { version: 1, designJson: design, createdById: userId } },
        },
      });
      if (makeDefault) hasDefault = true;
      names.add(starter.name);
      created += 1;
    }
  }
  console.log(`Seeded ${created} ID card templates across ${schools.length} schools`);
}

main().finally(() => prisma.$disconnect());
