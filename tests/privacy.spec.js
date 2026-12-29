const { test, expect } = require('@playwright/test');
const { finishPill } = require('./luna-setup');

for (const width of [320, 390]) {
  test(`политика доступна при первом запуске и в настройках (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
    await page.goto('/index.html');
    const link = page.locator('#setup-privacy');
    await expect(link).toBeVisible();
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await link.click();
    await expect(page).toHaveURL(/\/privacy\.html$/);
    await expect(page.getByRole('heading', { name: 'Политика конфиденциальности' })).toBeVisible();
    await expect(page.getByRole('link', { name: 's@mun-pro.ru' })).toHaveAttribute('href', 'mailto:s@mun-pro.ru');
    expect(await page.locator('script').count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('link', { name: 'Вернуться в Луну' }).click();
    await finishPill(page, { day: 3 });
    await expect(page.locator('.hero')).toBeVisible();
    const raw = await page.evaluate(() => localStorage.getItem('luna-v1'));
    await page.click('#set');
    await page.locator('.set-card[data-sec="about"] > summary').click();
    const settings = page.locator('#settings-privacy');
    await expect(settings).toBeVisible();
    expect((await settings.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await settings.click();
    await expect(page).toHaveURL(/\/privacy\.html$/);
    expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe(raw);
    await page.getByRole('link', { name: 'Вернуться в Луну' }).click();
    await expect(page.locator('.hero')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe(raw);
  });
}
