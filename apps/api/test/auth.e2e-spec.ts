/**
 * Requires: docker compose services up, `pnpm db:migrate` and `pnpm db:seed` run.
 * LLM servers are not needed.
 */
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { RequireFeature } from '../src/modules/auth/decorators/roles.decorator';

@Controller('test-compliance')
class ComplianceProbeController {
  @RequireFeature('compliance')
  @Get()
  ok() {
    return { ok: true };
  }
}

const PASSWORD = process.env.SEED_PASSWORD ?? 'Passw0rd!';

describe('Auth (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ComplianceProbeController],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects unauthenticated requests', async () => {
    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
  });

  it('rejects a wrong password without saying which part was wrong', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'asha.patil@example.com', password: 'wrong' })
      .expect(401);
    expect(res.body.message).toBe('Incorrect email or password');
  });

  it('validates the login body', async () => {
    await request(app.getHttpServer()).post('/api/auth/login').send({ email: 'nope' }).expect(400);
  });

  it('logs in with an httpOnly cookie and returns the live HRMS profile', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/api/auth/login')
      .send({ email: 'Asha.Patil@example.com', password: PASSWORD })
      .expect(200);

    const cookie = String(login.headers['set-cookie']);
    expect(cookie).toMatch(/hr_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);

    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ email: 'asha.patil@example.com', role: 'employee', employeeId: 'E1001' });
    expect(me.body.profile).toMatchObject({ state: 'MH', grade: 'G3', employmentType: 'permanent' });
    expect(me.body.profile.tenureMonths).toBeGreaterThanOrEqual(30);
  });

  it('enforces feature access by role', async () => {
    const employee = request.agent(app.getHttpServer());
    await employee.post('/api/auth/login').send({ email: 'asha.patil@example.com', password: PASSWORD }).expect(200);
    await employee.get('/api/test-compliance').expect(403);

    const legal = request.agent(app.getHttpServer());
    await legal.post('/api/auth/login').send({ email: 'kabir.shah@example.com', password: PASSWORD }).expect(200);
    await legal.get('/api/test-compliance').expect(200);
  });

  it('reports health without auth', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body.checks).toMatchObject({ database: 'up', redis: 'up' });
  });

  it('clears the session on logout', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email: 'asha.patil@example.com', password: PASSWORD }).expect(200);
    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });
});
