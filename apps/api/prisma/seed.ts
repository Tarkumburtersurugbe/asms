import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

function requiredSeedPassword(variable: string): string {
  const password = process.env[variable];
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error(`${variable} must be set to a password between 12 and 128 characters.`);
  }
  return password;
}

async function main() {
  console.log('🌱 Seeding ASMS database...');

  // ── States ────────────────────────────────────────────────────────────────
  const benueState = await prisma.state.upsert({
    where: { code: 'BN' },
    update: {},
    create: { name: 'Benue', code: 'BN', zone: 'North Central' },
  });

  const nigerState = await prisma.state.upsert({
    where: { code: 'NG' },
    update: {},
    create: { name: 'Niger', code: 'NG', zone: 'North Central' },
  });

  const plateauState = await prisma.state.upsert({
    where: { code: 'PL' },
    update: {},
    create: { name: 'Plateau', code: 'PL', zone: 'North Central' },
  });

  console.log(`  ✔ States: Benue, Niger, Plateau`);

  // ── LGAs ─────────────────────────────────────────────────────────────────
  const makurdiLga = await prisma.lga.upsert({
    where: { stateId_code: { stateId: benueState.id, code: 'BN-MKD' } },
    update: {},
    create: { name: 'Makurdi', code: 'BN-MKD', stateId: benueState.id },
  });

  const ushongoLga = await prisma.lga.upsert({
    where: { stateId_code: { stateId: benueState.id, code: 'BN-USH' } },
    update: {},
    create: { name: 'Ushongo', code: 'BN-USH', stateId: benueState.id },
  });

  const gbokoLga = await prisma.lga.upsert({
    where: { stateId_code: { stateId: benueState.id, code: 'BN-GBK' } },
    update: {},
    create: { name: 'Gboko', code: 'BN-GBK', stateId: benueState.id },
  });

  console.log(`  ✔ LGAs: Makurdi, Ushongo, Gboko`);

  // ── Communities ───────────────────────────────────────────────────────────
  await prisma.community.upsert({
    where: { lgaId_name: { lgaId: makurdiLga.id, name: 'North Bank' } },
    update: {},
    create: { name: 'North Bank', lgaId: makurdiLga.id },
  });

  await prisma.community.upsert({
    where: { lgaId_name: { lgaId: ushongoLga.id, name: 'Ushongo Central' } },
    update: {},
    create: { name: 'Ushongo Central', lgaId: ushongoLga.id },
  });

  console.log(`  ✔ Communities seeded`);

  // ── Super Admin ───────────────────────────────────────────────────────────
  const superHash = await argon2.hash(requiredSeedPassword('ASMS_SEED_SUPER_ADMIN_PASSWORD'));
  await prisma.user.upsert({
    where: { email: 'admin@asms.gov.ng' },
    update: {},
    create: {
      email: 'admin@asms.gov.ng',
      passwordHash: superHash,
      firstName: 'System',
      lastName: 'Administrator',
      role: UserRole.SUPER_ADMIN,
      isActive: true,
      mustChangePassword: false,
    },
  });

  // ── State Admin ───────────────────────────────────────────────────────────
  const stateHash = await argon2.hash(requiredSeedPassword('ASMS_SEED_STATE_ADMIN_PASSWORD'));
  await prisma.user.upsert({
    where: { email: 'stateadmin.benue@asms.gov.ng' },
    update: {},
    create: {
      email: 'stateadmin.benue@asms.gov.ng',
      passwordHash: stateHash,
      firstName: 'Benue',
      lastName: 'StateAdmin',
      role: UserRole.STATE_ADMIN,
      stateId: benueState.id,
      isActive: true,
      mustChangePassword: true,
    },
  });

  // ── LGA Officer ───────────────────────────────────────────────────────────
  const officerHash = await argon2.hash(requiredSeedPassword('ASMS_SEED_LGA_ADMIN_PASSWORD'));
  await prisma.user.upsert({
    where: { email: 'officer.ushongo@asms.gov.ng' },
    update: {},
    create: {
      email: 'officer.ushongo@asms.gov.ng',
      passwordHash: officerHash,
      firstName: 'Ushongo',
      lastName: 'Officer',
      role: UserRole.LGA_ADMIN,
      stateId: benueState.id,
      lgaId: ushongoLga.id,
      isActive: true,
      mustChangePassword: true,
    },
  });

  console.log(`  ✔ Users seeded:`);
  console.log(`     admin@asms.gov.ng              (SUPER_ADMIN)`);
  console.log(`     stateadmin.benue@asms.gov.ng   (STATE_ADMIN)`);
  console.log(`     officer.ushongo@asms.gov.ng    (LGA_ADMIN)`);
  console.log('\n✅ Seeding complete!');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
