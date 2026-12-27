// Общий проход нового мастера. Старые тесты сохраняют прежние профили:
// КОК, Ярина Плюс, 21+7, 21:00 и явная отметка прошлых таблеток пачки.
async function finishPill(page, { day = 1, prev = true, name = 'Ярина Плюс', time = '21:00', preset = '21p7' } = {}) {
  await page.click('[data-setup="fresh"]');
  await page.click('[data-m="pill"]');
  await page.click('#setup-next');
  await page.fill('#pn', name);
  await page.selectOption('#ps', preset);
  await page.click('#setup-next');
  await page.fill('#pt', time);
  await page.fill('#pd', String(day));
  if (prev) await page.check('#prev');
  else await page.uncheck('#prev');
  await page.click('#go');
}

async function finishNatural(page, { last = '', unknown = false, mark = true, len } = {}) {
  await page.click('[data-setup="fresh"]');
  await page.click('[data-m="natural"]');
  await page.click('#setup-next');
  if (len) {
    await page.locator('details.set-nested summary').click();
    const current = +(await page.locator('.step[data-id=len] b').textContent());
    const dir = len > current ? 1 : -1;
    for (let n = current; n !== len; n += dir) await page.click(`.step[data-id=len] [data-d="${dir}"]`);
  }
  if (unknown || !last) {
    await page.click('#ls-unknown');
    return;
  }
  await page.fill('#ls', last);
  if (mark) await page.check('#ls-mark');
  await page.click('#go');
}

module.exports = { finishPill, finishNatural };
