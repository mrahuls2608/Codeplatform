import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signUp } from '../support/auth';
import { linkFromEmail } from '../support/mailpit';

/**
 * Writing a question, proposing it, and a reviewer approving it, through the
 * real API. Roles are set with the API's set-role command, as on a server, so
 * this needs DATABASE_URL (CI's full-stack job sets it).
 */
const apiDir = fileURLToPath(new URL('../../../api', import.meta.url));

function setRole(email: string, role: 'REVIEWER' | 'ADMIN') {
  execFileSync('node', ['dist/scripts/set-role.js', email, role, 'Full-stack test'], {
    cwd: apiDir,
    stdio: 'pipe',
    // The command loads the API's settings; these match the API CI starts.
    env: {
      APP_URL: 'http://127.0.0.1:3100',
      SMTP_URL: 'smtp://127.0.0.1:1025',
      EMAIL_FROM: 'CodePlatform <no-reply@codeplatform.test>',
      ...process.env,
      NODE_ENV: 'production',
    },
  });
}

const rand = () => Math.floor(Math.random() * 250) + 1;

async function verifiedPerson(
  browser: Browser,
): Promise<{ page: Page; email: string; username: string }> {
  // Its own address, so the five-sign-ups-an-hour limit doesn't stop the test.
  const ip = `10.${rand()}.${rand()}.${rand()}`;
  const page = await (
    await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': ip } })
  ).newPage();
  const person = await signUp(page);
  await page.goto(await linkFromEmail(person.email, /confirm/i));
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByRole('status')).toContainText('is verified');
  return { page, ...person };
}

test('write an MCQ, propose it, and a reviewer approves it', async ({ browser }) => {
  test.skip(!process.env.DATABASE_URL, 'Needs DATABASE_URL to give a reviewer their role.');
  const author = await verifiedPerson(browser);
  const page = author.page;
  const title = `Binary search time ${Date.now().toString(36)}`;

  // Start a draft from the account menu.
  await page.goto('/');
  await page.getByRole('button', { name: `Account: ${author.username}` }).click();
  await page.getByRole('menuitem', { name: 'My questions' }).click();
  await expect(page).toHaveURL('/my-questions');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Kind').selectOption('MCQ');
  await page.getByRole('button', { name: 'Start a draft' }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await expect(page.getByText('Still needed before it can be proposed')).toBeVisible();

  // Fill in the question and its options.
  await page.getByLabel('Statement').fill('How long does binary search take on n sorted items?');
  await page.getByLabel('Difficulty').selectOption('EASY');
  await page.getByLabel('Topics').fill('binary-search');
  await page.getByLabel('Explanation').fill('Each step halves the range, so it takes O(log n).');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('textbox', { name: 'Option 1', exact: true }).fill('O(log n)');
  await page.getByRole('textbox', { name: 'Option 2', exact: true }).fill('O(n)');
  await page.getByRole('button', { name: 'Save the options' }).click();
  await expect(page.getByText('Still needed before it can be proposed')).toHaveCount(0);

  await page.getByRole('button', { name: 'Propose' }).click();
  await expect(page.getByText('Waiting for review').first()).toBeVisible();

  // A reviewer approves it.
  const reviewer = await verifiedPerson(browser);
  setRole(reviewer.email, 'REVIEWER');
  await reviewer.page.goto('/review');
  await reviewer.page.getByRole('link', { name: title }).click();
  await reviewer.page.getByLabel('Comment').fill('Clear and correct.');
  await reviewer.page.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(reviewer.page).toHaveURL('/review');

  await page.reload();
  await expect(page.getByText('Published').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Reviews' })).toContainText('Clear and correct.');
});

test('a coding draft lists what is missing, and checks tests against the function', async ({
  browser,
}) => {
  const { page } = await verifiedPerson(browser);
  await page.goto('/my-questions');
  await page.getByLabel('Title').fill('Sum of a list');
  await page.getByRole('button', { name: 'Start a draft' }).click();
  await expect(page.getByRole('heading', { name: 'Function' })).toBeVisible();

  await page.getByLabel('Function name').fill('sumList');
  await page.getByRole('button', { name: 'Save the function' }).click();
  await page.getByLabel('Arguments').fill('[[1, 2, 3]]');
  await page.getByLabel('Expected answer').fill('6');
  await page.getByRole('button', { name: 'Add the test' }).click();
  await expect(page.getByRole('heading', { name: 'Tests (1)' })).toBeVisible();

  // A test that doesn't fit the function is refused with a reason.
  await page.getByLabel('Arguments').fill('["x"]');
  await page.getByLabel('Expected answer').fill('6');
  await page.getByRole('button', { name: 'Add the test' }).click();
  await expect(page.getByRole('heading', { name: 'Tests (1)' })).toBeVisible();
  await expect(page.getByText(/nums must be a list/)).toBeVisible();

  const missing = page.getByText('Still needed before it can be proposed').locator('..');
  await expect(missing).toContainText('At least two hidden tests');
  await expect(missing).toContainText('A reference solution');
  await expect(page.getByRole('button', { name: 'Propose' })).toBeDisabled();
});
