import { date, pgSchema, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { EmploymentType, Role } from '@hr/shared';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  /** Null for users who sign in through SSO. */
  passwordHash: text('password_hash'),
  role: text('role').$type<Role>().notNull(),
  /** The user's id in the HRMS. Profiles are read live from the HRMS by this id. */
  employeeId: text('employee_id').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Stand-in for the real HRMS. Lives in its own schema so it is obviously not app data,
 * and so swapping in a real HrmsAdapter needs no app-table changes.
 */
export const mockHrms = pgSchema('mock_hrms');

export const mockEmployees = mockHrms.table('employees', {
  employeeId: text('employee_id').primaryKey(),
  fullName: text('full_name').notNull(),
  state: text('state').notNull(),
  city: text('city').notNull(),
  grade: text('grade').notNull(),
  employmentType: text('employment_type').$type<EmploymentType>().notNull(),
  joinedOn: date('joined_on').notNull(),
});
