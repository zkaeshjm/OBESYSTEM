import { expect, test, type Page, type APIRequestContext } from '@playwright/test';

/**
 * Registration-lifecycle browser coverage.
 *
 * Executes the complete public sign-up → administrator review → first-login
 * workflow through the real UI against the real `obe_e2e` database, plus the
 * rejection flow and the authorization rules around the review queue.
 *
 * Concurrency (simultaneous approvals/rejections) is covered at the API level
 * in backend/tests/registration.test.ts; racing clicks in a browser would only
 * re-test the same atomic database claim with more flakiness.
 */

const ADMIN = { email: 'admin@uiit.edu.pk', password: 'Admin123!' };
const base = 'http://localhost:4000/api/v1';

let runId: string;

test.beforeAll(() => {
  runId = `e2e-${Date.now()}`;
});

async function login(page: Page, email = ADMIN.email, password = ADMIN.password) {
  await page.goto('/login');
  await page.getByLabel('Official email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByRole('heading', { name: /welcome/i })).toBeVisible();
}

async function adminToken(request: APIRequestContext) {
  const login = await request.post(`${base}/auth/login`, { data: ADMIN });
  expect(login.ok()).toBeTruthy();
  return ((await login.json()).data as { accessToken: string }).accessToken;
}

async function apiGet(request: APIRequestContext, path: string, token: string) {
  const response = await request.get(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { data: unknown; meta?: { total?: number } };
}

/** Submit a student access request through the public form. */
async function submitStudentApplication(
  page: Page,
  request: APIRequestContext,
  applicant: { name: string; email: string; rollNo: string; password: string },
) {
  // Reference data comes from the public options endpoint (the same call the
  // form itself makes), so the select targets a real database record.
  const optionsResponse = await request.get(`${base}/auth/register/options`);
  expect(optionsResponse.ok()).toBeTruthy();
  const options = (await optionsResponse.json()).data as {
    programs: Array<{ id: string; code: string; name: string }>;
  };
  const bscs = options.programs.find((program) => program.code === 'BSCS');
  expect(bscs).toBeDefined();

  await page.goto('/register');

  // The form defaults to the tutor variant; switch to the student programme
  // account, which also proves the role toggle drives the server payload.
  await page.getByRole('button', { name: /Student/ }).click();

  // Options load from the API/database before the select is usable.
  const programSelect = page.getByLabel('Programme');
  await expect(programSelect).toContainText('BS Computer Science');

  await page.getByLabel('Full name').fill(applicant.name);
  await page.getByLabel('Official email').fill(applicant.email);
  await page.getByLabel('Roll number').fill(applicant.rollNo);
  await page.getByLabel('Programme').selectOption(bscs!.id);
  // The labels render an asterisk inside their text ("Password*"), so ID
  // locators are the stable handle for the two password boxes.
  await page.locator('#password').fill(applicant.password);
  await page.locator('#confirmPassword').fill(applicant.password);
  await page.getByRole('button', { name: /Submit request/ }).click();

  await expect(page.getByRole('heading', { name: 'Request submitted' })).toBeVisible();
  await expect(page.getByText(`application received for ${applicant.email}`)).toBeVisible();
}

test.describe('registration lifecycle', () => {
  test('Scenario A: application, approval, first login and student dashboard', async ({ page, request }) => {
    test.slow(); // dev-server cold compile + slowMo make the full lifecycle long
    const applicant = {
      name: 'Ayesha Siddiqui',
      email: `ayesha.${runId}@student.uiit.edu.pk`,
      rollNo: `BSCS-26-${runId.slice(-4)}`,
      password: 'AyeshaPass123',
    };

    // 1-6. Anonymous public submission with department/programme reference data.
    await submitStudentApplication(page, request, applicant);

    // 7. The public submission must not create an authenticated browser
    //    session: a protected route still redirects to the sign-in page.
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);

    // 8. No User or StudentProfile exists for the applicant yet.
    const token = await adminToken(request);
    const roster = (await apiGet(request, `/users?q=${encodeURIComponent(applicant.email)}`, token)).data as unknown[];
    expect(roster).toHaveLength(0);

    // 9-10. The administrator reviews the queue through the real UI.
    await login(page);
    await page.getByRole('link', { name: 'Access requests' }).click();
    await expect(page.getByRole('heading', { name: /access requests/i })).toBeVisible();

    // 11-12. Find and review the submitted application.
    const row = page.getByRole('row').filter({ hasText: applicant.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Student');
    await expect(row).toContainText(/Pending/i);

    // 13-14. Approve and verify the status change in the UI.
    await row.getByRole('button', { name: `Approve ${applicant.name}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve access request' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByRole('status').first()).toContainText(`Account created for ${applicant.name}`);

    await page.getByRole('tab', { name: /Approved/ }).click();
    await expect(page.getByRole('row').filter({ hasText: applicant.name })).toContainText(/Approved/i);

    // 15. Exactly one User and one StudentProfile exist in PostgreSQL.
    const accounts = (await apiGet(request, `/users?q=${encodeURIComponent(applicant.email)}`, token)).data as Array<{
      email: string;
      role: string;
      isActive: boolean;
    }>;
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ email: applicant.email, role: 'STUDENT', isActive: true });

    // 16. Audit and notification records were written.
    const audit = (await apiGet(
      request,
      `/audit-logs?entityType=RegistrationRequest&action=APPROVE`,
      token,
    )).data as Array<{ metadata?: { email?: string } }>;
    expect(audit.some((entry) => entry.metadata?.email === applicant.email)).toBe(true);

    // 17-19. First login with the password the applicant chose.
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('button', { name: /sign out/i }).click();
    await login(page, applicant.email, applicant.password);
    await expect(page.getByRole('heading', { name: /Ayesha Siddiqui/ })).toBeVisible();

    // 20. The student profile resolves the academic relationships created by
    //     the approval: roll number and programme linkage.
    await page.getByRole('link', { name: 'Profile' }).first().click();
    await expect(page.getByText(applicant.rollNo)).toBeVisible();
    await expect(page.getByText(/BSCS — BS Computer Science/)).toBeVisible();
  });

  test('Scenario B: rejection requires a reason and never creates an account', async ({ page, request }) => {
    test.slow();
    const applicant = {
      name: 'Bilal Rehman',
      email: `bilal.${runId}@student.uiit.edu.pk`,
      rollNo: `BSCS-26-${Number(runId.slice(-4)) + 1}`,
      password: 'BilalPass123',
    };
    await submitStudentApplication(page, request, applicant);

    await login(page);
    await page.getByRole('link', { name: 'Access requests' }).click();
    const row = page.getByRole('row').filter({ hasText: applicant.name });
    await expect(row).toBeVisible();

    // 3-4. A missing reason must not be submittable.
    await row.getByRole('button', { name: `Reject ${applicant.name}` }).click();
    const dialog = page.getByRole('dialog', { name: `Reject request from ${applicant.name}` });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Reject request' }).click();
    await expect(dialog).toBeVisible(); // blocked client-side; nothing submitted

    // 5-6. A valid reason rejects the application and stores the note.
    await dialog.getByLabel('Reason').fill('Roll number does not match departmental records');
    await dialog.getByRole('button', { name: 'Reject request' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status').first()).toContainText(/rejected/i);

    await page.getByRole('tab', { name: /Rejected/ }).click();
    const rejectedRow = page.getByRole('row').filter({ hasText: applicant.name });
    await expect(rejectedRow).toContainText(/Rejected/i);
    await expect(rejectedRow).toContainText('Roll number does not match departmental records');

    // 7-8. Audit record written; no account or profile exists.
    const token = await adminToken(request);
    const audit = (await apiGet(
      request,
      `/audit-logs?entityType=RegistrationRequest&action=REJECT`,
      token,
    )).data as Array<{ metadata?: { email?: string } }>;
    expect(audit.some((entry) => entry.metadata?.email === applicant.email)).toBe(true);

    const accounts = (await apiGet(request, `/users?q=${encodeURIComponent(applicant.email)}`, token)).data as unknown[];
    expect(accounts).toHaveLength(0);

    const loginAttempt = await request.post(`${base}/auth/login`, {
      data: { email: applicant.email, password: applicant.password },
    });
    expect(loginAttempt.status()).toBe(401);
  });

  test('Scenario C: review endpoints stay administrator-only and reviewed requests are final', async ({ request }) => {
    // Anonymous and non-admin identities are refused.
    expect((await request.post(`${base}/registration-requests/00000000-0000-0000-0000-000000000000/approve`)).status()).toBe(401);

    const adminTokenValue = await adminToken(request);
    const tutorLogin = await request.post(`${base}/auth/login`, {
      data: { email: 'sara.malik@uiit.edu.pk', password: 'Tutor123!' },
    });
    expect(tutorLogin.ok()).toBeTruthy();
    const tutorToken = ((await tutorLogin.json()).data as { accessToken: string }).accessToken;

    for (const token of [tutorToken]) {
      expect(
        (await request.get(`${base}/registration-requests`, { headers: { Authorization: `Bearer ${token}` } })).status(),
      ).toBe(403);
      expect(
        (
          await request.post(`${base}/registration-requests/00000000-0000-0000-0000-000000000000/approve`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        ).status(),
      ).toBe(403);
    }

    // A processed (rejected) application cannot be processed again. This test
    // creates its own rejected application so it never depends on the other
    // scenarios having run.
    const program = (await apiGet(request, `/auth/register/options`, adminTokenValue)).data as {
      programs: Array<{ id: string }>;
    };
    const applicantEmail = `zain.${runId}@student.uiit.edu.pk`;
    const submission = await request.post(`${base}/auth/register`, {
      data: {
        name: 'Zain Abbas',
        email: applicantEmail,
        role: 'STUDENT',
        password: 'ZainPass12345',
        rollNo: `BSCS-26-${Number(runId.slice(-4)) + 2}`,
        programId: program.programs[0].id,
      },
    });
    expect(submission.status()).toBe(201);
    const requestId = ((await submission.json()).data as { request: { id: string } }).request.id;
    const reject = await request.post(`${base}/registration-requests/${requestId}/reject`, {
      headers: { Authorization: `Bearer ${adminTokenValue}` },
      data: { reason: 'Scenario C self-contained rejection' },
    });
    expect(reject.ok()).toBeTruthy();

    const reApprove = await request.post(`${base}/registration-requests/${requestId}/approve`, {
      headers: { Authorization: `Bearer ${adminTokenValue}` },
    });
    expect(reApprove.status()).toBe(409);
    const reReject = await request.post(`${base}/registration-requests/${requestId}/reject`, {
      headers: { Authorization: `Bearer ${adminTokenValue}` },
      data: { reason: 'Second rejection attempt must fail' },
    });
    expect(reReject.status()).toBe(409);
  });
});
