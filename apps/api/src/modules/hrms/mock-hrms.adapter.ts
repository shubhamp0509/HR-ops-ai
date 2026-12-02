import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { mockEmployees, type Db } from '@hr/db';
import type { EmployeeProfile } from '@hr/shared';
import { DB } from '../../db/db.module';
import type { HrmsAdapter } from './hrms.adapter';
import { tenureInMonths } from './tenure';

/** Reads seeded employees from the mock_hrms schema. Dev and test only. */
@Injectable()
export class MockHrmsAdapter implements HrmsAdapter {
  constructor(@Inject(DB) private readonly db: Db) {}

  async getProfile(employeeId: string): Promise<EmployeeProfile | null> {
    const [row] = await this.db
      .select()
      .from(mockEmployees)
      .where(eq(mockEmployees.employeeId, employeeId))
      .limit(1);
    if (!row) return null;
    return {
      employeeId: row.employeeId,
      state: row.state,
      city: row.city,
      grade: row.grade,
      employmentType: row.employmentType,
      joinedOn: row.joinedOn,
      tenureMonths: tenureInMonths(row.joinedOn),
    };
  }
}
