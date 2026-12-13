import { PrismaClient } from '@prisma/client';
import { DATA_EXCHANGE_CATALOGUE } from '../src/district-platform/data-exchange.catalogue';

if (process.argv.includes('--session-pooler') && process.env.DATABASE_URL) {
  const sessionUrl = new URL(process.env.DATABASE_URL);
  sessionUrl.port = '5432';
  process.env.DATABASE_URL = sessionUrl.toString();
  process.env.DIRECT_URL = sessionUrl.toString();
}

const prisma = new PrismaClient();

async function main() {
  let mappings = 0;

  for (const definition of DATA_EXCHANGE_CATALOGUE) {
    const entry = await prisma.dataCatalogueEntry.upsert({
      where: { code: definition.code },
      update: {
        name: definition.name,
        category: definition.category,
        description: definition.description,
        sourceModule: definition.sourceModule,
        sourceModel: definition.sourceModel,
        sensitivity: definition.sensitivity,
        version: definition.version,
        isActive: true,
      },
      create: {
        code: definition.code,
        name: definition.name,
        category: definition.category,
        description: definition.description,
        sourceModule: definition.sourceModule,
        sourceModel: definition.sourceModel,
        sensitivity: definition.sensitivity,
        version: definition.version,
      },
    });

    for (const mapping of definition.mappings) {
      await prisma.dataMapping.upsert({
        where: {
          catalogueEntryId_sourceField: {
            catalogueEntryId: entry.id,
            sourceField: mapping.sourceField,
          },
        },
        update: {
          targetField: mapping.targetField,
          transformation: mapping.transformation,
          isActive: true,
        },
        create: {
          catalogueEntryId: entry.id,
          sourceField: mapping.sourceField,
          targetField: mapping.targetField,
          transformation: mapping.transformation,
        },
      });
      mappings += 1;
    }
  }

  const entries = await prisma.dataCatalogueEntry.count({ where: { isActive: true } });
  console.log(`Data exchange catalogue ready: ${entries} entries, ${mappings} mappings upserted`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
