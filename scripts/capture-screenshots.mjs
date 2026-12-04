import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const baseURL = 'http://localhost:5173';
const apiURL = 'http://localhost:4000/api/v1';
const outDir = path.resolve('docs/screenshots');
fs.mkdirSync(outDir, { recursive: true });

const accounts = {
  admin: { email: 'admin@uiit.edu.pk', password: 'Admin123!' },
  tutor: { email: 'sara.malik@uiit.edu.pk', password: 'Tutor123!' },
  student: { email: 'bilal.ahmed@student.uiit.edu.pk', password: 'Student123!' },
};

async function apiLogin({ email, password }) {
  const response = await fetch(`${apiURL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`Login failed for ${email}: ${response.status}`);
  const body = await response.json();
  return body.data.accessToken;
}

async function apiGet(token, endpoint) {
  const response = await fetch(`${apiURL}${endpoint}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`GET ${endpoint} failed: ${response.status}`);
  return response.json();
}

async function login(page, account) {
  await page.goto(`${baseURL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#email', account.email);
  await page.fill('#password', account.password);
  await Promise.all([
    page.waitForURL(`${baseURL}/`, { timeout: 20000 }),
    page.getByRole('button', { name: /sign in/i }).click(),
  ]);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
}

async function logout(page) {
  await page.goto(`${baseURL}/settings`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /sign out/i }).click();
  await page.waitForURL(`${baseURL}/login`, { timeout: 20000 }).catch(() => {});
}

async function shot(page, name) {  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });
  console.log(`captured ${name}`);
}

async function capture(page, name, url, action) {
  try {
    await page.goto(`${baseURL}${url}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    if (action) await action();
    await shot(page, name);
  } catch (error) {
    console.error(`FAILED ${name}: ${error.message}`);
  }
}

const browser = await chromium.launch({ headless: false, channel: 'chrome', slowMo: 80 });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on('pageerror', (error) => console.error('pageerror:', error.message));

try {
  /* ----------------------------- Admin ----------------------------- */
  const adminToken = await apiLogin(accounts.admin);
  const adminOfferings = await apiGet(adminToken, '/offerings?limit=100');
  const cs401 = adminOfferings.data.find((row) => row.course.code === 'CS-401') ?? adminOfferings.data[0];
  const cs401Assessments = await apiGet(adminToken, `/assessments?offeringId=${cs401.id}&limit=100`);
  const adminAssessment = cs401Assessments.data.find((row) => row.status === 'PUBLISHED') ?? cs401Assessments.data[0];

  await page.goto(`${baseURL}/login`, { waitUntil: 'networkidle' });
  await shot(page, '00-login');
  await login(page, accounts.admin);
  await shot(page, 'admin-01-dashboard');
  await capture(page, 'admin-02-departments', '/departments');
  await capture(page, 'admin-03-users', '/users');
  await capture(page, 'admin-04-offerings', '/offerings');
  await capture(page, 'admin-05-offering-detail', `/offerings/${cs401.id}`);
  await capture(page, 'admin-06-offering-manage-tutor', `/offerings/${cs401.id}`, async () => {
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.waitForTimeout(800);
  });
  await capture(page, 'admin-07-offering-assessments', `/offerings/${cs401.id}?tab=assessments`);
  await capture(page, 'admin-08-assessment-detail', `/assessments/${adminAssessment.id}`);
  await capture(page, 'admin-09-reports', '/reports');
  await capture(page, 'admin-10-policies', '/policies');
  await capture(page, 'admin-11-audit', '/audit');
  await capture(page, 'admin-12-notifications', '/notifications');
  await capture(page, 'admin-13-profile', '/profile');

  /* ----------------------------- Tutor ----------------------------- */
  await logout(page);
  await login(page, accounts.tutor);
  await shot(page, 'tutor-01-dashboard');
  await capture(page, 'tutor-02-offerings', '/offerings');
  await capture(page, 'tutor-03-offering-detail', `/offerings/${cs401.id}`);
  await capture(page, 'tutor-04-assessment-grading', `/assessments/${adminAssessment.id}`);
  await capture(page, 'tutor-05-reports', '/reports');
  await capture(page, 'tutor-06-notifications', '/notifications');

  /* ---------------------------- Student ---------------------------- */
  await logout(page);
  const studentToken = await apiLogin(accounts.student);
  const studentOfferings = await apiGet(studentToken, '/offerings?limit=100');
  const studentOffering = studentOfferings.data[0];
  const studentAssessments = await apiGet(studentToken, `/assessments?offeringId=${studentOffering.id}&limit=100`);
  const studentAssessment = studentAssessments.data[0];

  await login(page, accounts.student);
  await shot(page, 'student-01-dashboard');
  await capture(page, 'student-02-offerings', '/offerings');
  await capture(page, 'student-03-offering-detail', `/offerings/${studentOffering.id}`);
  await capture(page, 'student-04-outcomes-tab', `/offerings/${studentOffering.id}?tab=outcomes`);
  if (studentAssessment) {
    await capture(page, 'student-05-assessment-detail', `/assessments/${studentAssessment.id}`);
  }
  await capture(page, 'student-06-reports', '/reports');
  await capture(page, 'student-07-notifications', '/notifications');
  await capture(page, 'student-08-profile', '/profile');

  // Verify the student UI no longer exposes manager-only affordances.
  await page.goto(`${baseURL}/offerings/${studentOffering.id}`, { waitUntil: 'networkidle' });
  const manageVisible = await page.getByRole('button', { name: 'Manage' }).isVisible().catch(() => false);
  const workspaceVisible = await page.getByRole('button', { name: 'Open CLO workspace' }).isVisible().catch(() => false);
  console.log(`student guard check: Manage=${manageVisible} CLOworkspace=${workspaceVisible}`);
} finally {
  await browser.close();
}
