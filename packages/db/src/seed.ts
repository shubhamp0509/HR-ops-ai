/**
 * Idempotent dev seed: mock HRMS employees, one login per role, default admin settings.
 * All people are synthetic. Policies arrive in milestone 2 (knowledge ingestion).
 */
import { hash } from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { DEFAULT_ADMIN_SETTINGS, type EmploymentType, type Role } from '@hr/shared';
import { createDb, createPool } from './client';
import { databaseUrl } from './env';
import { adminSettings, mockEmployees, users } from './schema';

type SeedPerson = {
  employeeId: string;
  name: string;
  email: string;
  role: Role;
  state: string;
  city: string;
  grade: string;
  employmentType: EmploymentType;
  joinedOn: string;
};

/** Spread across two states, several grades and all employment types so personalisation can be tested. */
export const SEED_PEOPLE: SeedPerson[] = [
  { employeeId: 'E1001', name: 'Asha Patil', email: 'asha.patil@example.com', role: 'employee', state: 'MH', city: 'Pune', grade: 'G3', employmentType: 'permanent', joinedOn: '2024-06-01' },
  { employeeId: 'E1002', name: 'Ravi Kumar', email: 'ravi.kumar@example.com', role: 'employee', state: 'KA', city: 'Bengaluru', grade: 'G3', employmentType: 'permanent', joinedOn: '2025-09-15' },
  { employeeId: 'E1003', name: 'Neha Singh', email: 'neha.singh@example.com', role: 'employee', state: 'MH', city: 'Mumbai', grade: 'G5', employmentType: 'contract', joinedOn: '2026-07-01' },
  { employeeId: 'E1004', name: 'Arjun Mehta', email: 'arjun.mehta@example.com', role: 'employee', state: 'KA', city: 'Bengaluru', grade: 'G2', employmentType: 'fixed_term', joinedOn: '2026-03-01' },
  { employeeId: 'E1005', name: 'Sana Khan', email: 'sana.khan@example.com', role: 'employee', state: 'MH', city: 'Pune', grade: 'G1', employmentType: 'intern', joinedOn: '2026-10-01' },
  { employeeId: 'E2001', name: 'Priya Nair', email: 'priya.nair@example.com', role: 'hr_agent', state: 'MH', city: 'Pune', grade: 'G6', employmentType: 'permanent', joinedOn: '2021-01-10' },
  { employeeId: 'E2002', name: 'Vikram Rao', email: 'vikram.rao@example.com', role: 'policy_owner', state: 'KA', city: 'Bengaluru', grade: 'G7', employmentType: 'permanent', joinedOn: '2019-04-01' },
  { employeeId: 'E2003', name: 'Meera Iyer', email: 'meera.iyer@example.com', role: 'hr_admin', state: 'MH', city: 'Mumbai', grade: 'G8', employmentType: 'permanent', joinedOn: '2018-08-20' },
  { employeeId: 'E2004', name: 'Kabir Shah', email: 'kabir.shah@example.com', role: 'legal', state: 'MH', city: 'Mumbai', grade: 'G7', employmentType: 'permanent', joinedOn: '2020-02-03' },
];

async function main() {
  const password = process.env.SEED_PASSWORD ?? 'Passw0rd!';
  const passwordHash = await hash(password, 10);
  const pool = createPool(databaseUrl(), { max: 1 });
  const db = createDb(pool);

  try {
    await db.transaction(async (tx) => {
      for (const p of SEED_PEOPLE) {
        await tx
          .insert(mockEmployees)
          .values({
            employeeId: p.employeeId,
            fullName: p.name,
            state: p.state,
            city: p.city,
            grade: p.grade,
            employmentType: p.employmentType,
            joinedOn: p.joinedOn,
          })
          .onConflictDoUpdate({
            target: mockEmployees.employeeId,
            set: {
              fullName: sql`excluded.full_name`,
              state: sql`excluded.state`,
              city: sql`excluded.city`,
              grade: sql`excluded.grade`,
              employmentType: sql`excluded.employment_type`,
              joinedOn: sql`excluded.joined_on`,
            },
          });

        await tx
          .insert(users)
          .values({ email: p.email, name: p.name, role: p.role, employeeId: p.employeeId, passwordHash })
          .onConflictDoUpdate({
            target: users.email,
            set: { name: sql`excluded.name`, role: sql`excluded.role`, passwordHash: sql`excluded.password_hash` },
          });
      }

      for (const [key, value] of Object.entries(DEFAULT_ADMIN_SETTINGS)) {
        // Keep values an admin has already changed.
        await tx.insert(adminSettings).values({ key, value }).onConflictDoNothing();
      }
    });

    console.log(`Seeded ${SEED_PEOPLE.length} users (password: ${password}).`);
    for (const p of SEED_PEOPLE) console.log(`  ${p.role.padEnd(13)} ${p.email}`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
