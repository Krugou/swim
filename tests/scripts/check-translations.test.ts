import { describe, expect, it } from 'vitest';
import { findUsages, flattenMessages, placeholdersOf } from '../../scripts/check-translations.mjs';

describe('check-translations', () => {
  it('flattens nested messages to dotted keys', () => {
    expect(flattenMessages({ a: { b: 'x', c: { d: 'y' } }, e: 'z' })).toEqual({
      'a.b': 'x',
      'a.c.d': 'y',
      e: 'z',
    });
  });

  it('finds top-level placeholders, skipping quoted braces and plural branches', () => {
    expect(placeholdersOf('{range} varattu klo {time}')).toEqual(['range', 'time']);
    expect(placeholdersOf('{count, plural, one {# lane} other {# lanes}}')).toEqual(['count']);
    expect(placeholdersOf("Use '{literal}' braces")).toEqual([]);
  });

  it('finds literal lookups per namespace and reports runtime keys separately', () => {
    const source = `
      const t = useTranslations('poolMap');
      const tTime = useTranslations('timeIndicators');
      const tAcc = await getTranslations({ locale, namespace: 'accessibility' });
      t('free'); tTime.rich("hourFree", {}); tAcc('skipToContent');
      t(status); t(\`\${x}\`);
    `;
    const { usages, dynamic } = findUsages(source);
    const keys = usages.filter((u) => u.key).map((u) => `${u.namespace}.${u.key}`);

    expect(keys).toEqual([
      'poolMap.free',
      'timeIndicators.hourFree',
      'accessibility.skipToContent',
    ]);
    expect(dynamic.map((d) => d.expression)).toEqual(['status', '`${x}`']);
  });
});
